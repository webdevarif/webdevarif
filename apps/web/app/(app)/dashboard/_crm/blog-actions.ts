"use server";

import { revalidatePath } from "next/cache";

import { getBlogContent, listBlogImages, listBlogResults, listBlogStages } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { addOwnerTopic, approveTopic, blogWorkspace, moveTopic, readContent, setPlan, setTopic } from "@/lib/crm/blog";
import { siteFor } from "@/lib/crm/blog-data";
import { WEEKDAYS, type PlanShape, type Weekday } from "@/lib/crm/blog-rules";
import { CrmError } from "@/lib/crm/service";

/**
 * The owner's few moves on the Blog page: switch the line on or off, change
 * the plan, order, skip or add a topic, approve in approve mode, and open an
 * article to read it. Everything else is done by the worker.
 */

type Result = { ok: boolean; message: string };

async function scoped(workspace: string) {
  const user = await requireUser();
  return blogWorkspace(user.id, workspace);
}

async function wrap(fn: () => Promise<string>): Promise<Result> {
  try {
    const message = await fn();
    revalidatePath("/dashboard", "layout");
    return { ok: true, message };
  } catch (err) {
    if (err instanceof CrmError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function blogToggleAction(workspace: string, enabled: boolean): Promise<Result> {
  return wrap(async () => {
    const { scope } = await scoped(workspace);
    await setPlan(scope, { enabled }, "owner");
    return enabled ? "The blog line is on." : "The blog line is off. The worker stops before it publishes.";
  });
}

export async function blogPlanAction(workspace: string, f: { weekdays: string[]; time: string; mode: string; startsOn: string | null }): Promise<Result> {
  return wrap(async () => {
    const { scope } = await scoped(workspace);
    const weekdays = f.weekdays.filter((d): d is Weekday => (WEEKDAYS as readonly string[]).includes(d));
    if (!weekdays.length) throw new CrmError("Pick at least one day.");
    const patch: Partial<PlanShape> = { weekdays, perWeek: weekdays.length, time: f.time, mode: f.mode === "approve" ? "approve" : "auto", startsOn: f.startsOn || null };
    await setPlan(scope, patch, "owner");
    return "Plan saved.";
  });
}

export async function blogMoveAction(workspace: string, slug: string, dir: "up" | "down"): Promise<Result> {
  return wrap(async () => {
    const { scope } = await scoped(workspace);
    await moveTopic(scope, slug, dir === "up" ? "up" : "down");
    return "Moved.";
  });
}

export async function blogSkipAction(workspace: string, slug: string, skip: boolean): Promise<Result> {
  return wrap(async () => {
    const { scope } = await scoped(workspace);
    await setTopic(scope, slug, { status: skip ? "skipped" : "next" });
    return skip ? "Skipped. The worker will not write it." : "Back in the list.";
  });
}

export async function blogAddTopicAction(workspace: string, line: string): Promise<Result> {
  return wrap(async () => {
    const { scope } = await scoped(workspace);
    const t = await addOwnerTopic(scope, line);
    return `Added "${t.title}" at the top. The worker adds its keyword and numbers.`;
  });
}

export async function blogApproveAction(workspace: string, slug: string): Promise<Result> {
  return wrap(async () => {
    const { scope } = await scoped(workspace);
    await approveTopic(scope, slug);
    return "Approved. It goes out at its time.";
  });
}

export type ArticleView = {
  slug: string;
  title: string;
  description: string | null;
  markdown: string | null;
  keywords: { keyword: string; main: boolean; used: number; volume: number | null; difficulty: number | null }[];
  checks: { check: string; ok: boolean; detail?: string }[];
  internalLinks: string[];
  questions: string[];
  published: string | null;
  updatedAt: string | null;
  url: string | null;
  /** The workspace's site, for links to its own pages; null when none is connected. */
  site: string | null;
  images: { id: string; role: string; scene: string; model: string; costUsd: number | null; width: number | null; height: number | null }[];
  stages: { stage: string; state: string; note: string | null; at: string }[];
  results: { day: string; impressions: number | null; clicks: number | null; position: number | null; indexed: boolean | null }[];
};

/** One article for the dialog, read when it opens (the page does not carry every article's text). */
export async function blogArticleAction(workspace: string, slug: string): Promise<{ ok: true; article: ArticleView } | { ok: false; message: string }> {
  try {
    const { scope } = await scoped(workspace);
    const r = await readContent(scope, slug);
    const site = await siteFor(scope.userId, scope.workspaceId);
    if (!r) return { ok: false, message: "This article is not tracked by the blog line." };
    const c = r.content ?? (await getBlogContent(r.topic.id));
    const [stages, results, images] = await Promise.all([listBlogStages([r.topic.id]), listBlogResults([r.topic.id]), r.images.length ? Promise.resolve(r.images) : listBlogImages([r.topic.id])]);
    return {
      ok: true,
      article: {
        slug,
        title: c?.title ?? r.topic.title,
        description: c?.description ?? null,
        markdown: c?.markdown ?? null,
        keywords: (c?.keywords ?? []).map((k) => ({ keyword: k.keyword, main: k.main, used: k.used, volume: k.volume ?? null, difficulty: k.difficulty ?? null })),
        checks: c?.checks ?? [],
        internalLinks: c?.internalLinks ?? [],
        questions: c?.questions ?? [],
        published: c?.published ?? null,
        updatedAt: c?.updatedAt.toISOString() ?? null,
        url: r.topic.url,
        site,
        images: images.map((i) => ({ id: i.id, role: i.role, scene: i.scene, model: i.model, costUsd: i.costUsd, width: i.width, height: i.height })),
        stages: stages.map((s) => ({ stage: s.stage, state: s.state, note: s.note, at: s.updatedAt.toISOString() })),
        results: results.slice(0, 14).map((x) => ({ day: x.day, impressions: x.impressions, clicks: x.clicks, position: x.position, indexed: x.indexed })),
      },
    };
  } catch (err) {
    if (err instanceof CrmError) return { ok: false, message: err.message };
    throw err;
  }
}
