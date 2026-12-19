import "server-only";

import {
  chapterTaskCounts,
  findChapter,
  findRoadmapTask,
  insertChapter,
  insertNote,
  listAllNotes,
  listNotesFor,
  insertScheduleChanges,
  insertTasks,
  listChapterTasks,
  nextChapterPosition,
  searchNotes,
  updateChapter,
  updateRoadmapTask,
  type RoadmapChapterRow,
  type RoadmapNoteRow,
  type RoadmapTaskRow,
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

// ─── Chapters ────────────────────────────────────────────────────────

export const CHAPTER_STATUSES = ["planned", "active", "blocked", "done", "dropped"] as const;
export const TASK_STATUSES = ["pending", "in_progress", "blocked", "done", "dropped"] as const;
export type ChapterStatusT = (typeof CHAPTER_STATUSES)[number];
export type TaskStatusT = (typeof TASK_STATUSES)[number];

const todayDhaka = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
const addDaysStr = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export async function requireChapter(scope: RoadmapScope, ref: string): Promise<RoadmapChapterRow> {
  const c = await findChapter(scope, ref);
  if (!c) throw new CrmError(`No chapter "${ref}" in this workspace. Use chapter_list.`);
  return c;
}

export type ChapterInput = {
  code?: string;
  title: string;
  track?: string | null;
  goal?: string;
  why?: string;
  status?: ChapterStatusT;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  owner?: string;
  size?: string;
  decisionLevel?: "L1" | "L2" | "L3";
  ownerApproved?: boolean;
  dependsOn?: string[];
  knowledge?: string;
};

async function depIds(scope: RoadmapScope, refs?: string[]): Promise<string[] | undefined> {
  if (!refs) return undefined;
  const out: string[] = [];
  for (const r of refs) out.push((await requireChapter(scope, r)).id);
  return out;
}

function checkDates(start?: string | null, end?: string | null) {
  if (start && end && end < start) throw new CrmError("The end date is before the start date.");
}

/** Create, or return the chapter with the same code (or title) unchanged. */
export async function createChapter(userId: string, ws: WorkspaceRow, scope: RoadmapScope, v: ChapterInput, source: Source, position?: number): Promise<{ row: RoadmapChapterRow; created: boolean }> {
  const existing = (v.code ? await findChapter(scope, v.code) : null) ?? (await findChapter(scope, v.title));
  if (existing) return { row: existing, created: false };
  checkDates(v.plannedStart, v.plannedEnd);
  const status = v.status ?? "planned";
  const row = await insertChapter(scope, {
    code: v.code ?? null,
    title: v.title,
    trackId: await trackIdOf(scope, v.track),
    goal: v.goal ?? null,
    why: v.why ?? null,
    status,
    plannedStart: v.plannedStart ?? null,
    plannedEnd: v.plannedEnd ?? null,
    actualStart: status === "active" ? todayDhaka() : null,
    owner: v.owner ?? null,
    size: v.size ?? null,
    decisionLevel: v.decisionLevel ?? null,
    ownerApproved: v.ownerApproved ?? false,
    dependsOn: (await depIds(scope, v.dependsOn)) ?? [],
    knowledge: v.knowledge ?? null,
    position: position ?? (await nextChapterPosition(scope)),
  });
  await logActivity({ userId, workspaceId: ws.id, kind: "chapter_created", summary: `Chapter added: ${row.code ? `${row.code} ` : ""}${row.title}`, source: actSource(source) });
  return { row, created: true };
}

export type ChapterPatch = Partial<Omit<ChapterInput, "code">> & { code?: string; reason?: string };

/**
 * Update a chapter. Every change of a planned date or the status is written to
 * the schedule log. Moving a date that already passed needs a reason.
 * Status rules: active sets the actual start, done sets the actual end;
 * dropped is refused here (use dropChapter, which needs a reason).
 */
export async function editChapter(userId: string, ws: WorkspaceRow, scope: RoadmapScope, ref: string, p: ChapterPatch, source: Source): Promise<RoadmapChapterRow> {
  const cur = await requireChapter(scope, ref);
  if (p.status === "dropped") throw new CrmError("Use chapter_drop with a reason to drop a chapter.");
  const next: Partial<RoadmapChapterRow> = {};
  const log: { field: string; oldValue: string | null; newValue: string | null }[] = [];
  const today = todayDhaka();
  for (const f of ["plannedStart", "plannedEnd"] as const) {
    if (p[f] === undefined || p[f] === cur[f]) continue;
    if (cur[f] && cur[f]! < today && !p.reason?.trim()) throw new CrmError(`${f === "plannedStart" ? "The start" : "The end"} date ${cur[f]} has already passed: give a reason for moving it.`);
    next[f] = p[f] ?? null;
    log.push({ field: f === "plannedStart" ? "planned_start" : "planned_end", oldValue: cur[f], newValue: p[f] ?? null });
  }
  checkDates(next.plannedStart !== undefined ? next.plannedStart : cur.plannedStart, next.plannedEnd !== undefined ? next.plannedEnd : cur.plannedEnd);
  if (p.status && p.status !== cur.status) {
    next.status = p.status;
    log.push({ field: "status", oldValue: cur.status, newValue: p.status });
    if (p.status === "active" && !cur.actualStart) next.actualStart = today;
    if (p.status === "done") {
      next.actualEnd = today;
      if (!cur.actualStart) next.actualStart = today;
    }
    if (cur.status === "done" && p.status !== "done") next.actualEnd = null;
  }
  for (const k of ["title", "goal", "why", "owner", "size", "decisionLevel", "ownerApproved", "knowledge", "code"] as const) {
    if (p[k] !== undefined) (next as Record<string, unknown>)[k] = p[k];
  }
  if (p.track !== undefined) next.trackId = await trackIdOf(scope, p.track);
  if (p.dependsOn !== undefined) next.dependsOn = (await depIds(scope, p.dependsOn))!;
  if (!Object.keys(next).length) return cur;
  const row = (await updateChapter(scope, cur.id, next))!;
  await insertScheduleChanges(scope, log.map((l) => ({ chapterId: cur.id, ...l, reason: p.reason ?? null, by: source })));
  const what = log.length ? log.map((l) => `${l.field} ${l.oldValue ?? "none"} → ${l.newValue ?? "none"}`).join(", ") : "details";
  await logActivity({ userId, workspaceId: ws.id, kind: p.status === "done" ? "chapter_done" : "chapter_updated", summary: `${row.code ? `${row.code} ` : ""}${row.title}: ${what}${p.reason ? ` (${p.reason})` : ""}`, source: actSource(source) });
  return row;
}

export async function dropChapter(userId: string, ws: WorkspaceRow, scope: RoadmapScope, ref: string, reason: string, source: Source): Promise<RoadmapChapterRow> {
  if (!reason.trim()) throw new CrmError("Dropping a chapter needs a reason.");
  const cur = await requireChapter(scope, ref);
  if (cur.status === "dropped") return cur;
  const row = (await updateChapter(scope, cur.id, { status: "dropped", dropReason: reason }))!;
  await insertScheduleChanges(scope, [{ chapterId: cur.id, field: "status", oldValue: cur.status, newValue: "dropped", reason, by: source }]);
  await logActivity({ userId, workspaceId: ws.id, kind: "chapter_dropped", summary: `Dropped ${cur.code ? `${cur.code} ` : ""}${cur.title}: ${reason}`, source: actSource(source) });
  return row;
}

/** Set positions in the given order; chapters not listed keep their order after them. */
export async function reorderChapters(userId: string, ws: WorkspaceRow, scope: RoadmapScope, refs: string[], source: Source): Promise<RoadmapChapterRow[]> {
  const picked: RoadmapChapterRow[] = [];
  for (const r of refs) picked.push(await requireChapter(scope, r));
  const rest = (await listChapters(scope)).filter((c) => !picked.some((p) => p.id === c.id));
  const order = [...picked, ...rest];
  for (const [i, c] of order.entries()) if (c.position !== i + 1) await updateChapter(scope, c.id, { position: i + 1 });
  await logActivity({ userId, workspaceId: ws.id, kind: "chapter_reorder", summary: `Chapters reordered: ${picked.map((c) => c.code ?? c.title).join(", ")} first`, source: actSource(source) });
  return listChapters(scope);
}

export type Shift = { chapter: string; field: "planned_start" | "planned_end"; from: string; to: string };

/**
 * Insert a new chapter right before another. Planned (not started) chapters
 * from that point on move back by the new chapter's length when it has
 * dates. dryRun returns the plan and changes nothing.
 */
export async function insertChapterBefore(
  userId: string,
  ws: WorkspaceRow,
  scope: RoadmapScope,
  before: string,
  v: ChapterInput,
  opts: { dryRun: boolean; reason?: string; source: Source },
): Promise<{ chapter: RoadmapChapterRow | null; shifts: Shift[]; dryRun: boolean }> {
  const target = await requireChapter(scope, before);
  if ((v.code && (await findChapter(scope, v.code))) || (await findChapter(scope, v.title))) throw new CrmError(`A chapter "${v.code ?? v.title}" already exists.`);
  checkDates(v.plannedStart, v.plannedEnd);
  const all = await listChapters(scope);
  const after = all.filter((c) => c.position >= target.position);
  let shiftDays = 0;
  if (v.plannedStart && v.plannedEnd) {
    shiftDays = daysBetween(v.plannedStart, v.plannedEnd) + 1;
    // Only as far as needed: if the new chapter ends before the target starts, nothing moves.
    if (target.plannedStart) shiftDays = Math.max(0, daysBetween(target.plannedStart, v.plannedEnd) + 1);
  }
  const shifts: Shift[] = [];
  if (shiftDays > 0) {
    for (const c of after.filter((c) => c.status === "planned")) {
      if (c.plannedStart) shifts.push({ chapter: c.code ?? c.title, field: "planned_start", from: c.plannedStart, to: addDaysStr(c.plannedStart, shiftDays) });
      if (c.plannedEnd) shifts.push({ chapter: c.code ?? c.title, field: "planned_end", from: c.plannedEnd, to: addDaysStr(c.plannedEnd, shiftDays) });
    }
  }
  if (opts.dryRun) return { chapter: null, shifts, dryRun: true };

  for (const c of [...after].reverse()) await updateChapter(scope, c.id, { position: c.position + 1 });
  const { row } = await createChapter(userId, ws, scope, v, opts.source, target.position);
  const reason = opts.reason?.trim() || `New chapter ${v.code ?? v.title} inserted before ${target.code ?? target.title}`;
  const log: Parameters<typeof insertScheduleChanges>[1] = [{ chapterId: row.id, field: "inserted", oldValue: null, newValue: `before ${target.code ?? target.title}`, reason, by: opts.source }];
  if (shiftDays > 0) {
    for (const c of after.filter((c) => c.status === "planned")) {
      const patch: Partial<RoadmapChapterRow> = {};
      if (c.plannedStart) patch.plannedStart = addDaysStr(c.plannedStart, shiftDays);
      if (c.plannedEnd) patch.plannedEnd = addDaysStr(c.plannedEnd, shiftDays);
      if (!Object.keys(patch).length) continue;
      await updateChapter(scope, c.id, patch);
      if (patch.plannedStart) log.push({ chapterId: c.id, field: "planned_start", oldValue: c.plannedStart, newValue: patch.plannedStart, reason, by: opts.source });
      if (patch.plannedEnd) log.push({ chapterId: c.id, field: "planned_end", oldValue: c.plannedEnd, newValue: patch.plannedEnd, reason, by: opts.source });
    }
  }
  await insertScheduleChanges(scope, log);
  await logActivity({ userId, workspaceId: ws.id, kind: "chapter_inserted", summary: `${reason}${shifts.length ? `; ${shifts.length} date(s) moved by ${shiftDays} day(s)` : ""}`, source: actSource(opts.source) });
  return { chapter: row, shifts, dryRun: false };
}

// ─── Tasks ───────────────────────────────────────────────────────────

export async function addTasks(
  userId: string,
  ws: WorkspaceRow,
  scope: RoadmapScope,
  chapterRef: string,
  tasks: { title: string; assignee?: string; status?: TaskStatusT }[],
  opts: { dryRun: boolean; source: Source },
): Promise<{ chapter: RoadmapChapterRow; added: string[]; existing: string[] }> {
  const ch = await requireChapter(scope, chapterRef);
  const have = new Set((await listChapterTasks(userId, [ch.id])).map((t) => t.title.toLowerCase()));
  const seen = new Set<string>();
  const fresh = tasks.filter((t) => {
    const k = t.title.toLowerCase();
    if (have.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const existing = tasks.filter((t) => have.has(t.title.toLowerCase())).map((t) => t.title);
  if (opts.dryRun) return { chapter: ch, added: fresh.map((t) => t.title), existing };
  const rows = await insertTasks(userId, ch.id, fresh.map((t) => ({ title: t.title, assignee: t.assignee, status: t.status })));
  if (rows.length) await logActivity({ userId, workspaceId: ws.id, kind: "chapter_tasks", summary: `${rows.length} task(s) added to ${ch.code ?? ch.title}: ${rows.map((r) => r.title).slice(0, 3).join("; ")}${rows.length > 3 ? " …" : ""}`, source: actSource(opts.source) });
  return { chapter: ch, added: rows.map((r) => r.title), existing };
}

export async function editTask(
  userId: string,
  ws: WorkspaceRow,
  scope: RoadmapScope,
  chapterRef: string,
  taskRef: string,
  p: { status?: TaskStatusT; assignee?: string; resultNote?: string; doneOn?: string; title?: string; dropReason?: string },
  source: Source,
): Promise<{ task: RoadmapTaskRow; chapter: RoadmapChapterRow }> {
  const ch = await requireChapter(scope, chapterRef);
  const t = await findRoadmapTask(userId, ch.id, taskRef);
  if (!t) throw new CrmError(`Chapter ${ch.code ?? ch.title} has no task "${taskRef}".`);
  if (p.status === "dropped" && !(p.dropReason ?? t.dropReason)?.trim()) throw new CrmError("Dropping a task needs a reason (dropReason).");
  const next: Partial<RoadmapTaskRow> = {};
  if (p.status !== undefined) {
    next.status = p.status;
    next.doneOn = p.status === "done" ? (p.doneOn ?? t.doneOn ?? todayDhaka()) : null;
  } else if (p.doneOn !== undefined) next.doneOn = p.doneOn;
  if (p.assignee !== undefined) next.assignee = p.assignee || null;
  if (p.resultNote !== undefined) next.resultNote = p.resultNote || null;
  if (p.title !== undefined) next.title = p.title;
  if (p.dropReason !== undefined) next.dropReason = p.dropReason;
  const row = (await updateRoadmapTask(userId, t.id, next)) ?? t;
  // The first task started makes a planned chapter active.
  let chapter = ch;
  if ((p.status === "in_progress" || p.status === "done") && ch.status === "planned") chapter = await editChapter(userId, ws, scope, ch.id, { status: "active" }, source);
  if (p.status && p.status !== t.status) {
    await logActivity({ userId, workspaceId: ws.id, kind: "chapter_task", summary: `${ch.code ?? ch.title} · ${row.title}: ${p.status.replace("_", " ")}${p.resultNote ? ` (${p.resultNote})` : ""}`, source: actSource(source) });
  }
  return { task: row, chapter };
}

// ─── Notes ───────────────────────────────────────────────────────────

export async function addNote(
  userId: string,
  ws: WorkspaceRow,
  scope: RoadmapScope,
  v: { title: string; body?: string; tags?: string[]; sourceUrl?: string; chapter?: string; release?: string; track?: string },
  source: Source,
): Promise<RoadmapNoteRow> {
  let attachType: string | null = null;
  let attachId: string | null = null;
  if (v.chapter) [attachType, attachId] = ["chapter", (await requireChapter(scope, v.chapter)).id];
  else if (v.release) {
    const r = await findRelease(scope, v.release);
    if (!r) throw new CrmError(`No release "${v.release}".`);
    [attachType, attachId] = ["release", r.id];
  } else if (v.track) [attachType, attachId] = ["track", (await trackIdOf(scope, v.track))!];
  // The same title on the same place is one note: a repeat call returns it unchanged.
  const same = (attachType ? await listNotesFor(scope, attachType, [attachId!]) : await listAllNotes(scope, 500)).find(
    (n) => n.title.toLowerCase() === v.title.toLowerCase() && n.attachType === attachType && n.attachId === attachId,
  );
  if (same) return same;
  const row = await insertNote(scope, { attachType, attachId, title: v.title, body: v.body ?? "", tags: v.tags ?? [], sourceUrl: v.sourceUrl ?? null });
  await logActivity({ userId, workspaceId: ws.id, kind: "roadmap_note", summary: `Note: ${row.title}`, source: actSource(source) });
  return row;
}

export { searchNotes };
