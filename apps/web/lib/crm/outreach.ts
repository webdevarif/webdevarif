import "server-only";

import {
  addOutreachEvent,
  getOutreachById,
  logActivity,
  markFollowUp,
  updateOutreach,
  type OutreachEventRow,
  type OutreachTrackerRow,
} from "@kit/database";

import { addDays, dhakaInstant, today } from "./dates";
import { CrmError } from "./service";

/**
 * Prospect pipeline rules, shared by the dashboard and the MCP tools.
 * Every change leaves a line in the prospect's history (outreach_events).
 */

export const PROSPECT_STATUSES = ["draft", "sent", "replied", "interested", "won", "lost", "ghosted"] as const;
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];
export const STATUS_LABEL: Record<string, string> = {
  draft: "To contact",
  sent: "Contacted",
  opened: "Contacted",
  replied: "Replied",
  interested: "Interested",
  won: "Won",
  lost: "Lost",
  ghosted: "No answer",
};
export const EVENT_KINDS = ["sent", "reply", "followup", "note", "call", "meeting"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
type Source = "manual" | "hermes" | "mcp" | "email" | "extension" | "pipeline";

const RANK: Record<string, number> = { draft: 0, sent: 1, opened: 1, ghosted: 1, replied: 2, interested: 3, won: 4, lost: 4 };
const FOLLOW: Partial<Record<ProspectStatus, number>> = { sent: 3, interested: 2, ghosted: 7 };
/** Hands-free pipeline stages, as the owner reads them. */
export const LEAD_STAGE_LABEL: Record<string, string> = {
  collected: "Collected",
  enriching: "Finding store",
  enriched: "Store found",
  check: "Check by hand",
  customer: "Already a customer",
  no_site: "No store found",
  needs_search: "Waiting for search",
  qualifying: "Checking fit",
  fit_retry: "Fit check retry",
  not_fit: "Not a fit",
  fit_no_email: "Fits, no email",
  drafted: "Draft ready",
  approved: "Approved",
  rejected: "Rejected",
  sending: "Sending",
  sent: "Email sent",
  send_failed: "Sending failed",
  following_up: "Sending follow-up",
  hold: "Held back",
  away: "Away (auto-reply)",
  followup_failed: "Follow-up failed",
  ended: "Sequence ended",
};

/** Hand-written follow-up, prospect type and "do not contact", shaped for the prospect sheet. */
export type ManualView = {
  kind: "cold" | "winback";
  optOut: { reason: string; scope: string } | null;
  manual: { subject: string | null; body: string; language: string; problems: string[]; by: string; at: string; threaded: boolean; failed: string | null; sending: boolean } | null;
  draftMeta: { manual: boolean; language: string | null } | null;
};

export function manualView(raw: unknown): ManualView {
  const d = (raw ?? {}) as {
    kind?: string;
    optOut?: boolean;
    optOutReason?: string;
    optOutScope?: string;
    manualSending?: string;
    manual?: { subject?: string | null; body?: string; language?: string; problems?: string[]; by?: string; at?: string; threaded?: boolean; failed?: string };
    draft?: { manual?: boolean; language?: string };
  };
  const m = d.manual;
  return {
    kind: d.kind === "winback" ? "winback" : "cold",
    optOut: d.optOut ? { reason: d.optOutReason ?? "Asked not to be contacted.", scope: d.optOutScope ?? "address" } : null,
    manual: m?.body
      ? { subject: m.subject ?? null, body: m.body, language: m.language ?? "en", problems: m.problems ?? [], by: m.by ?? "owner", at: m.at ?? "", threaded: !!m.threaded, failed: m.failed ?? null, sending: !!d.manualSending }
      : null,
    draftMeta: d.draft ? { manual: !!d.draft.manual, language: d.draft.language ?? null } : null,
  };
}

export type LeadFindings = {
  stage: string;
  stageLabel: string;
  why: string | null;
  domain: string | null;
  myshopify: string | null;
  emails: { email: string; ok: boolean; pasted?: boolean }[];
  socials: { network: string; url: string; check: string | null }[];
  fitmentApps: string[];
  products: string | null;
  tech: string[];
  domainLine: string | null;
  speed: number | null;
  fit: { fit: string; score: number; reasons: string[]; angle: string; currentTool: string | null } | null;
  situation: { kind: string; action: string; summary: string; priority: number } | null;
  draft: { subject: string; body: string; html: string | null; templateName: string; problems: string[]; renderError: string | null; edited: boolean } | null;
};

/** What the lead finder stored for a prospect, shaped for the prospect sheet. */
export function leadFindings(r: Pick<OutreachTrackerRow, "leadStage" | "leadData">): LeadFindings | null {
  if (!r.leadStage) return null;
  const e = ((r.leadData ?? {}) as { enrich?: Record<string, unknown> }).enrich ?? {};
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const products = e.products as { count?: number; types?: string[]; sample?: string[] } | null | undefined;
  return {
    stage: r.leadStage,
    stageLabel: LEAD_STAGE_LABEL[r.leadStage] ?? r.leadStage,
    why: str(e.why),
    domain: str(e.domain),
    myshopify: str(e.myshopify),
    emails: Array.isArray(e.emails) ? (e.emails as { email: string; ok: boolean; pasted?: boolean }[]).slice(0, 6) : [],
    socials: Object.entries((e.socials ?? {}) as Record<string, string>).map(([network, url]) => ({ network, url, check: ((e.socialCheck ?? {}) as Record<string, string>)[network] ?? null })),
    fitmentApps: Array.isArray(e.fitmentApps) ? (e.fitmentApps as string[]) : [],
    products: products
      ? `${(products.count ?? 0) >= 30 ? "30+" : products.count ?? 0} products${products.types?.length ? `: ${products.types.slice(0, 4).join(", ")}` : ""}${products.sample?.length ? ` (e.g. ${products.sample.slice(0, 3).join("; ")})` : ""}`
      : null,
    ...checksOf(e.checks),
    ...fitOf(r.leadData),
    situation: situationView(r.leadData),
  };
}

function situationView(raw: unknown): LeadFindings["situation"] {
  const s = ((raw ?? {}) as { situation?: { kind?: string; action?: string; summary?: string; priority?: number } }).situation;
  return s?.kind ? { kind: s.kind, action: s.action ?? "write", summary: s.summary ?? "", priority: Number(s.priority ?? 0) } : null;
}

function fitOf(raw: unknown): Pick<LeadFindings, "fit" | "draft"> {
  const d = (raw ?? {}) as { fit?: Record<string, unknown>; draft?: Record<string, unknown> };
  const f = d.fit && typeof d.fit.fit === "string" ? d.fit : null;
  const dr = d.draft && typeof d.draft.subject === "string" ? d.draft : null;
  return {
    fit: f ? { fit: String(f.fit), score: Number(f.score ?? 0), reasons: (f.reasons as string[]) ?? [], angle: String(f.angle ?? ""), currentTool: (f.currentTool as string | null) ?? null } : null,
    draft: dr
      ? {
          subject: String(dr.subject),
          body: String(dr.body ?? ""),
          html: (dr.html as string | null) ?? null,
          templateName: String(dr.templateName ?? ""),
          problems: (dr.problems as string[]) ?? [],
          renderError: (dr.renderError as string | null) ?? null,
          edited: !!dr.editedByOwner,
        }
      : null,
  };
}

function checksOf(c: unknown): Pick<LeadFindings, "tech" | "domainLine" | "speed"> {
  const x = (c ?? {}) as {
    tech?: { name: string; categories: string[] }[] | null;
    domain?: { since: string | null; registrar: string | null; host: string | null; spf: boolean; dmarc: boolean } | null;
    speed?: { mobile: number | null } | null;
  };
  const skip = new Set(["Shopify", "Cart Functionality", "HTTP/3", "HSTS", "Open Graph", "jQuery", "core-js", "Priority Hints", "Google Font API", "PWA", "Swiper"]);
  const d = x.domain;
  return {
    tech: (x.tech ?? []).map((t) => t.name).filter((n) => !skip.has(n)).slice(0, 14),
    domainLine: d
      ? [d.since ? `registered ${d.since.slice(0, 4)}` : null, d.registrar, d.host ? `hosted by ${d.host}` : null, d.spf ? null : "no SPF", d.dmarc ? null : "no DMARC"].filter(Boolean).join(" · ") || null
      : null,
    speed: x.speed?.mobile ?? null,
  };
}

/** "review:spec-compare" → "Review of spec-compare"; other sources as typed. */
export function sourceLabel(source: string | null | undefined, appNames?: Map<string, string>): string | null {
  if (!source) return null;
  if (!source.startsWith("review:")) return source;
  const handle = source.slice(7);
  return `Review of ${appNames?.get(handle) ?? handle}`;
}
/** Second line for a prospect with no contact yet: where it came from and its country. */
export const originLine = (r: Pick<OutreachTrackerRow, "source" | "country">, appNames?: Map<string, string>) =>
  [sourceLabel(r.source, appNames), r.country].filter(Boolean).join(" · ");
export const who = (r: OutreachTrackerRow) => r.companyName ?? r.contactName ?? r.contactEmail ?? "Prospect";
const followAt = (days: number) => dhakaInstant(addDays(today(), days), "10:00");
const actSource = (s: Source) => (s === "email" ? "system" : s);

async function need(userId: string, id: string) {
  const r = await getOutreachById(id, userId);
  if (!r) throw new CrmError("No prospect with that id.");
  return r;
}

export async function setProspectStatus(
  userId: string,
  id: string,
  status: ProspectStatus,
  opts: { note?: string; source: Source; at?: Date; value?: number },
): Promise<OutreachTrackerRow> {
  const r = await need(userId, id);
  if (r.status === status && !opts.note) return r;
  const at = opts.at ?? new Date();
  const patch: Parameters<typeof updateOutreach>[2] = { status };
  if (status === "sent" && !r.sentAt) patch.sentAt = at;
  if (status === "replied" && !r.repliedAt) patch.repliedAt = at;
  if (status === "won") patch.actualValue = opts.value ?? r.actualValue ?? r.estimatedValue ?? null;
  const f = FOLLOW[status];
  patch.nextFollowUpAt = f != null ? followAt(f) : status === "won" || status === "lost" || status === "draft" ? null : r.nextFollowUpAt;
  await updateOutreach(id, userId, patch);
  await addOutreachEvent({ userId, outreachId: id, kind: "status", fromStatus: r.status, toStatus: status, body: opts.note ?? null, occurredAt: at, source: opts.source });
  await logActivity({ userId, workspaceId: r.workspaceId, kind: "outreach_step", summary: `${STATUS_LABEL[status]}: ${who(r)}${opts.note ? ` (${opts.note.slice(0, 80)})` : ""}`, source: actSource(opts.source) });
  return (await need(userId, id));
}

/**
 * Log something that happened. A message we sent moves "To contact" to
 * "Contacted"; a reply from them moves an earlier stage to "Replied"; a
 * follow-up counts and sets the next one. A repeat with the same externalId
 * (email sync) is ignored.
 */
export async function logProspectEvent(
  userId: string,
  id: string,
  e: { kind: EventKind; subject?: string; body?: string; at?: Date; nextFollowUpDays?: number; externalId?: string; direction?: "in" | "out" },
  source: Source,
): Promise<{ event: OutreachEventRow | null; prospect: OutreachTrackerRow }> {
  const r = await need(userId, id);
  const at = e.at ?? new Date();
  const direction = e.direction ?? (e.kind === "reply" ? "in" : e.kind === "sent" || e.kind === "followup" ? "out" : null);
  const event = await addOutreachEvent({ userId, outreachId: id, kind: e.kind, direction, subject: e.subject ?? null, body: e.body ?? null, occurredAt: at, source, externalId: e.externalId ?? null });
  if (!event) return { event: null, prospect: r };

  const patch: Parameters<typeof updateOutreach>[2] = {};
  if (e.kind === "followup") await markFollowUp(id, userId);
  if ((e.kind === "sent" || e.kind === "followup") && (RANK[r.status] ?? 0) < 1) {
    patch.status = "sent";
    patch.sentAt = r.sentAt ?? at;
  }
  if (e.kind === "reply" && (RANK[r.status] ?? 0) < 2) {
    patch.status = "replied";
    patch.repliedAt = at;
  }
  if (e.nextFollowUpDays != null) patch.nextFollowUpAt = followAt(e.nextFollowUpDays);
  else if (e.kind === "sent" || e.kind === "followup") patch.nextFollowUpAt = followAt(e.kind === "sent" ? 3 : 4);
  else if (e.kind === "reply") patch.nextFollowUpAt = followAt(1);
  if (Object.keys(patch).length) await updateOutreach(id, userId, patch);
  if (patch.status && patch.status !== r.status) {
    await addOutreachEvent({ userId, outreachId: id, kind: "status", fromStatus: r.status, toStatus: patch.status, occurredAt: at, source });
  }
  const label = { sent: "Sent to", reply: "Reply from", followup: "Followed up", note: "Note on", call: "Call with", meeting: "Meeting with" }[e.kind];
  await logActivity({ userId, workspaceId: r.workspaceId, kind: "outreach_event", summary: `${label} ${who(r)}${e.subject ? `: ${e.subject.slice(0, 80)}` : ""}`, source: actSource(source) });
  return { event, prospect: await need(userId, id) };
}
