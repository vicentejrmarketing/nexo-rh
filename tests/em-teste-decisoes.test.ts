// Etapa "Em teste" (dados do teste) e decisão de cada período do contrato de experiência.
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db/client";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { createJob } from "@/server/modules/jobs/service";
import { createCandidate } from "@/server/modules/candidates/service";
import { moveProcess, updateTrial } from "@/server/modules/pipeline/service";
import { decideExperience, listHires, undoExperienceDecision, updateHireDate } from "@/server/modules/admission/service";
import { ensureAlerts } from "@/server/modules/alerts/service";
import { addDays, dayKey, startOfDaySP } from "@/lib/period";
import { adminActor, makeActor, makeStore, resetDatabase } from "./support/db";

const daysAgo = (n: number) => dayKey(addDays(startOfDaySP(new Date()), -n));

async function setup() {
  const admin = await adminActor();
  const store = await makeStore("Loja Centro");
  const recruiter = await makeActor("RECRUITER", [store.id]);
  const job = await createJob(admin, { title: "Vendedor", description: "Vendas na loja física.", openings: "2", storeId: store.id, priority: "MEDIUM", recruiterId: recruiter.id });
  const c = await createCandidate(admin, { fullName: "Lucas Pereira", cpf: "529.982.247-25", phone: "(47) 99111-2222", sameWhatsapp: "on", source: "MANUAL", consent: "on" }, { jobId: job.id });
  const p = await db.candidateJob.findFirstOrThrow({ where: { candidateId: c.id } });
  await db.candidateJob.update({ where: { id: p.id }, data: { recruiterId: recruiter.id } });
  return { admin, store, recruiter, processId: p.id };
}

beforeEach(async () => {
  await resetDatabase();
});

describe("etapa Em teste", () => {
  it("entrar em teste grava o início; dados do teste editáveis e auditados", async () => {
    const { store, recruiter, processId } = await setup();
    await moveProcess(recruiter, processId, "trial", null, null, null, daysAgo(2));
    let p = await db.candidateJob.findUniqueOrThrow({ where: { id: processId } });
    expect(dayKey(p.trialStartedAt!)).toBe(daysAgo(2));
    expect(p.trialStatus).toBe("IN_TRIAL");

    await expect(updateTrial(recruiter, processId, { startedAt: daysAgo(2), status: "XX" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateTrial(recruiter, processId, { startedAt: daysAgo(2), status: "APPROVED", hireDate: daysAgo(5) })).rejects.toBeInstanceOf(ValidationError);
    const manager = await makeActor("STORE_MANAGER", [store.id]);
    await expect(updateTrial(manager, processId, { startedAt: daysAgo(2), status: "APPROVED" })).rejects.toBeInstanceOf(ForbiddenError);

    const hire = dayKey(addDays(startOfDaySP(new Date()), 3));
    await updateTrial(recruiter, processId, { startedAt: daysAgo(2), status: "IN_ADMISSION", hireDate: hire, note: "Bom atendimento" });
    p = await db.candidateJob.findUniqueOrThrow({ where: { id: processId } });
    expect(p).toMatchObject({ trialStatus: "IN_ADMISSION", trialNote: "Bom atendimento" });
    expect(dayKey(p.trialHireDate!)).toBe(hire);
    expect(await db.activityLog.count({ where: { action: "application.trial", entityId: processId } })).toBe(1);

    // sair e voltar para "Em teste" mantém a situação já preenchida
    await moveProcess(recruiter, processId, "approved");
    await moveProcess(recruiter, processId, "trial");
    p = await db.candidateJob.findUniqueOrThrow({ where: { id: processId } });
    expect(p.trialStatus).toBe("IN_ADMISSION");
  });
});

describe("decisão do contrato de experiência", () => {
  it("prorrogar, efetivar e desligar com regras, avisos e desfazer", async () => {
    const { admin, store, recruiter, processId } = await setup();
    await moveProcess(recruiter, processId, "hired", null, null, daysAgo(25)); // 1º período termina em 4 dias
    const manager = await makeActor("STORE_MANAGER", [store.id]);
    await expect(decideExperience(manager, processId, 1, "EXTENDED", null)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(decideExperience(recruiter, processId, 2, "EFFECTIVE", null)).rejects.toBeInstanceOf(ValidationError); // 1º sem prorrogação
    await expect(decideExperience(recruiter, processId, 1, "TERMINATED", "")).rejects.toBeInstanceOf(ValidationError); // motivo obrigatório

    expect((await listHires(admin, { experiencia: "vencendo" })).total).toBe(1);
    await decideExperience(recruiter, processId, 1, "EXTENDED", null);
    await expect(decideExperience(recruiter, processId, 1, "EFFECTIVE", null)).rejects.toBeInstanceOf(ValidationError); // já decidido
    expect((await listHires(admin, { experiencia: "vencendo" })).total).toBe(0);
    await ensureAlerts(recruiter, new Date(), true);
    expect(await db.notification.count({ where: { userId: recruiter.id, dedupeKey: { startsWith: "exp" } } })).toBe(0);

    await updateHireDate(admin, processId, daysAgo(85)); // fim dos 90 dias em 4 dias
    expect((await listHires(admin, { experiencia: "vencendo" })).total).toBe(1);
    await expect(decideExperience(recruiter, processId, 2, "EXTENDED", null)).rejects.toBeInstanceOf(ValidationError);
    await decideExperience(recruiter, processId, 2, "EFFECTIVE", "Ótimo desempenho");
    expect((await listHires(admin, { experiencia: "vencendo" })).total).toBe(0);
    let p = await db.candidateJob.findUniqueOrThrow({ where: { id: processId } });
    expect(p).toMatchObject({ exp1Decision: "EXTENDED", exp2Decision: "EFFECTIVE", exp2Note: "Ótimo desempenho", status: "HIRED" });

    await undoExperienceDecision(recruiter, processId);
    p = await db.candidateJob.findUniqueOrThrow({ where: { id: processId } });
    expect(p).toMatchObject({ exp1Decision: "EXTENDED", exp2Decision: null });
    expect(await db.activityLog.count({ where: { action: { startsWith: "experience." }, entityId: processId } })).toBe(3);

    await undoExperienceDecision(recruiter, processId);
    await decideExperience(admin, processId, 1, "TERMINATED", "Faltas");
    await updateHireDate(admin, processId, daysAgo(25));
    expect((await listHires(admin, { experiencia: "vencendo" })).total).toBe(0); // desligado não entra
  });
});
