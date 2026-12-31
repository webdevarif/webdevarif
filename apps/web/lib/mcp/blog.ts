import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { findBlogTopic, getBlogContent, listBlogContents, listBlogImages, listBlogStages, listBlogTopics, saveBlogResult, type ApiKeyRow } from "@kit/database";

import {
  KINDS,
  SOURCES,
  STAGES,
  STATES,
  STATUSES,
  WEEKDAYS,
  isApproved,
  progressOf,
  sortTopics,
} from "@/lib/crm/blog-rules";
import { blogWorkspace, generateBlogImage, readPlan, reportStage, saveContent, setPlan, setTopic, sourceSha, upsertTopic } from "@/lib/crm/blog";
import { CrmError } from "@/lib/crm/service";
import { signBlogImageLink } from "@/lib/storage/media-link";

/**
 * Blog line over MCP. The worker on the owner's Mac plans, writes and
 * publishes; these tools keep the CRM (the cockpit) up to date. Every write is
 * idempotent by slug. A number that was not read is sent as absent and comes
 * back as null, never 0.
 */

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (body: string, isError = false): Text => ({ content: [{ type: "text", text: body }], ...(isError ? { isError: true } : {}) });
const json = (v: unknown) => text(JSON.stringify(v, null, 1));
const guard = (key: ApiKeyRow, scope: "crm:read" | "crm:write") => (key.scopes.includes(scope) ? null : text(`Refused: this API key is missing the '${scope}' scope.`, true));
async function run(fn: () => Promise<Text>): Promise<Text> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CrmError) return text(err.message, true);
    if (err instanceof z.ZodError) return text(err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), true);
    throw err;
  }
}

export const BLOG_TOOL_SCOPES: Record<string, "crm:read" | "crm:write"> = {
  blog_plan_get: "crm:read",
  blog_plan_set: "crm:write",
  blog_topic_upsert: "crm:write",
  blog_topic_list: "crm:read",
  blog_topic_set: "crm:write",
  blog_post_update: "crm:write",
  blog_result_log: "crm:write",
  blog_post_content: "crm:write",
  blog_post_get: "crm:read",
  blog_image_generate: "crm:write",
  blog_image_list: "crm:read",
};

const ws = z.string().trim().min(1).describe("Workspace slug, name or id.");
const slug = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{1,118}$/, "slug is lowercase letters, digits and dashes")
  .describe("Article slug, the part after /blog/.");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const count = z.number().int().min(0);

const planFields = {
  enabled: z.boolean().optional(),
  weekdays: z.array(z.enum(WEEKDAYS)).max(7).optional().describe('Publish days, e.g. ["tue"].'),
  time: z.string().optional().describe("HH:MM, 24 hours, in timezone."),
  timezone: z.string().optional().describe("IANA zone, e.g. Asia/Dhaka."),
  perWeek: z.number().int().min(1).max(7).optional().describe("Must equal the number of weekdays."),
  mode: z.enum(["auto", "approve"]).optional().describe("auto publishes by itself; approve waits for the owner's click after review."),
  mix: z.object({ howto: count.optional(), comparison: count.optional(), trend: count.optional(), data: count.optional() }).optional().describe("A cycle of kinds, e.g. 2 howto, 1 comparison, 1 trend."),
  startsOn: day.nullable().optional().describe("First possible publish day."),
};

const topicS = z.object({
  workspace: ws,
  slug,
  title: z.string().trim().min(3).max(300),
  keyword: z.string().trim().max(200).nullable().optional(),
  volume: count.nullable().optional().describe("US searches a month; leave out when not read."),
  difficulty: z.number().int().min(0).max(100).nullable().optional(),
  kind: z.enum(KINDS).nullable().optional(),
  why: z.string().trim().max(600).nullable().optional().describe("One plain sentence: why this topic."),
  source: z.enum(SOURCES),
  evidenceUrl: z.string().url().nullable().optional(),
  priority: z.number().int().min(-1000).max(1000).nullable().optional().describe("Higher first. The owner's own order always wins."),
});

const contentS = z.object({
  workspace: ws,
  slug,
  title: z.string().trim().min(3).max(300),
  description: z.string().trim().max(400).nullable().optional(),
  markdown: z.string().min(1).max(200_000).describe("The article as Markdown. Shown as text, never as HTML."),
  keywords: z
    .array(
      z.object({
        keyword: z.string().trim().min(1).max(200),
        main: z.boolean(),
        used: count.describe("Times in the article."),
        volume: count.nullable().optional(),
        difficulty: z.number().int().min(0).max(100).nullable().optional(),
      }),
    )
    .max(60),
  checks: z.array(z.object({ check: z.string().trim().min(1).max(200), ok: z.boolean(), detail: z.string().max(400).optional() })).max(60),
  internalLinks: z.array(z.string().trim().max(400)).max(60),
  questions: z.array(z.string().trim().max(300)).max(40),
  published: day.nullable().optional(),
  source: z
    .string()
    .min(1)
    .max(200_000)
    .nullable()
    .optional()
    .describe("The complete article file (front matter and body), stored byte for byte. Left out = keep the stored one; null = remove it. A change clears the review."),
  coverImageId: z.string().uuid().nullable().optional().describe("One of this article's own pictures (blog_image_list). Left out = keep; null = none. A change clears the review."),
});

export function registerBlogTools(server: Pick<McpServer, "registerTool">, key: ApiKeyRow): void {
  const userId = key.userId;

  server.registerTool(
    "blog_plan_get",
    {
      title: "Blog plan of a workspace",
      description:
        "The blog line's plan: enabled, weekdays, time, timezone, perWeek, mode (auto | approve), mix, startsOn, and approvedSlugs (posts the owner approved for their current PR). exists=false means no plan was ever set (the defaults are shown, enabled=false). Read it again right before publishing: enabled=false means stop.",
      inputSchema: z.object({ workspace: ws }),
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const { scope } = await blogWorkspace(userId, z.object({ workspace: ws }).parse(args).workspace);
        return json(await readPlan(scope));
      }),
  );

  server.registerTool(
    "blog_plan_set",
    {
      title: "Change the blog plan",
      description: "Change any field of the plan; left-out fields keep their value. Refused when perWeek differs from the number of weekdays.",
      inputSchema: z.object({ workspace: ws, ...planFields }),
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = z.object({ workspace: ws, ...planFields }).parse(args);
        const { scope } = await blogWorkspace(userId, f.workspace);
        const { workspace: _w, ...patch } = f;
        return json(await setPlan(scope, patch, "mcp"));
      }),
  );

  server.registerTool(
    "blog_topic_upsert",
    {
      title: "Add or update a blog topic",
      description:
        "Idempotent by slug. A new topic starts as status idea. On an existing topic only the facts change (title, keyword, volume, difficulty, kind, why, evidenceUrl, priority); a left-out field keeps its value, null clears it. Never changes status or the owner's order, and never brings back a skipped topic.",
      inputSchema: topicS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = topicS.parse(args);
        const { scope } = await blogWorkspace(userId, f.workspace);
        const { workspace: _w, ...input } = f;
        const { topic, created } = await upsertTopic(scope, input);
        return json({ created, slug: topic.slug, status: topic.status, volume: topic.volume, difficulty: topic.difficulty, kind: topic.kind });
      }),
  );

  const listS = z.object({ workspace: ws, status: z.enum(STATUSES).optional() });
  server.registerTool(
    "blog_topic_list",
    {
      title: "Blog topics in the owner's order",
      description:
        "Topics in the order to write them: the owner's up/down first, then priority, then oldest. Each with status, kind, keyword, volume and difficulty (null = not read yet), why, source, note, url, prNumber, approved (true only for the current PR), liveAt and the current stage. Filter with status (idea | next | writing | ready | live | skipped).",
      inputSchema: listS,
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = listS.parse(args);
        const { scope } = await blogWorkspace(userId, f.workspace);
        const all = sortTopics(await listBlogTopics(scope));
        const list = f.status ? all.filter((t) => t.status === f.status) : all;
        const stages = await listBlogStages(list.map((t) => t.id));
        return json(
          list.map((t, i) => {
            const p = progressOf(stages.filter((s) => s.topicId === t.id));
            return {
              order: i + 1,
              slug: t.slug,
              title: t.title,
              status: t.status,
              kind: t.kind,
              keyword: t.keyword,
              volume: t.volume,
              difficulty: t.difficulty,
              why: t.why,
              source: t.source,
              evidenceUrl: t.evidenceUrl,
              priority: t.priority,
              ownerOrdered: t.ownerPosition !== null,
              note: t.note,
              url: t.url,
              prNumber: t.prNumber,
              approved: isApproved(t),
              liveAt: t.liveAt?.toISOString() ?? null,
              stage: p.current,
              stageFailed: p.failed,
            };
          }),
        );
      }),
  );

  const setS = z.object({ workspace: ws, slug, status: z.enum(STATUSES).optional(), priority: z.number().int().min(-1000).max(1000).nullable().optional(), note: z.string().max(2000).nullable().optional() });
  server.registerTool(
    "blog_topic_set",
    {
      title: "Set a blog topic's status, priority or note",
      description: "Status idea | next | writing | ready | live | skipped. The owner's order cannot be changed here.",
      inputSchema: setS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = setS.parse(args);
        const { scope } = await blogWorkspace(userId, f.workspace);
        const t = await setTopic(scope, f.slug, { status: f.status, priority: f.priority, note: f.note });
        return json({ slug: t.slug, status: t.status, priority: t.priority, note: t.note });
      }),
  );

  const updS = z.object({
    workspace: ws,
    slug,
    stage: z.enum(STAGES),
    state: z.enum(STATES),
    note: z.string().max(2000).nullable().optional(),
    url: z.string().url().nullable().optional(),
    prNumber: z.number().int().positive().nullable().optional(),
    liveAt: z.string().datetime({ offset: true }).nullable().optional(),
    sourceSha256: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/, "64 hex characters")
      .optional()
      .describe("Only with stage review, state done: the sha256 of the text that was reviewed. Refused unless it is the stored source; then that exact text counts as reviewed."),
  });
  server.registerTool(
    "blog_post_update",
    {
      title: "Report an article's stage",
      description:
        "One stage of an article: topic | research | draft | factcheck | page | review | live | indexed | result14, state running | done | failed. Status follows: first running stage -> writing, review done -> ready, live done -> live; a failed stage leaves the status. A new prNumber clears an earlier approval. Refused (stop work) when the owner skipped the topic.",
      inputSchema: updS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = updS.parse(args);
        const { scope } = await blogWorkspace(userId, f.workspace);
        const { topic, progress } = await reportStage(scope, f);
        return json({ slug: topic.slug, status: topic.status, approved: isApproved(topic), bar: `${progress.done}/${progress.total}`, current: progress.current });
      }),
  );

  const resS = z.object({
    workspace: ws,
    slug,
    day,
    impressions: count.optional(),
    clicks: count.optional(),
    position: z.number().min(0).max(1000).optional(),
    indexed: z.boolean().optional(),
    ctaClicks: z.object({ side: count.optional(), top: count.optional(), mid: count.optional(), end: count.optional() }).optional(),
    state: z.string().max(16).optional(),
  });
  server.registerTool(
    "blog_result_log",
    {
      title: "Log an article's results for a day",
      description:
        "One row per slug and day (writing it again replaces the given fields). impressions, clicks, position from Google; indexed true/false; ctaClicks per install button place. A number you did not read: leave it out, it stays missing.",
      inputSchema: resS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = resS.parse(args);
        const { scope } = await blogWorkspace(userId, f.workspace);
        const t = await findBlogTopic(scope, f.slug);
        if (!t) throw new CrmError(`No blog topic "${f.slug}".`);
        const row = await saveBlogResult({ topicId: t.id, day: f.day, impressions: f.impressions, clicks: f.clicks, position: f.position, indexed: f.indexed, ctaClicks: f.ctaClicks, state: f.state });
        return json({ slug: t.slug, day: row.day, impressions: row.impressions, clicks: row.clicks, position: row.position, indexed: row.indexed, ctaClicks: row.ctaClicks });
      }),
  );

  server.registerTool(
    "blog_post_content",
    {
      title: "Store what was written for an article",
      description:
        "The article as the owner should see it in the CRM: title, description, Markdown, keywords (main or not, times used, volume and difficulty or null), SEO checks, internal links, questions answered, published day. One row per slug; the last write wins.",
      inputSchema: contentS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = contentS.parse(args);
        const { scope } = await blogWorkspace(userId, f.workspace);
        const { workspace: _w, ...c } = f;
        const row = await saveContent(scope, c);
        return json({
          slug: f.slug,
          saved: row.updatedAt.toISOString(),
          words: c.markdown.split(/\s+/).filter(Boolean).length,
          sourceSha256: row.source ? sourceSha(row.source) : null,
          reviewedSha256: row.reviewedSha256,
          coverImageId: row.coverImageId,
        });
      }),
  );

  const getS = z.object({ workspace: ws, slug });
  server.registerTool(
    "blog_post_get",
    {
      title: "Fetch a stored blog article",
      description:
        "Everything stored for one article, for the publisher: the complete file in `source` (byte for byte as sent) with `sourceSha256` computed by the server, `reviewedSha256` (the text that passed review, or null) and `reviewed` (true only when they match), `coverImageId` with a one-hour `coverLink`, title, description, markdown, keywords, checks, links, questions, published, the topic's status, url, prNumber, approval and stages. Error when the slug is unknown or no article was stored yet.",
      inputSchema: getS,
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = getS.parse(args);
        const { scope } = await blogWorkspace(userId, f.workspace);
        const t = await findBlogTopic(scope, f.slug);
        if (!t) throw new CrmError(`No blog topic "${f.slug}".`);
        const c = await getBlogContent(t.id);
        if (!c) throw new CrmError(`"${f.slug}" has no stored article yet (nothing was sent with blog_post_content).`);
        const stages = await listBlogStages([t.id]);
        const sha = c.source ? sourceSha(c.source) : null;
        return json({
          slug: t.slug,
          status: t.status,
          approved: isApproved(t),
          prNumber: t.prNumber,
          url: t.url,
          liveAt: t.liveAt?.toISOString() ?? null,
          stages: stages.map((s) => ({ stage: s.stage, state: s.state, note: s.note, at: s.updatedAt.toISOString() })),
          title: c.title,
          description: c.description,
          published: c.published,
          source: c.source,
          sourceSha256: sha,
          sourceBytes: c.source ? Buffer.byteLength(c.source, "utf8") : null,
          reviewedSha256: c.reviewedSha256,
          reviewed: Boolean(sha && c.reviewedSha256 === sha),
          coverImageId: c.coverImageId,
          coverLink: c.coverImageId ? imageLink(c.coverImageId) : null,
          markdown: c.markdown,
          keywords: c.keywords,
          checks: c.checks,
          internalLinks: c.internalLinks,
          questions: c.questions,
          updatedAt: c.updatedAt.toISOString(),
        });
      }),
  );

  const genS = z.object({
    workspace: ws,
    slug,
    scene: z.string().trim().min(12).max(800).describe("What the picture shows, in plain words. The server adds the house style (dark, one warm orange light, no text, logos or faces)."),
    role: z.enum(["cover", "inline"]),
  });
  server.registerTool(
    "blog_image_generate",
    {
      title: "Make a picture for a blog article (paid)",
      description:
        "One landscape picture (16:9) from the paid image model, stored with the article. At most 4 per article and 20 a month per workspace; refused above that, before any money is spent. Look at the picture (blog_image_list gives a link) before you use it.",
      inputSchema: genS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = genS.parse(args);
        const { scope } = await blogWorkspace(userId, f.workspace);
        const img = await generateBlogImage(scope, f);
        return json({ id: img.id, role: img.role, model: img.model, costUsd: img.costUsd, width: img.width, height: img.height, link: imageLink(img.id) });
      }),
  );

  const imgS = z.object({ workspace: ws, slug });
  server.registerTool(
    "blog_image_list",
    {
      title: "Pictures made for a blog article",
      description: "Each picture with role, scene, model, cost, size and a download link valid one hour.",
      inputSchema: imgS,
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = imgS.parse(args);
        const { scope } = await blogWorkspace(userId, f.workspace);
        const t = await findBlogTopic(scope, f.slug);
        if (!t) throw new CrmError(`No blog topic "${f.slug}".`);
        const imgs = await listBlogImages([t.id]);
        const [content] = await listBlogContents([t.id]);
        return json({
          slug: t.slug,
          hasContent: Boolean(content),
          images: imgs.map((i) => ({ id: i.id, role: i.role, scene: i.scene, model: i.model, costUsd: i.costUsd, width: i.width, height: i.height, contentType: i.contentType, made: i.createdAt.toISOString(), link: imageLink(i.id) })),
        });
      }),
  );
}

function imageLink(id: string): string {
  const { exp, sig } = signBlogImageLink(id);
  const base = process.env.NEXT_PUBLIC_APP_URL || "https://webdevarif.com";
  return `${base}/api/crm/blog-image?id=${id}&exp=${exp}&sig=${sig}`;
}
