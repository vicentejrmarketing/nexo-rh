// Contrato de experiência: 1º período de 30 dias e prorrogação até completar 90 dias,
// contando o dia da contratação (ex.: contratado em 01/03 → 1º período até 30/03, 2º até 29/05).
import { addDays, startOfDaySP } from "@/lib/period";

export const FIRST_PERIOD_DAYS = 30;
export const TOTAL_DAYS = 90;
export const ALERT_DAYS_BEFORE = 7;

export type ExperiencePhase = "not_started" | "first" | "second" | "finished" | "effective" | "terminated";
export type Decision = "EXTENDED" | "EFFECTIVE" | "TERMINATED";
export type Decisions = { exp1Decision?: Decision | null; exp2Decision?: Decision | null };

export type Experience = {
  start: Date;
  firstEnd: Date;
  secondEnd: Date;
  phase: ExperiencePhase;
  /** Dias até o fim do período atual (0 = vence hoje). Nulo depois dos 90 dias. */
  daysLeft: number | null;
  /** Data de término do período em andamento (nula depois dos 90 dias). */
  currentEnd: Date | null;
  /** Faltam até 7 dias para o fim do período atual (e a decisão dele ainda não foi registrada). */
  dueSoon: boolean;
  /** Período já terminado que ainda está sem decisão registrada. */
  pending: 1 | 2 | null;
};

const DAY = 86400000;

/** Situação do contrato de experiência. Efetivação ou desligamento registrados encerram o acompanhamento. */
export function experienceOf(hiredAt: Date, now = new Date(), d: Decisions = {}): Experience {
  const start = startOfDaySP(hiredAt);
  const today = startOfDaySP(now);
  const firstEnd = addDays(start, FIRST_PERIOD_DAYS - 1);
  const secondEnd = addDays(start, TOTAL_DAYS - 1);
  const diff = (d: Date) => Math.round((d.getTime() - today.getTime()) / DAY);
  let phase: ExperiencePhase;
  let currentEnd: Date | null;
  if (today < start) { phase = "not_started"; currentEnd = firstEnd; }
  else if (today <= firstEnd) { phase = "first"; currentEnd = firstEnd; }
  else if (today <= secondEnd) { phase = "second"; currentEnd = secondEnd; }
  else { phase = "finished"; currentEnd = null; }
  const closed = d.exp1Decision === "EFFECTIVE" || d.exp1Decision === "TERMINATED" ? d.exp1Decision : d.exp2Decision ?? null;
  if (closed === "EFFECTIVE" || closed === "TERMINATED") {
    return { start, firstEnd, secondEnd, phase: closed === "EFFECTIVE" ? "effective" : "terminated", daysLeft: null, currentEnd: null, dueSoon: false, pending: null };
  }
  // Período encerrado sem decisão registrada: o RH ainda precisa decidir.
  const pending: 1 | 2 | null = phase === "second" && !d.exp1Decision ? 1 : phase === "finished" ? (d.exp1Decision ? 2 : 1) : null;
  const daysLeft = currentEnd ? diff(currentEnd) : null;
  const decidedNow = (phase === "first" && d.exp1Decision) || (phase === "second" && d.exp2Decision);
  return { start, firstEnd, secondEnd, phase, daysLeft, currentEnd, pending, dueSoon: !decidedNow && phase !== "not_started" && daysLeft !== null && daysLeft <= ALERT_DAYS_BEFORE };
}

export const PHASE_LABEL: Record<ExperiencePhase, string> = {
  not_started: "Ainda não começou",
  first: "1º período (30 dias)",
  second: "2º período (até 90 dias)",
  finished: "Experiência concluída",
  effective: "Efetivado",
  terminated: "Desligado",
};

export const DECISION_LABEL: Record<Decision, string> = { EXTENDED: "Prorrogado para o 2º período", EFFECTIVE: "Efetivado", TERMINATED: "Desligado" };
export const TRIAL_STATUS_LABEL = { IN_TRIAL: "Em teste", APPROVED: "Aprovado", IN_ADMISSION: "Em admissão" } as const;

export const daysText = (n: number) => (n === 0 ? "vence hoje" : n === 1 ? "falta 1 dia" : `faltam ${n} dias`);
