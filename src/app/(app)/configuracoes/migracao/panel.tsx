"use client";

import { useState, useTransition } from "react";
import { Alert, Button, Card, Input } from "@/components/ui";
import { errorText } from "@/lib/form";
import type { MigrationStatus } from "@/server/modules/migration/service";
import { clearTargetAction, copyDataAction, copyFilesAction, statusAction, verifyAction } from "./actions";

type Log = { tone: "ok" | "err" | "info"; text: string };

export function MigrationPanel() {
  const [status, setStatus] = useState<MigrationStatus | null>(null);
  const [log, setLog] = useState<Log[]>([]);
  const [busy, start] = useTransition();
  const [confirm, setConfirm] = useState("");
  const add = (l: Log) => setLog((x) => [l, ...x].slice(0, 200));

  const check = () => start(async () => {
    const r = await statusAction();
    if (r.ok) { setStatus(r.data!); add({ tone: r.data!.problems.length ? "err" : "ok", text: r.data!.problems.length ? "Há pendências antes de copiar (veja abaixo)." : "Tudo pronto para copiar." }); }
    else add({ tone: "err", text: errorText(r) });
  });

  const data = () => start(async () => {
    add({ tone: "info", text: "Copiando os dados… não feche esta página." });
    const r = await copyDataAction();
    if (r.ok) add({ tone: "ok", text: `Dados copiados: ${r.data!.total} registros em ${r.data!.seconds}s.` });
    else add({ tone: "err", text: errorText(r) });
    const s = await statusAction();
    if (s.ok) setStatus(s.data!);
  });

  const files = () => start(async () => {
    add({ tone: "info", text: "Copiando os arquivos em lotes… não feche esta página." });
    for (let round = 0; round < 500; round++) {
      const r = await copyFilesAction();
      if (!r.ok) { add({ tone: "err", text: errorText(r) }); return; }
      const d = r.data!;
      add({ tone: d.failed.length ? "err" : "info", text: `Lote: ${d.copied} copiado(s), ${d.alreadyThere} já estavam no novo, ${d.remaining} restando de ${d.total}.${d.failed.length ? ` Falhas: ${d.failed.join("; ")}` : ""}` });
      if (d.remaining === 0 || (d.copied === 0 && d.failed.length)) {
        add({ tone: d.failed.length ? "err" : "ok", text: d.failed.length ? "Arquivos: terminou com falhas (veja acima)." : `Arquivos: todos os ${d.total} estão no Supabase novo.` });
        return;
      }
    }
  });

  const verify = () => start(async () => {
    const r = await verifyAction();
    if (!r.ok) return add({ tone: "err", text: errorText(r) });
    const d = r.data!;
    if (d.volatileDiffs.length) add({ tone: "info", text: `Diferenças normais por uso do sistema durante a cópia: ${d.volatileDiffs.map((t) => `${t.name} (${t.source} → ${t.target ?? "—"})`).join(", ")}.` });
    if (d.ok) add({ tone: "ok", text: `Conferido: os dados batem e os ${d.files} arquivos estão no novo.` });
    else add({ tone: "err", text: `Diferenças: ${d.tableDiffs.map((t) => `${t.name} (${t.source} → ${t.target ?? "sem tabela"})`).join(", ") || "nenhuma nas tabelas"}. Arquivos faltando: ${d.missingFiles.length}.` });
  });

  const clear = () => start(async () => {
    const r = await clearTargetAction(confirm);
    if (r.ok) { setConfirm(""); add({ tone: "ok", text: "Dados do banco NOVO apagados. Pode copiar de novo." }); const s = await statusAction(); if (s.ok) setStatus(s.data!); }
    else add({ tone: "err", text: errorText(r) });
  });

  const ready = status && !status.problems.length;
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
      <div className="flex flex-col gap-5">
        <Card className="p-5">
          <ol className="flex flex-col gap-4 text-[14px]">
            <li><p className="font-semibold">1. Verificar</p><p className="text-muted">Confere a estrutura do banco novo, se ele está vazio e se o espaço de arquivos existe.</p>
              <Button className="mt-2" variant="secondary" onClick={check} disabled={busy}>Verificar</Button></li>
            <li><p className="font-semibold">2. Copiar os dados</p><p className="text-muted">Tudo de uma vez: se der erro, nada fica pela metade. Faça num horário sem uso do sistema.</p>
              <Button className="mt-2" onClick={data} disabled={busy || !ready || !status?.targetEmpty}>Copiar os dados</Button></li>
            <li><p className="font-semibold">3. Copiar os arquivos</p><p className="text-muted">Currículos, documentos de admissão e imagens do site. Pode repetir: o que já foi copiado é pulado.</p>
              <Button className="mt-2" onClick={files} disabled={busy || !ready}>Copiar os arquivos</Button></li>
            <li><p className="font-semibold">4. Conferir</p><p className="text-muted">Compara as quantidades de registros e confere cada arquivo.</p>
              <Button className="mt-2" variant="secondary" onClick={verify} disabled={busy || !ready}>Conferir</Button></li>
          </ol>
        </Card>
        {status && (
          <Card className="overflow-x-auto p-5">
            {status.problems.length > 0 && <div className="mb-3 flex flex-col gap-2">{status.problems.map((p) => <Alert key={p}>{p}</Alert>)}</div>}
            <p className="mb-2 text-[13px] text-muted">Banco novo {status.targetEmpty ? "vazio" : "com dados"} · {status.files} arquivo(s) referenciados · migrações no novo: {status.targetMigrations?.length ?? "?"} (atual: {status.sourceMigrations?.length ?? "sem acesso"})</p>
            <table className="w-full text-[13px]">
              <thead className="text-left text-muted"><tr><th className="py-1">Tabela</th><th className="py-1 text-right">Atual</th><th className="py-1 text-right">Novo</th></tr></thead>
              <tbody>{status.tables.map((t) => (
                <tr key={t.name} className={t.target !== null && t.target !== t.source && t.target > 0 ? "text-danger" : ""}>
                  <td className="py-0.5">{t.name}</td><td className="tabular py-0.5 text-right">{t.source}</td><td className="tabular py-0.5 text-right">{t.target ?? "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </Card>
        )}
        <Card className="p-5 text-[14px]">
          <p className="font-semibold">Recomeçar</p>
          <p className="text-muted">Apaga os dados do banco <strong>novo</strong> (o atual nunca é alterado). Digite LIMPAR BANCO NOVO.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="LIMPAR BANCO NOVO" className="w-60" />
            <Button variant="danger" onClick={clear} disabled={busy || !confirm}>Limpar o banco novo</Button>
          </div>
        </Card>
      </div>
      <Card className="h-fit p-5">
        <p className="mb-2 font-semibold">Andamento</p>
        {log.length === 0 ? <p className="text-[13px] text-muted">Comece por “Verificar”.</p> : (
          <ul className="flex max-h-[600px] flex-col gap-2 overflow-y-auto text-[13px]">
            {log.map((l, i) => <li key={i} className={l.tone === "err" ? "text-danger" : l.tone === "ok" ? "font-semibold text-success" : "text-muted"}>{l.text}</li>)}
          </ul>
        )}
      </Card>
    </div>
  );
}
