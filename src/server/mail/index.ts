import "server-only";
import nodemailer from "nodemailer";

// Envio de e-mail pelo Gmail (SMTP) com "senha de app". Sem as variáveis, o envio fica "Não configurado".
//   SMTP_USER      conta Gmail que envia (ex.: rh.suaempresa@gmail.com)
//   SMTP_PASSWORD  senha de app de 16 letras gerada em myaccount.google.com/apppasswords (não é a senha do Gmail)
//   SMTP_FROM_NAME nome do remetente (opcional; padrão "NEXO RH")
//   SMTP_HOST/SMTP_PORT opcionais (padrão smtp.gmail.com:465)

export function mailConfigured() {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASSWORD);
}

let transport: nodemailer.Transporter | null = null;
function transporter() {
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: Number(process.env.SMTP_PORT) || 465,
    secure: (Number(process.env.SMTP_PORT) || 465) === 465,
    auth: { user: process.env.SMTP_USER!, pass: process.env.SMTP_PASSWORD!.replace(/\s+/g, "") },
  });
  return transport;
}

export type Mail = { to: string; subject: string; text: string; html: string };

/** Envia um e-mail. Em testes (NODE_ENV=test) só registra em `sentMails`. */
export const sentMails: Mail[] = [];
export async function sendMail(m: Mail) {
  if (process.env.NODE_ENV === "test") {
    sentMails.push(m);
    return;
  }
  if (!mailConfigured()) throw new Error("Envio de e-mail não configurado.");
  const from = `"${(process.env.SMTP_FROM_NAME || "NEXO RH").replace(/"/g, "")}" <${process.env.SMTP_USER}>`;
  await transporter().sendMail({ from, ...m });
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
