import "server-only";

import { addOutreachEvent, listDraftsWithBrokenLinks, listReviewsOfProspect, updateOutreach, type OutreachTrackerRow } from "@kit/database";
import { env } from "@kit/shared/env";

import { chat } from "@/lib/ai/openrouter";

import { z } from "zod";

import { DraftSchema, FIT_SYSTEM, FitSchema, TEMPLATES, hasBrokenLinks, protectLinks, restoreLinks, draftProblems, draftSystem, draftUserPrompt, jsonFromText, storeBriefText, type Draft, type Fit, type StoreBrief, type TemplateKey } from "./fit";

/** One JSON answer from the free LLM (falls back to OpenRouter's free/cheap chain when it is not set). */
export async function askJson<T>(system: string, user: string, schema: z.ZodType<T>, temperature: number): Promise<{ ok: true; data: T; model: string } | { ok: false; error: string }> {
  const r = await chat([{ role: "user", content: user }], {
    systemPrompt: `${system}\n\nReply with the JSON object only.`,
    json: true,
    temperature,
    maxTokens: 2000,
    timeoutMs: 90_000,
  });
  if (!r.ok) return { ok: false, error: r.error.kind };
  const data = jsonFromText(r.data.text, schema);
  return data ? { ok: true, data, model: r.data.modelUsed } : { ok: false, error: "no valid JSON in the answer" };
}

/**
 * Step 3: the fit check and the email draft for a store the lead finder
 * found. Both run on the free LLM (FreeLLMAPI, when configured; chat()
 * routes there for plain text). The draft is rendered with the GoFitment
 * admin's own template (template_render, read-only) and waits for the
 * owner's approval. Nothing is sent here.
 */

type LeadData = Record<string, unknown> & {
  enrich?: { title?: string | null; siteName?: string | null; domain?: string; products?: StoreBrief["products"]; fitmentApps?: string[]; checks?: { tech?: { name: string }[] | null } };
  fit?: Fit & { at: string; model: string; attempts?: number };
  draft?: StoredDraft;
};

export type StoredDraft = Draft & {
  template: TemplateKey;
  templateName: string;
  html: string | null;
  renderError: string | null;
  problems: string[];
  at: string;
  model: string;
  editedByOwner?: boolean;
};

const MAX_ATTEMPTS = 8;

async function briefOf(p: OutreachTrackerRow): Promise<StoreBrief> {
  const data = (p.leadData ?? {}) as LeadData;
  const e = data.enrich ?? {};
  const reviews = await listReviewsOfProspect(p.userId, p.id);
  return {
    name: p.companyName ?? "this store",
    country: p.country,
    domain: e.domain ?? null,
    siteTitle: [e.siteName, e.title].filter((x, i, a) => x && a.indexOf(x) === i).join(" · ") || null,
    products: e.products ?? null,
    fitmentApps: e.fitmentApps ?? [],
    tech: (e.checks?.tech ?? []).map((t) => t.name),
    reviews: reviews.map((r) => ({ app: r.appName ?? r.appHandle, appHandle: r.appHandle, rating: r.rating, usage: r.usage, body: r.body })),
    hasEmail: !!p.contactEmail,
  };
}

/** Calls the GoFitment admin MCP. Read-only tools only. */
async function adminTool<T>(name: string, args: Record<string, unknown>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  if (!env.GOFITMENT_ADMIN_MCP_URL || !env.GOFITMENT_ADMIN_MCP_TOKEN) return { ok: false, error: "GoFitment admin is not connected (GOFITMENT_ADMIN_MCP_URL/TOKEN)." };
  try {
    const res = await fetch(env.GOFITMENT_ADMIN_MCP_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.GOFITMENT_ADMIN_MCP_TOKEN}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    const raw = await res.text();
    const line = raw.split("\n").find((l) => l.startsWith("data:"))?.slice(5) ?? raw;
    const msg = JSON.parse(line) as { result?: { content?: { text?: string }[]; isError?: boolean }; error?: { message?: string } };
    const text = msg.result?.content?.[0]?.text ?? "";
    if (msg.error || msg.result?.isError) return { ok: false, error: (msg.error?.message ?? text).slice(0, 300) };
    return { ok: true, data: JSON.parse(text) as T };
  } catch (e) {
    return { ok: false, error: String((e as Error).message ?? e).slice(0, 300) };
  }
}

/** Renders a draft with the stored GoFitment template. */
export async function renderDraft(d: Draft, template: TemplateKey): Promise<{ html: string | null; error: string | null }> {
  const r = await adminTool<{ html: string }>("template_render", {
    templateId: TEMPLATES[template].id,
    subject: d.subject,
    body: protectLinks(d.body),
    ...(d.heading ? { heading: d.heading } : {}),
  });
  if (!r.ok) return { html: null, error: r.error };
  const html = restoreLinks(r.data.html);
  return hasBrokenLinks(html) ? { html: null, error: "The template broke a link in this email; edit the text or press Check again." } : { html, error: null };
}

/** Re-renders drafts saved with broken links (before the link fix). A few per run. */
export async function repairBrokenDrafts(limit: number): Promise<number> {
  let fixed = 0;
  for (const p of await listDraftsWithBrokenLinks(limit)) {
    const data = (p.leadData ?? {}) as LeadData;
    const d = data.draft;
    if (!d) continue;
    const r = await renderDraft({ subject: d.subject, body: d.body, heading: d.heading ?? null }, d.template);
    if (!r.html) continue;
    await updateOutreach(p.id, p.userId, { leadData: { ...data, draft: { ...d, html: r.html, renderError: null } } });
    fixed += 1;
  }
  return fixed;
}

export type QualifyOutcome = { stage: string; note: string };

/** Fit check, then (if it fits and has an email) a draft. Saves both. */
export async function qualifyLead(p: OutreachTrackerRow): Promise<QualifyOutcome> {
  const data = (p.leadData ?? {}) as LeadData;
  const attempts = Number((data as { fitAttempts?: number }).fitAttempts ?? 0) + 1;
  const brief = await briefOf(p);

  const fitRes = await askJson(FIT_SYSTEM, `${storeBriefText(brief)}\n\nQualify this store.`, FitSchema, 0.1);
  if (!fitRes.ok) {
    // The free AI service is sometimes down for hours: wait longer each time
    // (30 min, 1 h, 2 h … up to 12 h) and only ask the owner after 8 tries.
    const stage = attempts >= MAX_ATTEMPTS ? "check" : "fit_retry";
    const waitMin = Math.min(12 * 60, 30 * 2 ** (attempts - 1));
    await updateOutreach(p.id, p.userId, { leadStage: stage, leadData: { ...data, fitAttempts: attempts, fitError: fitRes.error, fitRetryAfter: new Date(Date.now() + waitMin * 60_000).toISOString() } });
    return { stage, note: `AI fit check failed (${fitRes.error}), attempt ${attempts}.` };
  }
  const fit = { ...fitRes.data, at: new Date().toISOString(), model: fitRes.model, attempts };

  if (fit.fit === "no") {
    await save(p, { leadStage: "not_fit", leadData: { ...data, fit } }, "Not a fit for GoFitment", `${fit.score}/100. ${fit.reasons.join(" ")}`);
    return { stage: "not_fit", note: fit.reasons[0] ?? "" };
  }
  if (!p.contactEmail) {
    await save(p, { leadStage: "fit_no_email", leadData: { ...data, fit } }, `Fits GoFitment (${fit.score}/100), no email`, `${fit.reasons.join(" ")} No deliverable email on the site: contact by hand (contact form or social).`);
    return { stage: "fit_no_email", note: "fits, no email" };
  }

  const draft = await writeDraft(brief, fit);
  if (!draft) {
    await save(p, { leadStage: "check", leadData: { ...data, fit } }, `Fits GoFitment (${fit.score}/100), draft failed`, "The AI could not write a draft that passes the checks. Write one by hand or press Write again.");
    return { stage: "check", note: "draft failed" };
  }
  await save(
    p,
    { leadStage: "drafted", leadData: { ...data, fit, draft } },
    `Draft ready (${fit.fit}, ${fit.score}/100)`,
    `Template: ${draft.templateName}. Subject: ${draft.subject}${draft.renderError ? `\nHTML not rendered: ${draft.renderError}` : ""}`,
  );
  return { stage: "drafted", note: draft.subject };
}

/** Writes a draft; one retry when the first breaks a rule. Null when both fail. */
export async function writeDraft(brief: StoreBrief, fit: Fit): Promise<StoredDraft | null> {
  let extra = "";
  for (let i = 0; i < 2; i++) {
    const r = await askJson(draftSystem(), draftUserPrompt(brief, fit) + extra, DraftSchema, 0.5);
    if (!r.ok) continue;
    const d = { ...r.data, body: r.data.body.trim(), heading: r.data.heading ?? null };
    const problems = draftProblems(d);
    if (problems.length && i === 0) {
      extra = `\n\nYour previous draft broke these rules: ${problems.join("; ")}. Write it again and fix them.`;
      continue;
    }
    if (problems.length) return null;
    const rendered = await renderDraft(d, fit.template);
    return { ...d, template: fit.template, templateName: TEMPLATES[fit.template].name, html: rendered.html, renderError: rendered.error, problems, at: new Date().toISOString(), model: r.model };
  }
  return null;
}

/** The owner edited the subject or body: check and re-render, keep the fit. */
export async function reviseDraft(p: OutreachTrackerRow, edit: { subject: string; body: string }): Promise<{ ok: boolean; message: string }> {
  const data = (p.leadData ?? {}) as LeadData;
  const old = data.draft;
  if (!old) return { ok: false, message: "No draft to edit." };
  const d: Draft = { subject: edit.subject.trim(), body: edit.body.trim(), heading: old.heading ?? null };
  const parsed = DraftSchema.safeParse(d);
  if (!parsed.success) return { ok: false, message: "Subject needs 3 to 90 characters and the body 80 to 1500." };
  const problems = draftProblems(d);
  const rendered = await renderDraft(d, old.template);
  await updateOutreach(p.id, p.userId, {
    leadData: { ...data, draft: { ...old, ...d, html: rendered.html, renderError: rendered.error, problems, at: new Date().toISOString(), editedByOwner: true } },
  });
  return { ok: true, message: problems.length ? `Saved. Check: ${problems.join("; ")}.` : "Draft saved." };
}

async function save(p: OutreachTrackerRow, patch: Parameters<typeof updateOutreach>[2], subject: string, body: string) {
  await updateOutreach(p.id, p.userId, patch);
  await addOutreachEvent({
    userId: p.userId,
    outreachId: p.id,
    kind: "note",
    subject: subject.slice(0, 300),
    body,
    source: "pipeline",
    externalId: `qualify:${new Date().toISOString().slice(0, 16)}:${patch.leadStage}`,
  });
}
