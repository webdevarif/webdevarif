import "server-only";

import { getBlogPlan, listBlogTopics, type BlogScope } from "@kit/database";

import type { BlogMark } from "@/components/crm/calendar/month-grid";
import { planOf } from "@/lib/crm/blog";
import { localDate, nextSlots, sortTopics } from "@/lib/crm/blog-rules";

/**
 * Blog posts for the workspace calendar: live ones on their live day, open
 * ones on the slot the plan gives them (ready first, then being written, then
 * the topic list). Only the line's own rows: no network read here.
 */
export async function blogMarks(scope: BlogScope, from: string, to: string, now = new Date()): Promise<BlogMark[]> {
  const plan = planOf(await getBlogPlan(scope));
  const topics = sortTopics(await listBlogTopics(scope));
  const out: BlogMark[] = [];
  for (const t of topics) if (t.status === "live" && t.liveAt) out.push({ day: localDate(t.liveAt, plan.timezone), slug: t.slug, title: t.title, live: true });
  if (plan.enabled) {
    const rank: Record<string, number> = { ready: 0, writing: 1, next: 2 };
    const open = topics.filter((t) => t.status in rank).sort((a, b) => rank[a.status]! - rank[b.status]!);
    const slots = nextSlots(plan, now, open.length);
    open.forEach((t, i) => slots[i] && out.push({ day: localDate(slots[i]!, plan.timezone), slug: t.slug, title: t.title, live: false }));
  }
  return out.filter((m) => m.day >= from && m.day <= to);
}
