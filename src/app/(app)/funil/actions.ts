"use server";

import { refresh } from "next/cache";
import { requireActor } from "@/server/auth/current-user";
import { clientInfo } from "@/server/auth/session";
import { toActionError, type ActionResult } from "@/server/errors";
import { moveProcess, updateTrial, type TrialInput } from "@/server/modules/pipeline/service";

export async function moveProcessAction(processId: string, toStageKey: string, note: string, hiredDate?: string | null, trialDate?: string | null): Promise<ActionResult> {
  try {
    const { ip } = await clientInfo();
    await moveProcess(await requireActor(), processId, toStageKey, note, ip, hiredDate ?? null, trialDate ?? null);
    refresh();
    return { ok: true };
  } catch (e) {
    return toActionError(e);
  }
}

export async function updateTrialAction(processId: string, input: TrialInput): Promise<ActionResult> {
  try {
    const { ip } = await clientInfo();
    await updateTrial(await requireActor(), processId, input, ip);
    refresh();
    return { ok: true };
  } catch (e) {
    return toActionError(e);
  }
}
