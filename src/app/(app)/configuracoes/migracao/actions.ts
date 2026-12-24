"use server";

import { requireActor } from "@/server/auth/current-user";
import { clientInfo } from "@/server/auth/session";
import { toActionError, type ActionResult } from "@/server/errors";
import { clearTarget, copyData, copyFiles, migrationStatus, verifyMigration, type MigrationStatus } from "@/server/modules/migration/service";

export async function statusAction(): Promise<ActionResult<MigrationStatus>> {
  try {
    return { ok: true, data: await migrationStatus(await requireActor()) };
  } catch (e) {
    return toActionError(e);
  }
}

export async function copyDataAction(): Promise<ActionResult<Awaited<ReturnType<typeof copyData>>>> {
  try {
    const { ip } = await clientInfo();
    return { ok: true, data: await copyData(await requireActor(), ip) };
  } catch (e) {
    return toActionError(e);
  }
}

export async function copyFilesAction(): Promise<ActionResult<Awaited<ReturnType<typeof copyFiles>>>> {
  try {
    return { ok: true, data: await copyFiles(await requireActor()) };
  } catch (e) {
    return toActionError(e);
  }
}

export async function verifyAction(): Promise<ActionResult<Awaited<ReturnType<typeof verifyMigration>>>> {
  try {
    return { ok: true, data: await verifyMigration(await requireActor()) };
  } catch (e) {
    return toActionError(e);
  }
}

export async function clearTargetAction(confirmation: string): Promise<ActionResult> {
  try {
    const { ip } = await clientInfo();
    await clearTarget(await requireActor(), confirmation, ip);
    return { ok: true };
  } catch (e) {
    return toActionError(e);
  }
}
