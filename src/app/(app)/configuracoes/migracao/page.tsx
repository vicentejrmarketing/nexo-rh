import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader, PageSkeleton } from "@/components/ui";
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
      {migrationConfigured() ? <MigrationPanel /> : (
        <p className="rounded-lg border border-line bg-white p-5 text-[14px]">
          As chaves do Supabase novo ainda não estão configuradas na Vercel (MIGRACAO_DATABASE_URL, MIGRACAO_SUPABASE_URL e MIGRACAO_SUPABASE_SECRET_KEY).
        </p>
      )}
    </>
  );
}
