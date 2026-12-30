/**
 * One status for every video, used on every page (Production, board, calendar,
 * Home): where it is in the line, in words the owner reads at a glance.
 * Pure: the caller passes the item and its steps.
 */

import { dhakaDay, dhakaWeek, isReelItem } from "./youtube-slots";

export type Stage = "queued" | "making" | "review" | "waiting" | "publishing" | "scheduled" | "live" | "failed";

export const STAGES: Record<Stage, { label: string; tone: "neutral" | "orange" | "amber" | "rose" | "green" | "sky" }> = {
  queued: { label: "Queued", tone: "neutral" },
  making: { label: "AI making", tone: "orange" },
  review: { label: "AI review", tone: "amber" },
  waiting: { label: "Waiting for you", tone: "sky" },
  publishing: { label: "Publishing", tone: "orange" },
  scheduled: { label: "Scheduled", tone: "green" },
  live: { label: "Live", tone: "green" },
  failed: { label: "Failed", tone: "rose" },
};

/** Posting days: days (Dhaka) with at least one post scheduled or out; the networks of one day count once. */
export function postingDays(items: (StageItem & { kind?: string })[], now = new Date()): Out[] {
  const days = new Map<string, number>();
  for (const it of items) {
    if (it.status === "dropped" || !it.scheduledAt || it.kind !== "post") continue;
    const st = videoStage(it, [], now);
    if (st !== "scheduled" && st !== "live" && st !== "publishing") continue;
    const d = dhakaDay(it.scheduledAt.getTime());
    if (!days.has(d)) days.set(d, it.scheduledAt.getTime());
  }
  return [...days.values()].map((at) => ({ at, reel: true }));
}

export type StageItem = {
  title: string;
  status: string;
  template: string | null;
  publishStatus: string | null;
  scheduledAt: Date | null;
  externalUrl?: string | null;
  externalId?: string | null;
  notes?: string | null;
};

/** Uploaded and waiting for its time on the platform: a video id, or the agent's "Scheduled in YouTube Studio / Meta Business Suite" note. */
const onPlatform = (it: StageItem) => !!(it.externalUrl || it.externalId) || /^Scheduled in (YouTube Studio|Meta Business Suite)\b/m.test(it.notes ?? "");
export type StageStep = { stepKey: string; phase: string; label: string; owner: string; position: number; done: boolean; na: boolean; startedAt: Date | null; note?: string | null };

const open = (s: StageStep) => !s.done && !s.na;
const ordered = (steps: StageStep[]) => [...steps].sort((a, b) => a.position - b.position);

/** The first step that is not finished, or null. */
export function nextStep(steps: StageStep[]): StageStep | null {
  return ordered(steps).find(open) ?? null;
}

export function videoStage(item: StageItem, steps: StageStep[], now = new Date()): Stage | null {
  if (item.status === "dropped") return null;
  if (item.publishStatus === "failed") return "failed";
  if (item.publishStatus === "published") return "live";
  const future = !!item.scheduledAt && item.scheduledAt.getTime() > now.getTime();
  // A post (or video) the server will publish by itself at its time.
  if (item.publishStatus === "scheduled" && item.status !== "done") return future ? "scheduled" : "publishing";
  const n = steps.length ? nextStep(steps) : null;
  if (item.status === "done" || (steps.length && !n)) return future ? "scheduled" : "live";
  if (!steps.length) {
    if (onPlatform(item)) return future ? "scheduled" : "live";
    return item.status === "doing" ? "making" : "queued";
  }
  if (n!.stepKey === "R14" || n!.stepKey === "H3" || /publish|schedul/i.test(n!.label) && n!.owner !== "arif") return "publishing";
  if (n!.owner === "arif") return "waiting";
  if (n!.owner === "argus" || n!.owner === "lexi" || /review/i.test(n!.phase)) return "review";
  if (!steps.some((s) => s.done || s.na || s.startedAt)) return "queued";
  return "making";
}

export type PhaseChip = { name: string; state: "done" | "running" | "waiting" | "todo" };

/** Steps folded into their phases ("Idea", "Research", ... "Publish") for a one-line progress strip. */
export function phaseChips(steps: StageStep[]): PhaseChip[] {
  const out: (PhaseChip & { steps: StageStep[] })[] = [];
  for (const s of ordered(steps)) {
    const name = s.phase.replace(/^[\dA-Z]+\.\s*/, "");
    const last = out[out.length - 1];
    if (last && last.name === name) last.steps.push(s);
    else out.push({ name, state: "todo", steps: [s] });
  }
  const first = nextStep(steps);
  return out.map(({ name, steps: ss }) => {
    const state: PhaseChip["state"] = ss.every((s) => !open(s))
      ? "done"
      : ss.some((s) => s.startedAt && open(s))
        ? "running"
        : first && ss.includes(first) && first.owner === "arif"
          ? "waiting"
          : "todo";
    return { name, state };
  });
}

const dur = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return m < 1 ? "just now" : m < 90 ? `${m}m` : `${Math.round(m / 60)}h`;
};

/** One plain line: what is happening now. */
export function statusLine(stage: Stage, steps: StageStep[], item: StageItem, now = new Date(), fmt: (d: Date) => string = (d) => d.toISOString().slice(0, 16)): string {
  const n = nextStep(steps);
  const running = ordered(steps).find((s) => s.startedAt && open(s));
  switch (stage) {
    case "queued":
      return item.scheduledAt ? `Planned for ${fmt(item.scheduledAt)}; nothing made yet` : "In the queue; the AI starts it when a slot frees up";
    case "making":
    case "review":
      if (running) return `${stage === "review" ? "Reviewer AI" : "AI"} working: ${running.label} · ${dur(now.getTime() - running.startedAt!.getTime())}`;
      return n ? `Next: ${n.label}` : "Working";
    case "waiting":
      return "Ready. Watch it and approve, or ask for changes";
    case "publishing":
      return "Approved. The AI is uploading it and picking the time";
    case "scheduled":
      return item.scheduledAt ? `Goes public ${fmt(item.scheduledAt)}` : "Scheduled";
    case "live":
      return item.scheduledAt ? `Went public ${fmt(item.scheduledAt)}` : "Public";
    case "failed":
      return "Posting failed. Hermes will look at it";
  }
}

/** "YT Short · swipe01r · Debit swipe fee" -> "Debit swipe fee"; drops "(working title)". */
export function shortTitle(title: string): string {
  const parts = title.split(" · ").map((p) => p.trim());
  const t = parts.length >= 3 && /^(YT|FB|IG)\b/i.test(parts[0]!) ? parts.slice(2).join(" · ") : parts.length === 2 && /^(YT|FB|IG)\b/i.test(parts[0]!) ? parts[1]! : title;
  return t.replace(/\s*\(working title\)\s*$/i, "").replace(/^EP\d+\s*·\s*/i, "");
}

/** Reel/short: the automatic reel template, a title saying Short/Reel, or a daily code like "D04". */
export const isReel = (it: { template: string | null; title: string }) => isReelItem(it) || /·\s*D\d{2,}\b/.test(it.title);

export type WeekCount = { reels: number; long: number; week: string };

/** Videos going out (scheduled or live), one entry per video: a YouTube and a Facebook copy on the same day count once. */
export type Out = { at: number; reel: boolean; vid?: string | null };

const vidOf = (it: StageItem) =>
  (it.externalId && /^[A-Za-z0-9_-]{11}$/.test(it.externalId) ? it.externalId : null) ?? it.externalUrl?.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/)([A-Za-z0-9_-]{11})/)?.[1] ?? null;

export function outgoing(items: (StageItem & { kind?: string })[], now = new Date()): Out[] {
  const seen = new Set<string>();
  const out: Out[] = [];
  for (const it of items) {
    if (it.status === "dropped" || !it.scheduledAt || (it.kind && it.kind !== "video")) continue;
    const st = videoStage(it, [], now);
    if (st !== "scheduled" && st !== "live") continue;
    const key = `${shortTitle(it.title).toLowerCase()}|${dhakaDay(it.scheduledAt.getTime())}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ at: it.scheduledAt.getTime(), reel: isReel(it), vid: vidOf(it) });
  }
  return out;
}

/**
 * What went out is read from the channel itself when it is connected (videos uploaded by hand in Studio have no
 * CRM item); what is still to come is read from the CRM schedule. A past CRM video missing from the channel list
 * (the daily sync has not seen it yet) still counts.
 */
export function withChannel(crm: Out[], channel: Out[] | null, now = Date.now()): Out[] {
  if (!channel) return crm;
  const ids = new Set(channel.map((v) => v.vid).filter(Boolean));
  return [...channel.filter((v) => v.at <= now), ...crm.filter((o) => o.at > now || (!!o.vid && !ids.has(o.vid)))];
}

/**
 * Videos going out in the Dhaka week (Mon-Sun) of `now`, scheduled or live.
 * One video posted to YouTube and Facebook counts once (same short title, same day).
 */
export function weekCount(items: (StageItem & { kind?: string })[], now = new Date()): WeekCount {
  const week = dhakaWeek(now.getTime());
  const seen = new Set<string>();
  let reels = 0;
  let long = 0;
  for (const it of items) {
    if (it.status === "dropped" || !it.scheduledAt || (it.kind && it.kind !== "video")) continue;
    if (dhakaWeek(it.scheduledAt.getTime()) !== week) continue;
    const st = videoStage(it, [], now);
    if (st !== "scheduled" && st !== "live") continue;
    const key = `${shortTitle(it.title).toLowerCase()}|${dhakaDay(it.scheduledAt.getTime())}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (isReel(it)) reels += 1;
    else long += 1;
  }
  return { reels, long, week };
}
