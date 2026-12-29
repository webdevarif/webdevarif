"use server";

import { revalidatePath } from "next/cache";

import { findWorkItem, listSteps } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { CrmError, tickStep } from "@/lib/crm/service";

type Result = { ok: boolean; message: string };

/** The owner's turn on an AI-run video: approve it, or send it back with a comment. */
async function ownerStep(itemId: string, stepKey: string) {
  const user = await requireUser();
  const item = await findWorkItem(user.id, itemId);
  if (!item) throw new CrmError("Video not found.");
  const steps = await listSteps(user.id, itemId);
  const step = steps.find((s) => s.stepKey === stepKey);
  if (!step || step.owner !== "arif") throw new CrmError("That step is not yours to approve.");
  if (steps.some((s) => s.position < step.position && !s.done && !s.na)) throw new CrmError("Earlier steps are not finished yet.");
  return { user, item };
}

export async function approveVideoAction(itemId: string, stepKey: string, comment: string): Promise<Result> {
  try {
    const { user } = await ownerStep(itemId, stepKey);
    const c = comment.trim().slice(0, 500);
    await tickStep(user.id, itemId, stepKey, { note: `Approved by you${c ? `: ${c}` : "."}`, by: "arif" }, "arif");
    revalidatePath("/dashboard", "layout");
    return { ok: true, message: "Approved. The AI will schedule it at the best free time." };
  } catch (err) {
    if (err instanceof CrmError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function requestChangesAction(itemId: string, stepKey: string, comment: string): Promise<Result> {
  const c = comment.trim().slice(0, 1000);
  if (c.length < 3) return { ok: false, message: "Write what should change." };
  try {
    const { user } = await ownerStep(itemId, stepKey);
    await tickStep(user.id, itemId, stepKey, { state: "todo", note: `Changes asked: ${c}`, by: "arif" }, "arif");
    revalidatePath("/dashboard", "layout");
    return { ok: true, message: "Sent back to the AI with your comment." };
  } catch (err) {
    if (err instanceof CrmError) return { ok: false, message: err.message };
    throw err;
  }
}
