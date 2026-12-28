import "server-only";
import { Pool, type PoolClient } from "pg";
import { ForbiddenError, ValidationError } from "@/server/errors";
import type { Actor } from "@/server/authz/authorize";
import { audit } from "@/server/audit/log";
import { db } from "@/server/db/client";

// Ferramenta de uso único: copia o banco e os arquivos do Supabase atual para um Supabase novo.
// - Origem: o banco e o armazenamento que o sistema já usa (DATABASE_URL, SUPABASE_URL/SECRET_KEY). Só LEITURA.
// - Destino: MIGRACAO_DATABASE_URL, MIGRACAO_SUPABASE_URL e MIGRACAO_SUPABASE_SECRET_KEY, definidos só na Vercel.
// O destino precisa ter a estrutura criada (todas as migrações) e estar vazio.
// Remover depois da troca de banco.

const BUCKET = process.env.STORAGE_BUCKET ?? "curriculos";
const SKIP_TABLES = new Set(["_prisma_migrations"]);
const BATCH = 500;
const VOLATILE = new Set(["activity_logs", "sessions", "login_attempts", "rate_limit_hits", "notifications"]);

export function migrationConfigured() {
  return Boolean(process.env.MIGRACAO_DATABASE_URL && process.env.MIGRACAO_SUPABASE_URL && process.env.MIGRACAO_SUPABASE_SECRET_KEY);
}

function assertAdmin(actor: Actor) {
  if (actor.roleKey !== "ADMIN") throw new ForbiddenError("Só administradores usam a migração.");
  if (!migrationConfigured()) throw new ValidationError({ config: ["As chaves do Supabase novo não estão configuradas na Vercel."] });
  assertDifferentProjects();
}

/** Identificador do projeto Supabase numa URL de banco (db.REF.supabase.co ou usuário papel.REF no pooler) ou da API (REF.supabase.co). */
export function projectRef(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.match(/^(?:db\.)?([a-z0-9]{20})\.supabase\.(?:co|in)$/);
    if (host) return host[1];
    const user = decodeURIComponent(u.username).match(/\.([a-z0-9]{20})$/);
    return user ? user[1] : null;
  } catch {
    return null;
  }
}

/** Garante que o destino é outro projeto: nada desta ferramenta pode gravar no banco atual. */
function assertDifferentProjects() {
  const pairs: [string | undefined, string | undefined][] = [
    [process.env.DATABASE_URL, process.env.MIGRACAO_DATABASE_URL],
    [process.env.SUPABASE_URL, process.env.MIGRACAO_SUPABASE_URL],
  ];
  const refs = new Set<string>();
  for (const [a, b] of pairs) {
    if (!a || !b) continue;
    if (a.trim() === b.trim()) throw new ValidationError({ config: ["O destino é o mesmo Supabase atual."] });
    const ra = projectRef(a);
    const rb = projectRef(b);
    if (ra && rb && ra === rb) throw new ValidationError({ config: ["O destino é o mesmo projeto Supabase atual."] });
    if (ra) refs.add(`s:${ra}`);
    if (rb) refs.add(`t:${rb}`);
  }
  const src = [...refs].filter((r) => r.startsWith("s:")).map((r) => r.slice(2));
  const dst = [...refs].filter((r) => r.startsWith("t:")).map((r) => r.slice(2));
  if (src.some((r) => dst.includes(r))) throw new ValidationError({ config: ["O destino é o mesmo projeto Supabase atual."] });
}

/** Mesmo jeito de conectar que o sistema: se a URL já diz como usar SSL (sslmode), ela manda. */
export function sslFor(url: string) {
  if (/localhost|127\.0\.0\.1/.test(url) || /[?&]sslmode=/.test(url)) return undefined;
  return { rejectUnauthorized: false };
}

let pools: { source: Pool; target: Pool } | null = null;
function conn() {
  if (!pools) {
    const ssl = sslFor;
    const s = process.env.DATABASE_URL!;
    const t = process.env.MIGRACAO_DATABASE_URL!;
    if (s === t) throw new ValidationError({ config: ["O banco de destino é o mesmo banco atual."] });
    pools = {
      source: new Pool({ connectionString: s, max: 2 }), // igual ao sistema: só a URL decide o SSL
      target: new Pool({ connectionString: t, ssl: ssl(t), max: 2 }),
    };
  }
  return pools;
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
export const quoteIdent = q;

export async function tablesOf(c: PoolClient) {
  return tables(c);
}
export async function columnsOf(c: PoolClient) {
  return columns(c);
}
export async function planOf(c: PoolClient, list: string[]) {
  return plan(c, list);
}
export async function fileKeysOf(c: PoolClient) {
  return fileKeys(c);
}

async function tables(c: PoolClient) {
  const r = await c.query<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public' order by 1");
  return r.rows.map((x) => x.t).filter((t) => !SKIP_TABLES.has(t));
}

async function columns(c: PoolClient) {
  const r = await c.query<{ t: string; c: string }>("select table_name as t, column_name as c from information_schema.columns where table_schema = 'public'");
  const m = new Map<string, Set<string>>();
  for (const x of r.rows) (m.get(x.t) ?? m.set(x.t, new Set()).get(x.t)!).add(x.c);
  return m;
}

async function counts(c: PoolClient, list: string[]) {
  const out: Record<string, number> = {};
  for (const t of list) out[t] = Number((await c.query<{ n: string }>(`select count(*) as n from ${q(t)}`)).rows[0].n);
  return out;
}

/** Migrações aplicadas. O usuário do sistema pode não ter permissão de ler essa tabela de controle: aí devolve null. */
async function migrations(c: PoolClient): Promise<string[] | null> {
  const ok = await c.query<{ ok: boolean }>("select to_regclass('public._prisma_migrations') is not null and has_table_privilege('public._prisma_migrations', 'select') as ok");
  if (!ok.rows[0]?.ok) return null;
  const r = await c.query<{ m: string }>("select migration_name as m from _prisma_migrations where finished_at is not null and rolled_back_at is null order by 1");
  return r.rows.map((x) => x.m);
}
export const migrationsOf = migrations;

/** Ordem de inserção que respeita as chaves estrangeiras; referências da tabela para ela mesma são tratadas à parte. */
async function plan(c: PoolClient, list: string[]) {
  const r = await c.query<{ child: string; parent: string; cols: string[] }>(`
    select cl.relname as child, pl.relname as parent,
           array(select a.attname from unnest(con.conkey) k join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k)::text[] as cols
    from pg_constraint con
    join pg_class cl on cl.oid = con.conrelid join pg_namespace n on n.oid = cl.relnamespace
    join pg_class pl on pl.oid = con.confrelid
    where con.contype = 'f' and n.nspname = 'public'`);
  const deps = new Map(list.map((t) => [t, new Set<string>()]));
  const selfCols = new Map<string, string[]>();
  for (const f of r.rows) {
    if (!deps.has(f.child)) continue;
    if (f.child === f.parent) selfCols.set(f.child, [...(selfCols.get(f.child) ?? []), ...f.cols]);
    else if (deps.has(f.parent)) deps.get(f.child)!.add(f.parent);
  }
  const order: string[] = [];
  const done = new Set<string>();
  const visit = (t: string, path: Set<string>) => {
    if (done.has(t)) return;
    if (path.has(t)) throw new Error(`Ciclo de chaves estrangeiras em ${t}`);
    path.add(t);
    for (const p of deps.get(t) ?? []) visit(p, path);
    path.delete(t);
    done.add(t);
    order.push(t);
  };
  for (const t of list) visit(t, new Set());
  return { order, selfCols };
}

// ───────── Armazenamento ─────────

type Store = { url: string; key: string };
const sourceStore = (): Store | null =>
  process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY ? { url: process.env.SUPABASE_URL.replace(/\/$/, ""), key: process.env.SUPABASE_SECRET_KEY } : null;
const targetStore = (): Store => ({ url: process.env.MIGRACAO_SUPABASE_URL!.replace(/\/$/, ""), key: process.env.MIGRACAO_SUPABASE_SECRET_KEY! });
const headers = (s: Store) => ({ Authorization: `Bearer ${s.key}`, apikey: s.key });
const path = (k: string) => k.split("/").map(encodeURIComponent).join("/");

async function objectExists(s: Store, key: string) {
  const res = await fetch(`${s.url}/storage/v1/object/info/authenticated/${BUCKET}/${path(key)}`, { headers: headers(s) });
  if (res.ok) return true;
  if (res.status === 400 || res.status === 404) return false;
  throw new Error(`Armazenamento novo respondeu ${res.status} ao conferir ${key}`);
}

const MIME: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif", heic: "image/heic", heif: "image/heif", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff", svg: "image/svg+xml" };

/** Todos os arquivos que o banco referencia (currículos, anexos, documentos de admissão, imagens do site). */
async function fileKeys(c: PoolClient) {
  const cols = await columns(c);
  const out = new Map<string, string>();
  const add = (key: string | null, mime?: string | null) => {
    if (key && !out.has(key)) out.set(key, mime || MIME[key.split(".").pop()?.toLowerCase() ?? ""] || "application/octet-stream");
  };
  for (const [t, set] of cols) {
    for (const col of set) {
      if (!/storagekey$|^site(banner|logo)key$/i.test(col)) continue;
      const mime = set.has("mimeType") ? `, ${q("mimeType")} as m` : ", null as m";
      const r = await c.query<{ k: string | null; m: string | null }>(`select ${q(col)} as k${mime} from ${q(t)} where ${q(col)} is not null`);
      for (const x of r.rows) add(x.k, x.m);
    }
  }
  return [...out].map(([key, mime]) => ({ key, mime })).sort((a, b) => a.key.localeCompare(b.key));
}

// ───────── Etapas ─────────

export type MigrationStatus = {
  sourceMigrations: string[] | null;
  targetMigrations: string[] | null;
  missingMigrations: string[];
  tables: { name: string; source: number; target: number | null }[];
  targetEmpty: boolean;
  targetBucket: boolean;
  files: number;
  problems: string[];
};

export async function migrationStatus(actor: Actor): Promise<MigrationStatus> {
  assertAdmin(actor);
  const { source, target } = conn();
  const s = await source.connect().catch((e) => { throw new ValidationError({ config: [`Não consegui conectar ao banco atual: ${e.message}`] }); });
  const t = await target.connect().catch((e) => { s.release(); throw new ValidationError({ config: [`Não consegui conectar ao banco novo (confira MIGRACAO_DATABASE_URL): ${e.message}`] }); });
  try {
    const [sTables, tTables, sMig, tMig] = await Promise.all([tables(s), tables(t), migrations(s), migrations(t)]);
    const sCount = await counts(s, sTables);
    const tCount = await counts(t, tTables);
    const missing = sMig && tMig ? sMig.filter((m) => !tMig.includes(m)) : [];
    const problems: string[] = [];
    if (!tMig) problems.push("Não consegui ler o histórico de migrações do banco novo: use o usuário postgres em MIGRACAO_DATABASE_URL.");
    if (missing.length) problems.push(`O banco novo ainda não tem ${missing.length} migração(ões) da estrutura: crie a estrutura completa antes.`);
    const absent = sTables.filter((x) => !tTables.includes(x));
    if (absent.length) problems.push(`Tabelas que faltam no banco novo: ${absent.join(", ")}.`);
    const targetEmpty = Object.values(tCount).every((n) => n === 0);
    const bucketOk = await fetch(`${targetStore().url}/storage/v1/bucket/${BUCKET}`, { headers: headers(targetStore()) }).then((r) => r.ok, () => false);
    if (!bucketOk) problems.push(`O espaço de arquivos "${BUCKET}" não foi encontrado no Supabase novo (confira MIGRACAO_SUPABASE_URL e MIGRACAO_SUPABASE_SECRET_KEY e se o bucket existe).`);
    if (!sourceStore()) problems.push("O armazenamento atual não está configurado.");
    const files = (await fileKeys(s)).length;
    return {
      sourceMigrations: sMig, targetMigrations: tMig, missingMigrations: missing,
      tables: sTables.map((name) => ({ name, source: sCount[name], target: tCount[name] ?? null })),
      targetEmpty, targetBucket: bucketOk, files, problems,
    };
  } finally {
    s.release();
    t.release();
  }
}

/** Copia todas as linhas, em uma única transação no destino (tudo ou nada). A origem é lida em um retrato fixo. */
export async function copyData(actor: Actor, ip?: string | null) {
  const st = await migrationStatus(actor);
  if (st.problems.length) throw new ValidationError({ data: st.problems });
  if (!st.targetEmpty) throw new ValidationError({ data: ["O banco novo já tem dados. Use \"Limpar o banco novo\" antes de copiar de novo."] });
  const { source, target } = conn();
  const s = await source.connect();
  const t = await target.connect();
  const started = Date.now();
  const copied: Record<string, number> = {};
  try {
    await s.query("begin isolation level repeatable read read only");
    await t.query("begin");
    const [sCols, tCols] = await Promise.all([columns(s), columns(t)]);
    const { order, selfCols } = await plan(t, (await tables(s)).filter((x) => tCols.has(x)));
    for (const table of order) {
      const cols = [...sCols.get(table)!].filter((c) => tCols.get(table)!.has(c));
      const self = (selfCols.get(table) ?? []).filter((c) => cols.includes(c));
      const list = cols.map(q).join(", ");
      const select = cols.map((c) => (self.includes(c) ? "null" : q(c))).join(", ");
      let n = 0;
      for (let offset = 0; ; offset += BATCH) {
        const r = await s.query<{ j: unknown }>(`select row_to_json(x) as j from (select ${list} from ${q(table)} order by ctid limit ${BATCH} offset ${offset}) x`);
        if (!r.rows.length) break;
        const json = JSON.stringify(r.rows.map((x) => x.j));
        await t.query(`insert into ${q(table)} (${list}) select ${select} from json_populate_recordset(null::${q(table)}, $1::json)`, [json]);
        if (self.length) {
          const set = self.map((c) => `${q(c)} = s.${q(c)}`).join(", ");
          await t.query(`update ${q(table)} d set ${set} from json_populate_recordset(null::${q(table)}, $1::json) s where d."id" = s."id"`, [json]);
        }
        n += r.rows.length;
        if (r.rows.length < BATCH) break;
      }
      copied[table] = n;
    }
    await t.query("commit");
    await s.query("commit");
  } catch (e) {
    await t.query("rollback").catch(() => {});
    await s.query("rollback").catch(() => {});
    throw new ValidationError({ data: [`A cópia foi desfeita por completo. Erro: ${e instanceof Error ? e.message : String(e)}`] });
  } finally {
    s.release();
    t.release();
  }
  const total = Object.values(copied).reduce((a, b) => a + b, 0);
  await audit(db, { actorId: actor.id, action: "migration.data", entityType: "System", entityId: "migration", ipAddress: ip, summary: `Copiou ${total} registros para o Supabase novo`, after: copied });
  return { copied, total, seconds: Math.round((Date.now() - started) / 1000) };
}

/** Copia os arquivos em lotes; os que já estão no destino são pulados, então pode ser repetido até terminar. */
export async function copyFiles(actor: Actor, limit = 20) {
  assertAdmin(actor);
  const src = sourceStore();
  if (!src) throw new ValidationError({ files: ["O armazenamento atual não está configurado."] });
  const dst = targetStore();
  const s = await conn().source.connect();
  let keys: { key: string; mime: string }[];
  try {
    keys = await fileKeys(s);
  } finally {
    s.release();
  }
  let copied = 0;
  let present = 0;
  const failed: string[] = [];
  const started = Date.now();
  for (const f of keys) {
    if (copied >= limit || Date.now() - started > 45_000) break;
    if (await objectExists(dst, f.key)) { present++; continue; }
    try {
      const res = await fetch(`${src.url}/storage/v1/object/authenticated/${BUCKET}/${path(f.key)}`, { headers: headers(src) });
      if (res.status === 400 || res.status === 404) { failed.push(`${f.key} (não existe no Supabase atual)`); continue; }
      if (!res.ok) throw new Error(`leitura ${res.status}`);
      const data = new Uint8Array(await res.arrayBuffer());
      const put = await fetch(`${dst.url}/storage/v1/object/${BUCKET}/${path(f.key)}`, { method: "POST", headers: { ...headers(dst), "Content-Type": f.mime, "x-upsert": "false" }, body: data });
      if (!put.ok) throw new Error(`envio ${put.status}`);
      copied++;
    } catch (e) {
      failed.push(`${f.key} (${e instanceof Error ? e.message : "erro"})`);
    }
  }
  // Conta o que ainda falta (inclui os que não foram olhados neste lote).
  const remaining = keys.length - present - copied - failed.length;
  return { total: keys.length, copied, alreadyThere: present, failed, remaining: Math.max(0, remaining) };
}

/** Confere: mesma quantidade de registros em todas as tabelas e todos os arquivos no destino. */
export async function verifyMigration(actor: Actor) {
  const st = await migrationStatus(actor);
  const diff = st.tables.filter((x) => x.target !== x.source);
  const s = await conn().source.connect();
  let missing: string[] = [];
  try {
    const keys = await fileKeys(s);
    for (const f of keys) if (!(await objectExists(targetStore(), f.key))) missing.push(f.key);
  } finally {
    s.release();
  }
  missing = missing.slice(0, 50);
  // Tabelas que mudam sozinhas com o uso (histórico, sessões, limites de acesso) podem diferir um pouco: só informativo.
  const strict = diff.filter((x) => !VOLATILE.has(x.name));
  return { ok: strict.length === 0 && missing.length === 0, tableDiffs: strict, volatileDiffs: diff.filter((x) => VOLATILE.has(x.name)), missingFiles: missing, files: st.files };
}

/** Apaga os DADOS do banco NOVO (nunca do atual) para recomeçar a cópia. A estrutura e o histórico de migrações ficam. */
export async function clearTarget(actor: Actor, confirmation: string, ip?: string | null) {
  assertAdmin(actor);
  if (confirmation.trim().toUpperCase() !== "LIMPAR BANCO NOVO") throw new ValidationError({ confirmation: ['Digite LIMPAR BANCO NOVO para confirmar.'] });
  const t = await conn().target.connect();
  try {
    const list = await tables(t);
    if (list.length) await t.query(`truncate ${list.map(q).join(", ")} cascade`);
  } finally {
    t.release();
  }
  await audit(db, { actorId: actor.id, action: "migration.clear_target", entityType: "System", entityId: "migration", ipAddress: ip, summary: "Limpou os dados do Supabase novo para recomeçar a migração" });
}
