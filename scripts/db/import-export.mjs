// Importa no Supabase NOVO a cópia baixada em Configurações → Migração (nexo-rh-dados-AAAA-MM-DD.ndjson.gz).
// Uso:
//   node scripts/db/import-export.mjs sql <arquivo.ndjson.gz> <pasta-saida> [maxBytes]
//       gera arquivos SQL em partes (para rodar no SQL Editor ou via conector), em ordem: 0001.sql, 0002.sql...
//   node scripts/db/import-export.mjs apply <arquivo.ndjson.gz> <DATABASE_URL_DO_BANCO_NOVO>
//       aplica tudo numa única transação (tudo ou nada).
// O banco novo precisa ter a estrutura (todas as migrações) e estar vazio.
import { createReadStream, mkdirSync, writeFileSync } from "node:fs";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import pg from "pg";

// As migrações já gravam alguns registros de catálogo (ex.: permissões). Num banco NOVO eles são apagados e
// substituídos pelos da cópia — mas só se o banco não tiver nenhum usuário, candidato, loja ou vaga (proteção).
const GUARD = ["users", "candidates", "stores", "jobs"];
const guardSql = `do $$ begin if exists (select 1 from "users") or exists (select 1 from "candidates") or exists (select 1 from "stores") or exists (select 1 from "jobs") then raise exception 'Este banco já tem dados do sistema: importação cancelada.'; end if; end $$;`;
const resetSql = (order) => [...order].reverse().map((t) => `delete from "${t.replace(/"/g, '""')}";`).join("\n");

const q = (n) => `"${String(n).replace(/"/g, '""')}"`;
const lit = (s) => `'${s.replace(/'/g, "''")}'`;

async function read(file) {
  const rl = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
  let meta = null, end = null;
  const rows = new Map();
  for await (const line of rl) {
    if (!line.trim()) continue;
    const o = JSON.parse(line);
    if (!meta) { if (o.format !== "nexo-rh-export") throw new Error("Arquivo não é uma cópia do NEXO RH."); meta = o; continue; }
    if (o.end) { end = o; continue; }
    (rows.get(o.t) ?? rows.set(o.t, []).get(o.t)).push(o.r);
  }
  if (!end) throw new Error("Arquivo incompleto: o download foi interrompido. Baixe de novo.");
  for (const [t, n] of Object.entries(end.counts)) if ((rows.get(t)?.length ?? 0) !== n) throw new Error(`Contagem não bate em ${t}.`);
  return { meta, rows, counts: end.counts };
}

/** Comandos SQL por tabela, em lotes. targetCols: colunas que existem no banco novo (intersecção). */
function statements({ meta, rows }, targetCols, batchBytes = 900_000) {
  const out = [];
  for (const t of meta.order) {
    const list = rows.get(t) ?? [];
    if (!list.length) continue;
    const srcCols = meta.tables.find((x) => x.name === t).columns;
    const cols = srcCols.filter((c) => !targetCols || targetCols.get(t)?.has(c));
    const self = (meta.selfRefs[t] ?? []).filter((c) => cols.includes(c));
    const names = cols.map(q).join(", ");
    const select = cols.map((c) => (self.includes(c) ? "null" : q(c))).join(", ");
    let batch = [], size = 0;
    const flush = () => {
      if (!batch.length) return;
      const json = lit(JSON.stringify(batch));
      out.push({ table: t, n: batch.length, sql: `insert into ${q(t)} (${names}) select ${select} from json_populate_recordset(null::${q(t)}, ${json}::json);` });
      if (self.length) out.push({ table: t, n: 0, sql: `update ${q(t)} d set ${self.map((c) => `${q(c)} = s.${q(c)}`).join(", ")} from json_populate_recordset(null::${q(t)}, ${json}::json) s where d."id" = s."id";` });
      batch = []; size = 0;
    };
    for (const r of list) {
      const b = JSON.stringify(r).length;
      if (size + b > batchBytes) flush();
      batch.push(r); size += b;
    }
    flush();
  }
  return out;
}

const [mode, file, arg, max] = process.argv.slice(2);
const data = await read(file);
if (data.meta.skipped?.length) console.log(`ATENÇÃO: tabelas sem permissão de leitura na origem (não vieram): ${data.meta.skipped.join(", ")}`);
console.log(`Cópia de ${data.meta.exportedAt}: ${Object.values(data.counts).reduce((a, b) => a + b, 0)} registros em ${data.meta.order.length} tabelas.`);
if (mode === "sql") {
  mkdirSync(arg, { recursive: true });
  const parts = [];
  let cur = [guardSql, resetSql(data.meta.order)], size = 0;
  const limit = Number(max) || 1_500_000;
  for (const s of statements(data, null, Math.floor(limit * 0.6))) {
    if (size + s.sql.length > limit && cur.length) { parts.push(cur); cur = []; size = 0; }
    cur.push(s.sql); size += s.sql.length;
  }
  if (cur.length) parts.push(cur);
  // Cada parte é uma transação; a 1ª confere que o banco está vazio. Rode na ordem: 0001, 0002...
  parts.forEach((p, i) => writeFileSync(`${arg}/${String(i + 1).padStart(4, "0")}.sql`, ["begin;", ...(i > 0 ? [] : []), ...p, "commit;"].join("\n") + "\n"));
  writeFileSync(`${arg}/contagens.json`, JSON.stringify(data.counts, null, 1));
  console.log(`${parts.length} parte(s) em ${arg}`);
} else if (mode === "apply") {
  const c = new pg.Client({ connectionString: arg, ssl: /localhost|127\.0\.0\.1/.test(arg) ? undefined : { rejectUnauthorized: false } });
  await c.connect();
  try {
    const cols = new Map();
    for (const r of (await c.query("select table_name t, column_name c from information_schema.columns where table_schema='public'")).rows) (cols.get(r.t) ?? cols.set(r.t, new Set()).get(r.t)).add(r.c);
    for (const t of data.meta.order) if (!cols.has(t)) throw new Error(`Tabela ${t} não existe no banco novo: crie a estrutura antes.`);
    for (const t of GUARD) { const n = Number((await c.query(`select count(*) n from ${q(t)}`)).rows[0].n); if (n) throw new Error(`O banco novo já tem dados em ${t}.`); }
    await c.query("begin");
    await c.query(guardSql);
    await c.query(resetSql(data.meta.order));
    for (const s of statements(data, cols)) await c.query(s.sql);
    await c.query("commit");
    const diff = [];
    for (const [t, n] of Object.entries(data.counts)) { const m = Number((await c.query(`select count(*) n from ${q(t)}`)).rows[0].n); if (m !== n) diff.push(`${t}: ${n} → ${m}`); }
    console.log(diff.length ? `DIFERENÇAS: ${diff.join(", ")}` : "Importado e conferido: todas as contagens batem.");
  } catch (e) {
    await c.query("rollback").catch(() => {});
    console.error("Nada foi gravado. Erro:", e.message);
    process.exitCode = 1;
  } finally {
    await c.end();
  }
} else {
  console.log("Uso: sql <arquivo> <pasta> | apply <arquivo> <url>");
}
