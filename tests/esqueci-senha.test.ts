// "Esqueci minha senha": link de uso único por e-mail, sem revelar quais e-mails existem.
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db/client";
import { AppError, ValidationError } from "@/server/errors";
import { requestPasswordReset, resetPassword, resetTokenValid } from "@/server/auth/password-reset";
import { attemptLogin } from "@/server/auth/login";
import { sentMails } from "@/server/mail";
import { adminActor, resetDatabase } from "./support/db";

const tokenFrom = () => sentMails.at(-1)!.text.match(/redefinir-senha\/([\w-]+)/)![1];

beforeEach(async () => {
  await resetDatabase();
  sentMails.length = 0;
  process.env.SMTP_USER = "rh@exemplo.com";
  process.env.SMTP_PASSWORD = "abcd efgh ijkl mnop";
});

describe("esqueci minha senha", () => {
  it("sem e-mail configurado, avisa em vez de fingir que enviou", async () => {
    delete process.env.SMTP_USER;
    await expect(requestPasswordReset("admin@teste.local", "1.1.1.1")).rejects.toBeInstanceOf(AppError);
  });

  it("e-mail desconhecido: mesma resposta, nada enviado", async () => {
    expect(await requestPasswordReset("ninguem@teste.local", "1.1.1.2")).toBeNull();
    await expect(requestPasswordReset("invalido", "1.1.1.2")).rejects.toBeInstanceOf(ValidationError);
  });

  it("link troca a senha, vale uma vez, desbloqueia e derruba sessões", async () => {
    const admin = await adminActor();
    await db.user.update({ where: { id: admin.id }, data: { failedLoginCount: 7, lockedUntil: new Date(Date.now() + 3600_000) } });
    await db.session.create({ data: { id: "s".repeat(64), userId: admin.id, expiresAt: new Date(Date.now() + 3600_000) } }).catch(() => {});
    const send = await requestPasswordReset("ADMIN@teste.local ", "1.1.1.3");
    await send!();
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0].to).toBe("admin@teste.local");
    const token = tokenFrom();
    expect(await db.passwordResetToken.count({ where: { id: token } })).toBe(0); // só o hash fica no banco
    expect(await resetTokenValid(token)).toBe(true);

    await expect(resetPassword(token, { newPassword: "curta1", confirmPassword: "curta1" })).rejects.toBeInstanceOf(ValidationError);
    await expect(resetPassword(token, { newPassword: "NovaSenha2027", confirmPassword: "Outra2027xx" })).rejects.toBeInstanceOf(ValidationError);
    await resetPassword(token, { newPassword: "NovaSenha2027", confirmPassword: "NovaSenha2027" }, "1.1.1.3");
    const u = await db.user.findUniqueOrThrow({ where: { id: admin.id } });
    expect(u).toMatchObject({ failedLoginCount: 0, lockedUntil: null, mustChangePassword: false });
    expect(await db.session.count({ where: { userId: admin.id } })).toBe(0);
    expect((await attemptLogin("admin@teste.local", "NovaSenha2027", "1.1.1.3")).ok).toBe(true);
    await expect(resetPassword(token, { newPassword: "Outra2027xx", confirmPassword: "Outra2027xx" })).rejects.toBeInstanceOf(AppError);
    expect(await db.activityLog.count({ where: { action: "auth.password_reset", entityId: admin.id } })).toBe(1);
  });

  it("pedido novo invalida o anterior; link vencido não vale; limite de pedidos", async () => {
    await (await requestPasswordReset("admin@teste.local", "1.1.1.4"))!();
    const first = tokenFrom();
    await (await requestPasswordReset("admin@teste.local", "1.1.1.4"))!();
    expect(await resetTokenValid(first)).toBe(false);
    await db.passwordResetToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await resetTokenValid(tokenFrom())).toBe(false);
    await requestPasswordReset("admin@teste.local", "1.1.1.4");
    await expect(requestPasswordReset("admin@teste.local", "1.1.1.4")).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });
});
