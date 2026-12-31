import "server-only";

import { createHash } from "node:crypto";

import {
  countBlogImages,
  findBlogImage,
  findBlogTopic,
  findWorkspace,
  getBlogContent,
  getBlogPlan,
  insertBlogImage,
  insertBlogTopic,
  listBlogImages,
  listBlogStages,
  listBlogTopics,
  logActivity,
  saveBlogContent,
  saveBlogPlan,
  saveBlogResult,
  saveBlogStage,
  setBlogReviewed,
  updateBlogTopic,
  type BlogImageRow,
  type BlogPlanRow,
  type BlogScope,
  type BlogTopicRow,
  type WorkspaceRow,
} from "@kit/database";
import { env } from "@kit/shared/env";

import {
  IMAGE_LIMIT_ARTICLE,
  IMAGE_LIMIT_MONTH,
  approvalAfter,
  isApproved,
  localMonth,
  planProblem,
  progressOf,
  reviewHolds,
  sortTopics,
  statusAfter,
  upsertPatch,
  zonedInstant,
  type Kind,
  type PlanShape,
  type Stage,
  type StageState,
  type TopicStatus,
  type Weekday,
} from "@/lib/crm/blog-rules";
import { CrmError } from "@/lib/crm/service";
import { putObject } from "@/lib/storage/r2";

/**
 * The blog line's service: what the MCP tools and the Blog page call. Rules
 * live in blog-rules.ts (pure, tested); this file adds the database, the
 * owner checks and the paid picture model.
 */

export const DEFAULT_PLAN: PlanShape = { enabled: false, weekdays: [], time: "10:00", timezone: "Asia/Dhaka", perWeek: 1, mode: "auto", mix: {}, startsOn: null };

export async function blogWorkspace(userId: string, ref: string): Promise<{ ws: WorkspaceRow; scope: BlogScope }> {
  const ws = await findWorkspace(userId, ref);
  if (!ws) throw new CrmError(`No workspace "${ref}".`);
  return { ws, scope: { userId, workspaceId: ws.id } };
}

export function planOf(row: BlogPlanRow | null): PlanShape & { exists: boolean } {
  if (!row) return { ...DEFAULT_PLAN, exists: false };
  return {
    exists: true,
    enabled: row.enabled,
    weekdays: row.weekdays,
    time: row.time,
    timezone: row.timezone,
    perWeek: row.perWeek,
    mode: row.mode === "approve" ? "approve" : "auto",
    mix: row.mix,
    startsOn: row.startsOn,
  };
}

export async function readPlan(scope: BlogScope) {
  const plan = planOf(await getBlogPlan(scope));
  const topics = await listBlogTopics(scope);
  return { ...plan, approvedSlugs: topics.filter(isApproved).map((t) => t.slug) };
}

export async function setPlan(scope: BlogScope, patch: Partial<PlanShape>, by: "mcp" | "owner"): Promise<PlanShape> {
  const cur = planOf(await getBlogPlan(scope));
  const next: PlanShape = {
    enabled: patch.enabled ?? cur.enabled,
    weekdays: patch.weekdays ?? cur.weekdays,
    time: patch.time ?? cur.time,
    timezone: patch.timezone ?? cur.timezone,
    perWeek: patch.perWeek ?? (patch.weekdays ? patch.weekdays.length : cur.perWeek),
    mode: patch.mode ?? cur.mode,
    mix: patch.mix ?? cur.mix,
    startsOn: patch.startsOn === undefined ? cur.startsOn : patch.startsOn,
  };
  const bad = planProblem(next);
  if (bad) throw new CrmError(`Plan not saved: ${bad}.`);
  await saveBlogPlan(scope, next);
  await logActivity({ userId: scope.userId, workspaceId: scope.workspaceId, kind: "blog", summary: `Blog plan ${next.enabled ? "on" : "off"}: ${next.perWeek} a week, ${next.weekdays.join(", ")} ${next.time}, ${next.mode}`, source: by === "mcp" ? "mcp" : "manual" });
  return next;
}

export type TopicInput = {
  slug: string;
  title: string;
  keyword?: string | null;
  volume?: number | null;
  difficulty?: number | null;
  kind?: Kind | null;
  why?: string | null;
  source: string;
  evidenceUrl?: string | null;
  priority?: number | null;
};

/** Idempotent by slug. A new topic starts as idea; an existing one only gets its facts changed. */
export async function upsertTopic(scope: BlogScope, input: TopicInput): Promise<{ topic: BlogTopicRow; created: boolean }> {
  const old = await findBlogTopic(scope, input.slug);
  if (!old) {
    const topic = await insertBlogTopic(scope, {
      slug: input.slug,
      title: input.title,
      keyword: input.keyword ?? null,
      volume: input.volume ?? null,
      difficulty: input.difficulty ?? null,
      kind: input.kind ?? null,
      why: input.why ?? null,
      source: input.source,
      evidenceUrl: input.evidenceUrl ?? null,
      priority: input.priority ?? null,
      status: "idea",
    });
    return { topic, created: true };
  }
  const patch = upsertPatch(input as never) as Partial<BlogTopicRow>;
  const topic = (await updateBlogTopic(scope, old.id, patch)) ?? old;
  return { topic, created: false };
}

export async function setTopic(scope: BlogScope, slug: string, f: { status?: TopicStatus; priority?: number | null; note?: string | null }): Promise<BlogTopicRow> {
  const t = await findBlogTopic(scope, slug);
  if (!t) throw new CrmError(`No blog topic "${slug}".`);
  const patch: Partial<BlogTopicRow> = {};
  if (f.status !== undefined) patch.status = f.status;
  if (f.priority !== undefined) patch.priority = f.priority;
  if (f.note !== undefined) patch.note = f.note;
  return (await updateBlogTopic(scope, t.id, patch)) ?? t;
}

export type StageReport = { slug: string; stage: Stage; state: StageState; note?: string | null; url?: string | null; prNumber?: number | null; liveAt?: string | null; sourceSha256?: string | null };

/** sha256 of the stored article file, hex, over its UTF-8 bytes. */
export function sourceSha(source: string): string {
  return createHash("sha256").update(source, "utf8").digest("hex");
}

export async function reportStage(scope: BlogScope, r: StageReport, now = new Date()): Promise<{ topic: BlogTopicRow; progress: ReturnType<typeof progressOf> }> {
  const t = await findBlogTopic(scope, r.slug);
  if (!t) throw new CrmError(`No blog topic "${r.slug}". Add it with blog_topic_upsert first.`);
  if (t.status === "skipped") throw new CrmError(`"${r.slug}" was skipped by the owner: stop work on it.`);
  // A review belongs to one exact text: checked before anything is saved.
  let reviewed: string | null = null;
  if (r.sourceSha256) {
    if (r.stage !== "review" || r.state !== "done") throw new CrmError("sourceSha256 goes only with stage review, state done.");
    const c = await getBlogContent(t.id);
    if (!c?.source) throw new CrmError(`"${r.slug}" has no stored source: send it with blog_post_content first.`);
    const have = sourceSha(c.source);
    if (have !== r.sourceSha256.toLowerCase()) throw new CrmError(`Review refused: sourceSha256 ${r.sourceSha256.slice(0, 12)}… is not the stored source (${have.slice(0, 12)}…). Send the reviewed text first, or review the stored one.`);
    reviewed = have;
  }
  await saveBlogStage(t.id, r.stage, r.state, r.note ?? null, now);
  if (reviewed) await setBlogReviewed(t.id, reviewed);
  const patch: Partial<BlogTopicRow> = {};
  const status = statusAfter(r.stage, r.state, t.status as TopicStatus);
  if (status) patch.status = status;
  if (r.url !== undefined) patch.url = r.url;
  if (r.prNumber !== undefined) {
    patch.prNumber = r.prNumber;
    const a = approvalAfter(t, r.prNumber);
    patch.approvedAt = a.approvedAt;
    patch.approvedPr = a.approvedPr;
  }
  if (r.liveAt) patch.liveAt = new Date(r.liveAt);
  else if (r.stage === "live" && r.state === "done" && !t.liveAt) patch.liveAt = now;
  const topic = (await updateBlogTopic(scope, t.id, patch)) ?? t;
  if (r.state === "failed" || (r.stage === "live" && r.state === "done")) {
    await logActivity({
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      kind: "blog",
      summary: r.state === "failed" ? `Blog "${t.title}": ${r.stage} failed${r.note ? ` (${r.note.slice(0, 160)})` : ""}` : `Blog "${t.title}" is live${topic.url ? `: ${topic.url}` : ""}`,
      source: "mcp",
    });
  }
  const stages = await listBlogStages([t.id]);
  return { topic, progress: progressOf(stages) };
}

/** Owner only (the page): approve a ready post for its current PR. */
export async function approveTopic(scope: BlogScope, slug: string): Promise<BlogTopicRow> {
  const t = await findBlogTopic(scope, slug);
  if (!t) throw new CrmError("No such blog post.");
  if (t.status !== "ready") throw new CrmError("Only a post that passed review can be approved.");
  return (await updateBlogTopic(scope, t.id, { approvedAt: new Date(), approvedPr: t.prNumber })) ?? t;
}

/** Owner only: move a topic one place up or down in the order he sees. Writes his positions for the whole open list. */
export async function moveTopic(scope: BlogScope, slug: string, dir: "up" | "down"): Promise<void> {
  const open = sortTopics((await listBlogTopics(scope)).filter((t) => t.status === "idea" || t.status === "next"));
  const i = open.findIndex((t) => t.slug === slug);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0) throw new CrmError("Only a topic that is not written yet can be moved.");
  if (j < 0 || j >= open.length) return;
  [open[i], open[j]] = [open[j]!, open[i]!];
  for (const [n, t] of open.entries()) if (t.ownerPosition !== n + 1) await updateBlogTopic(scope, t.id, { ownerPosition: n + 1 });
}

/** Owner only: one line of text becomes a topic. The worker fills keyword, kind and numbers later. */
export async function addOwnerTopic(scope: BlogScope, line: string): Promise<BlogTopicRow> {
  const title = line.trim().replace(/\s+/g, " ").slice(0, 300);
  if (title.length < 4) throw new CrmError("Write the topic in a few words.");
  const base =
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "topic";
  let slug = base;
  for (let n = 2; await findBlogTopic(scope, slug); n++) slug = `${base}-${n}`;
  const open = (await listBlogTopics(scope)).filter((t) => t.status === "idea" || t.status === "next");
  const top = Math.min(0, ...open.map((t) => t.ownerPosition ?? 0));
  const t = await insertBlogTopic(scope, { slug, title, source: "owner", why: "Added by you", status: "next", ownerPosition: top - 1 });
  return t;
}

export type ContentInput = {
  slug: string;
  title: string;
  description?: string | null;
  markdown: string;
  keywords: { keyword: string; main: boolean; used: number; volume?: number | null; difficulty?: number | null }[];
  checks: { check: string; ok: boolean; detail?: string }[];
  internalLinks: string[];
  questions: string[];
  published?: string | null;
  /** The complete article file, kept byte for byte. Left out = keep the stored one; null = remove it. */
  source?: string | null;
  /** One of this article's own pictures. Left out = keep; null = no cover. */
  coverImageId?: string | null;
};

export async function saveContent(scope: BlogScope, c: ContentInput) {
  const t = await findBlogTopic(scope, c.slug);
  if (!t) throw new CrmError(`No blog topic "${c.slug}". Add it with blog_topic_upsert first.`);
  if (c.source && c.source.includes("\u0000")) throw new CrmError("source holds a NUL character, which cannot be stored.");
  if (c.coverImageId) {
    const img = await findBlogImage(c.coverImageId);
    if (!img || img.topicId !== t.id || img.userId !== scope.userId) throw new CrmError("coverImageId is not a picture of this article.");
  }
  const old = await getBlogContent(t.id);
  const holds = reviewHolds(old, { source: c.source, coverImageId: c.coverImageId });
  return saveBlogContent({
    source: c.source,
    coverImageId: c.coverImageId,
    reviewedSha256: holds ? undefined : null,
    topicId: t.id,
    title: c.title,
    description: c.description ?? null,
    markdown: c.markdown,
    keywords: c.keywords.map((k) => ({ keyword: k.keyword, main: k.main, used: k.used, volume: k.volume ?? null, difficulty: k.difficulty ?? null })),
    checks: c.checks,
    internalLinks: c.internalLinks,
    questions: c.questions,
    published: c.published ?? null,
  });
}

export async function readContent(scope: BlogScope, slug: string) {
  const t = await findBlogTopic(scope, slug);
  if (!t) return null;
  return { topic: t, content: await getBlogContent(t.id), images: await listBlogImages([t.id]) };
}

// ─── Pictures ───────────────────────────────────────────────────────

export const IMAGE_MODEL = "black-forest-labs/flux.2-pro";
/** The house style, added by the server so every blog picture looks the same. */
export const IMAGE_STYLE =
  "Realistic editorial photograph, landscape. Dark charcoal setting, a single warm orange light, shallow depth of field, calm and clean. No text, no letters, no numbers, no logos, no brand marks, no faces, no people looking at the camera.";

export function imagePrompt(scene: string): string {
  return `${scene.trim().replace(/\s+/g, " ").slice(0, 800)}\n\n${IMAGE_STYLE}`;
}

export function blogImageKey(userId: string, topicId: string, ext: string): string {
  return `blog-images/${userId}/${topicId}/${crypto.randomUUID()}.${ext}`;
}

export function ownsBlogImageKey(userId: string, key: string): boolean {
  return !!key && !key.includes("..") && key.startsWith(`blog-images/${userId}/`);
}

export function monthStart(now: Date, tz: string): Date {
  return zonedInstant(`${localMonth(now, tz)}-01`, "00:00", tz);
}

/** Limits first (no money is spent when refused), then the paid call, then storage. */
export async function generateBlogImage(
  scope: BlogScope,
  f: { slug: string; scene: string; role: "cover" | "inline" },
  deps: { generate?: typeof callImageModel; now?: Date } = {},
): Promise<BlogImageRow> {
  const t = await findBlogTopic(scope, f.slug);
  if (!t) throw new CrmError(`No blog topic "${f.slug}". Add it with blog_topic_upsert first.`);
  if (t.status === "skipped") throw new CrmError(`"${f.slug}" was skipped by the owner: no pictures for it.`);
  const now = deps.now ?? new Date();
  const plan = planOf(await getBlogPlan(scope));
  const forArticle = await countBlogImages({ topicId: t.id });
  if (forArticle >= IMAGE_LIMIT_ARTICLE) throw new CrmError(`Refused: "${f.slug}" already has ${forArticle} pictures, the limit is ${IMAGE_LIMIT_ARTICLE} per article. Use one of them.`);
  const thisMonth = await countBlogImages({ workspaceId: scope.workspaceId, since: monthStart(now, plan.timezone) });
  if (thisMonth >= IMAGE_LIMIT_MONTH) throw new CrmError(`Refused: ${thisMonth} blog pictures were made this month, the limit is ${IMAGE_LIMIT_MONTH}. Use a picture you have, or wait for next month.`);
  const img = await (deps.generate ?? callImageModel)(imagePrompt(f.scene));
  const ext = img.contentType === "image/png" ? "png" : img.contentType === "image/webp" ? "webp" : "jpg";
  const key = blogImageKey(scope.userId, t.id, ext);
  await putObject(key, img.bytes, img.contentType);
  const row = await insertBlogImage({
    topicId: t.id,
    workspaceId: scope.workspaceId,
    role: f.role,
    scene: f.scene.trim().slice(0, 2000),
    model: img.model,
    costUsd: img.costUsd,
    r2Key: key,
    contentType: img.contentType,
    width: img.width,
    height: img.height,
  });
  await logActivity({ userId: scope.userId, workspaceId: scope.workspaceId, kind: "blog", summary: `Blog picture (${f.role}) for "${t.title}"${img.costUsd !== null ? `, $${img.costUsd.toFixed(3)}` : ""}`, source: "mcp" });
  return row;
}

export type MadeImage = { bytes: Uint8Array; contentType: string; model: string; costUsd: number | null; width: number | null; height: number | null };

const MAX_IMAGE = 12 * 1024 * 1024;

function sniff(b: Uint8Array): { type: string; w: number | null; h: number | null } | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: "image/png", w: (b[16]! << 24) | (b[17]! << 16) | (b[18]! << 8) | b[19]!, h: (b[20]! << 24) | (b[21]! << 16) | (b[22]! << 8) | b[23]! };
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return { type: "image/jpeg", w: null, h: null };
      const m = b[i + 1]!;
      const len = (b[i + 2]! << 8) | b[i + 3]!;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: "image/jpeg", h: (b[i + 5]! << 8) | b[i + 6]!, w: (b[i + 7]! << 8) | b[i + 8]! };
      i += 2 + len;
    }
    return { type: "image/jpeg", w: null, h: null };
  }
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return { type: "image/webp", w: null, h: null };
  return null;
}

/** One picture from OpenRouter's image API, 16:9, JPEG. Throws CrmError with the provider's words on failure. */
export async function callImageModel(prompt: string): Promise<MadeImage> {
  const apiKey = env.OPENROUTER_API_KEY;
  if (!apiKey) throw new CrmError("The picture model is not set up on this server (OPENROUTER_API_KEY).");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 150_000);
  try {
    const res = await fetch("https://openrouter.ai/api/v1/images", {
      method: "POST",
      signal: ctl.signal,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "HTTP-Referer": "https://webdevarif.com", "X-Title": "webdevarif blog" },
      body: JSON.stringify({ model: IMAGE_MODEL, prompt, n: 1, aspect_ratio: "16:9", output_format: "jpeg" }),
      cache: "no-store",
    });
    const raw = await res.text();
    if (!res.ok) {
      let msg = raw.slice(0, 200);
      try {
        msg = (JSON.parse(raw) as { error?: { message?: string } }).error?.message ?? msg;
      } catch {}
      throw new CrmError(`The picture model refused (${res.status}): ${msg}`);
    }
    const j = JSON.parse(raw) as { data?: { b64_json?: string; url?: string }[]; usage?: { cost?: number } };
    const first = j.data?.[0];
    let bytes: Uint8Array | null = null;
    if (first?.b64_json) bytes = Buffer.from(first.b64_json, "base64");
    else if (first?.url) {
      const r = await fetch(first.url, { signal: ctl.signal });
      if (r.ok) bytes = new Uint8Array(await r.arrayBuffer());
    }
    if (!bytes || !bytes.length || bytes.length > MAX_IMAGE) throw new CrmError("The picture model sent no usable picture.");
    const s = sniff(bytes);
    if (!s) throw new CrmError("The picture model sent a file that is not a picture.");
    return { bytes, contentType: s.type, model: IMAGE_MODEL, costUsd: typeof j.usage?.cost === "number" ? j.usage.cost : null, width: s.w, height: s.h };
  } catch (err) {
    if (err instanceof CrmError) throw err;
    if (err instanceof Error && err.name === "AbortError") throw new CrmError("The picture model took too long (150 s).");
    throw new CrmError(`The picture model could not be reached: ${err instanceof Error ? err.message : "network error"}`);
  } finally {
    clearTimeout(timer);
  }
}

export { sniff as sniffImage };
export type { Weekday };
