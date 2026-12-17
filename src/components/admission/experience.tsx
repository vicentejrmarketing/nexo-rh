import { Badge } from "@/components/ui";
import { PHASE_LABEL, daysText, experienceOf } from "@/lib/experience";
import { formatDate } from "@/lib/format";

/** Selo curto do contrato de experiência (lista de contratados e cartões do funil). */
export function ExperienceBadge({ hiredAt, now = new Date() }: { hiredAt: Date | null; now?: Date }) {
  if (!hiredAt) return null;
  const e = experienceOf(hiredAt, now);
  if (e.phase === "finished") return <Badge tone="neutral">Experiência concluída</Badge>;
  if (e.phase === "not_started") return <Badge tone="neutral">Começa em {formatDate(e.start)}</Badge>;
  const label = e.phase === "first" ? "1º período" : "2º período";
  return <Badge tone={e.dueSoon ? "warning" : "brand"}>{label} · {daysText(e.daysLeft!)}</Badge>;
}

/** Linha do tempo dos dois períodos (detalhe do contratado). */
export function ExperienceTimeline({ hiredAt, now = new Date() }: { hiredAt: Date; now?: Date }) {
  const e = experienceOf(hiredAt, now);
  const steps = [
    { key: "first", title: "1º período · 30 dias", range: `${formatDate(e.start)} a ${formatDate(e.firstEnd)}`, done: e.phase === "second" || e.phase === "finished" },
    { key: "second", title: "2º período · até 90 dias", range: `${formatDate(new Date(e.firstEnd.getTime() + 86400000))} a ${formatDate(e.secondEnd)}`, done: e.phase === "finished" },
  ] as const;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[14px]">
        <strong>{PHASE_LABEL[e.phase]}</strong>
        {e.daysLeft !== null && e.phase !== "not_started" && <span className={e.dueSoon ? "font-semibold text-warning" : "text-muted"}> · {daysText(e.daysLeft)} para o fim do período</span>}
      </p>
      <ol className="grid gap-2 sm:grid-cols-2">
        {steps.map((s) => {
          const current = e.phase === s.key;
          return (
            <li key={s.key} className={`rounded-lg border p-3 ${current ? (e.dueSoon ? "border-warning bg-warning-soft/40" : "border-brand bg-brand-soft/40") : "border-line"}`}>
              <p className="text-[13.5px] font-semibold">{s.title}</p>
              <p className="text-[13px] text-muted">{s.range}</p>
              <p className="mt-1 text-[12px] font-medium">{s.done ? "Encerrado" : current ? "Em andamento" : "A seguir"}</p>
            </li>
          );
        })}
      </ol>
      <p className="text-[12px] text-muted">Contamos o dia da contratação como o 1º dia. O sistema avisa no sininho 7 dias antes do fim de cada período.</p>
    </div>
  );
}
