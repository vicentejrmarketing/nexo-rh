import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DownloadSimple, FolderSimpleUser, MagnifyingGlass } from "@phosphor-icons/react/ssr";
import { Badge, Card, EmptyState, Input, PageHeader, PageSkeleton, buttonClass, cn } from "@/components/ui";
import { Pagination } from "@/components/ui/pagination";
import { NoPermission } from "@/components/layout/states";
import { HiresTabs } from "@/components/admission/tabs";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/authz/authorize";
import { listFolders } from "@/server/modules/admission/service";
import { formatBytes, formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Pastas dos colaboradores" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function FoldersPage({ searchParams }: PageProps<"/contratados/pastas">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/contratados/pastas">["searchParams"] }) {
  const actor = await requirePageActor();
  if (!can(actor, "admission.view")) return <NoPermission />;
  const sp = await searchParams;
  const situacao = ["completas", "incompletas"].includes(one(sp.situacao) ?? "") ? one(sp.situacao) : undefined;
  const params = { q: one(sp.q), situacao };
  const res = await listFolders(actor, { q: params.q, situacao, page: Number(one(sp.pagina)) || 1 });
  const chips = [
    { key: "", label: "Todas", n: res.counts.all },
    { key: "completas", label: "Completas", n: res.counts.complete },
    { key: "incompletas", label: "Incompletas", n: res.counts.incomplete },
  ];
  const href = (k: string) => {
    const q = new URLSearchParams(Object.entries({ q: params.q, situacao: k }).filter(([, v]) => v) as [string, string][]);
    return `/contratados/pastas${q.size ? `?${q}` : ""}`;
  };

  return (
    <>
      <PageHeader title="Contratados" description="Cada documento aprovado na conferência vai automaticamente para a pasta do colaborador, organizado por tipo." />
      <HiresTabs active="pastas" />
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Situação da pasta">
        {chips.map((c) => {
          const active = (situacao ?? "") === c.key;
          return (
            <Link key={c.key} href={href(c.key)} aria-current={active ? "page" : undefined}
              className={cn("inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13.5px] font-medium", active ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink/40")}>
              {c.label}
              <span className={cn("tabular rounded-full px-1.5 text-[12px]", active ? "bg-brand text-ink" : "bg-surface text-muted")}>{c.n}</span>
            </Link>
          );
        })}
      </nav>
      <Card className="min-w-0">
        <form className="flex flex-wrap gap-3 border-b border-line p-4" role="search" action="/contratados/pastas">
          {situacao && <input type="hidden" name="situacao" value={situacao} />}
          <div className="relative min-w-[220px] flex-1">
            <MagnifyingGlass size={17} className="pointer-events-none absolute top-3 left-3 text-muted" />
            <Input name="q" defaultValue={params.q} placeholder="Nome do colaborador" aria-label="Buscar pasta" className="pl-9" />
          </div>
          <button className={buttonClass("dark")}>Buscar</button>
          {(params.q || situacao) && <Link href="/contratados/pastas" className={buttonClass("ghost")}>Limpar</Link>}
        </form>
        {res.rows.length === 0 ? (
          <EmptyState icon={<FolderSimpleUser size={20} weight="fill" />} title="Nenhuma pasta encontrada">
            As pastas aparecem para quem foi movido para Contratados no funil.
          </EmptyState>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-line text-[12px] tracking-wide text-muted uppercase">
                  <tr>
                    <th className="px-5 py-3 font-medium">Colaborador</th>
                    <th className="px-3 py-3 font-medium">Documentos obrigatórios</th>
                    <th className="px-3 py-3 font-medium">Na pasta</th>
                    <th className="px-3 py-3 text-right font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {res.rows.map((r) => (
                    <tr key={r.id} className="hover:bg-surface/60">
                      <td className="px-5 py-3">
                        <Link href={`/contratados/${r.id}`} className="font-semibold hover:underline">{r.candidate.fullName}</Link>
                        <p className="text-[12.5px] text-muted">{r.job.title} · {r.job.store.name}{r.hiredAt ? ` · contratado em ${formatDate(r.hiredAt)}` : ""}</p>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-surface" aria-hidden>
                            <div className={cn("h-full rounded-full", r.complete ? "bg-success" : "bg-brand")} style={{ width: `${(r.done / r.requiredCount) * 100}%` }} />
                          </div>
                          <span className="tabular text-[13px]">{r.done}/{r.requiredCount}</span>
                          {r.complete ? <Badge tone="success">Completa</Badge> : <Badge tone="warning">Incompleta</Badge>}
                        </div>
                        {r.pending > 0 && <p className="mt-1 text-[12px] text-muted">{r.pending} aguardando conferência</p>}
                      </td>
                      <td className="px-3 py-3 tabular text-[13px]">{r.approvedCount} arquivo(s){r.bytes ? ` · ${formatBytes(r.bytes)}` : ""}</td>
                      <td className="px-3 py-3 text-right">
                        <div className="flex justify-end gap-2">
                          <Link href={`/contratados/${r.id}`} className={buttonClass("ghost", "sm")}>Abrir</Link>
                          {r.approvedCount > 0 && <a href={`/api/admissao/pasta/${r.id}`} className={buttonClass("secondary", "sm")}><DownloadSimple size={15} /> .zip</a>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={res.page} pageCount={res.pages} total={res.total} params={params} basePath="/contratados/pastas" noun="pasta(s)" />
          </>
        )}
      </Card>
    </>
  );
}
