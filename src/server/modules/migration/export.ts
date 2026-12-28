import "server-only";
import { createGzip } from "node:zlib";
import { Readable } from "node:stream";
import { Pool } from "pg";
import { ForbiddenError } from "@/server/errors";
import type { Actor } from "@/server/authz/authorize";
import { audit } from "@/server/audit/log";
import { db } from "@/server/db/client";
import { storage } from "@/server/storage";
import { zipStream, type ZipEntry } from "@/server/zip";
import { columnsOf, fileKeysOf, migrationsOf, planOf, quoteIdent, tablesOf } from "./service";

// Cópia do banco para download (uso único, na mudança de Supabase). Só LEITURA do banco atual.
// Formato dos dados: NDJSON compactado (gzip). 1ª linha: {"format":"nexo-rh-export","version":1,...};
// depois uma linha por registro: {"t":"tabela","r":{...colunas...}}; última linha: {"end":true,"counts":{...}}.

const BATCH = 500;
export const EXPORT_FORMAT = "nexo-rh-export";

let pool: Pool | null = null;
function source() {
  if (!pool) {
    const url = process.env.DATABASE_URL!;
    // Igual ao sistema: só a URL decide o SSL (o adaptador da Prisma também usa só a URL).
    pool = new Pool({ connectionString: url, max: 2 });
  }
  return pool;
}

export function assertExportAdmin(actor: Actor) {
  if (actor.roleKey !== "ADMIN") throw new ForbiddenError("Só administradores baixam a cópia do banco.");
}

/** Todos os registros de todas as tabelas, lidos num retrato fixo do banco. */
export async function exportDataStream(actor: Actor, ip?: string | null): Promise<ReadableStream<Uint8Array>> {
  assertExportAdmin(actor);
  const c = await source().connect();
  const counts: Record<string, number> = {};
  async function* lines() {
    try {
      await c.query("begin isolation level repeatable read read only");
      const all = await tablesOf(c);
      const priv = await c.query<{ t: string; ok: boolean }>("select t, has_table_privilege(format('public.%I', t), 'select') as ok from unnest($1::text[]) t", [all]);
      const skipped = priv.rows.filter((x) => !x.ok).map((x) => x.t);
      const list = all.filter((t) => !skipped.includes(t));
      const cols = await columnsOf(c);
      const mig = (await migrationsOf(c)) ?? [];
      const { order, selfCols } = await planOf(c, list);
      yield JSON.stringify({
        format: EXPORT_FORMAT, version: 1, exportedAt: new Date().toISOString(), migrations: mig,
        // ordem de inserção que respeita as chaves estrangeiras; selfRefs: colunas que apontam para a própria tabela
        order, selfRefs: Object.fromEntries(selfCols), skipped, tables: list.map((t) => ({ name: t, columns: [...cols.get(t)!] })),
      }) + "\n";
      for (const t of order) {
        let n = 0;
        for (let offset = 0; ; offset += BATCH) {
          const r = await c.query<{ j: unknown }>(`select row_to_json(x) as j from (select * from ${quoteIdent(t)} order by ctid limit ${BATCH} offset ${offset}) x`);
          if (!r.rows.length) break;
          yield r.rows.map((x) => JSON.stringify({ t, r: x.j })).join("\n") + "\n";
          n += r.rows.length;
          if (r.rows.length < BATCH) break;
        }
        counts[t] = n;
      }
      yield JSON.stringify({ end: true, counts }) + "\n";
      await c.query("commit");
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      await audit(db, { actorId: actor.id, action: "migration.export_data", entityType: "System", entityId: "migration", ipAddress: ip, summary: `Baixou a cópia dos dados do banco (${total} registros)` });
    } catch (e) {
      console.error("[migracao-dados] falha no meio da cópia", e);
      throw e;
    } finally {
      await c.query("rollback").catch(() => {});
      c.release();
    }
  }
  const gz = Readable.from(lines()).pipe(createGzip());
  return Readable.toWeb(gz) as ReadableStream<Uint8Array>;
}

export const FILES_PER_PART = Number(process.env.MIGRACAO_ARQUIVOS_POR_PARTE) || 100;
const PREFETCH = 6;

async function allFileKeys() {
  const c = await source().connect();
  try {
    return await fileKeysOf(c);
  } finally {
    c.release();
  }
}

/** Quantos arquivos e em quantas partes o download foi dividido (cada parte termina bem antes do limite de tempo). */
export async function exportFilesInfo(actor: Actor) {
  assertExportAdmin(actor);
  const total = (await allFileKeys()).length;
  return { total, parts: Math.max(1, Math.ceil(total / FILES_PER_PART)), perPart: FILES_PER_PART };
}

/** Uma parte dos arquivos do armazenamento num .zip, com os mesmos caminhos do bucket. */
export async function exportFilesStream(actor: Actor, part: number, ip?: string | null): Promise<{ stream: ReadableStream<Uint8Array>; parts: number }> {
  assertExportAdmin(actor);
  const driver = storage();
  if (!driver) throw new ForbiddenError("Armazenamento não configurado.");
  const keys = await allFileKeys();
  const parts = Math.max(1, Math.ceil(keys.length / FILES_PER_PART));
  if (!Number.isInteger(part) || part < 1 || part > parts) throw new ForbiddenError(`Parte inválida: escolha de 1 a ${parts}.`);
  const slice = keys.slice((part - 1) * FILES_PER_PART, part * FILES_PER_PART);
  const missing: string[] = [];
  let ok = 0;
  // Lê alguns arquivos à frente, em paralelo, enquanto o .zip vai sendo enviado.
  const started = new Map<number, Promise<Buffer | null>>();
  const fetchAt = (i: number) => {
    if (i >= slice.length || started.has(i)) return;
    started.set(i, driver.read(slice[i].key).then((b) => { ok++; return b; }, () => { missing.push(slice[i].key); return null; }));
  };
  const entries: ZipEntry[] = slice.map((f, i) => ({
    name: f.key,
    date: new Date(),
    data: async () => {
      for (let k = i; k < i + PREFETCH; k++) fetchAt(k);
      const b = await started.get(i)!;
      started.delete(i);
      return b;
    },
  }));
  entries.push({
    name: `_relatorio-parte-${part}-de-${parts}.txt`,
    date: new Date(),
    data: async () => {
      await audit(db, { actorId: actor.id, action: "migration.export_files", entityType: "System", entityId: "migration", ipAddress: ip, summary: `Baixou a parte ${part} de ${parts} dos arquivos (${ok} de ${slice.length})` });
      return Buffer.from(
        [`Cópia dos arquivos do NEXO RH — parte ${part} de ${parts} — ${new Date().toISOString()}`,
          `Arquivos nesta parte: ${ok} de ${slice.length} (total geral: ${keys.length}).`,
          "Envie as pastas para o bucket \"curriculos\" do Supabase novo mantendo os mesmos caminhos.",
          ...(missing.length ? ["", "Não encontrados no armazenamento atual:", ...missing] : [])].join("\r\n"),
        "utf8",
      );
    },
  });
  return { stream: zipStream(entries), parts };
}
