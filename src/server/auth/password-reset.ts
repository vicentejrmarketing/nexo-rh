import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit/log";
import { AppError, ValidationError } from "@/server/errors";
import { escapeHtml, mailConfigured, sendMail } from "@/server/mail";
import { hashPassword, passwordProblems } from "./password";
import { revokeAllSessions } from "./session";

// "Esqueci minha senha": link de uso único por e-mail, válido por 30 minutos.
// No banco fica só o SHA-256 do token. A resposta é sempre a mesma, exista o e-mail ou não.

export const RESET_MINUTES = 30;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function siteUrl() {
  return (process.env.PUBLIC_SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")).replace(/\/$/, "");
}

async function limit(bucket: string, max: number, windowMs: number) {
  const n = await db.rateLimitHit.count({ where: { bucket, createdAt: { gte: new Date(Date.now() - windowMs) } } });
  if (n >= max) throw new AppError("RATE_LIMITED", "Muitos pedidos em pouco tempo. Aguarde alguns minutos e tente de novo.");
  await db.rateLimitHit.create({ data: { bucket } });
}

export { mailConfigured as resetAvailable };

/**
 * Pede o link. Não revela se o e-mail existe: devolve uma função de envio (ou nada), que a action roda
 * depois da resposta — assim o tempo de resposta e uma eventual falha de envio não entregam quem tem conta.
 */
export async function requestPasswordReset(rawEmail: string, ip?: string | null): Promise<(() => Promise<void>) | null> {
  if (!mailConfigured()) throw new AppError("CONFLICT", "O envio de e-mail ainda não foi configurado. Peça a um administrador para redefinir sua senha.");
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) throw new ValidationError({ email: ["Informe um e-mail válido."] });
  await limit(`reset:ip:${ip ?? "?"}`, 10, 15 * 60_000);
  await limit(`reset:email:${email}`, 3, 15 * 60_000);
  const user = await db.user.findUnique({ where: { email }, select: { id: true, name: true, email: true, status: true } });
  if (!user || user.status !== "ACTIVE") return null;
  const token = randomBytes(32).toString("base64url");
  await db.$transaction(async (tx) => {
    await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
    await tx.passwordResetToken.create({ data: { id: sha(token), userId: user.id, expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000) } });
    await audit(tx, { actorId: user.id, action: "auth.password_reset_request", entityType: "User", entityId: user.id, ipAddress: ip, summary: "Pediu link para redefinir a senha" });
  });
  const link = `${siteUrl()}/redefinir-senha/${token}`;
  const first = user.name.split(" ")[0];
  return () => sendMail({
    to: user.email,
    subject: "Redefinir sua senha do NEXO RH",
    text: `Olá, ${first}.\n\nRecebemos um pedido para redefinir sua senha do NEXO RH. Para criar uma senha nova, abra o link abaixo (vale por ${RESET_MINUTES} minutos e só pode ser usado uma vez):\n\n${link}\n\nSe não foi você, ignore este e-mail: sua senha continua a mesma.`,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#111216;max-width:520px">
<p>Olá, ${escapeHtml(first)}.</p>
<p>Recebemos um pedido para redefinir sua senha do <strong>NEXO RH</strong>.</p>
<p><a href="${link}" style="display:inline-block;background:#F5B900;color:#111216;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">Criar uma senha nova</a></p>
<p style="color:#555;font-size:13px">O link vale por ${RESET_MINUTES} minutos e só pode ser usado uma vez. Se não foi você, ignore este e-mail: sua senha continua a mesma.</p>
</div>`,
  });
}

async function findValid(token: string) {
  if (!token || token.length > 100) return null;
  const t = await db.passwordResetToken.findUnique({ where: { id: sha(token) }, include: { user: { select: { id: true, email: true, name: true, status: true } } } });
  if (!t || t.usedAt || t.expiresAt < new Date() || t.user.status !== "ACTIVE") return null;
  return t;
}

export async function resetTokenValid(token: string) {
  return Boolean(await findValid(token));
}

/** Grava a senha nova, encerra todas as sessões e desbloqueia a conta. */
export async function resetPassword(token: string, raw: { newPassword: string; confirmPassword: string }, ip?: string | null) {
  await limit(`reset:use:${ip ?? "?"}`, 20, 15 * 60_000);
  const t = await findValid(token);
  if (!t) throw new AppError("NOT_FOUND", "Este link expirou ou já foi usado. Peça um novo em \"Esqueci minha senha\".");
  if (raw.newPassword !== raw.confirmPassword) throw new ValidationError({ confirmPassword: ["As senhas não conferem."] });
  const problems = passwordProblems(raw.newPassword, { email: t.user.email, name: t.user.name });
  if (problems.length) throw new ValidationError({ newPassword: problems });
  const passwordHash = await hashPassword(raw.newPassword);
  await db.$transaction(async (tx) => {
    const used = await tx.passwordResetToken.updateMany({ where: { id: t.id, usedAt: null }, data: { usedAt: new Date() } });
    if (used.count !== 1) throw new AppError("NOT_FOUND", "Este link já foi usado.");
    await tx.user.update({ where: { id: t.userId }, data: { passwordHash, mustChangePassword: false, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null } });
    await tx.passwordResetToken.deleteMany({ where: { userId: t.userId, id: { not: t.id } } });
    await audit(tx, { actorId: t.userId, action: "auth.password_reset", entityType: "User", entityId: t.userId, ipAddress: ip, summary: "Redefiniu a senha pelo link enviado por e-mail" });
  });
  await revokeAllSessions(t.userId);
}
