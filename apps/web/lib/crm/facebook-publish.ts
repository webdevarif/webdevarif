import "server-only";

import { findWorkItem, listConnections, listSteps, listWorkItems, logActivity, updateWorkItem, type WorkItemStepRow } from "@kit/database";

import { getObject, ownsProductionKey } from "@/lib/storage/r2";

import { decryptSecret } from "@/lib/shopify/crypto";
import { shortTitle } from "./production";
import { CrmError, tickStep } from "./service";
import { PUBLISH_TEMPLATES } from "./youtube-publish";
import { dhakaDay } from "./youtube-slots";

/**
 * Publishes an approved reel to the workspace's Facebook Page through the
 * Reels Publishing API (no browser): start an upload session, send the bytes to
 * rupload.facebook.com, then finish with video_state SCHEDULED, the publish
 * time and the AI label. Same gate as YouTube: the owner's approval in the CRM,
 * never twice.
 * https://developers.facebook.com/documentation/video-api/guides/reels-publishing.md
 */

const V = "v21.0";
const GRAPH = process.env.FACEBOOK_GRAPH_BASE || `https://graph.facebook.com/${V}`;
const RUPLOAD = process.env.FACEBOOK_RUPLOAD_BASE || `https://rupload.facebook.com/video-upload/${V}`;
const MIN_LEAD_MS = 15 * 60_000; // Meta: more than 10 minutes
const MAX_LEAD_MS = 28 * 86_400_000; // Meta: within 29 days

export type FacebookInput = { description: string; publishAt: string; title?: string };
export type FacebookRecord = { videoId: string; publishAt: string; uploadedAt: string; status: Record<string, unknown>; thumbnail: boolean | string };
type Payload = { media?: { videoKey?: string; coverKey?: string }; facebook?: FacebookRecord };

/** The Facebook publish step (label names Facebook). */
export function fbStep<T extends { label: string; position: number }>(steps: T[]): T | undefined {
  return [...steps].filter((s) => /facebook/i.test(s.label) && /publish|schedul/i.test(s.label)).sort((a, b) => a.position - b.position)[0];
}

/** Pure gate (tested): why this reel may not go to Facebook yet, or null. */
export function facebookBlocker(
  item: { template: string | null; payload: unknown },
  steps: Pick<WorkItemStepRow, "stepKey" | "label" | "owner" | "done" | "na" | "doneBy" | "position">[],
  input: FacebookInput,
  now = new Date(),
): string | null {
  if (!item.template || !PUBLISH_TEMPLATES.has(item.template)) return "Only video production items can be published.";
  const p = (item.payload ?? {}) as Payload;
  if (p.facebook?.videoId) return `Already on Facebook as ${p.facebook.videoId}; refusing a second upload.`;
  if (!p.media?.videoKey) return "No finished film is attached to this item.";
  const pub = fbStep(steps);
  if (!pub) return "This item has no Facebook publish step.";
  if (pub.done || pub.na) return `The Facebook step ${pub.stepKey} is already closed.`;
  const owner = steps.filter((s) => s.owner === "arif" && s.position < pub.position);
  if (!owner.length) return "This item has no owner approval step.";
  const unapproved = owner.filter((s) => !(s.done && (s.doneBy === "arif" || s.doneBy === "manual")));
  if (unapproved.length) return `Waiting for your approval in the CRM (${unapproved.map((s) => s.stepKey).join(", ")}).`;
  // Earlier work must be finished; another network's publish step may still be open.
  const open = steps.filter((s) => s.position < pub.position && !s.done && !s.na && !/publish|schedul/i.test(s.label));
  if (open.length) return `Earlier steps are not finished: ${open.map((s) => s.stepKey).join(", ")}.`;
  const at = Date.parse(input.publishAt);
  if (!Number.isFinite(at)) return "publishAt is not a valid date-time.";
  if (at - now.getTime() < MIN_LEAD_MS) return "publishAt must be at least 15 minutes from now.";
  if (at - now.getTime() > MAX_LEAD_MS) return "Facebook schedules at most 28 days ahead.";
  if (!input.description.trim() || input.description.length > 5000) return "The caption must be 1-5000 characters.";
  if (/https?:\/\//i.test(input.description)) return "The caption must not contain links.";
  return null;
}

async function fbJson<T>(url: string, init: RequestInit, timeoutMs = 60_000): Promise<{ status: number; body: T }> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  } catch {
    throw new CrmError("Could not reach Facebook. Try again.");
  }
  const body = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, body };
}
const fbErr = (b: unknown, status: number) => {
  const e = (b as { error?: { message?: string; code?: number } })?.error;
  return `${e?.code ? `#${e.code} ` : ""}${e?.message?.slice(0, 220) ?? `Facebook answered ${status}`}`;
};

async function pageOf(userId: string, workspaceId: string): Promise<{ pageId: string; token: string; label: string | null }> {
  const c = (await listConnections(userId, { workspaceId })).find((x) => x.provider === "facebook");
  const token = c?.secret ? decryptSecret(c.secret) : null;
  if (!c || !token || !c.externalId) throw new CrmError("This workspace has no Facebook Page connected (or its token is missing).");
  return { pageId: c.externalId, token, label: c.label };
}

/** start -> upload bytes -> finish. Returns the reel's video id. */
async function uploadReel(pageId: string, token: string, bytes: Uint8Array, finish: Record<string, string>): Promise<string> {
  const start = await fbJson<{ video_id?: string; upload_url?: string }>(`${GRAPH}/${pageId}/video_reels`, {
    method: "POST",
    body: new URLSearchParams({ upload_phase: "start", access_token: token }),
  });
  if (start.status >= 300 || !start.body.video_id) throw new CrmError(`Facebook refused the upload session: ${fbErr(start.body, start.status)}`);
  const id = start.body.video_id;
  const up = await fbJson<{ success?: boolean }>(
    start.body.upload_url || `${RUPLOAD}/${id}`,
    { method: "POST", headers: { Authorization: `OAuth ${token}`, offset: "0", file_size: String(bytes.length), "Content-Type": "application/octet-stream" }, body: bytes as unknown as BodyInit },
    300_000,
  );
  if (up.status >= 300 || !up.body.success) throw new CrmError(`Facebook did not take the file: ${fbErr(up.body, up.status)}`);
  const fin = await fbJson<{ success?: boolean }>(`${GRAPH}/${pageId}/video_reels`, {
    method: "POST",
    body: new URLSearchParams({ upload_phase: "finish", video_id: id, access_token: token, ...finish }),
  });
  if (fin.status >= 300 || fin.body.success === false) throw new CrmError(`Facebook refused to publish the reel: ${fbErr(fin.body, fin.status)}`);
  return id;
}

async function reelStatus(id: string, token: string): Promise<Record<string, unknown>> {
  const r = await fbJson<{ status?: Record<string, unknown>; scheduled_publish_time?: number; published?: boolean }>(`${GRAPH}/${id}?fields=status,published,scheduled_publish_time&access_token=${encodeURIComponent(token)}`, { method: "GET" }, 20_000);
  return { ...(r.body.status ?? {}), published: r.body.published, scheduled_publish_time: r.body.scheduled_publish_time, http: r.status };
}

async function setReelTime(id: string, token: string, at: number): Promise<Record<string, unknown>> {
  const r = await fbJson<{ success?: boolean }>(`${GRAPH}/${id}`, {
    method: "POST",
    body: new URLSearchParams({ scheduled_publish_time: String(Math.floor(at / 1000)), published: "false", access_token: token }),
  });
  if (r.status >= 300 || r.body.success === false) throw new CrmError(`Facebook refused the new time: ${fbErr(r.body, r.status)}`);
  const back = await reelStatus(id, token);
  const raw = back.scheduled_publish_time;
  // Graph returns "2027-01-26T08:25:40+0000" here (a unix number in other places).
  const got = typeof raw === "number" ? raw * 1000 : Date.parse(String(raw ?? "").replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
  if (!Number.isFinite(got) || Math.abs(got - at) > 90_000) throw new CrmError(`Facebook kept the old time (it reads ${Number.isFinite(got) ? new Date(got).toISOString().slice(0, 16) + "Z" : "no time"}).`);
  return back;
}

/** Moves a reel that is still waiting for its time on the Page; reads the time back, because Meta may keep the old one silently. */
export async function rescheduleFacebook(userId: string, itemId: string, publishAtIn: string): Promise<{ videoId: string; from: string; to: string }> {
  const item = await findWorkItem(userId, itemId);
  if (!item?.workspaceId) throw new CrmError("No item with that id (or it has no workspace).");
  const p = (item.payload ?? {}) as Payload;
  const f = p.facebook;
  if (!f?.videoId) throw new CrmError("This item was not put on Facebook by API, so there is nothing to move.");
  const at = Date.parse(publishAtIn);
  if (!Number.isFinite(at)) throw new CrmError("publishAt is not a valid date-time.");
  if (at - Date.now() < MIN_LEAD_MS) throw new CrmError("Facebook needs the new time at least 15 minutes ahead.");
  if (at - Date.now() > MAX_LEAD_MS) throw new CrmError("Facebook takes a time at most 28 days ahead.");
  const { token } = await pageOf(userId, item.workspaceId);
  const cur = await reelStatus(f.videoId, token);
  if (cur.published === true) throw new CrmError("Not moved: the reel is already public on Facebook.");
  const back = await setReelTime(f.videoId, token, at);
  const rec: FacebookRecord = { ...f, publishAt: new Date(at).toISOString(), status: back };
  await updateWorkItem(userId, itemId, { payload: { ...p, facebook: rec } });
  await logActivity({ userId, workspaceId: item.workspaceId, itemId, kind: "note", summary: `Facebook API: moved reel "${shortTitle(item.title).slice(0, 60)}" from ${f.publishAt.slice(0, 16)}Z to ${rec.publishAt.slice(0, 16)}Z`, source: "mcp" });
  return { videoId: f.videoId, from: f.publishAt, to: rec.publishAt };
}

async function setCover(id: string, token: string, coverKey: string): Promise<true | string> {
  const o = await getObject(coverKey);
  if (!o) return "cover file missing";
  const form = new FormData();
  form.set("access_token", token);
  form.set("is_preferred", "true");
  form.set("source", new Blob([Buffer.from(o.body)], { type: o.contentType }), "cover");
  const r = await fbJson<unknown>(`${GRAPH}/${id}/thumbnails`, { method: "POST", body: form }, 30_000);
  return r.status < 300 ? true : fbErr(r.body, r.status);
}

export async function publishItemToFacebook(userId: string, itemId: string, input: FacebookInput, by: "hermes" | "mcp" = "mcp"): Promise<FacebookRecord> {
  const item = await findWorkItem(userId, itemId);
  if (!item?.workspaceId) throw new CrmError("No item with that id (or it has no workspace).");
  const steps = await listSteps(userId, itemId);
  const block = facebookBlocker(item, steps, input);
  if (block) throw new CrmError(`Not published: ${block}`);
  const p = item.payload as Payload;
  const videoKey = p.media!.videoKey!;
  if (!ownsProductionKey(userId, videoKey)) throw new CrmError("The film is not in this account's storage.");
  const { pageId, token } = await pageOf(userId, item.workspaceId);
  const film = await getObject(videoKey);
  if (!film) throw new CrmError("The film file is gone from storage.");
  const at = Date.parse(input.publishAt);
  const id = await uploadReel(pageId, token, film.body, {
    video_state: "SCHEDULED",
    scheduled_publish_time: String(Math.floor(at / 1000)),
    description: input.description,
    ...(input.title ? { title: input.title.slice(0, 255) } : {}),
    is_ai_generated: "true",
  });
  const rec: FacebookRecord = { videoId: id, publishAt: new Date(at).toISOString(), uploadedAt: new Date().toISOString(), status: {}, thumbnail: false };
  // Record first, so a retry can never post twice.
  await updateWorkItem(userId, itemId, { payload: { ...p, facebook: rec } });
  rec.thumbnail = p.media?.coverKey ? await setCover(id, token, p.media.coverKey).catch((e: unknown) => (e instanceof Error ? e.message : "cover failed")) : false;
  rec.status = await reelStatus(id, token).catch(() => ({}));
  await updateWorkItem(userId, itemId, { payload: { ...p, facebook: rec } });
  const step = fbStep(steps)!;
  await tickStep(userId, itemId, step.stepKey, { note: `Scheduled on the Facebook Page by API for ${rec.publishAt.slice(0, 16)}Z (AI label on). Cover: ${rec.thumbnail === true ? "yes" : rec.thumbnail || "none"}.`, evidenceUrl: `https://www.facebook.com/reel/${id}`, by }, by);
  await mirrorFacebookItem(userId, item.workspaceId, item.title, at, id);
  await logActivity({ userId, workspaceId: item.workspaceId, itemId, kind: "note", summary: `Facebook API: reel "${shortTitle(item.title).slice(0, 60)}" scheduled for ${rec.publishAt.slice(0, 16)}Z`, source: "mcp" });
  return rec;
}

/** The calendar keeps one item per network: close the matching "FB · ..." item of the same day. */
async function mirrorFacebookItem(userId: string, workspaceId: string, title: string, at: number, reelId: string) {
  const want = shortTitle(title).toLowerCase();
  const day = dhakaDay(at);
  const rows = await listWorkItems(userId, { workspaceId, kind: "video", channel: "facebook", from: day, to: day });
  const twin = rows.find((r) => r.status !== "dropped" && shortTitle(r.title).toLowerCase() === want);
  if (!twin) return;
  await updateWorkItem(userId, twin.id, {
    status: "done",
    scheduledAt: new Date(at),
    externalId: reelId,
    externalUrl: `https://www.facebook.com/reel/${reelId}`,
    notes: `${twin.notes ? `${twin.notes}\n` : ""}Scheduled by API (Reels Publishing API), reel ${reelId}.`,
  });
}

/**
 * One-off check of the Facebook path: uploads a test clip as a reel scheduled
 * 27 days ahead (never public), reads its status, then deletes it.
 */
export async function probeFacebookReel(userId: string, workspaceId: string, clipKey: string, moveTest = false): Promise<{ videoId: string; status: Record<string, unknown>; deleted: boolean }> {
  if (!clipKey.startsWith(`production/${userId}/probe/`)) throw new CrmError("The probe clip must be under production/<your id>/probe/.");
  const clip = await getObject(clipKey);
  if (!clip) throw new CrmError("Probe clip not found.");
  if (clip.body.length > 8_000_000) throw new CrmError("The probe clip must be under 8 MB.");
  const { pageId, token } = await pageOf(userId, workspaceId);
  const id = await uploadReel(pageId, token, clip.body, {
    video_state: "SCHEDULED",
    scheduled_publish_time: String(Math.floor((Date.now() + 27 * 86_400_000) / 1000)),
    description: "API test (deleted right after)",
    is_ai_generated: "true",
  });
  await new Promise((r) => setTimeout(r, 4000));
  let status: Record<string, unknown> = await reelStatus(id, token).catch(() => ({}));
  if (moveTest) {
    // The Move button's path: a scheduled reel to a new time, read back.
    status = { ...status, move: await setReelTime(id, token, Date.now() + 26 * 86_400_000).then(() => "ok", (e: unknown) => (e instanceof Error ? e.message : "failed")) };
  }
  const d = await fbJson<{ success?: boolean }>(`${GRAPH}/${id}?access_token=${encodeURIComponent(token)}`, { method: "DELETE" }, 20_000).catch(() => null);
  const deleted = !!d && d.status < 300 && d.body.success !== false;
  await logActivity({ userId, workspaceId, kind: "note", summary: `Facebook API probe: test reel ${id} scheduled 27 days ahead${deleted ? ", deleted" : ", NOT deleted"}`, source: "mcp" });
  return { videoId: id, status, deleted };
}
