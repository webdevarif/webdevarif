import "server-only";

import { getChannelProfile, listChannelVideos, listConnections, listSteps, listWorkItems, listWorkspaces, type WorkItemRow, type WorkItemStepRow, type WorkspaceRow } from "@kit/database";

import { hasTab } from "./workspace-types";
import { cadenceOf, progress, type Cadence, type Progress } from "./cadence";
import { formatOf } from "./channel-growth";
import { isReel, outgoing, postingDays, videoStage, weekCount, withChannel, type Stage, type WeekCount } from "./production";

/**
 * What a channel's production line looks like right now: every video that is
 * queued, being made, waiting for the owner, scheduled or went out in the last
 * week, each with its one status. Used by the Production tab and Home.
 */

export type ProductionEntry = { item: WorkItemRow; steps: WorkItemStepRow[]; stage: Stage; reel: boolean; hasFilm: boolean; hasCover: boolean };
export type Production = {
  entries: ProductionEntry[];
  by: Record<Stage, ProductionEntry[]>;
  week: WeekCount;
  /** video: a YouTube channel (reels and long videos); post: a workspace whose line is social posts (posting days). */
  unit: "video" | "post";
  cadence: Cadence;
  progress: Progress;
  next: ProductionEntry | null;
  alerts: WorkItemRow[];
};

const DAY = 86_400_000;

export async function loadProduction(userId: string, ws: Pick<WorkspaceRow, "id"> & { type?: string | null }, now = new Date()): Promise<Production> {
  const all = await listWorkItems(userId, { workspaceId: ws.id, limit: 1000 });
  const unit: Production["unit"] = !ws.type || ws.type === "youtube" ? "video" : "post";
  // Reminder-only routines ("Routine: ...") are not production.
  const videos = all.filter((i) => (unit === "video" ? i.kind === "video" : i.kind === "post" || i.kind === "video") && i.status !== "dropped" && !/^Routine:/i.test(i.title));
  // Old live videos are history (Analytics); keep a week of them here.
  const recent = videos.filter((i) => !(i.status === "done" && i.scheduledAt && i.scheduledAt.getTime() < now.getTime() - 7 * DAY) && !(i.status === "done" && !i.scheduledAt));
  const entries: ProductionEntry[] = [];
  for (const item of recent) {
    const steps = item.template ? await listSteps(userId, item.id) : [];
    const stage = videoStage(item, steps, now);
    if (!stage) continue;
    const media = (item.payload as { media?: { videoKey?: string; coverKey?: string } } | null)?.media;
    entries.push({ item, steps, stage, reel: item.kind === "post" ? false : isReel(item), hasFilm: !!media?.videoKey, hasCover: !!media?.coverKey });
  }
  const by = { queued: [], making: [], review: [], waiting: [], publishing: [], scheduled: [], live: [], failed: [] } as Record<Stage, ProductionEntry[]>;
  for (const e of entries) by[e.stage].push(e);
  const t = (e: ProductionEntry) => e.item.scheduledAt?.getTime() ?? e.item.createdAt.getTime();
  for (const k of Object.keys(by) as Stage[]) by[k].sort((a, b) => (k === "live" ? t(b) - t(a) : t(a) - t(b)));
  const alerts = all.filter((i) => i.kind === "task" && (i.status === "todo" || i.status === "doing") && i.title.startsWith("⚠"));
  const stored = (await getChannelProfile(userId, ws.id))?.cadence;
  // A post workspace's default plan is one posting day a day.
  const cadence = cadenceOf(unit === "post" && !Object.keys(stored ?? {}).length ? { reelsPerWeek: 7, longPerWeek: 0, reelTime: "10:00" } : stored);
  const yt = unit === "video" ? (await listConnections(userId, { workspaceId: ws.id })).find((c) => c.provider === "youtube") : undefined;
  const channel = yt
    ? (await listChannelVideos(yt.id)).filter((v) => v.publishedAt.getTime() > now.getTime() - 40 * DAY).map((v) => ({ at: v.publishedAt.getTime(), reel: formatOf(v.durationSec, v.vertical) === "short", vid: v.videoId }))
    : null;
  const out = unit === "post" ? postingDays(videos, now) : withChannel(outgoing(videos, now), channel, now.getTime());
  return { entries, by, week: weekCount(videos, now), unit, cadence, progress: progress(out, cadence, now.getTime()), next: by.scheduled[0] ?? null, alerts };
}

export type MachineRow = { ws: WorkspaceRow; p: Production };

/** One row per channel workspace for Home's "Content machine". */
export async function loadMachine(userId: string, now = new Date()): Promise<MachineRow[]> {
  const wss = (await listWorkspaces(userId)).filter((w) => w.status === "active" && hasTab(w.type, "production"));
  const rows: MachineRow[] = [];
  for (const ws of wss) {
    const p = await loadProduction(userId, ws, now);
    // A workspace with no production line at all (no videos, no posts) stays off Home.
    if (ws.type === "youtube" || p.entries.length || p.progress.month.reels.done) rows.push({ ws, p });
  }
  return rows;
}
