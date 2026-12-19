import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import {
  chapterTaskCounts,
  findRelease,
  listChapterTasks,
  listChapters,
  listNotesFor,
  listReleases,
  listScheduleChanges,
  listTracks,
  logActivity,
  upsertTrack,
  type ApiKeyRow,
  type RoadmapChapterRow,
  type RoadmapReleaseRow,
  type RoadmapTaskRow,
} from "@kit/database";

import {
  CHAPTER_STATUSES,
  RELEASE_ENVS,
  TASK_STATUSES,
  addNote,
  addTasks,
  createChapter,
  dropChapter,
  editChapter,
  editTask,
  insertChapterBefore,
  reorderChapters,
  requireChapter,
  searchNotes,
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

const TASK_MARK: Record<string, string> = { pending: "[ ]", in_progress: "[~]", blocked: "[!]", done: "[x]", dropped: "[-]" };

function chapterLine(c: RoadmapChapterRow, tracks: Map<string, string>, p?: { done: number; total: number }): string {
  const dates = c.plannedStart || c.plannedEnd ? ` · ${c.plannedStart ?? "?"} → ${c.plannedEnd ?? "?"}` : " · no dates";
  return `- ${c.code ? `${c.code} ` : ""}${c.title} [${c.status}]${p?.total ? ` ${p.done} of ${p.total} tasks` : ""}${c.trackId ? ` · ${tracks.get(c.trackId) ?? ""}` : ""}${dates}${c.decisionLevel ? ` · ${c.decisionLevel}${c.ownerApproved ? " approved" : ""}` : ""}${c.size ? ` · size ${c.size}` : ""}\n  id: ${c.id}`;
}

const taskLine = (t: RoadmapTaskRow) =>
  `  ${TASK_MARK[t.status] ?? "[ ]"} ${t.title}${t.assignee ? ` · ${t.assignee}` : ""}${t.doneOn ? ` · done ${t.doneOn}` : ""}${t.resultNote ? ` — ${t.resultNote}` : ""}${t.dropReason ? ` (dropped: ${t.dropReason})` : ""}`;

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

  // ─── Chapters ────────────────────────────────────────────────────

  const chStatus = z.enum(CHAPTER_STATUSES);
  const chFields = {
    title: z.string().trim().min(2).max(200),
    track: z.string().trim().optional().describe("Track name or id."),
    goal: z.string().trim().max(2000).optional(),
    why: z.string().trim().max(2000).optional().describe("Why / the observed problem."),
    plannedStart: day.optional(),
    plannedEnd: day.optional(),
    owner: z.string().trim().max(60).optional(),
    size: z.string().trim().max(12).optional(),
    decisionLevel: z.enum(["L1", "L2", "L3"]).optional(),
    ownerApproved: z.boolean().optional(),
    dependsOn: z.array(z.string().trim().min(1)).max(20).optional().describe("Codes or ids of chapters this one waits for."),
    knowledge: z.string().trim().max(20000).optional(),
  };

  const clS = z.object({ workspace: ws, track: z.string().trim().optional(), status: chStatus.optional(), withTasks: z.boolean().default(false) });
  server.registerTool(
    "chapter_list",
    { title: "Chapters", description: "Chapters in order with status, dates, track and task progress. withTasks adds each task.", inputSchema: clS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "roadmap:read") ??
      run(async () => {
        const f = clS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, f.workspace);
        const tracks = await listTracks(scope, true);
        const trackId = f.track ? tracks.find((t) => t.id === f.track || t.name.toLowerCase() === f.track!.toLowerCase())?.id : undefined;
        if (f.track && !trackId) throw new CrmError(`No track "${f.track}".`);
        const rows = await listChapters(scope, { trackId, statuses: f.status ? [f.status] : undefined });
        const counts = await chapterTaskCounts(userId, rows.map((r) => r.id));
        const tasks = f.withTasks ? await listChapterTasks(userId, rows.map((r) => r.id)) : [];
        const tn = new Map(tracks.map((t) => [t.id, t.name]));
        if (!rows.length) return text("No chapters match.");
        const L = [`${rows.length} chapter(s):`];
        for (const c of rows) {
          L.push(chapterLine(c, tn, counts.get(c.id)));
          if (f.withTasks) L.push(...tasks.filter((t) => t.chapterId === c.id).map(taskLine));
        }
        L.push(roadmapUrl(w.slug, "chapters"));
        return text(L.join("\n"));
      }),
  );

  const cgS = z.object({ workspace: ws, chapter: z.string().trim().min(1).describe("Code (e.g. C3), exact title, or id.") });
  server.registerTool(
    "chapter_get",
    { title: "One chapter", description: "A chapter in full: goal, why, dates (planned and actual), dependencies, tasks, notes and its schedule changes.", inputSchema: cgS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "roadmap:read") ??
      run(async () => {
        const f = cgS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, f.workspace);
        const c = await requireChapter(scope, f.chapter);
        const [tracks, tasks, notes, changes, all] = await Promise.all([listTracks(scope, true), listChapterTasks(userId, [c.id]), listNotesFor(scope, "chapter", [c.id]), listScheduleChanges(scope, 200), listChapters(scope)]);
        const tn = new Map(tracks.map((t) => [t.id, t.name]));
        const counts = await chapterTaskCounts(userId, [c.id]);
        const L = [chapterLine(c, tn, counts.get(c.id))];
        if (c.goal) L.push(`goal: ${c.goal}`);
        if (c.why) L.push(`why: ${c.why}`);
        if (c.actualStart || c.actualEnd) L.push(`actual: ${c.actualStart ?? "?"} → ${c.actualEnd ?? "not finished"}`);
        if (c.owner) L.push(`owner: ${c.owner}`);
        if (c.dependsOn.length) L.push(`depends on: ${c.dependsOn.map((d) => all.find((x) => x.id === d)).map((x) => (x ? `${x.code ?? x.title} [${x.status}]` : "?")).join(", ")}`);
        if (c.dropReason) L.push(`dropped because: ${c.dropReason}`);
        L.push(`tasks (${tasks.length}):`, ...(tasks.length ? tasks.map(taskLine) : ["  none"]));
        if (notes.length) L.push("notes:", ...notes.map((n) => `  - ${n.title}${n.tags.length ? ` [${n.tags.join(", ")}]` : ""}`));
        const ch = changes.filter((x) => x.chapterId === c.id);
        if (ch.length) L.push("schedule changes:", ...ch.map((x) => `  ${x.createdAt.toISOString().slice(0, 10)} ${x.field}: ${x.oldValue ?? "none"} → ${x.newValue ?? "none"}${x.reason ? ` (${x.reason})` : ""}`));
        if (c.knowledge) L.push(`knowledge:\n${c.knowledge}`);
        L.push(roadmapUrl(w.slug, "chapters"));
        return text(L.join("\n"));
      }),
  );

  const ccS = z.object({ workspace: ws, code: z.string().trim().max(24).optional().describe("Short id such as C1. A repeat code or title returns the existing chapter."), status: chStatus.exclude(["dropped"]).default("planned"), ...chFields });
  server.registerTool(
    "chapter_create",
    { title: "Add a chapter", description: "Adds a chapter at the end of the order. Idempotent by code or title. Leave dates out when none are known.", inputSchema: ccS },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const { workspace, ...v } = ccS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, workspace);
        const r = await createChapter(userId, w, scope, v, source);
        return text(`${r.created ? "Added" : "Already there, unchanged:"} ${r.row.code ? `${r.row.code} ` : ""}${r.row.title} [${r.row.status}]\nid: ${r.row.id}\n${roadmapUrl(w.slug, "chapters")}`);
      }),
  );

  const cuS = z.object({
    workspace: ws,
    chapter: z.string().trim().min(1),
    code: z.string().trim().max(24).optional(),
    status: chStatus.exclude(["dropped"]).optional(),
    reason: z.string().trim().max(500).optional().describe("Why the dates or status changed. Required when moving a date that already passed."),
    ...chFields,
    title: chFields.title.optional(),
    plannedStart: day.nullable().optional(),
    plannedEnd: day.nullable().optional(),
  });
  server.registerTool(
    "chapter_update",
    { title: "Change a chapter", description: "Status (planned, active, blocked, done), dates, goal and the rest. Date and status changes go to the schedule log.", inputSchema: cuS },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const { workspace, chapter, ...p } = cuS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, workspace);
        const r = await editChapter(userId, w, scope, chapter, p, source);
        const tn = new Map((await listTracks(scope, true)).map((t) => [t.id, t.name]));
        return text(`${chapterLine(r, tn, (await chapterTaskCounts(userId, [r.id])).get(r.id))}\n${roadmapUrl(w.slug, "chapters")}`);
      }),
  );

  const crS = z.object({ workspace: ws, order: z.array(z.string().trim().min(1)).min(1).max(100).describe("Codes or ids in the new order; unlisted chapters follow.") });
  server.registerTool(
    "chapter_reorder",
    { title: "Reorder chapters", description: "Puts the listed chapters first, in this order.", inputSchema: crS },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const f = crS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, f.workspace);
        const rows = await reorderChapters(userId, w, scope, f.order, source);
        return text(`Order: ${rows.map((r) => r.code ?? r.title).join(" → ")}\n${roadmapUrl(w.slug, "chapters")}`);
      }),
  );

  const ciS = z.object({
    workspace: ws,
    before: z.string().trim().min(1).describe("Code or id of the chapter the new one goes before."),
    code: z.string().trim().max(24).optional(),
    status: chStatus.exclude(["dropped", "done"]).default("planned"),
    reason: z.string().trim().max(500).optional(),
    dryRun: z.boolean().default(true).describe("true (default): only show the date shifts."),
    ...chFields,
  });
  server.registerTool(
    "chapter_insert_before",
    {
      title: "Insert a chapter before another",
      description: "Puts a new chapter in front of another. Planned chapters from there on move back by the new chapter's length when it has dates. Dry run by default: returns the date shifts; call again with dryRun=false to apply.",
      inputSchema: ciS,
    },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const { workspace, before, dryRun, reason, ...v } = ciS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, workspace);
        const r = await insertChapterBefore(userId, w, scope, before, v, { dryRun, reason, source });
        const shifts = r.shifts.length ? r.shifts.map((x) => `  ${x.chapter} ${x.field}: ${x.from} → ${x.to}`).join("\n") : "  no dates move";
        return text(
          dryRun
            ? `Dry run: ${v.code ?? v.title} would go before ${before}.\nDate shifts:\n${shifts}\nCall again with dryRun=false to apply.`
            : `Inserted ${r.chapter!.code ?? r.chapter!.title} before ${before}.\nDate shifts applied:\n${shifts}\nid: ${r.chapter!.id}\n${roadmapUrl(w.slug, "chapters")}`,
        );
      }),
  );

  const cdS = z.object({ workspace: ws, chapter: z.string().trim().min(1), reason: z.string().trim().min(3).max(500) });
  server.registerTool(
    "chapter_drop",
    { title: "Drop a chapter", description: "Marks a chapter dropped with a reason. Chapters are never deleted; it stays visible, struck through.", inputSchema: cdS },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const f = cdS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, f.workspace);
        const r = await dropChapter(userId, w, scope, f.chapter, f.reason, source);
        return text(`Dropped ${r.code ?? r.title}: ${r.dropReason}\n${roadmapUrl(w.slug, "chapters")}`);
      }),
  );

  // ─── Tasks ───────────────────────────────────────────────────────

  const tStatus = z.enum(TASK_STATUSES);
  const taskIn = z.object({ title: z.string().trim().min(2).max(300), assignee: z.string().trim().max(60).optional(), status: tStatus.exclude(["dropped"]).optional() });
  const taS = z.object({ workspace: ws, chapter: z.string().trim().min(1), ...taskIn.shape });
  server.registerTool(
    "task_add",
    { title: "Add a task to a chapter", description: "Adds one task. A task with the same title in that chapter is not added again.", inputSchema: taS },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const { workspace, chapter, ...t } = taS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, workspace);
        const r = await addTasks(userId, w, scope, chapter, [t], { dryRun: false, source });
        const p = (await chapterTaskCounts(userId, [r.chapter.id])).get(r.chapter.id);
        return text(`${r.added.length ? "Added" : "Already there:"} ${t.title} → ${r.chapter.code ?? r.chapter.title} (${p?.done ?? 0} of ${p?.total ?? 0} done)\n${roadmapUrl(w.slug, "chapters")}`);
      }),
  );

  const tbS = z.object({ workspace: ws, chapter: z.string().trim().min(1), tasks: z.array(taskIn).min(1).max(100), dryRun: z.boolean().default(true).describe("true (default): only list what would be added.") });
  server.registerTool(
    "task_bulk_add",
    { title: "Add many tasks", description: "Adds several tasks to one chapter, skipping titles it already has. Dry run by default.", inputSchema: tbS },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const f = tbS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, f.workspace);
        const r = await addTasks(userId, w, scope, f.chapter, f.tasks, { dryRun: f.dryRun, source });
        return text(`${f.dryRun ? "Dry run: would add" : "Added"} ${r.added.length} task(s) to ${r.chapter.code ?? r.chapter.title}${r.existing.length ? `; ${r.existing.length} already there` : ""}.\n${r.added.map((x) => `  + ${x}`).join("\n")}`);
      }),
  );

  const tuS2 = z.object({
    workspace: ws,
    chapter: z.string().trim().min(1),
    task: z.string().trim().min(1).describe("Task title or id."),
    status: tStatus.optional(),
    assignee: z.string().trim().max(60).optional(),
    doneOn: day.optional(),
    resultNote: z.string().trim().max(2000).optional(),
    title: z.string().trim().min(2).max(300).optional(),
    dropReason: z.string().trim().max(500).optional().describe("Required when status is dropped."),
  });
  server.registerTool(
    "task_update",
    { title: "Change a task", description: "Status (pending, in_progress, blocked, done, dropped), assignee, done date, result note. done sets today's date unless given. The first started task makes a planned chapter active.", inputSchema: tuS2 },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const { workspace, chapter, task, ...p } = tuS2.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, workspace);
        const r = await editTask(userId, w, scope, chapter, task, p, source);
        const c = (await chapterTaskCounts(userId, [r.chapter.id])).get(r.chapter.id);
        return text(`${taskLine(r.task).trim()}\n${r.chapter.code ?? r.chapter.title} [${r.chapter.status}] ${c?.done ?? 0} of ${c?.total ?? 0} done\n${roadmapUrl(w.slug, "chapters")}`);
      }),
  );

  // ─── Notes and the schedule log ──────────────────────────────────

  const naS = z.object({
    workspace: ws,
    title: z.string().trim().min(2).max(200),
    body: z.string().max(20000).optional().describe("Markdown."),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    sourceUrl: z.string().trim().url().optional(),
    chapter: z.string().trim().optional().describe("Attach to this chapter (code or id)."),
    release: z.string().trim().optional().describe("Or to this release (version or id)."),
    track: z.string().trim().optional().describe("Or to this track."),
  });
  server.registerTool(
    "note_add",
    { title: "Add a knowledge note", description: "A lesson, decision or finding, attached to a chapter, release or track (or the whole roadmap).", inputSchema: naS },
    async (args: unknown) =>
      guard(key, "roadmap:write") ??
      run(async () => {
        const { workspace, ...v } = naS.parse(args);
        const { ws: w, scope } = await roadmapScope(userId, workspace);
        const n = await addNote(userId, w, scope, v, source);
        return text(`Note added: ${n.title}${n.attachType ? ` (on ${n.attachType})` : ""}\nid: ${n.id}\n${roadmapUrl(w.slug, "knowledge")}`);
      }),
  );

  const nsS = z.object({ workspace: ws, query: z.string().trim().min(1).max(200).describe("Words in the title or body, or an exact tag.") });
  server.registerTool(
    "note_search",
    { title: "Search notes", description: "Searches the roadmap's knowledge notes.", inputSchema: nsS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "roadmap:read") ??
      run(async () => {
        const f = nsS.parse(args);
        const { scope } = await roadmapScope(userId, f.workspace);
        const rows = await searchNotes(scope, f.query);
        return text(rows.length ? rows.map((n) => `- ${n.title}${n.tags.length ? ` [${n.tags.join(", ")}]` : ""}${n.attachType ? ` · on ${n.attachType}` : ""}\n  ${n.body.slice(0, 300).replace(/\n/g, " ")}${n.sourceUrl ? `\n  source: ${n.sourceUrl}` : ""}`).join("\n") : "No notes match.");
      }),
  );

  const scS = z.object({ workspace: ws, limit: z.number().int().min(1).max(200).default(30) });
  server.registerTool(
    "schedule_changes_list",
    { title: "Schedule changes", description: "What moved in the plan, newest first: date and status changes, inserted and dropped chapters, with reasons.", inputSchema: scS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "roadmap:read") ??
      run(async () => {
        const f = scS.parse(args);
        const { scope } = await roadmapScope(userId, f.workspace);
        const [rows, chapters] = await Promise.all([listScheduleChanges(scope, f.limit), listChapters(scope)]);
        const name = new Map(chapters.map((c) => [c.id, c.code ?? c.title]));
        return text(rows.length ? rows.map((x) => `- ${x.createdAt.toISOString().slice(0, 16).replace("T", " ")} ${name.get(x.chapterId ?? "") ?? "?"} ${x.field}: ${x.oldValue ?? "none"} → ${x.newValue ?? "none"}${x.reason ? ` (${x.reason})` : ""} · by ${x.by}`).join("\n") : "No schedule changes yet.");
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
  chapter_list: "roadmap:read",
  chapter_get: "roadmap:read",
  chapter_create: "roadmap:write",
  chapter_update: "roadmap:write",
  chapter_reorder: "roadmap:write",
  chapter_insert_before: "roadmap:write",
  chapter_drop: "roadmap:write",
  task_add: "roadmap:write",
  task_bulk_add: "roadmap:write",
  task_update: "roadmap:write",
  note_add: "roadmap:write",
  note_search: "roadmap:read",
  schedule_changes_list: "roadmap:read",
};
