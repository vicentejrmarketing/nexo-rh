"use client";

import { useState, useTransition } from "react";
import { PencilSimple } from "@phosphor-icons/react";
import { Alert, Button, Input } from "@/components/ui";
import { updateHireDateAction } from "@/app/(app)/contratados/actions";

/** Ajusta a data de contratação (início do contrato de experiência). */
export function HireDateEditor({ processId, value }: { processId: string; value: string }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <PencilSimple size={15} /> Alterar data de contratação
      </Button>
    );
  }
  function save() {
    setError(null);
    start(async () => {
      const r = await updateHireDateAction(processId, date);
      if (!r.ok) setError(r.fieldErrors ? Object.values(r.fieldErrors).flat().join(" ") : r.message);
      else setOpen(false);
    });
  }
  return (
    <div className="flex flex-col gap-2">
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-[13px] font-medium">
          Data de contratação
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
        </label>
        <Button size="sm" onClick={save} disabled={pending || !date}>{pending ? "Salvando…" : "Salvar"}</Button>
        <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setDate(value); }} disabled={pending}>Cancelar</Button>
      </div>
    </div>
  );
}
