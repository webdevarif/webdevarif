import "server-only";

import { addOutreachEvent, getOutreachById, listDraftsWithBrokenLinks, listReviewsOfProspect, updateOutreach, type OutreachTrackerRow } from "@kit/database";

import { chat } from "@/lib/ai/openrouter";
import { workspaceLearning } from "@/lib/outreach/learn";
import { ANGLES, lessonsBlock, pickAngle, type AngleKey } from "@/lib/outreach/learning";

import { z } from "zod";

import { fetchPage } from "./enrich";
import { adminTool } from "./gofitment-admin";
import { ensurePreview, isHeadlessError, previewWorthy, type StoredPreview } from "./preview";
import {
  DraftSchema,
  FIT_SYSTEM,
  FitSchema,
  TEMPLATES,
  draftProblems,
  draftSystem,
  draftUserPrompt,
  hasBrokenLinks,
  jsonFromText,
  previewLinkIn,
  protectLinks,
  restoreLinks,
  situationOf,
  storeBriefText,
  type Draft,
  type Fit,
  type Situation,
  type StoreBrief,
  type TemplateKey,
} from "./fit";
import { detectFitmentApps } from "./store-match";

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
  situation?: Situation;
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
  /** The personal store preview this draft links to, if one was made. */
  previewUrl?: string | null;
  /** How the mail opens (learning.ts); results per angle steer the next drafts. */
  angle?: AngleKey;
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
    reviews: reviews.map((r) => ({ app: r.appName ?? r.appHandle, appHandle: r.appHandle, rating: r.rating, usage: r.usage, body: r.body, reviewedOn: r.reviewedOn ? String(r.reviewedOn) : null })),
    hasEmail: !!p.contactEmail,
  };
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
  const html = restoreLinks(r.data.html, previewLinkIn(d.body));
  if (/GFPREVIEWLINKTOKEN|GFLISTINGLINKTOKEN/.test(html)) return { html: null, error: "The template dropped a link in this email; press Check again." };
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
  // What the store runs today, and whether GoFitment has a real reason to write.
  const situation = await situationFor(brief, data);
  if (situation.action === "hold") {
    await save(p, { leadStage: "hold", leadData: { ...data, fit, situation } }, "Held back: no strong reason to write", situation.summary);
    return { stage: "hold", note: situation.summary };
  }
  if (!p.contactEmail) {
    await save(p, { leadStage: "fit_no_email", leadData: { ...data, fit, situation } }, `Fits GoFitment (${fit.score}/100), no email`, `${fit.reasons.join(" ")} No deliverable email on the site: contact by hand (contact form or social).`);
    return { stage: "fit_no_email", note: "fits, no email" };
  }

  // Stores we write to get their own preview link (GoFitment admin); the mail goes without one if it fails.
  const previewUrl = previewWorthy(situation) ? await ensurePreview(p).catch(() => null) : null;
  // ensurePreview stores the preview (or why it failed) on the prospect: keep it.
  const kept = { ...data, preview: ((await getOutreachById(p.id, p.userId))?.leadData as { preview?: StoredPreview } | null)?.preview ?? (data as { preview?: StoredPreview }).preview };
  if (isHeadlessError(kept.preview?.error)) {
    const why = "Headless Shopify storefront (no theme): GoFitment's search, garage and badges run in a Shopify theme, so they cannot work here.";
    await save(p, { leadStage: "not_fit", leadData: { ...kept, fit, situation } }, "Not a fit for GoFitment", why);
    return { stage: "not_fit", note: why };
  }
  // The angle that earns more opens and replies is used more often; lessons from replies bind every draft.
  const learn = p.workspaceId ? await workspaceLearning(p.userId, p.workspaceId).catch(() => null) : null;
  const angle = pickAngle(learn?.stats ?? [], Math.random(), learn?.waiting);
  const draft = await writeDraft(brief, fit, situation, previewUrl, { angle, lessons: lessonsBlock(learn?.lessons ?? []) });
  if (!draft) {
    await save(p, { leadStage: "check", leadData: { ...kept, fit, situation } }, `Fits GoFitment (${fit.score}/100), draft failed`, `The AI could not write a draft that passes the checks (${lastDraftFailure || "no answer"}). Write one by hand or press Check again.`);
    return { stage: "check", note: "draft failed" };
  }
  await save(
    p,
    { leadStage: "drafted", leadData: { ...kept, fit, draft, situation } },
    `Draft ready (${fit.fit}, ${fit.score}/100)`,
    `${situation.summary}\nTemplate: ${draft.templateName}. Angle: ${draft.angle ? ANGLES[draft.angle].label : "-"}. Subject: ${draft.subject}${draft.previewUrl ? `\nStore preview: ${draft.previewUrl}` : ""}${draft.renderError ? `\nHTML not rendered: ${draft.renderError}` : ""}`,
  );
  return { stage: "drafted", note: draft.subject };
}

/** Writes a draft; one retry when the first breaks a rule. Null when both fail. */
export let lastDraftFailure = "";

export async function writeDraft(brief: StoreBrief, fit: Fit, situation?: Situation, previewUrl?: string | null, how?: { angle: AngleKey; lessons: string }): Promise<StoredDraft | null> {
  const style = how ? [ANGLES[how.angle].prompt, how.lessons].filter(Boolean).join("\n") : undefined;
  let extra = "";
  lastDraftFailure = "";
  for (let i = 0; i < 3; i++) {
    const r = await askJson(draftSystem(previewUrl), draftUserPrompt(brief, fit, situation, previewUrl, style) + extra, DraftSchema, 0.5);
    if (!r.ok) {
      lastDraftFailure = `the AI did not answer (${r.error})`;
      continue;
    }
    const d = { ...r.data, body: r.data.body.trim(), heading: r.data.heading ?? null };
    const problems = draftProblems(d, previewUrl);
    if (problems.length && i < 2) {
      lastDraftFailure = problems.join("; ");
      extra = `\n\nYour previous draft broke these rules: ${problems.join("; ")}. Write it again and fix them.`;
      continue;
    }
    if (problems.length) {
      lastDraftFailure = problems.join("; ");
      return null;
    }
    const rendered = await renderDraft(d, fit.template);
    return { ...d, template: fit.template, templateName: TEMPLATES[fit.template].name, html: rendered.html, renderError: rendered.error, problems, at: new Date().toISOString(), model: r.model, previewUrl: previewUrl ?? null, ...(how ? { angle: how.angle } : {}) };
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
  const problems = draftProblems(d, old.previewUrl ?? null);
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

/**
 * Reads the storefront now (which YMM app runs, if any) and the catalogue
 * size, then decides the store's situation. A site that cannot be read
 * counts as "unknown", never as "removed".
 */
async function situationFor(brief: StoreBrief, data: LeadData): Promise<Situation> {
  const domain = brief.domain ?? data.enrich?.domain ?? null;
  let appsNow: string[] | null = null;
  let catalogueCount: number | null = null;
  if (domain) {
    const home = await fetchPage(`https://${domain}/`);
    if (home.ok && home.html.length > 20_000 && /shopify/i.test(home.html)) appsNow = detectFitmentApps(home.html);
    const pj = await fetchPage(`https://${domain}/products.json?limit=250`);
    if (pj.ok) {
      try {
        catalogueCount = ((JSON.parse(pj.html) as { products?: unknown[] }).products ?? []).length;
      } catch {
        catalogueCount = null;
      }
    }
  }
  // Product types and the site title only: "steering wheel cover" is not a wheel store.
  const words = [...(brief.products?.types ?? []), brief.siteTitle ?? ""].join(" ").replace(/steering wheels?/gi, "");
  return situationOf({
    reviews: brief.reviews.map((r) => ({ appHandle: r.appHandle, app: r.app, rating: r.rating, reviewedOn: r.reviewedOn ?? null, usage: r.usage })),
    appsNow,
    catalogueCount,
    sellsWheels: /\b(wheels?|rims?|tyres?|tires?)\b/i.test(words),
    now: new Date(),
  });
}
