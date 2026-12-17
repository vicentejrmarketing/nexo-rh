// Contrato de experiência: 1º período de 30 dias e prorrogação até completar 90 dias,
// contando o dia da contratação (ex.: contratado em 01/03 → 1º período até 30/03, 2º até 29/05).
import { addDays, startOfDaySP } from "@/lib/period";

export const FIRST_PERIOD_DAYS = 30;
export const TOTAL_DAYS = 90;
export const ALERT_DAYS_BEFORE = 7;

export type ExperiencePhase = "not_started" | "first" | "second" | "finished";

export type Experience = {
  start: Date;
  firstEnd: Date;
  secondEnd: Date;
  phase: ExperiencePhase;
  /** Dias até o fim do período atual (0 = vence hoje). Nulo depois dos 90 dias. */
  daysLeft: number | null;
  /** Data de término do período em andamento (nula depois dos 90 dias). */
  currentEnd: Date | null;
  /** Faltam até 7 dias para o fim do período atual. */
  dueSoon: boolean;
};

const DAY = 86400000;

export function experienceOf(hiredAt: Date, now = new Date()): Experience {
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
  const daysLeft = currentEnd ? diff(currentEnd) : null;
  return { start, firstEnd, secondEnd, phase, daysLeft, currentEnd, dueSoon: phase !== "not_started" && daysLeft !== null && daysLeft <= ALERT_DAYS_BEFORE };
}

export const PHASE_LABEL: Record<ExperiencePhase, string> = {
  not_started: "Ainda não começou",
  first: "1º período (30 dias)",
  second: "2º período (até 90 dias)",
  finished: "Experiência concluída",
};

export const daysText = (n: number) => (n === 0 ? "vence hoje" : n === 1 ? "falta 1 dia" : `faltam ${n} dias`);
