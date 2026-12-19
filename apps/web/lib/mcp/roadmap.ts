import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { findRelease, listReleases, listTracks, upsertTrack, logActivity, type ApiKeyRow, type RoadmapReleaseRow } from "@kit/database";

import {
  RELEASE_ENVS,
  createRelease,
  ensureDefaultTracks,
  importChangelog,
  roadmapOverview,
  roadmapScope,
  roadmapUrl,
  setReleaseEnv,
} from "@/lib/crm/roadmap";
import { CrmError } from "@/lib/crm/service";

/**
 * Roadmap tools: tracks, the release log and the "now and next" view of a
 * workspace. Scopes roadmap:read / roadmap:write; every query is limited to
 * the key's user and the named workspace.
 */

function text(body: string, isError = false) {
  return { content: [{ type: "text" as const, text: body }], ...(isError ? { isError: true } : {}) };
}

function guard(key: ApiKeyRow, scope: "roadmap:read" | "roadmap:write") {
  return key.scopes.includes(scope) ? null : text(`Refused: this API key is missing the '${scope}' scope. Add it under API Keys.`, true);
}

async function run(fn: () => Promise<ReturnType<typeof text>>) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CrmError) return text(err.message, true);
    if (err instanceof z.ZodError) return text(err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), true);
    throw err;
  }
}

const ws = z.string().trim().min(1).describe("Workspace slug, name or id (required).");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const envE = z.enum(RELEASE_ENVS as [string, ...string[]]);

function releaseLine(r: RoadmapReleaseRow, tracks: Map<string, string>): string {
  const hist = r.envHistory.map((h) => `${h.env} ${h.at.slice(0, 10)}`).join(" → ");
  return [
    `- ${r.version}${r.title ? ` · ${r.title}` : ""} [${r.env}]${r.releasedOn ? ` · ${r.releasedOn}` : ""}${r.sha ? ` · ${r.sha}` : ""}${r.trackId ? ` · ${tracks.get(r.trackId) ?? ""}` : ""}`,
    r.merchantLine ? `  merchants see: ${r.merchantLine}` : "",
    hist ? `  history: ${hist}` : "",
    r.uncertain ? `  unverified: ${r.uncertain}` : "",
    `  id: ${r.id}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function registerRoadmapTools(server: Pick<McpServer, "registerTool">, key: ApiKeyRow): void {
  const userId = key.userId;
  const source = "mcp" as const;

  const ovS = z.object({ workspace: ws });
  server.registerTool(
    "roadmap_overview",
    { title: "Roadmap: now and next", description: "Active chapters with task progress, the next two, anything blocked, and the last three releases with their environment.", inputSchema: ovS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "roadmap:read") ??
      run(async () => {
        const { ws: w, scope } = await roadmapScope(userId, ovS.parse(args).workspace);
        const o = await roadmapOverview(scope);
        const tn = new Map(o.tracks.map((t) => [t.id, t.name]));
        const ch = (c: (typeof o.active)[number]) => {
          const p = o.counts.get(c.id);
          return `- ${c.code ? `${c.code} ` : ""}${c.title} [${c.status}]${p ? ` ${p.done} of ${p.total} tasks` : ""}${c.trackId ? ` · ${tn.get(c.trackId) ?? ""}` : ""}${c.plannedEnd ? ` · until ${c.plannedEnd}` : ""}`;
        };
        const L = [`Roadmap · ${w.name} · ${o.doneTotal} of ${o.chapterTotal} chapters done`, roadmapUrl(w.slug), ""];
        L.push(`Active (${o.active.length}):`, ...(o.active.length ? o.active.map(ch) : ["- none"]));
        L.push("", `Next (${o.next.length}):`, ...(o.next.length ? o.next.map(ch) : ["- none planned"]));
        if (o.blocked.length) L.push("", `Blocked (${o.blocked.length}):`, ...o.blocked.map(ch));
        L.push("", "Last releases:", ...(o.releases.length ? o.releases.map((r) => releaseLine(r, tn)) : ["- none yet"]));
        L.push("", `Tracks: ${o.tracks.map((t) => t.name).join(", ") || "none"}`);
        return text(L.join("\n"));
      }),
  );

  const tlS = z.object({ workspace: ws });
  server.registerTool(
    "roadmap_tracks_list",
    { title: "Roadmap tracks", description: "The tracks (streams of work) of a workspace's roadmap. Adds the default seven the first time.", inputSchema: tlS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "roadmap:read") ??
      run(async () => {
        const { scope } = await roadmapScope(userId, tlS.parse(args).workspace);
        const t = await listTracks(scope);
        return text(t.length ? t.map((x) => `- ${x.name} (${x.color})\n  id: ${x.id}`).join("\n") : "No tracks yet. roadmap_track_upsert adds one; opening the Roadmap page adds the default seven.");
      }),
  );

  const tuS = z.object({
    workspace: ws,
    name: z.string().trim().min(1).max(80),
    color: z.string().trim().max(16).optional(),
    icon: z.string().trim().max(32).optional(),
    position: z.number().int().min(0).max(999).optional(),
    archived: z.boolean().optional(),
    defaults: z.boolean().optional().describe("true: also add the seven default tracks if the roadmap has none."),
  });
  server.registerTool(
    "roadmap_track_upsert",
    { title: "Add or change a track", description: "Creates a track, or updates the one with the same name (no duplicates).", inputSchema: tuS },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const f = tuS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, f.workspace);
        const added = f.defaults ? await ensureDefaultTracks(scope) : 0;
        const r = await upsertTrack(scope, { name: f.name, color: f.color, icon: f.icon, position: f.position, archived: f.archived });
        await logActivity({ userId, workspaceId: w.id, kind: "roadmap_track", summary: `Track ${r.created ? "added" : "updated"}: ${r.row.name}`, source });
        return text(`${r.created ? "Added" : "Updated"} track ${r.row.name}${added ? ` (+${added} default tracks)` : ""}\nid: ${r.row.id}\n${roadmapUrl(w.slug)}`);
      }),
  );

  const rlS = z.object({ workspace: ws, track: z.string().trim().optional(), env: envE.optional(), limit: z.number().int().min(1).max(200).default(30) });
  server.registerTool(
    "release_list",
    { title: "Release log", description: "Releases newest first, with environment history and the line merchants see. Filter by track or environment.", inputSchema: rlS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "roadmap:read") ??
      run(async () => {
        const f = rlS.parse(args);
        const { scope } = await roadmapScope(userId, f.workspace);
        const tracks = await listTracks(scope, true);
        const trackId = f.track ? tracks.find((t) => t.id === f.track || t.name.toLowerCase() === f.track!.toLowerCase())?.id : undefined;
        if (f.track && !trackId) throw new CrmError(`No track "${f.track}".`);
        const rows = await listReleases(scope, { trackId, env: f.env, limit: f.limit });
        const tn = new Map(tracks.map((t) => [t.id, t.name]));
        return text(rows.length ? `${rows.length} release(s):\n${rows.map((r) => releaseLine(r, tn)).join("\n")}` : "No releases match.");
      }),
  );

  const rgS = z.object({ workspace: ws, release: z.string().trim().min(1).describe("Version (e.g. v2026.12.13) or id.") });
  server.registerTool(
    "release_get",
    { title: "One release", description: "A release in full: changes, links, migrations, rollback target, environment history.", inputSchema: rgS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "roadmap:read") ??
      run(async () => {
        const f = rgS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, f.workspace);
        const r = await findRelease(scope, f.release);
        if (!r) throw new CrmError(`No release "${f.release}".`);
        const tn = new Map((await listTracks(scope, true)).map((t) => [t.id, t.name]));
        const L = [releaseLine(r, tn)];
        if (r.changes.length) L.push("  changes:", ...r.changes.map((c) => `    ${c.type}: ${c.text}`));
        if (r.links.length) L.push(`  links: ${r.links.map((l) => `${l.label} ${l.url}`).join(", ")}`);
        L.push(`  migrations: ${r.migrations ?? "not recorded"}`, `  rollback to: ${r.rollbackTo ?? "not recorded"}`, `  ${roadmapUrl(w.slug, "releases")}`);
        return text(L.join("\n"));
      }),
  );

  const change = z.object({ type: z.enum(["feature", "fix", "security", "infra", "docs"]), text: z.string().trim().min(1).max(500) });
  const rcS = z.object({
    workspace: ws,
    version: z.string().trim().min(1).max(60).describe("Free text, e.g. v2026.12.13 or a short sha. Unique per workspace: a repeat returns the existing release."),
    track: z.string().trim().optional().describe("Track name or id."),
    title: z.string().trim().max(200).optional(),
    sha: z.string().trim().max(80).optional(),
    releasedOn: day.optional(),
    env: envE.default("planned"),
    merchantLine: z.string().trim().max(2000).optional().describe("What merchants see, one line."),
    changes: z.array(change).max(50).optional(),
    links: z.array(z.object({ label: z.string().trim().min(1).max(60), url: z.string().trim().url() })).max(30).optional(),
    migrations: z.string().trim().max(500).optional().describe("\"none\" or the migration names."),
    rollbackTo: z.string().trim().max(80).optional(),
    uncertain: z.string().trim().max(500).optional().describe("Which facts were not verified."),
  });
  server.registerTool(
    "release_create",
    { title: "Add a release", description: "Adds a release to the version log. Idempotent by version.", inputSchema: rcS },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const { workspace, ...v } = rcS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, workspace);
        const r = await createRelease(userId, w, scope, { ...v, env: v.env as never }, source, "mcp");
        return text(`${r.created ? "Added" : "Already there, unchanged:"} ${r.row.version} [${r.row.env}]\nid: ${r.row.id}\n${roadmapUrl(w.slug, "releases")}`);
      }),
  );

  const rsS = z.object({ workspace: ws, release: z.string().trim().min(1), env: envE, note: z.string().trim().max(300).optional() });
  server.registerTool(
    "release_update_status",
    { title: "Move a release", description: "planned → beta → production, or rolled_back. Records the time of each move.", inputSchema: rsS },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const f = rsS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, f.workspace);
        const r = await setReleaseEnv(userId, w, scope, f.release, f.env as never, f.note, source);
        const tn = new Map((await listTracks(scope, true)).map((t) => [t.id, t.name]));
        return text(`${releaseLine(r, tn)}\n${roadmapUrl(w.slug, "releases")}`);
      }),
  );

  const icS = z.object({
    workspace: ws,
    changelog: z.string().min(20).max(400_000).describe("The full CHANGELOG.md text."),
    track: z.string().trim().optional().describe("Track for new entries, e.g. \"Shopify app\"."),
    dryRun: z.boolean().default(true).describe("true (default): only report what would be created."),
  });
  server.registerTool(
    "release_import_changelog",
    { title: "Import CHANGELOG.md", description: "Parses \"## vYYYY.MM.DD (sha)\" sections and adds the versions not yet in the log. Never changes existing releases. Dry run by default.", inputSchema: icS },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const f = icS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, f.workspace);
        const r = await importChangelog(userId, w, scope, f.changelog, { dryRun: f.dryRun, track: f.track, source });
        if (!f.dryRun && r.created.length) await logActivity({ userId, workspaceId: w.id, kind: "release_import", summary: `Imported ${r.created.length} release(s) from CHANGELOG.md`, source });
        return text(
          `${f.dryRun ? "Dry run: would add" : "Added"} ${r.created.length} of ${r.found}; ${r.skipped.length} already there.\n${r.created.length ? `new: ${r.created.join(", ")}\n` : ""}${r.skipped.length ? `skipped: ${r.skipped.join(", ")}\n` : ""}${roadmapUrl(w.slug, "releases")}`,
        );
      }),
  );
}

export const ROADMAP_TOOL_SCOPES: Record<string, "roadmap:read" | "roadmap:write"> = {
  roadmap_overview: "roadmap:read",
  roadmap_tracks_list: "roadmap:read",
  roadmap_track_upsert: "roadmap:write",
  release_list: "roadmap:read",
  release_get: "roadmap:read",
  release_create: "roadmap:write",
  release_update_status: "roadmap:write",
  release_import_changelog: "roadmap:write",
};
