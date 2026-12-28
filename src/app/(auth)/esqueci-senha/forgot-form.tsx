"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import type { ActionResult } from "@/server/errors";
import { forgotPasswordAction } from "../actions";

const initial: ActionResult<{ sent: boolean }> = { ok: true };

export function ForgotForm() {
  const [state, action, pending] = useActionState(forgotPasswordAction, initial);
  const [email, setEmail] = useState("");
  const errors = !state.ok ? state.fieldErrors ?? {} : {};
  if (state.ok && state.data?.sent) {
    return (
      <Alert tone="success" title="Confira seu e-mail">
        Se <strong>{email}</strong> estiver cadastrado, você vai receber em instantes um link para criar uma senha nova. Ele vale por 30 minutos.
        Não chegou? Veja a caixa de spam ou peça de novo daqui a alguns minutos.
      </Alert>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {!state.ok && !state.fieldErrors && <Alert>{state.message}</Alert>}
      <Field label="E-mail" htmlFor="email" errors={errors.email}>
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus placeholder="voce@empresa.com.br" value={email} onChange={(e) => setEmail(e.target.value)} invalid={!!errors.email} />
      </Field>
      <Button type="submit" disabled={pending || !email} className="mt-2 h-11">{pending ? "Enviando…" : "Enviar link"}</Button>
    </form>
  );
}
