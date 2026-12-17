// Contrato de experiência (data de contratação, filtro, avisos) e pasta do colaborador (.zip).
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db/client";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { createJob } from "@/server/modules/jobs/service";
import { createCandidate } from "@/server/modules/candidates/service";
import { moveProcess } from "@/server/modules/pipeline/service";
import {
  generateLink, hireFolder, listFolders, listHires, reviewFile, saveAdmissionData, updateHireDate, uploadAdmissionFile, verifyIdentity,
} from "@/server/modules/admission/service";
import { ensureAlerts } from "@/server/modules/alerts/service";
import { zipStream } from "@/server/zip";
import { addDays, dayKey, startOfDaySP } from "@/lib/period";
import { adminActor, makeActor, makeStore, resetDatabase } from "./support/db";

process.env.STORAGE_DRIVER = "local";
process.env.LOCAL_STORAGE_DIR = "/tmp/nexo-test-storage";

const JPG = { name: "frente.jpg", data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]) };
const PDF = { name: "comprovante.pdf", data: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF") };
const today = () => dayKey(startOfDaySP(new Date()));
const daysAgo = (n: number) => dayKey(addDays(startOfDaySP(new Date()), -n));

async function setup() {
  const admin = await adminActor();
  const store = await makeStore("Loja Centro");
  const recruiter = await makeActor("RECRUITER", [store.id]);
  const job = await createJob(admin, { title: "Vendedor", description: "Vendas na loja física.", openings: "2", storeId: store.id, priority: "MEDIUM", recruiterId: recruiter.id });
  const c = await createCandidate(admin, { fullName: "Lucas Pereira", cpf: "529.982.247-25", phone: "(47) 99111-2222", sameWhatsapp: "on", source: "MANUAL", consent: "on" }, { jobId: job.id });
  const p = await db.candidateJob.findFirstOrThrow({ where: { candidateId: c.id } });
  await db.candidateJob.update({ where: { id: p.id }, data: { recruiterId: recruiter.id } });
  return { admin, store, recruiter, job, processId: p.id };
}

beforeEach(async () => {
  await resetDatabase();
});

describe("contrato de experiência", () => {
  it("data de contratação informada no funil, editável no contratado e auditada", async () => {
    const { admin, store, recruiter, processId } = await setup();
    await expect(moveProcess(recruiter, processId, "hired", null, null, "2001-01-01")).rejects.toBeInstanceOf(ValidationError);
    await moveProcess(recruiter, processId, "hired", null, null, daysAgo(10));
    let p = await db.candidateJob.findUniqueOrThrow({ where: { id: processId } });
    expect(dayKey(p.hiredAt!)).toBe(daysAgo(10));

    await expect(updateHireDate(recruiter, processId, "31/12/2026")).rejects.toBeInstanceOf(ValidationError);
    const manager = await makeActor("STORE_MANAGER", [store.id]);
    await expect(updateHireDate(manager, processId, today())).rejects.toBeInstanceOf(ForbiddenError);
    await updateHireDate(admin, processId, daysAgo(25));
    p = await db.candidateJob.findUniqueOrThrow({ where: { id: processId } });
    expect(dayKey(p.hiredAt!)).toBe(daysAgo(25));
    expect(await db.activityLog.count({ where: { action: "hire.date", entityId: processId } })).toBe(1);
  });

  it("filtro 'vencendo em 7 dias' e avisos no sininho, sem repetir", async () => {
    const { admin, recruiter, processId } = await setup();
    await moveProcess(recruiter, processId, "hired", null, null, daysAgo(10)); // 1º período termina em 19 dias
    expect((await listHires(admin, { experiencia: "vencendo" })).total).toBe(0);
    await ensureAlerts(recruiter, new Date(), true);
    expect(await db.notification.count({ where: { userId: recruiter.id, dedupeKey: { startsWith: "exp" } } })).toBe(0);

    await updateHireDate(admin, processId, daysAgo(25)); // termina em 4 dias
    const list = await listHires(admin, { experiencia: "vencendo" });
    expect(list.total).toBe(1);
    expect(list.dueSoon).toBe(1);
    await ensureAlerts(recruiter, new Date(), true);
    await ensureAlerts(recruiter, new Date(), true);
    const n = await db.notification.findMany({ where: { userId: recruiter.id, dedupeKey: { startsWith: "exp1:" } } });
    expect(n).toHaveLength(1);
    expect(n[0].title).toContain("1º período");
    expect(n[0].body).toContain("faltam 4 dias");

    await updateHireDate(admin, processId, daysAgo(85)); // 2º período: termina em 4 dias
    await ensureAlerts(admin, new Date(), true);
    expect(await db.notification.count({ where: { userId: admin.id, dedupeKey: { startsWith: "exp2:" } } })).toBe(1);

    await updateHireDate(admin, processId, daysAgo(40)); // 2º período longe do fim
    expect((await listHires(admin, { experiencia: "vencendo" })).total).toBe(0);
  });
});

describe("pasta do colaborador", () => {
  it("só documentos aprovados entram; lista indica pasta completa ou incompleta", async () => {
    const { admin, store, recruiter, processId } = await setup();
    await moveProcess(recruiter, processId, "hired");
    expect((await hireFolder(admin, processId)).files).toHaveLength(0);
    const { path } = await generateLink(recruiter, processId);
    const token = path.split("/").pop()!;
    const session = await verifyIdentity(token, "52998224725", "10.0.0.1");
    for (const kind of ["ID_DOCUMENT", "PROOF_OF_ADDRESS", "SELFIE", "WORK_CARD", "VOTER_ID"]) {
      await uploadAdmissionFile(token, session, kind, kind === "PROOF_OF_ADDRESS" ? PDF : JPG, "10.0.0.1");
    }
    await saveAdmissionData(token, session, {
      email: "lucas@exemplo.com", race: "Parda", uniformSize: "M", education: "Ensino médio completo", pisNis: "123.45678.90-1",
      maritalStatus: "Solteiro", children: [], needsTransport: "nao", bankAccount: "01234567-8", bankBranch: "1234", pixKey: "lucas@exemplo.com", privacy: "on",
    }, true, { ip: "10.0.0.1", userAgent: "vitest" });
    const files = await db.admissionFile.findMany({ where: { admission: { candidateJobId: processId } } });
    for (const f of files) await reviewFile(recruiter, f.id, f.kind === "SELFIE" ? "REJECTED" : "APPROVED", f.kind === "SELFIE" ? "Foto escura" : null);

    const folder = await hireFolder(admin, processId);
    expect(folder.files).toHaveLength(4);
    expect(folder.complete).toBe(false);
    expect(folder.missing).toEqual(["Foto estilo selfie"]);
    let list = await listFolders(admin);
    expect(list.counts).toEqual({ all: 1, complete: 0, incomplete: 1 });
    expect(list.rows[0]).toMatchObject({ done: 4, requiredCount: 5, approvedCount: 4 });

    const selfie = files.find((f) => f.kind === "SELFIE")!;
    await db.admissionFile.update({ where: { id: selfie.id }, data: { status: "APPROVED" } });
    list = await listFolders(admin, { situacao: "completas" });
    expect(list.total).toBe(1);

    const outsider = await makeActor("HR_MANAGER", [(await makeStore("Outra")).id]);
    await expect(hireFolder(outsider, processId)).rejects.toBeInstanceOf(NotFoundError);
    expect((await listFolders(outsider)).total).toBe(0);
    void store;
  });

  it("gera um .zip válido, com nomes em UTF-8", async () => {
    const a = Buffer.from("conteúdo A");
    const b = Buffer.alloc(70000, 7);
    const res = new Response(zipStream([
      { name: "João da Silva/01 - Documento com foto.jpg", date: new Date(), data: async () => a },
      { name: "João da Silva/02 - Comprovante (1).pdf", date: new Date(), data: async () => b },
    ]));
    const buf = Buffer.from(await res.arrayBuffer());
    const dir = mkdtempSync(join(tmpdir(), "zip-"));
    writeFileSync(join(dir, "t.zip"), buf);
    const out = execFileSync("python3", ["-I", "-c", "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print('|'.join(f'{i.filename}:{i.file_size}' for i in z.infolist()))", join(dir, "t.zip")]).toString().trim();
    expect(out).toBe(`João da Silva/01 - Documento com foto.jpg:${a.length}|João da Silva/02 - Comprovante (1).pdf:${b.length}`);
  });
});
