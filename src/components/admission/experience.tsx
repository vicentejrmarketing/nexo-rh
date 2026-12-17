import { Badge } from "@/components/ui";
import { DECISION_LABEL, PHASE_LABEL, daysText, experienceOf, type Decision, type Decisions } from "@/lib/experience";
import { formatDate } from "@/lib/format";

/** Selo curto do contrato de experiência (lista de contratados e cartões do funil). */
export function ExperienceBadge({ hiredAt, decisions = {}, now = new Date() }: { hiredAt: Date | null; decisions?: Decisions; now?: Date }) {
  if (!hiredAt) return null;
  const e = experienceOf(hiredAt, now, decisions);
  if (e.phase === "effective") return <Badge tone="success">Efetivado</Badge>;
  if (e.phase === "terminated") return <Badge tone="danger">Desligado</Badge>;
  if (e.pending) return <Badge tone="warning">Decidir o {e.pending}º período</Badge>;
  if (e.phase === "finished") return <Badge tone="neutral">Experiência concluída</Badge>;
  if (e.phase === "not_started") return <Badge tone="neutral">Começa em {formatDate(e.start)}</Badge>;
  const label = e.phase === "first" ? "1º período" : "2º período";
  return <Badge tone={e.dueSoon ? "warning" : "brand"}>{label} · {daysText(e.daysLeft!)}</Badge>;
}

/** Linha do tempo dos dois períodos (detalhe do contratado). */
type Recorded = { decision: Decision | null; at: Date | null; note: string | null };

export function ExperienceTimeline({ hiredAt, first, second, now = new Date() }: { hiredAt: Date; first: Recorded; second: Recorded; now?: Date }) {
  const e = experienceOf(hiredAt, now, { exp1Decision: first.decision, exp2Decision: second.decision });
  const secondApplies = first.decision === null || first.decision === "EXTENDED";
  const steps = [
    { key: "first", title: "1º período · 30 dias", range: `${formatDate(e.start)} a ${formatDate(e.firstEnd)}`, done: e.phase !== "first" && e.phase !== "not_started", rec: first },
    ...(secondApplies ? [{ key: "second", title: "2º período · até 90 dias", range: `${formatDate(new Date(e.firstEnd.getTime() + 86400000))} a ${formatDate(e.secondEnd)}`, done: e.phase === "finished" || e.phase === "effective" || e.phase === "terminated", rec: second }] : []),
  ];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[14px]">
        <strong>{e.pending ? `${e.pending}º período terminou: registre a decisão` : PHASE_LABEL[e.phase]}</strong>
        {e.daysLeft !== null && e.phase !== "not_started" && <span className={e.dueSoon ? "font-semibold text-warning" : "text-muted"}> · {daysText(e.daysLeft)} para o fim do período</span>}
      </p>
      <ol className={`grid gap-2 ${steps.length > 1 ? "sm:grid-cols-2" : ""}`}>
        {steps.map((s) => {
          const current = e.phase === s.key && !s.rec.decision;
          return (
            <li key={s.key} className={`rounded-lg border p-3 ${current ? (e.dueSoon ? "border-warning bg-warning-soft/40" : "border-brand bg-brand-soft/40") : "border-line"}`}>
              <p className="text-[13.5px] font-semibold">{s.title}</p>
              <p className="text-[13px] text-muted">{s.range}</p>
              {s.rec.decision ? (
                <p className={`mt-1 text-[12.5px] font-semibold ${s.rec.decision === "TERMINATED" ? "text-danger" : "text-success"}`}>
                  {DECISION_LABEL[s.rec.decision]}{s.rec.at ? <span className="font-normal text-muted"> · {formatDate(s.rec.at)}</span> : null}
                </p>
              ) : (
                <p className="mt-1 text-[12px] font-medium">{s.done ? "Encerrado · sem decisão registrada" : current ? "Em andamento" : "A seguir"}</p>
              )}
              {s.rec.note && <p className="mt-0.5 text-[12px] text-muted">{s.rec.note}</p>}
            </li>
          );
        })}
      </ol>
      <p className="text-[12px] text-muted">Contamos o dia da contratação como o 1º dia. O sistema avisa no sininho 7 dias antes do fim de cada período.</p>
    </div>
  );
}
