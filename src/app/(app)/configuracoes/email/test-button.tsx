"use client";

import { useState, useTransition } from "react";
import { Alert, Button } from "@/components/ui";
import { errorText } from "@/lib/form";
import { sendTestMailAction } from "./actions";

export function TestMailButton() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      <div><Button variant="secondary" disabled={busy} onClick={() => start(async () => { const r = await sendTestMailAction(); setMsg({ ok: r.ok, text: r.ok ? r.message ?? "Enviado." : errorText(r) }); })}>{busy ? "Enviando…" : "Enviar e-mail de teste para mim"}</Button></div>
      {msg && <Alert tone={msg.ok ? "success" : "danger"}>{msg.text}</Alert>}
    </div>
  );
}
