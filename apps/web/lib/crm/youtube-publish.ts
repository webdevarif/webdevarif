import "server-only";

import { findWorkItem, findWorkspace, getChannelProfile, listConnections, listSteps, listWorkItems, logActivity, updateWorkItem, type WorkItemRow, type WorkItemStepRow } from "@kit/database";

import { getObject, ownsProductionKey } from "@/lib/storage/r2";

import { accessTokenFor, openGrant } from "./google";
import { CrmError, tickStep } from "./service";
import { analyticsLink } from "./youtube-analytics";
import { cadenceOf, type Cadence } from "./cadence";
import { isReel } from "./production";
import { dhakaIso, nextFreeSlot, slotProblem, type Slotted } from "./youtube-slots";

/**
 * Publish a finished, owner-approved film to its workspace's own YouTube
 * channel through the Data API (no browser): private upload with publishAt
 * (YouTube makes it public at that time), AI disclosure on, not made for kids,
 * captions and the cover as thumbnail when given. Hard gates live here, not in
 * the agent: the owner's approval must be ticked by the owner in the CRM, every
 * earlier step must be finished, and an item is never uploaded twice.
 */

const UPLOAD_API = process.env.YOUTUBE_UPLOAD_BASE || "https://www.googleapis.com/upload/youtube/v3";
const DATA_API = process.env.YOUTUBE_API_BASE || "https://www.googleapis.com/youtube/v3";
export const PUBLISH_TEMPLATES = new Set(["auto_reel", "youtube_video", "auto_publish"]);
const MIN_LEAD_MS = 15 * 60_000;
const MAX_LEAD_MS = 60 * 86_400_000;

export type PublishInput = {
  title: string;
  description: string;
  tags: string[];
  publishAt: string;
  categoryId?: string;
  language?: string;
  captionsSrt?: string;
};
export type YoutubeRecord = { videoId: string; publishAt: string; uploadedAt: string; captions: boolean | string; thumbnail: boolean | string; status: Record<string, unknown> };

type ItemPayload = { media?: { videoKey?: string; coverKey?: string }; youtube?: YoutubeRecord };

/** The YouTube publish step: the first publish/schedule step that is not the Facebook one. */
export function ytStep<T extends { stepKey: string; label: string; position: number }>(steps: T[]): T | undefined {
  return [...steps].filter((s) => (/publish|schedul/i.test(s.label) || /^(R14|H3|P4)$/.test(s.stepKey)) && !/facebook/i.test(s.label)).sort((a, b) => a.position - b.position)[0];
}

/** Pure gate (tested): why this item may not be published yet, or null. */
export function publishBlocker(
  item: { template: string | null; payload: unknown },
  steps: Pick<WorkItemStepRow, "stepKey" | "label" | "owner" | "done" | "na" | "doneBy" | "position">[],
  input: Pick<PublishInput, "title" | "description" | "publishAt">,
  now = new Date(),
): string | null {
  if (!item.template || !PUBLISH_TEMPLATES.has(item.template)) return "Only video production items (auto_reel, youtube_video, auto_publish) can be published.";
  const p = (item.payload ?? {}) as ItemPayload;
  if (p.youtube?.videoId) return `Already uploaded as ${p.youtube.videoId}; refusing a second upload.`;
  if (!p.media?.videoKey) return "No finished film is attached to this item.";
  const pub = ytStep(steps);
  if (!pub) return "This item has no publish step.";
  if (pub.done) return `The publish step ${pub.stepKey} is already done.`;
  const owner = steps.filter((s) => s.owner === "arif" && s.position < pub.position);
  if (!owner.length) return "This item has no owner approval step.";
  const unapproved = owner.filter((s) => !(s.done && (s.doneBy === "arif" || s.doneBy === "manual")));
  if (unapproved.length) return `Waiting for your approval in the CRM (${unapproved.map((s) => s.stepKey).join(", ")}).`;
  const open = steps.filter((s) => s.position < pub.position && !s.done && !s.na);
  if (open.length) return `Earlier steps are not finished: ${open.map((s) => s.stepKey).join(", ")}.`;
  const at = Date.parse(input.publishAt);
  if (!Number.isFinite(at)) return "publishAt is not a valid date-time.";
  if (at - now.getTime() < MIN_LEAD_MS) return "publishAt must be at least 15 minutes from now.";
  if (at - now.getTime() > MAX_LEAD_MS) return "publishAt must be within 60 days.";
  const t = input.title.trim();
  if (!t || t.length > 100 || /[<>]/.test(t)) return "The title must be 1-100 characters without < or >.";
  if (input.description.length > 5000 || /[<>]/.test(input.description)) return "The description must be at most 5000 characters without < or >.";
  return null;
}

async function ytJson<T>(url: string, token: string, init: RequestInit, timeoutMs = 30_000): Promise<{ status: number; body: T; headers: Headers }> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  } catch {
    throw new CrmError("Could not reach YouTube. Try again.");
  }
  const body = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, body, headers: res.headers };
}
const errText = (b: unknown, status: number) => {
  const e = (b as { error?: { message?: string; errors?: { reason?: string }[] } })?.error;
  return `${e?.errors?.[0]?.reason ? `${e.errors[0].reason}: ` : ""}${e?.message?.slice(0, 200) ?? `YouTube answered ${status}`}`;
};

async function channelToken(userId: string, workspaceId: string): Promise<{ token: string; channel: string }> {
  const c = (await listConnections(userId, { workspaceId })).find((x) => x.provider === "youtube");
  const link = c ? analyticsLink(c) : null;
  if (!c || !link) throw new CrmError("This workspace's YouTube channel is not connected with Google sign-in (Analytics → Connect).");
  const g = openGrant(link.grant);
  if (!g.scopes.includes("youtube.force-ssl")) throw new CrmError("The channel's Google access lacks the YouTube manage scope; connect it again.");
  return { token: await accessTokenFor(g), channel: link.channelTitle };
}

/** Every video on this channel's calendar (open or done, not dropped): YouTube publish time, else the scheduled time. */
export async function takenSlots(userId: string, workspaceId: string): Promise<Slotted[]> {
  const rows = await listWorkItems(userId, { workspaceId, kind: "video" });
  return rows
    // YouTube only: the same video on the Facebook Page the same day is not a second upload.
    .filter((r) => r.status !== "dropped" && (r.channel === "youtube" || /^YT\b/i.test(r.title) || !!r.template))
    .map((r) => {
      const y = (r.payload as ItemPayload | null)?.youtube?.publishAt;
      const at = y ? Date.parse(y) : r.scheduledAt ? r.scheduledAt.getTime() : NaN;
      return { id: r.id, at, reel: isReel(r), title: r.title };
    })
    .filter((t) => Number.isFinite(t.at));
}

export async function channelCadence(userId: string, workspaceId: string): Promise<Cadence> {
  return cadenceOf((await getChannelProfile(userId, workspaceId))?.cadence);
}

/** The next free publish time for this item: the channel plan's time, one upload a day, the plan's reels and long videos a week. */
export async function nextSlotFor(userId: string, itemId: string): Promise<{ at: string; reel: boolean }> {
  const item = await findWorkItem(userId, itemId);
  if (!item?.workspaceId) throw new CrmError("No item with that id (or it has no workspace).");
  const reel = isReel(item);
  const c = await channelCadence(userId, item.workspaceId);
  if ((reel ? c.reelsPerWeek : c.longPerWeek) === 0) throw new CrmError(`The channel plan has no ${reel ? "reels" : "long videos"} a week; change the plan first.`);
  const [hh, mm] = (reel ? c.reelTime : c.longTime).split(":").map(Number) as [number, number];
  const at = nextFreeSlot(await takenSlots(userId, item.workspaceId), item.id, reel, Date.now(), hh, mm, 60, c);
  if (at === null) throw new CrmError("No free slot in the next 60 days.");
  return { at: dhakaIso(at), reel };
}

async function assertFreeSlot(userId: string, item: WorkItemRow, at: number) {
  const clash = slotProblem(await takenSlots(userId, item.workspaceId!), item.id, at, isReel(item), await channelCadence(userId, item.workspaceId!));
  if (clash) throw new CrmError(`Not scheduled: ${clash} Ask youtube_next_slot for a free time.`);
}

/** Resumable upload of bytes as a video; returns the created video resource. */
async function uploadVideo(token: string, bytes: Uint8Array, meta: object): Promise<{ id: string; status: Record<string, unknown> }> {
  const init = await ytJson<unknown>(`${UPLOAD_API}/videos?uploadType=resumable&part=snippet,status`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": String(bytes.length) },
    body: JSON.stringify(meta),
  });
  const loc = init.headers.get("location");
  if (init.status !== 200 || !loc) throw new CrmError(`YouTube refused the upload: ${errText(init.body, init.status)}`);
  const put = await ytJson<{ id?: string; status?: Record<string, unknown> }>(loc, token, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: bytes as unknown as BodyInit }, 50_000);
  if (put.status >= 300 || !put.body.id) throw new CrmError(`Upload failed: ${errText(put.body, put.status)}`);
  return { id: put.body.id, status: put.body.status ?? {} };
}

async function setThumbnail(token: string, videoId: string, coverKey: string): Promise<true | string> {
  const o = await getObject(coverKey);
  if (!o) return "cover file missing";
  const r = await ytJson<unknown>(`${UPLOAD_API}/thumbnails/set?videoId=${videoId}`, token, { method: "POST", headers: { "Content-Type": o.contentType }, body: o.body as unknown as BodyInit });
  return r.status < 300 ? true : errText(r.body, r.status);
}

async function addCaptions(token: string, videoId: string, srt: string, language: string): Promise<true | string> {
  const b = `cap${Date.now()}`;
  const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ snippet: { videoId, language, name: "", isDraft: false } })}\r\n--${b}\r\nContent-Type: application/octet-stream\r\n\r\n${srt}\r\n--${b}--`;
  const r = await ytJson<unknown>(`${UPLOAD_API}/captions?uploadType=multipart&part=snippet`, token, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${b}` }, body });
  return r.status < 300 ? true : errText(r.body, r.status);
}

async function videoStatus(token: string, id: string): Promise<Record<string, unknown>> {
  const r = await ytJson<{ items?: { status?: Record<string, unknown> }[] }>(`${DATA_API}/videos?part=status&id=${id}`, token, { method: "GET" });
  return r.body.items?.[0]?.status ?? {};
}

export async function publishItemToYoutube(userId: string, itemId: string, input: PublishInput, by: "hermes" | "mcp" = "mcp"): Promise<YoutubeRecord> {
  const item = await findWorkItem(userId, itemId);
  if (!item) throw new CrmError("No item with that id.");
  const steps = await listSteps(userId, itemId);
  const block = publishBlocker(item, steps, input);
  if (block) throw new CrmError(`Not published: ${block}`);
  const p = item.payload as ItemPayload;
  const videoKey = p.media!.videoKey!;
  if (!ownsProductionKey(userId, videoKey)) throw new CrmError("The film is not in this account's storage.");
  if (!item.workspaceId) throw new CrmError("The item has no workspace (channel).");
  await assertFreeSlot(userId, item, Date.parse(input.publishAt));
  const { token } = await channelToken(userId, item.workspaceId);
  const film = await getObject(videoKey);
  if (!film) throw new CrmError("The film file is gone from storage.");
  const publishAt = new Date(input.publishAt).toISOString();
  const lang = input.language ?? "en";
  const v = await uploadVideo(token, film.body, {
    snippet: { title: input.title.trim(), description: input.description, tags: input.tags.slice(0, 30), categoryId: input.categoryId ?? "27", defaultLanguage: lang, defaultAudioLanguage: lang },
    status: { privacyStatus: "private", publishAt, selfDeclaredMadeForKids: false, containsSyntheticMedia: true, embeddable: true, license: "youtube" },
  });
  // Record the upload before the optional extras, so a retry can never upload twice.
  const rec: YoutubeRecord = { videoId: v.id, publishAt, uploadedAt: new Date().toISOString(), captions: false, thumbnail: false, status: v.status };
  // The calendar date and the video id (the "went public" check reads externalId) go on the item too.
  await updateWorkItem(userId, itemId, { payload: { ...p, youtube: rec }, scheduledAt: new Date(publishAt), externalId: v.id, externalUrl: `https://youtu.be/${v.id}` });
  rec.captions = input.captionsSrt ? await addCaptions(token, v.id, input.captionsSrt, lang) : false;
  rec.thumbnail = p.media?.coverKey ? await setThumbnail(token, v.id, p.media.coverKey) : false;
  rec.status = await videoStatus(token, v.id).catch(() => v.status);
  await updateWorkItem(userId, itemId, { payload: { ...p, youtube: rec } });
  const pubStep = ytStep(steps)!;
  const locked = rec.status.privacyStatus === "private" && !rec.status.publishAt;
  await tickStep(userId, itemId, pubStep.stepKey, {
    note: `${locked ? "UPLOADED BUT LOCKED PRIVATE by YouTube" : "Scheduled by API"} for ${publishAt.slice(0, 16)}Z. Captions: ${rec.captions === true ? "yes" : rec.captions || "none"}. Thumbnail: ${rec.thumbnail === true ? "yes" : rec.thumbnail || "none"}.`,
    evidenceUrl: `https://youtu.be/${v.id}`,
    by,
  }, by);
  await logActivity({ userId, workspaceId: item.workspaceId, itemId, kind: "note", summary: `YouTube API: "${input.title.slice(0, 60)}" uploaded private, goes public ${publishAt.slice(0, 16)}Z`, source: "mcp" });
  return rec;
}

/**
 * Move an API-scheduled video to another time. Only while it is still private
 * and waiting (not public, more than 10 minutes before its current time); the
 * new time must be a free slot. Changes nothing else on the video.
 */
export async function rescheduleYoutube(userId: string, itemId: string, publishAtIn: string, opts: { manual?: boolean } = {}): Promise<{ videoId: string; from: string; to: string }> {
  const item = await findWorkItem(userId, itemId);
  if (!item?.workspaceId) throw new CrmError("No item with that id (or it has no workspace).");
  const p = (item.payload ?? {}) as ItemPayload;
  const y = p.youtube;
  if (!y?.videoId) throw new CrmError("This item was not uploaded by API, so there is nothing to move.");
  const at = Date.parse(publishAtIn);
  if (!Number.isFinite(at)) throw new CrmError("publishAt is not a valid date-time.");
  if (at - Date.now() < MIN_LEAD_MS) throw new CrmError("publishAt must be at least 15 minutes from now.");
  if (at - Date.now() > MAX_LEAD_MS) throw new CrmError("publishAt must be within 60 days.");
  if (!opts.manual) await assertFreeSlot(userId, item, at);
  const { token } = await channelToken(userId, item.workspaceId);
  const cur = await videoStatus(token, y.videoId);
  const curAt = typeof cur.publishAt === "string" ? Date.parse(cur.publishAt) : NaN;
  if (cur.privacyStatus !== "private" || !Number.isFinite(curAt)) throw new CrmError(`Not moved: the video is ${String(cur.privacyStatus ?? "unknown")} and not waiting for a publish time.`);
  if (curAt - Date.now() < 10 * 60_000) throw new CrmError("Not moved: it goes public within 10 minutes.");
  const publishAt = new Date(at).toISOString();
  const r = await ytJson<{ status?: Record<string, unknown> }>(`${DATA_API}/videos?part=status`, token, {
    method: "PUT",
    headers: { "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({
      id: y.videoId,
      status: { privacyStatus: "private", publishAt, selfDeclaredMadeForKids: false, containsSyntheticMedia: true, embeddable: cur.embeddable ?? true, license: cur.license ?? "youtube", publicStatsViewable: cur.publicStatsViewable ?? true },
    }),
  });
  if (r.status >= 300) throw new CrmError(`YouTube refused the new time: ${errText(r.body, r.status)}`);
  const from = new Date(curAt).toISOString();
  // The update's own answer: a read right after it can still show the old time for a minute.
  const status = r.body.status ?? { privacyStatus: "private", publishAt };
  await updateWorkItem(userId, itemId, { payload: { ...p, youtube: { ...y, publishAt, status } }, scheduledAt: new Date(at), externalId: y.videoId, externalUrl: `https://youtu.be/${y.videoId}` });
  await logActivity({ userId, workspaceId: item.workspaceId, itemId, kind: "note", summary: `YouTube API: moved "${item.title.slice(0, 60)}" from ${dhakaIso(curAt).slice(0, 16)} to ${dhakaIso(at).slice(0, 16)} Dhaka`, source: "mcp" });
  return { videoId: y.videoId, from, to: String(status.publishAt ?? publishAt) };
}

/**
 * One-off check of what YouTube does with an API upload from this Google
 * project: uploads a short test clip (R2 key under production/<user>/probe/)
 * as unlisted, reads its status back, then deletes it unless keep is set.
 */
export async function probeYoutubeUpload(userId: string, workspaceRef: string, clipKey: string, keep = false): Promise<{ videoId: string; asked: string; status: Record<string, unknown>; deleted: boolean }> {
  const ws = await findWorkspace(userId, workspaceRef);
  if (!ws) throw new CrmError(`No workspace "${workspaceRef}".`);
  if (!clipKey.startsWith(`production/${userId}/probe/`)) throw new CrmError("The probe clip must be under production/<your id>/probe/.");
  const clip = await getObject(clipKey);
  if (!clip) throw new CrmError("Probe clip not found.");
  if (clip.body.length > 5_000_000) throw new CrmError("The probe clip must be under 5 MB.");
  const { token } = await channelToken(userId, ws.id);
  const v = await uploadVideo(token, clip.body, {
    snippet: { title: "API upload test (will be deleted)", description: "Automatic test of the upload path. Deleted right after.", categoryId: "22" },
    status: { privacyStatus: "unlisted", selfDeclaredMadeForKids: false, containsSyntheticMedia: true },
  });
  await new Promise((r) => setTimeout(r, 4000));
  const status = await videoStatus(token, v.id).catch(() => v.status);
  let deleted = false;
  if (!keep) {
    const d = await fetch(`${DATA_API}/videos?id=${v.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    deleted = !!d && d.status === 204;
  }
  await logActivity({ userId, workspaceId: ws.id, kind: "note", summary: `YouTube API probe: test clip ${v.id} came back ${String(status.privacyStatus)} (asked unlisted)${deleted ? ", deleted" : ""}`, source: "mcp" });
  return { videoId: v.id, asked: "unlisted", status, deleted };
}
