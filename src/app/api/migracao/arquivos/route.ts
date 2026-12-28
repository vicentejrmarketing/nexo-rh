import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/current-user";
import { clientInfo } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { exportFilesStream } from "@/server/modules/migration/export";

export const maxDuration = 300;

// Cópia dos ARQUIVOS (currículos, documentos, imagens do site) num .zip (só administradores). Só leitura.
export async function GET(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  try {
    const { ip } = await clientInfo();
    const part = Number(new URL(req.url).searchParams.get("parte") ?? "1");
    const { stream, parts } = await exportFilesStream(actor, part, ip);
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    return new Response(stream, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="nexo-rh-arquivos-${day}-parte-${part}-de-${parts}.zip"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 403 });
    console.error("[migracao-arquivos]", e);
    return NextResponse.json({ error: "Não foi possível gerar a cópia dos arquivos." }, { status: 500 });
  }
}
