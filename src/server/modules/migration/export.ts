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
import { columnsOf, fileKeysOf, planOf, quoteIdent, tablesOf } from "./service";

// Cópia do banco para download (uso único, na mudança de Supabase). Só LEITURA do banco atual.
// Formato dos dados: NDJSON compactado (gzip). 1ª linha: {"format":"nexo-rh-export","version":1,...};
// depois uma linha por registro: {"t":"tabela","r":{...colunas...}}; última linha: {"end":true,"counts":{...}}.

const BATCH = 500;
export const EXPORT_FORMAT = "nexo-rh-export";

let pool: Pool | null = null;
function source() {
  if (!pool) {
    const url = process.env.DATABASE_URL!;
    pool = new Pool({ connectionString: url, ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false }, max: 2 });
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
      const list = await tablesOf(c);
      const cols = await columnsOf(c);
      const mig = (await c.query<{ m: string }>("select migration_name as m from _prisma_migrations where finished_at is not null and rolled_back_at is null order by 1")).rows.map((x) => x.m);
      const { order, selfCols } = await planOf(c, list);
      yield JSON.stringify({
        format: EXPORT_FORMAT, version: 1, exportedAt: new Date().toISOString(), migrations: mig,
        // ordem de inserção que respeita as chaves estrangeiras; selfRefs: colunas que apontam para a própria tabela
        order, selfRefs: Object.fromEntries(selfCols), tables: list.map((t) => ({ name: t, columns: [...cols.get(t)!] })),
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
    } finally {
      await c.query("rollback").catch(() => {});
      c.release();
    }
  }
  const gz = Readable.from(lines()).pipe(createGzip());
  return Readable.toWeb(gz) as ReadableStream<Uint8Array>;
}

/** Todos os arquivos do armazenamento referenciados no banco, num .zip com o mesmo caminho do bucket. */
export async function exportFilesStream(actor: Actor, ip?: string | null): Promise<{ stream: ReadableStream<Uint8Array>; total: number }> {
  assertExportAdmin(actor);
  const driver = storage();
  if (!driver) throw new ForbiddenError("Armazenamento não configurado.");
  const c = await source().connect();
  let keys: { key: string; mime: string }[];
  try {
    keys = await fileKeysOf(c);
  } finally {
    c.release();
  }
  const missing: string[] = [];
  let ok = 0;
  const entries: ZipEntry[] = keys.map((f) => ({
    name: f.key,
    date: new Date(),
    data: async () => {
      try {
        const b = await driver.read(f.key);
        ok++;
        return b;
      } catch {
        missing.push(f.key);
        return null;
      }
    },
  }));
  entries.push({
    name: "_relatorio-da-copia.txt",
    date: new Date(),
    data: async () => {
      await audit(db, { actorId: actor.id, action: "migration.export_files", entityType: "System", entityId: "migration", ipAddress: ip, summary: `Baixou a cópia dos arquivos (${ok} de ${keys.length})` });
      return Buffer.from(
        [`Cópia dos arquivos do NEXO RH — ${new Date().toISOString()}`, `Arquivos copiados: ${ok} de ${keys.length}.`,
          "Envie as pastas para o bucket \"curriculos\" do Supabase novo mantendo os mesmos caminhos.",
          ...(missing.length ? ["", "Não encontrados no armazenamento atual:", ...missing] : [])].join("\r\n"),
        "utf8",
      );
    },
  });
  return { stream: zipStream(entries), total: keys.length };
}
