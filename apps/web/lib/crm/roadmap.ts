import "server-only";

import {
  chapterTaskCounts,
  findRelease,
  findTrack,
  insertRelease,
  listChapters,
  listReleases,
  listTracks,
  logActivity,
  releaseVersions,
  updateRelease,
  upsertTrack,
  type ReleaseChange,
  type ReleaseEnv,
  type ReleaseLink,
  type RoadmapReleaseRow,
  type RoadmapScope,
  type WorkspaceRow,
} from "@kit/database";

import { CrmError, requireWorkspace } from "./service";

export const RELEASE_ENVS: ReleaseEnv[] = ["planned", "beta", "production", "rolled_back"];
export const DEFAULT_TRACKS = ["Shopify app", "Admin dashboard", "API and MCP", "Website", "Docs", "Marketing", "Infrastructure"];
const TRACK_COLORS = ["orange", "sky", "emerald", "amber", "teal", "rose", "slate"];

type Source = "manual" | "mcp" | "hermes";
const actSource = (s: Source) => (s === "manual" ? "manual" : s === "hermes" ? "hermes" : "mcp");

export async function roadmapScope(userId: string, workspace: string): Promise<{ ws: WorkspaceRow; scope: RoadmapScope }> {
  const ws = await requireWorkspace(userId, workspace);
  return { ws, scope: { userId, workspaceId: ws.id } };
}

export const roadmapUrl = (slug: string, tab?: string) => `https://webdevarif.com/dashboard/workspaces/${slug}/roadmap${tab ? `?tab=${tab}` : ""}`;

/** The seven default tracks, added once when a workspace's roadmap is empty. Idempotent. */
export async function ensureDefaultTracks(scope: RoadmapScope): Promise<number> {
  if ((await listTracks(scope, true)).length) return 0;
  let n = 0;
  for (const [i, name] of DEFAULT_TRACKS.entries()) {
    const r = await upsertTrack(scope, { name, color: TRACK_COLORS[i % TRACK_COLORS.length], position: i });
    if (r.created) n += 1;
  }
  return n;
}

async function trackIdOf(scope: RoadmapScope, ref?: string | null): Promise<string | null> {
  if (!ref) return null;
  const t = await findTrack(scope, ref);
  if (!t) throw new CrmError(`No track "${ref}" in this workspace. Use roadmap_tracks_list.`);
  return t.id;
}

export type ReleaseInput = {
  version: string;
  track?: string | null;
  title?: string;
  sha?: string;
  releasedOn?: string;
  env?: ReleaseEnv;
  merchantLine?: string;
  changes?: ReleaseChange[];
  links?: ReleaseLink[];
  migrations?: string;
  rollbackTo?: string;
  uncertain?: string;
};

/** Create, or return the existing one with the same version (no duplicate). */
export async function createRelease(userId: string, ws: WorkspaceRow, scope: RoadmapScope, v: ReleaseInput, source: Source, via = "manual"): Promise<{ row: RoadmapReleaseRow; created: boolean }> {
  const existing = await findRelease(scope, v.version);
  if (existing) return { row: existing, created: false };
  const env = v.env ?? "planned";
  const row = await insertRelease(scope, {
    trackId: await trackIdOf(scope, v.track),
    version: v.version,
    title: v.title ?? null,
    sha: v.sha ?? null,
    releasedOn: v.releasedOn ?? null,
    env,
    // An imported release happened on its own day, not on the day it was imported.
    envHistory: [{ env, at: via === "changelog" && v.releasedOn ? `${v.releasedOn}T00:00:00.000Z` : new Date().toISOString() }],
    merchantLine: v.merchantLine ?? null,
    changes: v.changes ?? [],
    links: v.links ?? [],
    migrations: v.migrations ?? null,
    rollbackTo: v.rollbackTo ?? null,
    uncertain: v.uncertain ?? null,
    source: via,
  });
  await logActivity({ userId, workspaceId: ws.id, kind: "release_created", summary: `Release ${row.version} (${env})${row.title ? `: ${row.title}` : ""}`, source: actSource(source) });
  return { row, created: true };
}

export async function setReleaseEnv(userId: string, ws: WorkspaceRow, scope: RoadmapScope, ref: string, env: ReleaseEnv, note: string | undefined, source: Source): Promise<RoadmapReleaseRow> {
  const cur = await findRelease(scope, ref);
  if (!cur) throw new CrmError(`No release "${ref}" in this workspace. Use release_list.`);
  if (cur.env === env) return cur;
  const at = new Date().toISOString();
  const row = await updateRelease(scope, cur.id, {
    env,
    envHistory: [...cur.envHistory, { env, at, ...(note ? { note } : {}) }],
    ...(env === "production" && !cur.releasedOn ? { releasedOn: at.slice(0, 10) } : {}),
  });
  await logActivity({ userId, workspaceId: ws.id, kind: "release_status", summary: `Release ${cur.version}: ${cur.env} → ${env}${note ? ` (${note})` : ""}`, source: actSource(source) });
  return row!;
}

// ─── CHANGELOG.md import ─────────────────────────────────────────────

export type ParsedRelease = ReleaseInput & { cards?: string; extension?: string };

/**
 * Parses the GoFitment CHANGELOG.md format:
 *   ## v2026.12.13 (190e1c40) - optional title
 *   Cards: ...
 *   Merchants see: ...
 *   Migrations to apply before promote: none.
 *   Extension: not needed.
 * Indented example blocks and the vYYYY placeholder are skipped.
 */
export function parseChangelog(md: string): ParsedRelease[] {
  const out: ParsedRelease[] = [];
  let cur: ParsedRelease | null = null;
  for (const raw of md.split(/\r?\n/)) {
    const h = raw.match(/^## (v\d{4}\.\d{2}\.\d{2}[a-z]?)\s*(?:\(([^)]*)\))?\s*(?:[-–]\s*(.+))?$/);
    if (h) {
      const [, version, shas, title] = h;
      const shaList = (shas ?? "").split(",").map((x) => x.replace(/^code\s+/i, "").trim()).filter(Boolean);
      const d = version!.slice(1, 11).replace(/\./g, "-");
      cur = { version: version!, title: title?.trim(), sha: shaList.join(", ") || undefined, releasedOn: d, env: "production", changes: [] };
      out.push(cur);
      continue;
    }
    if (raw.startsWith("## ")) {
      cur = null;
      continue;
    }
    if (!cur || /^\s/.test(raw)) continue;
    const m = raw.match(/^(Cards|Merchants see|Migrations to apply before promote|Extension):\s*(.*)$/i);
    if (!m) continue;
    const [, k, v] = m;
    const val = v!.trim();
    switch (k!.toLowerCase()) {
      case "cards":
        cur.cards = val;
        cur.links = [...val.matchAll(/#(\d{2,5})/g)].map((x) => ({ label: `#${x[1]}`, url: `https://github.com/webdevarif/GoFitment/pull/${x[1]}` }));
        cur.changes = [{ type: "feature", text: val }];
        break;
      case "merchants see":
        cur.merchantLine = val;
        break;
      case "migrations to apply before promote":
        cur.migrations = /^none\.?$/i.test(val) ? "none" : val.replace(/\.$/, "");
        break;
      case "extension":
        cur.extension = val;
        break;
    }
  }
  return out;
}

export async function importChangelog(
  userId: string,
  ws: WorkspaceRow,
  scope: RoadmapScope,
  md: string,
  opts: { dryRun: boolean; track?: string; source: Source },
): Promise<{ found: number; created: string[]; skipped: string[] }> {
  // A version listed twice in the file: the first (newest) entry wins.
  const seen = new Set<string>();
  const parsed = parseChangelog(md).filter((p) => (seen.has(p.version) ? false : (seen.add(p.version), true)));
  if (!parsed.length) throw new CrmError("No release headings found. Expected lines like \"## v2026.12.13 (190e1c40)\".");
  const have = await releaseVersions(scope);
  const fresh = parsed.filter((p) => !have.has(p.version));
  const skipped = parsed.filter((p) => have.has(p.version)).map((p) => p.version);
  if (!opts.dryRun) {
    // Oldest first, so history reads naturally.
    for (const p of [...fresh].reverse()) {
      await createRelease(userId, ws, scope, { ...p, track: p.track ?? opts.track ?? null }, opts.source, "changelog");
    }
  }
  return { found: parsed.length, created: fresh.map((p) => p.version), skipped };
}

// ─── Now and next ────────────────────────────────────────────────────

export async function roadmapOverview(scope: RoadmapScope) {
  const [tracks, chapters, releases] = await Promise.all([listTracks(scope), listChapters(scope), listReleases(scope, { limit: 3 })]);
  const counts = await chapterTaskCounts(scope.userId, chapters.map((c) => c.id));
  const live = chapters.filter((c) => c.status !== "dropped");
  return {
    tracks,
    active: live.filter((c) => c.status === "active"),
    next: live.filter((c) => c.status === "planned").slice(0, 2),
    blocked: live.filter((c) => c.status === "blocked"),
    releases,
    counts,
    chapterTotal: live.length,
    doneTotal: live.filter((c) => c.status === "done").length,
  };
}
