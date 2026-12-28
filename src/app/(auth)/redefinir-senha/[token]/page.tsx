import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { AuthShell } from "@/components/auth/shell";
import { Alert, Skeleton } from "@/components/ui";
import { resetTokenValid } from "@/server/auth/password-reset";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Criar senha nova", robots: { index: false } };

export default function ResetPage({ params }: PageProps<"/redefinir-senha/[token]">) {
  return (
    <AuthShell title="Criar senha nova" subtitle="Escolha a senha que você vai usar para entrar no NEXO RH.">
      <Suspense fallback={<Skeleton className="h-56" />}>
        <Content params={params} />
      </Suspense>
    </AuthShell>
  );
}

async function Content({ params }: { params: PageProps<"/redefinir-senha/[token]">["params"] }) {
  await connection();
  const { token } = await params;
  if (!(await resetTokenValid(token))) {
    return (
      <>
        <Alert tone="warning">Este link expirou ou já foi usado.</Alert>
        <p className="mt-6 text-center text-[13.5px]"><Link href="/esqueci-senha" className="font-medium underline underline-offset-4">Pedir um link novo</Link></p>
      </>
    );
  }
  return <ResetForm token={token} />;
}
