import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DownloadSimple } from "@phosphor-icons/react/ssr";
import { Card, PageHeader, PageSkeleton, buttonClass } from "@/components/ui";
import { NoPermission } from "@/components/layout/states";
import { requirePageActor } from "@/server/auth/current-user";
import { migrationConfigured } from "@/server/modules/migration/service";
import { MigrationPanel } from "./panel";

export const metadata: Metadata = { title: "Migração para o Supabase novo" };
export const maxDuration = 300;

export default function MigrationPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const actor = await requirePageActor();
  if (actor.roleKey !== "ADMIN") return <NoPermission />;
  return (
    <>
      <nav className="mb-2 text-[13px] text-muted">
        <Link href="/configuracoes" className="hover:text-ink">Configurações</Link> / Migração
      </nav>
      <PageHeader title="Migração para o Supabase novo" description="Copia todos os dados e arquivos do banco atual para o novo. O banco atual só é lido: nada nele é alterado." />
      <Card className="mb-5 p-5 text-[14px]">
        <p className="text-[15px] font-semibold">Baixar uma cópia</p>
        <p className="mt-1 text-muted">Dois arquivos com tudo o que está no banco atual, para levar ao Supabase novo. Guarde-os em lugar seguro: têm dados pessoais de candidatos e colaboradores. Apague depois da migração.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href="/api/migracao/dados" className={buttonClass("primary")}><DownloadSimple size={16} /> Baixar os dados (.ndjson.gz)</a>
          <a href="/api/migracao/arquivos" className={buttonClass("secondary")}><DownloadSimple size={16} /> Baixar os arquivos (.zip)</a>
        </div>
        <p className="mt-2 text-[12.5px] text-muted">A cópia dos arquivos pode demorar alguns minutos para começar, dependendo da quantidade.</p>
      </Card>
      {migrationConfigured() ? <MigrationPanel /> : (
        <p className="rounded-lg border border-line bg-white p-5 text-[13.5px] text-muted">
          Cópia direta para o Supabase novo: aparece aqui quando as chaves dele forem colocadas na Vercel (MIGRACAO_DATABASE_URL, MIGRACAO_SUPABASE_URL e MIGRACAO_SUPABASE_SECRET_KEY).
        </p>
      )}
    </>
  );
}
