import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DownloadSimple } from "@phosphor-icons/react/ssr";
import { Card, PageHeader, PageSkeleton, buttonClass } from "@/components/ui";
import { NoPermission } from "@/components/layout/states";
import { requirePageActor } from "@/server/auth/current-user";
import { migrationConfigured } from "@/server/modules/migration/service";
import { exportFilesInfo } from "@/server/modules/migration/export";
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
        </div>
        <FileParts actor={actor} />
      </Card>
      {migrationConfigured() ? <MigrationPanel /> : (
        <p className="rounded-lg border border-line bg-white p-5 text-[13.5px] text-muted">
          Cópia direta para o Supabase novo: aparece aqui quando as chaves dele forem colocadas na Vercel (MIGRACAO_DATABASE_URL, MIGRACAO_SUPABASE_URL e MIGRACAO_SUPABASE_SECRET_KEY).
        </p>
      )}
    </>
  );
}

async function FileParts({ actor }: { actor: Awaited<ReturnType<typeof requirePageActor>> }) {
  let info: Awaited<ReturnType<typeof exportFilesInfo>>;
  try {
    info = await exportFilesInfo(actor);
  } catch (e) {
    console.error("[migracao-arquivos-info]", e);
    return <p className="mt-3 text-[13px] text-danger">Não consegui listar os arquivos agora. Tente recarregar a página.</p>;
  }
  return (
    <div className="mt-4">
      <p className="font-medium">Arquivos: {info.total} no total, em {info.parts} parte(s) de até {info.perPart}</p>
      <p className="text-[12.5px] text-muted">Baixe todas as partes. Cada .zip tem um relatório no final: se ele não estiver lá, aquela parte não terminou e precisa ser baixada de novo.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {Array.from({ length: info.parts }, (_, i) => (
          <a key={i} href={`/api/migracao/arquivos?parte=${i + 1}`} className={buttonClass("secondary", "sm")}><DownloadSimple size={15} /> Parte {i + 1} de {info.parts}</a>
        ))}
      </div>
    </div>
  );
}
