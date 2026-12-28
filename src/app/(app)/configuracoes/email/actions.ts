"use server";

import { requireActor } from "@/server/auth/current-user";
import { authorize } from "@/server/authz/authorize";
import { toActionError, type ActionResult } from "@/server/errors";
import { mailConfigured, sendMail } from "@/server/mail";

export async function sendTestMailAction(): Promise<ActionResult> {
  try {
    const actor = await requireActor();
    authorize(actor, "integrations.manage");
    if (!mailConfigured()) return { ok: false, code: "CONFLICT", message: "O e-mail ainda não está configurado na Vercel." };
    await sendMail({
      to: actor.email,
      subject: "Teste de envio do NEXO RH",
      text: "Este é um e-mail de teste do NEXO RH. Se você recebeu, o envio está funcionando.",
      html: "<p>Este é um e-mail de teste do <strong>NEXO RH</strong>. Se você recebeu, o envio está funcionando.</p>",
    });
    return { ok: true, message: `Enviado para ${actor.email}.` };
  } catch (e) {
    console.error("[email-teste]", e);
    const msg = e instanceof Error && /Invalid login|535|auth/i.test(e.message)
      ? "O Gmail recusou o acesso: confira SMTP_USER e a senha de app em SMTP_PASSWORD."
      : null;
    return msg ? { ok: false, code: "CONFLICT", message: msg } : toActionError(e);
  }
}
