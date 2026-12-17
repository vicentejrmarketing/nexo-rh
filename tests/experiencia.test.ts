import { describe, expect, it } from "vitest";
import { experienceOf } from "@/lib/experience";
import { dayKey, parseDateSP } from "@/lib/period";

const d = (s: string) => parseDateSP(s)!;
const at = (s: string) => new Date(d(s).getTime() + 15 * 3600000); // 15h do dia

describe("contrato de experiência", () => {
  it("1º período de 30 dias e 2º até completar 90, contando o dia da contratação", () => {
    const e = experienceOf(d("2026-03-01"), at("2026-03-10"));
    expect(dayKey(e.firstEnd)).toBe("2026-03-30");
    expect(dayKey(e.secondEnd)).toBe("2026-05-29");
    expect(e.phase).toBe("first");
    expect(e.daysLeft).toBe(20);
    expect(e.dueSoon).toBe(false);
  });

  it("avisa nos 7 dias finais de cada período e muda de fase no dia seguinte ao término", () => {
    expect(experienceOf(d("2026-03-01"), at("2026-03-23"))).toMatchObject({ phase: "first", daysLeft: 7, dueSoon: true });
    expect(experienceOf(d("2026-03-01"), at("2026-03-30"))).toMatchObject({ phase: "first", daysLeft: 0, dueSoon: true });
    expect(experienceOf(d("2026-03-01"), at("2026-03-31"))).toMatchObject({ phase: "second", daysLeft: 59, dueSoon: false });
    expect(experienceOf(d("2026-03-01"), at("2026-05-29"))).toMatchObject({ phase: "second", daysLeft: 0, dueSoon: true });
    expect(experienceOf(d("2026-03-01"), at("2026-05-30"))).toMatchObject({ phase: "finished", daysLeft: null, dueSoon: false });
  });

  it("contratação com data futura ainda não começou", () => {
    expect(experienceOf(d("2026-04-01"), at("2026-03-28"))).toMatchObject({ phase: "not_started", dueSoon: false });
  });
});

describe("decisões do contrato de experiência", () => {
  it("efetivar ou desligar encerra; prorrogar segue para o 2º período; sem decisão fica pendente", () => {
    expect(experienceOf(d("2026-03-01"), at("2026-03-25"), { exp1Decision: "EFFECTIVE" })).toMatchObject({ phase: "effective", dueSoon: false });
    expect(experienceOf(d("2026-03-01"), at("2026-03-25"), { exp1Decision: "TERMINATED" })).toMatchObject({ phase: "terminated" });
    expect(experienceOf(d("2026-03-01"), at("2026-03-25"), { exp1Decision: "EXTENDED" })).toMatchObject({ phase: "first", dueSoon: false });
    expect(experienceOf(d("2026-03-01"), at("2026-04-05"))).toMatchObject({ phase: "second", pending: 1 });
    expect(experienceOf(d("2026-03-01"), at("2026-04-05"), { exp1Decision: "EXTENDED" })).toMatchObject({ phase: "second", pending: null });
    expect(experienceOf(d("2026-03-01"), at("2026-06-10"), { exp1Decision: "EXTENDED" })).toMatchObject({ phase: "finished", pending: 2 });
    expect(experienceOf(d("2026-03-01"), at("2026-06-10"), { exp1Decision: "EXTENDED", exp2Decision: "EFFECTIVE" })).toMatchObject({ phase: "effective" });
  });
});
