import "server-only";

import { listDraftAngles, listSentFirstMails, patchConnectionConfig } from "@kit/database";

import { mapsStateOf, type MapsState } from "@/lib/leads/maps-rules";

import { addLesson, angleStats, isAngle, lessonsOf, type AngleKey, type AngleStat, type Lesson } from "./learning";
import { mailboxesOf } from "./mailbox";

/**
 * What a workspace's cold mail has learned so far: results per angle, the
 * lessons drafts must follow, and today's Google Maps lead source. Lessons
 * and the Maps settings live in the sending mailbox's config (no table).
 */
export type Learning = { stats: AngleStat[]; waiting: Partial<Record<AngleKey, number>>; lessons: Lesson[]; maps: MapsState | null; mailbox: string | null };

const REPLIED = new Set(["replied", "interested", "won"]);
const POSITIVE = new Set(["interested", "won"]);

export async function workspaceLearning(userId: string, workspaceId: string): Promise<Learning> {
  const [boxes, rows, drafts] = await Promise.all([mailboxesOf(userId, workspaceId), listSentFirstMails(userId, workspaceId), listDraftAngles(userId, workspaceId)]);
  const waiting: Partial<Record<AngleKey, number>> = {};
  for (const d of drafts) if (isAngle(d.angle)) waiting[d.angle] = (waiting[d.angle] ?? 0) + d.n;
  const stats = angleStats(
    rows.map((r) => {
      const d = (r.leadData ?? {}) as { draft?: { angle?: unknown }; preview?: { views?: number }; ended?: string };
      return {
        angle: d.draft?.angle,
        opened: Number(d.preview?.views ?? 0) > 0,
        replied: REPLIED.has(r.status) || ["no", "not_now", "unsubscribe", "question"].includes(String(d.ended ?? "")),
        positive: POSITIVE.has(r.status),
      };
    }),
  );
  const conn = boxes.sender?.conn ?? null;
  const today = new Date().toISOString().slice(0, 10);
  return { stats, waiting, lessons: lessonsOf(conn?.config as Record<string, unknown> | null), maps: conn ? mapsStateOf(conn.config as Record<string, unknown>, today) : null, mailbox: boxes.sender?.email ?? null };
}

/** Adds a lesson to the workspace's sending mailbox. False when the workspace has no mailbox. */
export async function addWorkspaceLesson(userId: string, workspaceId: string, lesson: Lesson): Promise<boolean> {
  const conn = (await mailboxesOf(userId, workspaceId)).sender?.conn;
  if (!conn) return false;
  await patchConnectionConfig(conn.id, { lessons: addLesson(lessonsOf(conn.config as Record<string, unknown>), lesson) });
  return true;
}

/** Turns the daily Maps lead source on or off and sets how many stores with an email it adds a day. */
export async function setMapsSource(userId: string, workspaceId: string, patch: { enabled?: boolean; perDay?: number }): Promise<MapsState | null> {
  const conn = (await mailboxesOf(userId, workspaceId)).sender?.conn;
  if (!conn) return null;
  const today = new Date().toISOString().slice(0, 10);
  const cur = mapsStateOf(conn.config as Record<string, unknown>, today);
  const next = mapsStateOf({ mapsLeads: { ...cur, ...(patch.enabled != null ? { enabled: patch.enabled } : {}), ...(patch.perDay != null ? { perDay: patch.perDay } : {}) } }, today);
  await patchConnectionConfig(conn.id, { mapsLeads: next });
  return next;
}
