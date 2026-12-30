import "server-only";

import { findWorkItem, logActivity, updateWorkItem } from "@kit/database";

import { rescheduleFacebook } from "./facebook-publish";
import { shortTitle } from "./production";
import { CrmError } from "./service";
import { rescheduleYoutube, takenSlots } from "./youtube-publish";
import { dhakaIso, manualSlotProblem } from "./youtube-slots";

/**
 * The owner moves a video to another day or time (or swaps two). His choice wins over the plan's
 * one-a-day rule; only uploads closer than an hour apart are refused. A video already uploaded is
 * moved on YouTube and on the Facebook Page too, so the calendar never lies about what goes out.
 */
type Pay = { youtube?: { videoId?: string; publishAt?: string }; facebook?: { videoId?: string; publishAt?: string } };

export type MoveResult = { title: string; to: string; youtube: string | null; facebook: string | null };

async function moveOne(userId: string, itemId: string, at: number, ignore: string[]): Promise<MoveResult> {
  const item = await findWorkItem(userId, itemId);
  if (!item?.workspaceId) throw new CrmError("Video not found.");
  if (item.kind !== "video" && item.kind !== "post") throw new CrmError("Only videos and posts can be moved here.");
  if (item.status === "done" || item.status === "dropped") throw new CrmError("It already went out (or was dropped); it cannot be moved.");
  if (!Number.isFinite(at)) throw new CrmError("Pick a day and a time.");
  if (at - Date.now() < 20 * 60_000) throw new CrmError("Pick a time at least 20 minutes from now.");
  if (at - Date.now() > 60 * 86_400_000) throw new CrmError("Pick a time within the next 60 days.");
  const clash = manualSlotProblem(await takenSlots(userId, item.workspaceId), [itemId, ...ignore], at);
  if (clash) throw new CrmError(clash);
  const p = (item.payload ?? {}) as Pay;
  const iso = new Date(at).toISOString();
  let youtube: string | null = null;
  let facebook: string | null = null;
  if (p.youtube?.videoId) {
    await rescheduleYoutube(userId, itemId, iso, { manual: true });
    youtube = "moved";
  }
  if (p.facebook?.videoId) {
    // Facebook is moved after YouTube: if it refuses, the owner is told and YouTube's new time stands.
    facebook = await rescheduleFacebook(userId, itemId, iso).then(
      () => "moved",
      (e: unknown) => `not moved: ${e instanceof Error ? e.message : "error"}`,
    );
  }
  await updateWorkItem(userId, itemId, { scheduledAt: new Date(at) });
  return { title: shortTitle(item.title), to: dhakaIso(at), youtube, facebook };
}

export async function moveVideo(userId: string, itemId: string, atIso: string): Promise<MoveResult> {
  const item = await findWorkItem(userId, itemId);
  const from = item?.scheduledAt ? dhakaIso(item.scheduledAt.getTime()) : "no time";
  const r = await moveOne(userId, itemId, Date.parse(atIso), []);
  await logActivity({ userId, workspaceId: item!.workspaceId!, itemId, kind: "note", summary: `Moved by you: "${r.title.slice(0, 60)}" ${from.slice(0, 16)} → ${r.to.slice(0, 16)} Dhaka`, source: "manual" });
  return r;
}

/** Two videos of the same channel trade their times. */
export async function swapVideos(userId: string, aId: string, bId: string): Promise<[MoveResult, MoveResult]> {
  if (aId === bId) throw new CrmError("Pick another video to swap with.");
  const [a, b] = await Promise.all([findWorkItem(userId, aId), findWorkItem(userId, bId)]);
  if (!a?.scheduledAt || !b?.scheduledAt) throw new CrmError("Both videos need a time to swap.");
  if (a.workspaceId !== b.workspaceId) throw new CrmError("Only videos of the same channel can be swapped.");
  const ta = a.scheduledAt.getTime();
  const tb = b.scheduledAt.getTime();
  const ra = await moveOne(userId, aId, tb, [bId]);
  const rb = await moveOne(userId, bId, ta, [aId]);
  await logActivity({ userId, workspaceId: a.workspaceId!, itemId: aId, kind: "note", summary: `Swapped by you: "${ra.title.slice(0, 40)}" now ${ra.to.slice(0, 16)}, "${rb.title.slice(0, 40)}" now ${rb.to.slice(0, 16)} Dhaka`, source: "manual" });
  return [ra, rb];
}

/** Other videos of the channel that are still ahead, for the Swap picker. */
export async function swapCandidates(userId: string, itemId: string): Promise<{ id: string; title: string; at: string }[]> {
  const item = await findWorkItem(userId, itemId);
  if (!item?.workspaceId) return [];
  const now = Date.now();
  return (await takenSlots(userId, item.workspaceId))
    .filter((t) => t.id !== itemId && t.at > now + 20 * 60_000)
    .sort((x, y) => x.at - y.at)
    .slice(0, 40)
    .map((t) => ({ id: t.id, title: shortTitle(t.title ?? ""), at: dhakaIso(t.at) }));
}
