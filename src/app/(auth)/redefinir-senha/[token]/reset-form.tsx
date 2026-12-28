"use client";

import { useActionState, useEffect } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import type { ActionResult } from "@/server/errors";
import { resetPasswordAction } from "../../actions";

const initial: ActionResult<{ redirectTo: string }> = { ok: true };

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetPasswordAction, initial);
  const errors = !state.ok ? state.fieldErrors ?? {} : {};
  const redirectTo = state.ok ? state.data?.redirectTo : undefined;
  useEffect(() => {
    if (redirectTo) window.location.assign(redirectTo);
  }, [redirectTo]);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="token" value={token} />
      {!state.ok && !state.fieldErrors && <Alert>{state.message}</Alert>}
      <Field label="Nova senha" htmlFor="newPassword" errors={errors.newPassword} hint="Mínimo de 10 caracteres, com letras e números.">
        <Input id="newPassword" name="newPassword" type="password" autoComplete="new-password" required autoFocus invalid={!!errors.newPassword} />
      </Field>
      <Field label="Confirme a nova senha" htmlFor="confirmPassword" errors={errors.confirmPassword}>
        <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required invalid={!!errors.confirmPassword} />
      </Field>
      <Button type="submit" disabled={pending || !!redirectTo} className="mt-2 h-11">{pending || redirectTo ? "Salvando…" : "Salvar senha nova"}</Button>
    </form>
  );
}
