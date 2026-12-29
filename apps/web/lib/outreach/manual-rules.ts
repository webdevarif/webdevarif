import { z } from "zod";

import { BANNED, LISTING_URL, REVIEW_TELL, RIVAL_NAME, UNBUILT_CLAIM } from "../leads/fit";
import { FREE_MAIL, safetySystem } from "./rules";

/**
 * Hand-written mails, win-back prospects and "do not contact", pure parts
 * (no I/O; tested in tests/outreach-manual.test.ts).
 *
 * - A hand-written draft (Hermes over MCP, or Arif in the sheet) runs the
 *   same rules as an AI draft, and a free-LLM facts check when it is not in
 *   English (the word rules only read English). It never sends by itself.
 * - A win-back prospect is a merchant who installed the app before (consent
 *   route, not a scraped lead): mailed only on Arif's click, under its own
 *   cap of 3 a day, never counted in the cold cap, may name the real plan
 *   prices and the App Store link.
 * - "Do not contact" stops every future send to that address, and to its
 *   whole company domain unless the address is a free mailbox (gmail.com…).
 */

export const PROSPECT_KINDS = ["cold", "winback"] as const;
export type ProspectKind = (typeof PROSPECT_KINDS)[number];
export const KIND_LABEL: Record<ProspectKind, string> = { cold: "Cold lead", winback: "Win-back (installed before)" };

/** Win-back mails a workspace may send in 24 hours (separate from the cold cap). */
export const WINBACK_DAILY_CAP = 3;
/** Hand-written follow-ups the CRM drafts for a manual prospect before it stops. */
export const MAX_MANUAL_FOLLOWUPS = 2;
/** How long to wait before drafting again when the AI failed. */
export const MANUAL_RETRY_MS = 6 * 3600_000;

type LeadBits = { kind?: unknown; fit?: unknown } | null | undefined;

export const kindOf = (leadData: unknown): ProspectKind => ((leadData as LeadBits)?.kind === "winback" ? "winback" : "cold");

/**
 * Prospects not run by the lead pipeline (added by hand or over MCP, so no
 * AI fit check) and every win-back: the automatic follow-up engine leaves
 * them alone; the CRM drafts their follow-ups for Arif instead.
 */
export const isManualFlow = (leadData: unknown): boolean => kindOf(leadData) === "winback" || !(leadData as LeadBits)?.fit;

/** Why this sender may not mail a win-back prospect. Null = fine. */
export function winbackBlocker(kind: ProspectKind, by: "owner" | "mcp" | "auto"): string | null {
  if (kind !== "winback" || by === "owner") return null;
  return by === "auto" ? "win-back mails never go out automatically" : "win-back mails go only when Arif presses Send in the CRM";
}

// ─── Do not contact ──────────────────────────────────────────────────

export type OptOutScope = "address" | "domain";

const domainOfEmail = (email: string | null | undefined) => (email ?? "").trim().toLowerCase().split("@")[1] || null;

/** Host of a store URL without "www.", lower case. */
export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** A free mailbox (gmail.com, outlook.com…) is one person: only that address is blocked, never the provider. */
export function optOutScopeFor(email: string | null | undefined, website: string | null | undefined, wanted: OptOutScope = "domain"): OptOutScope {
  if (wanted === "address") return "address";
  const d = domainOfEmail(email);
  const companyMail = !!d && !FREE_MAIL.test(d);
  return companyMail || !!hostOf(website) ? "domain" : "address";
}

export type OptOutRow = { email: string | null; website: string | null; scope: string | null };

/**
 * Is this address or store blocked by any "do not contact"? Returns the
 * reason or null. Domain blocks cover the company's email domain (and its
 * subdomains) and the store's website host.
 */
export function suppressionHit(target: { email: string | null; website?: string | null }, rows: OptOutRow[]): string | null {
  const email = target.email?.trim().toLowerCase() ?? null;
  const tDom = domainOfEmail(email);
  const tDomFree = !tDom || FREE_MAIL.test(tDom);
  const tHost = hostOf(target.website);
  for (const r of rows) {
    const rEmail = r.email?.trim().toLowerCase() ?? null;
    if (email && rEmail && email === rEmail) return `${email} asked not to be contacted`;
    if (r.scope !== "domain") continue;
    const rDom = domainOfEmail(rEmail);
    const rHost = hostOf(r.website);
    const blocked = [rDom && !FREE_MAIL.test(rDom) ? rDom : null, rHost].filter(Boolean) as string[];
    for (const b of blocked) {
      if (!tDomFree && tDom && (tDom === b || tDom.endsWith(`.${b}`))) return `the company ${b} asked not to be contacted`;
      if (tHost && (tHost === b || tHost.endsWith(`.${b}`))) return `the store ${b} asked not to be contacted`;
    }
  }
  return null;
}

// ─── Hand-written drafts ─────────────────────────────────────────────

export const LANGUAGE_RE = /^[a-z]{2}(-[A-Za-z]{2})?$/;
export const isEnglish = (language: string | null | undefined) => !language || /^en\b/i.test(language);

export type ManualKind = "first" | "followup";

export type ManualDraftInput = {
  kind: ManualKind;
  subject: string | null;
  body: string;
  language: string;
  winback: boolean;
  /** The prospect's own store preview link, if it has one. */
  previewUrl?: string | null;
  /** A follow-up goes in the first mail's thread when the CRM knows it; otherwise it is a new mail and needs a subject. */
  threaded: boolean;
};

const SIGN_OFF = /(regards|cheers|best wishes|sincerely|thanks,|cordialement|bien à vous|bien a vous|salutations|saludos|atentamente|un saludo|mit freundlichen grüßen|viele grüße|liebe grüße|grüße|atenciosamente|cumprimentos|cordiali saluti|distinti saluti|met vriendelijke groet)[\s,.!]*\n+\s*arif/i;
const GUILT = /haven'?t heard back|did you (get|see) my|just following up to see if you ignored/i;

/** Prices a hand-written mail may name: the real plan prices for a win-back, only "$19" for a cold lead. */
export const allowedPrices = (winback: boolean): number[] => (winback ? [14, 19, 49] : [19]);

function pricesIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(?:\$\s?(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s?(?:\$|USD|US\$|dollars?))/gi)) out.push(Number((m[1] ?? m[2] ?? "").replace(",", ".")));
  return out.filter((n) => Number.isFinite(n));
}

/** The rules every hand-written draft passes before it can be sent. Empty = fine. */
export function manualDraftProblems(d: ManualDraftInput): string[] {
  const p: string[] = [];
  const all = `${d.subject ?? ""} ${d.body}`;
  const words = d.body.trim().split(/\s+/).filter(Boolean).length;
  const [min, max] = d.kind === "first" ? [50, 200] : [25, 160];
  if (words < min || words > max) p.push(`length ${words} words (want ${min} to ${max})`);
  const needsSubject = d.kind === "first" || !d.threaded;
  if (needsSubject && (!d.subject || d.subject.trim().length < 3)) p.push(d.kind === "first" ? "needs a subject" : "needs a subject (the first mail's thread is not known, so this goes as a new mail)");
  if (d.subject && d.subject.length > 90) p.push("subject too long");
  if (BANNED.test(all)) p.push("uses a banned claim (guarantee, unlimited, best, percentage)");
  if (REVIEW_TELL.test(d.body)) p.push("mentions reading their review");
  if (RIVAL_NAME.test(all)) p.push("names another app");
  if (UNBUILT_CLAIM.test(all)) p.push("claims a feature GoFitment does not have yet (scheduled/FTP sync, plate lookup, vehicle database)");
  const links = (d.body.match(/https?:\/\/[^\s)>\]]+|www\.[^\s)>\]]+/gi) ?? []).map((l) => l.replace(/[.,;:!?]+$/, ""));
  const allowed = [...(d.previewUrl ? [d.previewUrl] : []), ...(d.kind === "first" || d.winback ? [LISTING_URL] : [])];
  const bad = links.filter((l) => !allowed.includes(l));
  if (bad.length) p.push(`link not allowed: ${bad[0]}`);
  if (links.length > 1) p.push("more than one link");
  const okPrices = allowedPrices(d.winback);
  const wrong = pricesIn(all).filter((n) => !okPrices.includes(n));
  if (wrong.length) p.push(`price not allowed: $${wrong[0]} (${d.winback ? "only $14, $19 and $49" : "only $19"})`);
  if (SIGN_OFF.test(d.body)) p.push("signs the email (the signature is added)");
  if (GUILT.test(d.body)) p.push("guilt-trip wording");
  if (!LANGUAGE_RE.test(d.language)) p.push("unknown language code (use e.g. en, fr, de)");
  return p;
}

/** One-line fact a win-back mail may rely on. */
export const WINBACK_FACT = "This store installed GoFitment before (a past customer). Saying so, and referring to an email Arif really sent them earlier, is true.";

const LANGUAGE_NAME: Record<string, string> = { en: "English", fr: "French", de: "German", es: "Spanish", it: "Italian", pt: "Portuguese", nl: "Dutch", pl: "Polish", sv: "Swedish", da: "Danish", no: "Norwegian", fi: "Finnish", cs: "Czech", ja: "Japanese" };
export const languageName = (code: string) => LANGUAGE_NAME[code.slice(0, 2).toLowerCase()] ?? code;

/** The free-LLM facts check for a hand-written mail (any language). */
export function manualFactsSystem(facts: readonly string[], o: { language: string; kind: ManualKind; winback: boolean }): string {
  return `${safetySystem(o.winback ? [...facts, WINBACK_FACT] : facts)}
The email is written in ${languageName(o.language)}. Judge what it says in that language, exactly as you would in English (claims, prices, promises, tone).
${o.kind === "followup" ? "It is a follow-up to an email Arif really sent this store earlier, so referring to that earlier email is fine." : ""}
Prices allowed: ${allowedPrices(o.winback).map((n) => `$${n}`).join(", ")} a month, as the facts say.`;
}

// ─── Follow-up drafts for manual prospects (never sent by themselves) ──

export type ManualFollowupCandidate = {
  status: string;
  manualFlow: boolean;
  hasEmail: boolean;
  nextFollowUpAt: Date | null;
  followUps: number;
  replied: boolean;
  optOut: boolean;
  bounced: boolean;
  pendingDraft: boolean;
  /** The due date a draft was already written (or skipped) for. */
  draftedFor: string | null;
  triedAt: Date | null;
};

/** Should the CRM write a follow-up draft for Arif now? */
export function manualFollowupDue(c: ManualFollowupCandidate, now: Date): boolean {
  if (!c.manualFlow || !c.hasEmail || c.status !== "sent") return false;
  if (c.replied || c.optOut || c.bounced || c.pendingDraft) return false;
  if (c.followUps >= MAX_MANUAL_FOLLOWUPS) return false;
  if (!c.nextFollowUpAt || c.nextFollowUpAt > now) return false;
  if (c.draftedFor === c.nextFollowUpAt.toISOString()) return false;
  if (c.triedAt && now.getTime() - c.triedAt.getTime() < MANUAL_RETRY_MS) return false;
  return true;
}

export const ManualFollowupSchema = z.object({ body: z.string().min(40).max(1200), subject: z.string().max(90).nullable().optional(), language: z.string().regex(LANGUAGE_RE).catch("en").default("en") });

/** The writer for a manual prospect's follow-up: same language as the first mail, real facts only. */
export function manualFollowupSystem(facts: readonly string[], step: number, o: { winback: boolean; threaded: boolean }): string {
  const allFacts = o.winback ? [...facts, WINBACK_FACT] : facts;
  return `You write follow-up number ${step} from Arif (founder of GoFitment) to a Shopify store owner who has not answered his earlier email.
${o.threaded ? "It is sent as a reply in the same email thread: do not repeat the whole pitch." : "It is sent as a new email that refers to his earlier one: give it a short subject."}
Rules:
- Write in the SAME LANGUAGE as the earlier email.
- Plain text, 35 to 110 words, two or three short paragraphs.
- ${o.winback ? "This store used GoFitment before. Be warm and specific: offer to set GoFitment up again for them (Arif does the first import himself) and ask one easy question." : "Gently bring the earlier email back to the top and offer one concrete, useful thing (setting up their fitment import for them, or a short demo)."}
- Use ONLY these facts about GoFitment: ${allFacts.join(" ")}
- ${o.winback ? `At most one link, and only ${LISTING_URL}.` : "No links."} Prices only as the facts say (${allowedPrices(o.winback).map((n) => `$${n}`).join(", ")}). No percentages, "guarantee", "unlimited", "best". Never name another app.
- No guilt ("I haven't heard back"), no pressure. Do not sign the email (the signature is added).
Answer JSON: {"body": string, "subject": ${o.threaded ? "null" : "string"}, "language": "two-letter code of the language you wrote in, e.g. en, fr"}`;
}

/** Plain text to a simple HTML mail (paragraphs, links), for follow-ups sent as a new mail. */
export function textToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const paras = text
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, "<br>").replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1">$1</a>')}</p>`)
    .join("");
  return `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1f1f1f">${paras}</body></html>`;
}

export const SIGNATURE = "Arif\nFounder, GoFitment";

/** A copy of lead data without some keys (JSON objects only). */
export function without<T extends Record<string, unknown>>(o: T, ...keys: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
}
