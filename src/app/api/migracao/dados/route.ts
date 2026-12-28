import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/current-user";
import { clientInfo } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { exportDataStream } from "@/server/modules/migration/export";

export const maxDuration = 300;

// Cópia dos DADOS do banco (só administradores). Só leitura.
export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  try {
    const { ip } = await clientInfo();
    const stream = await exportDataStream(actor, ip);
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    return new Response(stream, {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="nexo-rh-dados-${day}.ndjson.gz"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 403 });
    console.error("[migracao-dados]", e);
    return NextResponse.json({ error: "Não foi possível gerar a cópia." }, { status: 500 });
  }
}
