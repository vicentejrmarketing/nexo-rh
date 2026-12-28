import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { AuthShell } from "@/components/auth/shell";
import { Alert, Skeleton } from "@/components/ui";
import { resetAvailable } from "@/server/auth/password-reset";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Esqueci minha senha" };

export default function ForgotPage() {
  return (
    <AuthShell title="Esqueci minha senha" subtitle="Informe o e-mail que você usa para entrar. Enviamos um link para criar uma senha nova.">
      <Suspense fallback={<Skeleton className="h-40" />}>
        <Content />
      </Suspense>
      <p className="mt-6 text-center text-[13.5px]"><Link href="/login" className="font-medium underline underline-offset-4">Voltar para entrar</Link></p>
    </AuthShell>
  );
}

// Lido a cada visita: a configuração do e-mail vem das variáveis da Vercel.
async function Content() {
  await connection();
  return resetAvailable() ? <ForgotForm /> : (
    <Alert tone="warning">O envio de e-mail ainda não foi configurado no sistema. Por enquanto, peça a um administrador para redefinir sua senha.</Alert>
  );
}
