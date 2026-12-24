// Ferramenta de migração para outro Supabase: copia dados e arquivos, sem alterar a origem.
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "pg";
import { db } from "@/server/db/client";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { createJob } from "@/server/modules/jobs/service";
import { createCandidate } from "@/server/modules/candidates/service";
import { clearTarget, copyData, copyFiles, migrationStatus, projectRef, verifyMigration } from "@/server/modules/migration/service";
import { adminActor, makeActor, makeStore, resetDatabase } from "./support/db";

const TARGET = "postgresql://nexo:nexo@localhost:5432/nexo_rh_novo";
// Simulador do Supabase Storage: /src (projeto atual) e /dst (projeto novo).
const buckets: Record<string, Map<string, { body: Buffer; type: string }>> = { src: new Map(), dst: new Map() };
let server: Server;

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const [, project, , , ...rest] = (req.url ?? "").split("/"); // /src/storage/v1/...
    const store = buckets[project];
    if (req.headers.authorization !== `Bearer key-${project}`) { res.statusCode = 401; return res.end(); }
    const p = rest.map(decodeURIComponent);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    if (p[0] === "bucket" && p[1] === "curriculos") { res.end("{}"); return; }
    if (p[0] === "object" && p[1] === "info") { const k = p.slice(4).join("/"); res.statusCode = store.has(k) ? 200 : 404; return res.end("{}"); }
    if (p[0] === "object" && p[1] === "authenticated") { const f = store.get(p.slice(3).join("/")); if (!f) { res.statusCode = 400; return res.end(); } return res.end(f.body); }
    if (p[0] === "object" && req.method === "POST") { const k = p.slice(2).join("/"); if (store.has(k)) { res.statusCode = 409; return res.end(); } store.set(k, { body: Buffer.concat(chunks), type: String(req.headers["content-type"]) }); return res.end("{}"); }
    res.statusCode = 404; res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}/src`;
  process.env.SUPABASE_SECRET_KEY = "key-src";
  process.env.MIGRACAO_SUPABASE_URL = `http://127.0.0.1:${port}/dst`;
  process.env.MIGRACAO_SUPABASE_SECRET_KEY = "key-dst";
  process.env.MIGRACAO_DATABASE_URL = TARGET;
});
afterAll(() => server?.close());

beforeEach(async () => {
  await resetDatabase();
  buckets.src.clear();
  buckets.dst.clear();
  await clearTarget(await adminActor(), "limpar banco novo");
});

async function seed() {
  const admin = await adminActor();
  const store = await makeStore("Loja Centro");
  const job = await createJob(admin, { title: "Vendedor", description: "Vendas na loja física.", openings: "2", storeId: store.id, priority: "MEDIUM" });
  const c = await createCandidate(admin, { fullName: "José Ãngelo", cpf: "529.982.247-25", phone: "(47) 99111-2222", sameWhatsapp: "on", source: "MANUAL", consent: "on" }, { jobId: job.id });
  const p = await db.candidateJob.findFirstOrThrow({ where: { candidateId: c.id } });
  const i1 = await db.interview.create({ data: { candidateJobId: p.id, storeId: store.id, scheduledAt: new Date(), mode: "IN_PERSON", status: "RESCHEDULED" } });
  await db.interview.create({ data: { candidateJobId: p.id, storeId: store.id, scheduledAt: new Date(Date.now() + 86400000), mode: "IN_PERSON", rescheduledFromId: i1.id } });
  for (let n = 0; n < 3; n++) {
    const key = `curriculos/${c.id}/cv ${n}.pdf`;
    buckets.src.set(key, { body: Buffer.from(`%PDF arquivo ${n}`), type: "application/pdf" });
    await db.attachment.create({ data: { candidateId: c.id, storageKey: key, fileName: `cv ${n}.pdf`, mimeType: "application/pdf", sizeBytes: 10, sha256: "x".repeat(64) } });
  }
  return { admin, store };
}

describe("migração para o Supabase novo", () => {
  it("identifica o projeto Supabase e recusa destino igual ao atual", async () => {
    expect(projectRef("postgresql://postgres.abcdefghijklmnopqrst:x@aws-0-sa-east-1.pooler.supabase.com:5432/postgres")).toBe("abcdefghijklmnopqrst");
    expect(projectRef("https://abcdefghijklmnopqrst.supabase.co")).toBe("abcdefghijklmnopqrst");
    const admin = await adminActor();
    const keep = process.env.MIGRACAO_DATABASE_URL;
    process.env.MIGRACAO_DATABASE_URL = process.env.DATABASE_URL;
    await expect(clearTarget(admin, "LIMPAR BANCO NOVO")).rejects.toBeInstanceOf(ValidationError);
    process.env.MIGRACAO_DATABASE_URL = keep;
    const recruiter = await makeActor("RECRUITER", [(await makeStore("X")).id]);
    await expect(migrationStatus(recruiter)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("copia todos os dados e arquivos, confere, e não altera a origem", async () => {
    const { admin } = await seed();
    const before = await db.candidate.count();
    const st = await migrationStatus(admin);
    expect(st.problems).toEqual([]);
    expect(st.targetEmpty).toBe(true);
    expect(st.files).toBe(3);

    const r = await copyData(admin);
    expect(r.total).toBeGreaterThan(10);
    await expect(copyData(admin)).rejects.toBeInstanceOf(ValidationError); // destino já tem dados

    let f = await copyFiles(admin, 2);
    expect(f).toMatchObject({ total: 3, copied: 2, remaining: 1 });
    f = await copyFiles(admin, 2);
    expect(f).toMatchObject({ copied: 1, alreadyThere: 2, remaining: 0, failed: [] });
    expect(buckets.dst.get([...buckets.src.keys()][0])?.type).toBe("application/pdf");

    const v = await verifyMigration(admin);
    // a cópia gerou 1 registro de auditoria na ORIGEM depois do retrato: única diferença esperada
    expect(v.tableDiffs).toEqual([]);
    expect(v.volatileDiffs.map((t) => t.name)).toEqual(["activity_logs"]);
    expect(v.ok).toBe(true);
    expect(v.missingFiles).toEqual([]);

    const t = new Client({ connectionString: TARGET });
    await t.connect();
    const row = (await t.query(`select "fullName" from candidates`)).rows[0];
    expect(row.fullName).toBe("José Ãngelo");
    const ints = (await t.query(`select count(*)::int as n from interviews where "rescheduledFromId" is not null`)).rows[0];
    expect(ints.n).toBe(1);
    const extra = (await t.query(`select count(*)::int as n from candidate_jobs where "trialStatus" is null`)).rows[0];
    expect(extra.n).toBe(1); // coluna que só existe no novo fica vazia
    await t.end();
    expect(await db.candidate.count()).toBe(before);
  });
});
