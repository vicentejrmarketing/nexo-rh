import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge, Card, PageHeader, PageSkeleton } from "@/components/ui";
import { NoPermission } from "@/components/layout/states";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/authz/authorize";
import { mailConfigured } from "@/server/mail";
import { TestMailButton } from "./test-button";

export const metadata: Metadata = { title: "E-mail" };

export default function EmailPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const actor = await requirePageActor();
  if (!can(actor, "integrations.manage")) return <NoPermission />;
  const ok = mailConfigured();
  return (
    <>
      <nav className="mb-2 text-[13px] text-muted"><Link href="/configuracoes" className="hover:text-ink">Configurações</Link> / E-mail</nav>
      <PageHeader title="E-mail do sistema" description="Usado no “Esqueci minha senha”. O envio sai de uma conta Gmail sua." />
      <Card className="flex max-w-2xl flex-col gap-4 p-5 text-[14px]">
        <div className="flex items-center gap-2">
          <span className="font-semibold">Situação:</span>
          {ok ? <Badge tone="success">Conectado</Badge> : <Badge tone="neutral">Não conectado</Badge>}
          {ok && <span className="text-muted">envia como {process.env.SMTP_USER}</span>}
        </div>
        {ok ? <TestMailButton /> : (
          <ol className="list-decimal space-y-2 pl-5">
            <li>Escolha a conta Gmail que vai enviar os e-mails (pode ser uma conta só para o RH). Ela precisa ter a <strong>verificação em duas etapas</strong> ligada.</li>
            <li>Logado nessa conta, abra <strong>myaccount.google.com/apppasswords</strong>, crie uma senha de app com o nome “NEXO RH” e copie as 16 letras.</li>
            <li>Na Vercel, em <strong>projeto nexo-rh → Settings → Environment Variables</strong>, crie <code>SMTP_USER</code> (o endereço Gmail) e <code>SMTP_PASSWORD</code> (as 16 letras). Opcional: <code>SMTP_FROM_NAME</code>.</li>
            <li>Faça um <strong>Redeploy</strong> e volte aqui para enviar um e-mail de teste.</li>
          </ol>
        )}
        <p className="text-[12.5px] text-muted">A senha de app fica só na Vercel. O Gmail gratuito envia até cerca de 500 e-mails por dia, sem custo.</p>
      </Card>
    </>
  );
}
