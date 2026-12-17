import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/current-user";
import { clientInfo } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { hireFolder, logFolderDownload } from "@/server/modules/admission/service";
import { storage } from "@/server/storage";
import { safeName, zipStream } from "@/server/zip";
import { formatCpf } from "@/lib/cpf";

export const maxDuration = 60;

// Pasta do colaborador: todos os documentos APROVADOS em um .zip, organizados por tipo.
export async function GET(_req: Request, ctx: RouteContext<"/api/admissao/pasta/[id]">) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const driver = storage();
  if (!driver) return NextResponse.json({ error: "Armazenamento não configurado." }, { status: 503 });
  try {
    const { id } = await ctx.params;
    const { ip } = await clientInfo();
    const folder = await hireFolder(actor, id);
    if (!folder.files.length) return NextResponse.json({ error: "Nenhum documento aprovado ainda." }, { status: 404 });
    const c = folder.process.candidate;
    const root = safeName(c.cpf ? `${c.fullName} - ${formatCpf(c.cpf).replace(/[./]/g, "")}` : c.fullName);
    const entries = folder.groups.flatMap((g, gi) =>
      g.files.map((f, fi) => {
        const ext = (f.fileName.match(/\.[a-z0-9]{1,5}$/i)?.[0] ?? "").toLowerCase();
        const n = g.files.length > 1 ? ` (${fi + 1})` : "";
        return {
          name: `${root}/${String(gi + 1).padStart(2, "0")} - ${safeName(g.label)}${n}${ext}`,
          date: f.reviewedAt ?? new Date(),
          data: () => driver.read(f.storageKey),
        };
      }),
    );
    await logFolderDownload(actor, folder.process.id, c.fullName, entries.length, ip);
    return new Response(zipStream(entries), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="pasta.zip"; filename*=UTF-8''${encodeURIComponent(`${root}.zip`)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "FORBIDDEN" ? 403 : 404 });
    console.error("[admissao-pasta]", e);
    return NextResponse.json({ error: "Não foi possível gerar a pasta." }, { status: 500 });
  }
}
