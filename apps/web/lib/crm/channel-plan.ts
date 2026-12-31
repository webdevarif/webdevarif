import "server-only";

import { z } from "zod";

import {
  findWorkspace,
  getChannelProfile,
  listChannelProfiles,
  listChannelVideos,
  listConnections,
  listIdeas,
  type ChannelIdeaRow,
  listVideoStats,
  logActivity,
  saveChannelProfile,
  setVideoNiche,
  type ChannelProfilePatch,
  type ChannelProfileRow,
  type ConnectionRow,
  type WorkspaceRow,
} from "@kit/database";

import { askJson } from "@/lib/leads/qualify";

import { analyticsLink, analyticsSummary, TRAFFIC_LABEL, type AnalyticsSummary } from "./youtube-analytics";

import { addDays, maskPhone, nicheReport, phoneKey, phoneLedger, videoGrowth, type NicheRow, type PhoneUsage, type VideoGrowth } from "./channel-growth";
import { CrmError } from "./service";
import { ownKey } from "@/lib/youtube-tools/sources";

import { dayKey, resolveChannel } from "./youtube";
import { cadenceOf, cadenceText } from "./cadence";

/**
 * A YouTube channel workspace's plan: its profile (role, audience, promise,
 * micro-niches, phone ledger), each video's 48-hour and 7-day views, and the
 * weekly micro-niche verdict. Shared by the Analytics tab and the MCP tools.
 */

export const ROLES = ["core", "lab", "paused"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = { core: "Core channel", lab: "Lab (testing an audience)", paused: "Paused" };

export type ChannelPlan = {
  workspace: { id: string; name: string; slug: string };
  profile: ChannelProfileRow | null;
  youtube: { connectionId: string; label: string | null } | null;
  facebookPages: string[];
  videos: VideoGrowth[];
  /** Who set each video's micro-niche: "owner" | "mcp" | "ai" (by video id). */
  nicheSource: Record<string, string | null>;
  report: { rows: NicheRow[]; channelMedian: Record<"short" | "long", number | null> };
  phone: PhoneUsage | null;
  trackedSince: string | null;
  analytics: { connected: boolean; email: string | null; syncedAt: string | null; lastError: string | null; summary: AnalyticsSummary | null };
  ideas: ChannelIdeaRow[];
};

async function wsOf(userId: string, workspace: string): Promise<WorkspaceRow> {
  const ws = await findWorkspace(userId, workspace);
  if (!ws) throw new CrmError(`No workspace "${workspace}".`);
  return ws;
}

/** Everything the plan view needs, from the database only (no YouTube call). */
export async function loadChannelPlan(userId: string, ws: WorkspaceRow, connections?: ConnectionRow[]): Promise<ChannelPlan> {
  const conns = connections ?? (await listConnections(userId, { workspaceId: ws.id }));
  const yt = conns.find((c) => c.provider === "youtube") ?? null;
  const profile = await getChannelProfile(userId, ws.id);
  const today = dayKey();
  let videos: VideoGrowth[] = [];
  const nicheSource: Record<string, string | null> = {};
  let trackedSince: string | null = null;
  if (yt) {
    const rows = await listChannelVideos(yt.id);
    const stats = await listVideoStats(yt.id, addDays(today, -400));
    trackedSince = stats[0]?.day ?? null;
    const by = new Map<string, { day: string; views: number }[]>();
    for (const s of stats) by.set(s.videoId, [...(by.get(s.videoId) ?? []), { day: s.day, views: s.views }]);
    for (const r of rows) nicheSource[r.videoId] = r.nicheSource;
    videos = rows.map((r) => {
      const pts = by.get(r.videoId) ?? [];
      return videoGrowth(
        { videoId: r.videoId, title: r.title, publishedAt: r.publishedAt.toISOString(), durationSec: r.durationSec, vertical: r.vertical, microNiche: r.microNiche, views: pts.at(-1)?.views ?? 0, avgViewPct: r.avgViewPct },
        pts,
        today,
      );
    });
  }
  let phone: PhoneUsage | null = null;
  if (profile?.phoneLabel) {
    const all = await listChannelProfiles(userId);
    const ledger = phoneLedger(
      all.filter((p) => p.phoneLabel && p.phoneVerifiedOn).map((p) => ({ phoneLabel: p.phoneLabel!, channel: p.workspaceName, verifiedOn: p.phoneVerifiedOn! })),
      today,
    );
    phone = ledger.find((l) => phoneKey(l.phoneLabel) === phoneKey(profile.phoneLabel!)) ?? null;
  }
  const link = yt ? analyticsLink(yt) : null;
  return {
    workspace: { id: ws.id, name: ws.name, slug: ws.slug },
    analytics: { connected: !!link, email: link?.email ?? null, syncedAt: link?.syncedAt ?? null, lastError: link?.lastError ?? null, summary: yt ? analyticsSummary(yt) : null },
    ideas: await listIdeas(userId, ws.id, ["new", "saved"], 30),
    profile,
    youtube: yt ? { connectionId: yt.id, label: yt.label } : null,
    facebookPages: conns.filter((c) => c.provider === "facebook").map((c) => c.label ?? "Facebook Page"),
    videos,
    nicheSource,
    report: nicheReport(videos),
    phone,
    trackedSince,
  };
}

export async function channelPlanBySlug(userId: string, workspace: string): Promise<ChannelPlan> {
  return loadChannelPlan(userId, await wsOf(userId, workspace));
}

export const ProfileInput = z.object({
  role: z.enum(ROLES).optional(),
  audience: z.string().trim().max(300).nullable().optional(),
  language: z.string().trim().max(16).nullable().optional(),
  promise: z.string().trim().max(300).nullable().optional(),
  microNiches: z.array(z.object({ key: z.string().trim().min(1).max(40), label: z.string().trim().min(1).max(60) })).max(20).optional(),
  competitors: z.array(z.object({ id: z.string().regex(/^UC[A-Za-z0-9_-]{22}$/), title: z.string().trim().min(1).max(120) })).max(15).optional(),
  phoneLabel: z.string().trim().max(60).nullable().optional(),
  phoneVerifiedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  cadence: z
    .object({
      reelsPerWeek: z.number().int().min(0).max(21),
      longPerWeek: z.number().int().min(0).max(7),
      reelTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      longTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    })
    .partial()
    .optional()
    .describe("Posting plan: reels and long videos a week and their Dhaka times (HH:MM). Fields left out stay as they are."),
});
export type ProfileInputT = z.infer<typeof ProfileInput>;

/** Saves the profile. A phone label is always masked; a phone date without a label is refused. */
export async function updateChannelProfile(userId: string, ws: WorkspaceRow, input: ProfileInputT, source: "manual" | "mcp"): Promise<ChannelProfileRow> {
  const v = ProfileInput.parse(input);
  const patch: ChannelProfilePatch = {};
  if (v.role !== undefined) patch.role = v.role;
  if (v.audience !== undefined) patch.audience = v.audience || null;
  if (v.language !== undefined) patch.language = v.language || null;
  if (v.promise !== undefined) patch.promise = v.promise || null;
  if (v.microNiches !== undefined) {
    const seen = new Set<string>();
    patch.microNiches = v.microNiches.filter((n) => (seen.has(n.key) ? false : (seen.add(n.key), true)));
  }
  if (v.competitors !== undefined) {
    const seen = new Set<string>();
    patch.competitors = v.competitors.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
  }
  if (v.phoneLabel !== undefined) patch.phoneLabel = v.phoneLabel ? maskPhone(v.phoneLabel) : null;
  if (v.phoneVerifiedOn !== undefined) patch.phoneVerifiedOn = v.phoneVerifiedOn || null;
  if (v.notes !== undefined) patch.notes = v.notes || null;
  const before = await getChannelProfile(userId, ws.id);
  if (v.cadence !== undefined) patch.cadence = { ...cadenceOf(before?.cadence), ...v.cadence };
  const label = patch.phoneLabel !== undefined ? patch.phoneLabel : before?.phoneLabel;
  const day = patch.phoneVerifiedOn !== undefined ? patch.phoneVerifiedOn : before?.phoneVerifiedOn;
  if (day && !label) throw new CrmError("Give the phone label (operator and last digits) with the verification date.");
  const row = await saveChannelProfile(userId, ws.id, patch);
  await logActivity({ userId, workspaceId: ws.id, kind: "channel_plan", summary: `Channel plan updated: ${Object.keys(patch).join(", ")}`, source });
  return row;
}

/** Tags one video; the key must be one of the channel's micro-niches (or null to clear). */
export async function tagVideo(userId: string, ws: WorkspaceRow, videoId: string, microNiche: string | null, source: "owner" | "mcp"): Promise<void> {
  const conns = await listConnections(userId, { workspaceId: ws.id });
  const yt = conns.find((c) => c.provider === "youtube");
  if (!yt) throw new CrmError("This workspace has no YouTube channel connected.");
  if (microNiche) {
    const profile = await getChannelProfile(userId, ws.id);
    if (!profile?.microNiches.some((n) => n.key === microNiche)) throw new CrmError(`"${microNiche}" is not one of this channel's micro-niches. Add it to the channel plan first.`);
  }
  const ok = await setVideoNiche(yt.id, videoId, microNiche, source);
  if (!ok) throw new CrmError("No such video on this channel (it shows up after the next channel load).");
}

const TagSchema = z.object({ tags: z.array(z.object({ id: z.string(), niche: z.string().nullable() })) });

/**
 * Guesses the micro-niche of untagged videos from their titles with the
 * free LLM (a few per run). Never touches a tag the owner or Hermes set;
 * an unsure answer stays untagged.
 */
export async function autoTagVideos(userId: string, ws: WorkspaceRow, conn: ConnectionRow, limit = 15): Promise<number> {
  const profile = await getChannelProfile(userId, ws.id);
  const niches = profile?.microNiches ?? [];
  if (niches.length < 2) return 0;
  const untagged = (await listChannelVideos(conn.id)).filter((v) => !v.microNiche && !v.nicheSource).slice(0, limit);
  if (!untagged.length) return 0;
  const r = await askJson(
    `You sort YouTube videos of the channel "${ws.name}" into its topics. Topics (key: label): ${niches.map((n) => `${n.key}: ${n.label}`).join("; ")}.
For each video, answer the key of the one topic it is clearly about, or null when unsure or none fits. Answer JSON: {"tags": [{"id": string, "niche": string|null}]}`,
    untagged.map((v) => `${v.videoId}: ${v.title}`).join("\n"),
    TagSchema,
    0,
  );
  if (!r.ok) return 0;
  const keys = new Set(niches.map((n) => n.key));
  let n = 0;
  for (const t of r.data.tags) {
    if (!t.niche || !keys.has(t.niche) || !untagged.some((v) => v.videoId === t.id)) continue;
    if (await setVideoNiche(conn.id, t.id, t.niche, "ai")) n += 1;
  }
  return n;
}

/** A plain-text weekly summary for MCP and digests. */
export function planSummary(p: ChannelPlan, nicheLabel: (k: string | null) => string): string {
  const lines = [
    `${p.workspace.name} (${p.profile ? (p.profile.role as string) : "no plan yet"})${p.profile?.promise ? ` · promise: ${p.profile.promise}` : ""}`,
    p.profile?.audience ? `audience: ${p.profile.audience}${p.profile.language ? ` · language ${p.profile.language}` : ""}` : null,
    `micro-niches: ${p.profile?.microNiches.map((n) => n.label).join(", ") || "none set"}`,
    `Facebook Pages: ${p.facebookPages.join(", ") || "none connected"}`,
    `posting plan: ${cadenceText(cadenceOf(p.profile?.cadence))}${p.profile && Object.keys(p.profile.cadence ?? {}).length ? "" : " (default; not set yet)"}`,
    p.phone
      ? `phone ${p.phone.phoneLabel}: ${p.phone.inLastYear}/2 channels in the last 12 months${p.phone.full ? `, full until ${p.phone.nextFreeOn}` : ""}`
      : p.profile?.phoneLabel
        ? `phone ${p.profile.phoneLabel}: no verification date`
        : "phone: not recorded",
    p.profile?.notes ? `rules:\n${p.profile.notes}` : null,
    `competitors watched: ${p.profile?.competitors.map((c) => c.title).join(", ") || "none"} · open ideas: ${p.ideas.length}`,
    p.analytics.connected
      ? `YouTube Analytics: connected${p.analytics.syncedAt ? `, synced ${p.analytics.syncedAt.slice(0, 16)}` : ""}${p.analytics.lastError ? ` (last error: ${p.analytics.lastError})` : ""}`
      : "YouTube Analytics: not connected (retention and traffic sources unknown)",
    p.analytics.summary
      ? `last 28 days: ${p.analytics.summary.views} views, ${p.analytics.summary.minutes} min watched, +${p.analytics.summary.subsGained}/-${p.analytics.summary.subsLost} subs; traffic: ${p.analytics.summary.traffic
          .slice(0, 5)
          .map((t) => `${TRAFFIC_LABEL[t.source] ?? t.source} ${t.views}`)
          .join(", ")}`
      : null,
    `tracked since: ${p.trackedSince ?? "not yet"} · videos: ${p.videos.length}`,
    `channel median (7-day views, or lifetime for older videos): long ${p.report.channelMedian.long ?? "–"}, shorts ${p.report.channelMedian.short ?? "–"}`,
    ...p.report.rows.map(
      (r) =>
        `- ${nicheLabel(r.microNiche)} [${r.format}] ${r.videos} video(s), median ${r.median ?? "–"}${r.ratio != null ? ` (${r.ratio.toFixed(2)}x channel)` : ""}${r.measured ? "" : " (rough: lifetime views)"}${r.retention != null ? `, watched ${r.retention}%` : ""} → ${r.verdict}`,
    ),
  ];
  return lines.filter(Boolean).join("\n");
}

/** Turns @handles, links or UC ids into { id, title } with the owner's own key (1 unit each). Unknown ones are reported, not saved. */
export async function resolveCompetitors(userId: string, refs: string[]): Promise<{ ok: { id: string; title: string }[]; failed: string[] }> {
  const key = await ownKey(userId).catch(() => null);
  if (!key) throw new CrmError("Connect a YouTube channel in the CRM first: competitor lookups use its API key.");
  const ok: { id: string; title: string }[] = [];
  const failed: string[] = [];
  for (const raw of refs.map((r) => r.trim()).filter(Boolean).slice(0, 15)) {
    try {
      const m = raw.match(/(UC[A-Za-z0-9_-]{22})/);
      const info = await resolveChannel(key, m ? m[1]! : raw);
      ok.push({ id: info.channelId, title: info.title });
    } catch {
      failed.push(raw);
    }
  }
  return { ok, failed };
}
