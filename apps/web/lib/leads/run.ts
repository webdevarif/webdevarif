import "server-only";

import { claimFitRetry, claimLeadsAtStage, listProspectsWithPreview, logActivity, requeueDraftsWithoutPreview, requeueDraftsWithoutSituation, updateOutreach, type OutreachTrackerRow } from "@kit/database";

import { enrichFromPaste, enrichLead, searchesLeft } from "./enrich";
import { runMapsSource, type MapsRun } from "./maps-source";
import { refreshPreviewViews } from "./preview";
import { qualifyLead, repairBrokenDrafts } from "./qualify";

/**
 * Works through prospects waiting for the lead finder, one at a time:
 * new ones first ("collected": free name guesses, then one web search if
 * today's searches are not used up), then the ones waiting only for a web
 * search. One run at a time per server process.
 */
let running = false;

export type LeadRunResult = { processed: number; found: number; withEmail: number; notFound: number; waiting: number; qualified: number; drafted: number; notFit: number; repaired?: number; requeued?: number; maps?: MapsRun | null; costUsd: number; seconds: number; skipped?: string };

export async function runLeadFinder(opts: { limit: number; budgetMs: number }): Promise<LeadRunResult> {
  const started = Date.now();
  const res: LeadRunResult = { processed: 0, found: 0, withEmail: 0, notFound: 0, waiting: 0, qualified: 0, drafted: 0, notFit: 0, costUsd: 0, seconds: 0 };
  if (running) return { ...res, skipped: "already running" };
  running = true;
  const touched = new Map<string, { userId: string; workspaceId: string | null; found: number; email: number; none: number }>();
  let retried = 0;
  try {
    // New stores from Google Maps (workspaces that turned it on), one search per run.
    res.maps = await runMapsSource(Math.min(90_000, Math.round(opts.budgetMs / 3))).catch(() => null);
    res.repaired = await repairBrokenDrafts(10).catch(() => 0);
    // Drafts written before the situation check are judged and written again.
    res.requeued = await requeueDraftsWithoutSituation(8).catch(() => 0);
    // Drafts for stores we write to, made before store previews: written again around their own preview.
    res.requeued = (res.requeued ?? 0) + (await requeueDraftsWithoutPreview(3).catch(() => 0));
    // Who opened their preview (a note on the prospect the first time).
    for (const p of await listProspectsWithPreview(10).catch(() => [])) await refreshPreviewViews(p).catch(() => null);
    while (res.processed < opts.limit && Date.now() - started < opts.budgetMs) {
      const today = new Date().toISOString().slice(0, 10);
      const left = await searchesLeft(today);
      // Found stores get their fit check and draft first (free LLM, seconds),
      // then new stores are looked up, then the ones waiting for a search.
      let [q] = await claimLeadsAtStage("enriched", "qualifying", 1);
      if (!q && retried < 5) {
        // Fit checks the AI service failed get another try once their wait is over (up to 5 per run).
        q = (await claimFitRetry()) ?? undefined;
        if (q) retried += 1;
      }
      if (q) {
        res.processed += 1;
        await qualifyOne(q, res);
        continue;
      }
      let [p] = await claimLeadsAtStage("collected", "enriching", 1);
      if (!p && left > 0) [p] = await claimLeadsAtStage("needs_search", "enriching", 1);
      if (!p) break;
      await one(p, today, left > 0, res, touched);
    }
  } finally {
    running = false;
  }
  for (const t of touched.values()) {
    if (!t.found && !t.none) continue;
    await logActivity({
      userId: t.userId,
      workspaceId: t.workspaceId,
      kind: "outreach_step",
      summary: `Lead finder: ${t.found} stores found (${t.email} with email), ${t.none} not found`,
      source: "system",
    });
  }
  res.seconds = Math.round((Date.now() - started) / 1000);
  return res;
}

/** Runs the lead finder now for one prospect (the "Find store now" button). */
export async function runLeadFinderFor(userId: string, id: string): Promise<{ ok: boolean; message: string }> {
  for (const stage of ["collected", "needs_search", "no_site"]) {
    const [p] = await claimLeadsAtStage(stage, "enriching", 1, { onlyId: id });
    if (!p) continue;
    if (p.userId !== userId) {
      await updateOutreach(p.id, p.userId, { leadStage: stage });
      return { ok: false, message: "Not your prospect." };
    }
    const today = new Date().toISOString().slice(0, 10);
    const r = await enrichLead(p, { today, allowSearch: (await searchesLeft(today)) > 0 }).catch(async (e) => {
      await updateOutreach(p.id, p.userId, { leadStage: stage });
      throw e;
    });
    return {
      ok: true,
      message: r.domain ? `Found ${r.domain}${r.email ? `, email ${r.email}` : ", no email on the site"}.` : r.stage === "needs_search" ? "Not found from the name. Today's web searches are used up; it will try tomorrow." : "No Shopify store found.",
    };
  }
  return { ok: false, message: "This prospect is not waiting for the lead finder (or it is running now)." };
}

async function one(p: OutreachTrackerRow, today: string, allowSearch: boolean, res: LeadRunResult, touched: Map<string, { userId: string; workspaceId: string | null; found: number; email: number; none: number }>) {
  const key = `${p.userId}|${p.workspaceId ?? ""}`;
  const t = touched.get(key) ?? { userId: p.userId, workspaceId: p.workspaceId, found: 0, email: 0, none: 0 };
  touched.set(key, t);
  res.processed += 1;
  try {
    const r = await enrichLead(p, { today, allowSearch });
    res.costUsd += r.costUsd;
    if (r.domain) {
      res.found += 1;
      t.found += 1;
    }
    if (r.email) {
      res.withEmail += 1;
      t.email += 1;
    }
    if (r.stage === "no_site") {
      res.notFound += 1;
      t.none += 1;
    }
    if (r.stage === "needs_search") res.waiting += 1;
  } catch {
    // Back in line; the next run tries again.
    await updateOutreach(p.id, p.userId, { leadStage: "collected" });
  }
}

async function qualifyOne(p: OutreachTrackerRow, res: LeadRunResult) {
  res.qualified += 1;
  try {
    const r = await qualifyLead(p);
    if (r.stage === "drafted") res.drafted += 1;
    if (r.stage === "not_fit") res.notFit += 1;
  } catch {
    await updateOutreach(p.id, p.userId, { leadStage: "fit_retry" });
  }
}

/** "Write again": a fresh fit check and draft for one prospect. */
export async function requalifyFor(userId: string, id: string): Promise<{ ok: boolean; message: string }> {
  for (const stage of ["drafted", "check", "fit_no_email", "not_fit", "rejected", "enriched", "fit_retry"]) {
    const [p] = await claimLeadsAtStage(stage, "qualifying", 1, { onlyId: id });
    if (!p) continue;
    if (p.userId !== userId) {
      await updateOutreach(p.id, p.userId, { leadStage: stage });
      return { ok: false, message: "Not your prospect." };
    }
    const r = await qualifyLead(p).catch(async (e) => {
      await updateOutreach(p.id, p.userId, { leadStage: stage });
      throw e;
    });
    return { ok: true, message: r.stage === "drafted" ? "New draft written." : r.stage === "not_fit" ? "The AI says this store is not a fit." : r.note };
  }
  return { ok: false, message: "Nothing to rewrite for this prospect (or it is running now)." };
}

/** The owner pasted the store's links by hand ("Add links"). Works from any stage before sending. */
export async function pasteLinksFor(userId: string, id: string, text: string): Promise<{ ok: boolean; message: string }> {
  if (text.trim().length < 4) return { ok: false, message: "Paste a website, social link or email first." };
  if (text.length > 20_000) return { ok: false, message: "That is too much text; paste the links only." };
  const stages = ["collected", "needs_search", "no_site", "enriched", "check", "fit_retry", "not_fit", "fit_no_email", "drafted", "rejected", "customer"];
  for (const stage of stages) {
    const [p] = await claimLeadsAtStage(stage, "enriching", 1, { onlyId: id });
    if (!p) continue;
    if (p.userId !== userId) {
      await updateOutreach(p.id, p.userId, { leadStage: stage });
      return { ok: false, message: "Not your prospect." };
    }
    try {
      const r = await enrichFromPaste({ ...p, leadStage: stage }, text);
      if (r.stage == null || r.stage === "enriching") await updateOutreach(p.id, p.userId, { leadStage: stage });
      return r;
    } catch (e) {
      await updateOutreach(p.id, p.userId, { leadStage: stage });
      throw e;
    }
  }
  return { ok: false, message: "This prospect is being worked on or was already emailed." };
}
