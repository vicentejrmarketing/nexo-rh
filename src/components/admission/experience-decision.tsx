"use client";

import { useState, useTransition } from "react";
import { ArrowCounterClockwise } from "@phosphor-icons/react";
import { Alert, Button, Textarea, cn } from "@/components/ui";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { errorText } from "@/lib/form";
import { decideExperienceAction, undoExperienceDecisionAction } from "@/app/(app)/contratados/actions";

const OPTIONS = {
  1: [
    { value: "EXTENDED", label: "Prorrogar para o 2º período" },
    { value: "EFFECTIVE", label: "Efetivar" },
    { value: "TERMINATED", label: "Desligar" },
  ],
  2: [
    { value: "EFFECTIVE", label: "Efetivar" },
    { value: "TERMINATED", label: "Desligar" },
  ],
} as const;

/** Registro da decisão de um período do contrato de experiência. */
export function ExperienceDecisionForm({ processId, period }: { processId: string; period: 1 | 2 }) {
  const [decision, setDecision] = useState<string>("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      const r = await decideExperienceAction(processId, period, decision, note || null);
      if (!r.ok) setError(errorText(r));
      else { setDecision(""); setNote(""); }
    });
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <p className="text-[13.5px] font-semibold">Decisão do {period}º período</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={`Decisão do ${period}º período`}>
        {OPTIONS[period].map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={decision === o.value} onClick={() => setDecision(o.value)}
            className={cn("rounded-full border px-3 py-1.5 text-[13px] font-medium",
              decision === o.value ? (o.value === "TERMINATED" ? "border-danger bg-danger text-white" : "border-ink bg-ink text-white") : "border-line bg-white hover:border-ink/40")}>
            {o.label}
          </button>
        ))}
      </div>
      {decision && (
        <>
          <Textarea value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} className="min-h-16"
            placeholder={decision === "TERMINATED" ? "Motivo do desligamento (obrigatório)" : "Observação (opcional)"} />
          {error && <Alert>{error}</Alert>}
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={busy}>{busy ? "Salvando…" : "Registrar decisão"}</Button>
            <Button size="sm" variant="ghost" onClick={() => setDecision("")} disabled={busy}>Cancelar</Button>
          </div>
        </>
      )}
      <p className="text-[12px] text-muted">Só registra a decisão no sistema. Os trâmites do contrato continuam com o RH/contabilidade.</p>
    </div>
  );
}

export function UndoDecisionButton({ processId }: { processId: string }) {
  return (
    <ConfirmAction label="Desfazer última decisão" confirmLabel="Desfazer" question="Desfazer a última decisão registrada? Fica no histórico."
      action={() => undoExperienceDecisionAction(processId)} variant="secondary" size="sm" icon={<ArrowCounterClockwise size={14} />} />
  );
}
