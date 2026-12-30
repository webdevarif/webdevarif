"use server";

import { revalidatePath } from "next/cache";

import { findWorkItem, listSteps } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { CrmError, tickStep } from "@/lib/crm/service";
import { moveVideo, swapCandidates, swapVideos } from "@/lib/crm/move-video";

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

/** The owner moves a video (Dhaka day + time); a video already uploaded moves on YouTube and Facebook too. */
export async function moveVideoAction(itemId: string, day: string, time: string): Promise<Result> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) return { ok: false, message: "Pick a day and a time." };
  try {
    const user = await requireUser();
    const r = await moveVideo(user.id, itemId, `${day}T${time}:00+06:00`);
    revalidatePath("/dashboard", "layout");
    return { ok: !r.facebook?.startsWith("not"), message: `Moved to ${r.to.slice(0, 16).replace("T", " ")}.${r.youtube ? " YouTube moved too." : ""}${r.facebook ? ` Facebook ${r.facebook}.` : ""}` };
  } catch (err) {
    if (err instanceof CrmError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function swapVideoAction(itemId: string, otherId: string): Promise<Result> {
  try {
    const user = await requireUser();
    const [a, b] = await swapVideos(user.id, itemId, otherId);
    revalidatePath("/dashboard", "layout");
    const fbBad = [a, b].some((x) => x.facebook?.startsWith("not"));
    return { ok: !fbBad, message: `Swapped: this one now ${a.to.slice(5, 16).replace("T", " ")}, "${b.title.slice(0, 40)}" now ${b.to.slice(5, 16).replace("T", " ")}.${fbBad ? " Facebook kept one of the old times." : ""}` };
  } catch (err) {
    if (err instanceof CrmError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function swapCandidatesAction(itemId: string): Promise<{ id: string; title: string; at: string }[]> {
  const user = await requireUser();
  return swapCandidates(user.id, itemId);
}
