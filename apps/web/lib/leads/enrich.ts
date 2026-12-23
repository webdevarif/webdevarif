import "server-only";

import { z } from "zod";

import {
  addOutreachEvent,
  countLeadLookupsOn,
  findWorkspaceAppShop,
  updateOutreach,
  type OutreachTrackerRow,
} from "@kit/database";

import { chatJson } from "@/lib/ai/openrouter";
import { validateEmails } from "@/lib/audit/email-validator";
import { getPagespeedDetails } from "@/lib/audit/pagespeed-details";
import { detectTechnologies } from "@/lib/audit/tech-detector";
import { collectDomainInfo } from "@/lib/website-info/collect";

import {
  countryCode,
  detectFitmentApps,
  extractEmailsFromHtml,
  extractSocials,
  guessDomains,
  myshopifyFromName,
  nameMatchScore,
  pickOutreachEmail,
  readShopifySignals,
  type ShopifySignals,
} from "./store-match";

/**
 * Step 2 of the hands-free pipeline: for a prospect collected from an App
 * Store review, find its store, confirm it runs on Shopify, and read what
 * the store itself publishes (emails, social links, a sample of products).
 * Reads only public storefront pages of that one store; never visits
 * Facebook, Instagram or LinkedIn, never guesses an email address.
 *
 * Search order: the review name as a myshopify handle → free domain guesses
 * → one paid web-search lookup (capped per day).
 */

const UA = "Mozilla/5.0 (compatible; WebDevArifCRM/1.0; +https://webdevarif.com)";
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 1_500_000;
/** Paid web-search lookups per UTC day (each costs about 2 US cents). */
export const SEARCH_DAILY_CAP = 40;
const CONTACT_PATHS = ["/pages/contact", "/pages/contact-us", "/policies/contact-information", "/pages/about-us"];

type Page = { ok: true; status: number; finalUrl: string; html: string } | { ok: false; status: number | "network" | "timeout"; finalUrl: string | null };

async function fetchPage(url: string): Promise<Page> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: { "User-Agent": UA, Accept: "text/html,application/json;q=0.9,*/*;q=0.5", "Accept-Language": "en" },
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, status: res.status, finalUrl: res.url || null };
    const reader = res.body?.getReader();
    let html = "";
    if (reader) {
      const dec = new TextDecoder();
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        html += dec.decode(value, { stream: true });
        if (size > MAX_BYTES) {
          await reader.cancel();
          break;
        }
      }
    }
    return { ok: true, status: res.status, finalUrl: res.url || url, html };
  } catch (e) {
    return { ok: false, status: (e as Error).name === "AbortError" ? "timeout" : "network", finalUrl: null };
  } finally {
    clearTimeout(timer);
  }
}

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};

type Candidate = { url: string; via: "myshopify" | "guess" | "search" };
type Verified = { host: string; finalUrl: string; html: string; signals: ShopifySignals; score: number; via: Candidate["via"] };

async function verify(storeName: string, c: Candidate): Promise<Verified | null> {
  const page = await fetchPage(c.url);
  if (!page.ok) return null;
  const host = hostOf(page.finalUrl);
  if (!host) return null;
  const signals = readShopifySignals(page.html);
  if (!signals.isShopify) return null;
  const score = c.via === "myshopify" ? 1 : nameMatchScore(storeName, { domain: host, title: signals.title, siteName: signals.siteName, myshopify: signals.myshopify });
  return { host, finalUrl: page.finalUrl, html: page.html, signals, score, via: c.via };
}

const SearchSchema = z.object({ urls: z.array(z.string()).max(6) });

/** One web-search lookup: candidate homepages for a store name. Every answer is verified by fetching it. */
async function searchStoreUrls(storeName: string, country: string | null, appName: string | null): Promise<{ urls: string[]; costUsd: number } | null> {
  const r = await chatJson(
    [
      {
        role: "user",
        content: `Find the official online store website of the Shopify merchant named "${storeName}"${country ? ` in ${country}` : ""}.${appName ? ` They left a review for the Shopify app "${appName}".` : ""}
Return JSON {"urls": ["https://..."]} with up to 4 homepage URLs that appear in your search results, best match first. Only real URLs from the search results. If nothing fits, return {"urls": []}.`,
      },
    ],
    SearchSchema,
    { models: ["google/gemini-2.5-flash", "openai/gpt-4o-mini"], webSearch: true, temperature: 0, maxTokens: 400, timeoutMs: 45_000 },
  );
  if (!r.ok) return null;
  const urls = r.data.urls
    .map((u) => u.trim())
    .filter((u) => /^https?:\/\/[^\s/]+\.[^\s/]+/i.test(u))
    .filter((u) => !/(facebook|instagram|linkedin|twitter|x|tiktok|youtube|pinterest|apps\.shopify|shopify)\.com/i.test(hostOf(u) ?? ""));
  return { urls: urls.slice(0, 4), costUsd: r.meta.usage.costUsd };
}

export type EnrichOutcome = {
  stage: "enriched" | "check" | "customer" | "no_site" | "needs_search";
  domain: string | null;
  email: string | null;
  note: string;
  searched: boolean;
  costUsd: number;
};

type LeadData = Record<string, unknown> & { reviews?: { app?: string }[] };

/** Runs step 2 for one claimed prospect and saves the result. Never throws for a single store's problems. */
export async function enrichLead(p: OutreachTrackerRow, opts: { today: string; allowSearch: boolean }): Promise<EnrichOutcome> {
  const storeName = p.companyName ?? "";
  const cc = countryCode(p.country);
  const data = (p.leadData ?? {}) as LeadData;
  const appHandle = data.reviews?.[0]?.app ?? null;
  const tried: string[] = [];
  let found: Verified | null = null;
  let searched = false;
  let costUsd = 0;

  const tryAll = async (cands: Candidate[], minScore: number) => {
    for (const c of cands) {
      const h = hostOf(c.url);
      if (!h || tried.includes(h)) continue;
      tried.push(h);
      const v = await verify(storeName, c);
      if (v && v.score >= minScore) return v;
    }
    return null;
  };

  const handle = myshopifyFromName(storeName);
  if (handle) found = await tryAll([{ url: `https://${handle}`, via: "myshopify" }], 0);
  if (!found) found = await tryAll(guessDomains(storeName, cc).map((d) => ({ url: `https://${d}/`, via: "guess" as const })), 0.8);
  if (!found && opts.allowSearch && storeName) {
    const s = await searchStoreUrls(storeName, p.country, appHandle);
    searched = true;
    if (s) {
      costUsd = s.costUsd;
      found = await tryAll(s.urls.map((u) => ({ url: u, via: "search" as const })), 0.6);
    }
  }

  const base = { checkedAt: new Date().toISOString(), tried: tried.slice(0, 15), ...(searched ? { searchedOn: opts.today } : {}) };

  if (!found && !searched) {
    // Free guesses failed and today's web searches are used up: wait in line.
    await updateOutreach(p.id, p.userId, { leadStage: "needs_search", leadData: { ...data, enrich: { ...base, result: "needs_search" } } });
    return { stage: "needs_search", domain: null, email: null, note: "Waiting for a web search (daily limit).", searched, costUsd };
  }
  if (!found) {
    const note = "No Shopify store found (name guesses and one web search).";
    await save(p, { leadStage: "no_site", leadData: { ...data, enrich: { ...base, result: "no_site" } } }, `No store found for ${storeName}`, note);
    return { stage: "no_site", domain: null, email: null, note, searched, costUsd };
  }

  // Read what the store publishes about itself. The slow tool checks
  // (PageSpeed takes up to a minute) run alongside.
  const origin = `https://${found.host}`;
  const checksP = siteChecks(origin);
  const htmls = [found.html];
  for (const path of CONTACT_PATHS) {
    const pg = await fetchPage(`${origin}${path}`);
    if (pg.ok && hostOf(pg.finalUrl) === found.host) htmls.push(pg.html);
  }
  const all = htmls.join("\n");
  const socials = extractSocials(all);
  const rawEmails = extractEmailsFromHtml(all).slice(0, 20);
  const checked = rawEmails.length ? await validateEmails(rawEmails) : [];
  const deliverable = checked.filter((e) => e.flags.syntax && e.flags.mxValid && !e.flags.disposable).map((e) => e.email);
  const email = pickOutreachEmail(deliverable, found.host);

  let products: { count: number; sample: string[]; types: string[]; vendors: string[] } | null = null;
  const pj = await fetchPage(`${origin}/products.json?limit=30`);
  if (pj.ok) {
    try {
      const list = (JSON.parse(pj.html) as { products?: { title?: string; product_type?: string; vendor?: string }[] }).products ?? [];
      const uniq = (xs: (string | undefined)[]) => Array.from(new Set(xs.filter((x): x is string => !!x && x.trim() !== ""))).slice(0, 10);
      products = { count: list.length, sample: uniq(list.map((x) => x.title)).slice(0, 12), types: uniq(list.map((x) => x.product_type)), vendors: uniq(list.map((x) => x.vendor)) };
    } catch {
      products = null;
    }
  }

  const fitmentApps = detectFitmentApps(all);
  const checks = await checksP;
  const myshopify = found.signals.myshopify ?? (handle && found.via === "myshopify" ? handle : null);
  const installed = myshopify ? await findWorkspaceAppShop(p.userId, p.workspaceId, myshopify) : null;
  // Shopify.country follows the visitor's market (it said "BD" for US stores
  // when read from Bangladesh), so it is kept as information, never as a check.
  const stage: EnrichOutcome["stage"] = installed ? "customer" : found.signals.passwordPage ? "check" : "enriched";
  const why = installed
    ? `Already a merchant of your app (${installed.state}). Not for outreach.`
    : found.signals.passwordPage
      ? "Store is behind a password page (opening soon or closed)."
      : null;

  const enrich = {
    ...base,
    result: stage,
    via: found.via,
    match: Math.round(found.score * 100) / 100,
    domain: found.host,
    myshopify,
    marketCountry: found.signals.country,
    currency: found.signals.currency,
    title: found.signals.title,
    siteName: found.signals.siteName,
    passwordPage: found.signals.passwordPage,
    emails: checked.map((e) => ({ email: e.email, ok: e.flags.mxValid && e.flags.syntax && !e.flags.disposable, role: e.flags.role })),
    socials,
    fitmentApps,
    products,
    installed: installed ? { appGid: installed.appGid, state: installed.state } : null,
    checks,
    why,
  };

  const parts = [
    `Store: ${found.host}${myshopify ? ` (${myshopify})` : ""}, found by ${found.via === "myshopify" ? "its myshopify name" : found.via === "guess" ? "name guess" : "web search"}.`,
    email ? `Email: ${email}.` : rawEmails.length ? "Emails on the site, none deliverable." : "No email on the site.",
    Object.keys(socials).length ? `Social: ${Object.keys(socials).join(", ")}.` : "No social links on the site.",
    fitmentApps.length ? `Already uses: ${fitmentApps.join(", ")}.` : null,
    products ? `${products.count >= 30 ? "30+" : products.count} products${products.types.length ? ` (${products.types.slice(0, 4).join(", ")})` : ""}.` : null,
    checks.speed?.mobile != null ? `Mobile speed ${checks.speed.mobile}/100.` : null,
    checks.domain?.since ? `Domain since ${checks.domain.since.slice(0, 4)}.` : null,
    why,
  ].filter(Boolean);

  await save(
    p,
    {
      leadStage: stage,
      website: p.website ?? origin,
      contactEmail: p.contactEmail ?? email,
      leadData: { ...data, enrich },
      ...(stage === "customer" ? { status: "lost", tags: [p.tags, "customer"].filter(Boolean).join(",") } : {}),
    },
    `Store found: ${found.host}`,
    parts.join(" "),
  );
  return { stage, domain: found.host, email, note: parts.join(" "), searched, costUsd };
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
    externalId: `enrich:${new Date().toISOString().slice(0, 10)}:${patch.leadStage}`,
  });
}

/** Whether a paid lookup is still allowed today. */
export async function searchesLeft(today: string): Promise<number> {
  return Math.max(0, SEARCH_DAILY_CAP - (await countLeadLookupsOn(today)));
}

export type SiteChecks = {
  tech: { name: string; categories: string[] }[] | null;
  domain: { since: string | null; registrar: string | null; host: string | null; spf: boolean; dmarc: boolean } | null;
  speed: { mobile: number | null; lcp: string | null } | null;
  errors: string[];
};

/**
 * The CRM's free website tools, run on the store: tech stack (Wappalyzer),
 * domain age and hosting (RDAP, DNS), and the mobile PageSpeed score. No AI.
 * Each one may fail on its own; the others still count.
 */
async function siteChecks(origin: string): Promise<SiteChecks> {
  const errors: string[] = [];
  const [tech, dom, speed] = await Promise.allSettled([
    detectTechnologies(origin),
    collectDomainInfo(origin),
    getPagespeedDetails(origin, "mobile"),
  ]);
  const out: SiteChecks = { tech: null, domain: null, speed: null, errors };
  if (tech.status === "fulfilled" && tech.value.ok) {
    out.tech = tech.value.data.detected.slice(0, 30).map((t) => ({ name: t.name, categories: t.categories.slice(0, 3) }));
  } else errors.push(`tech: ${tech.status === "fulfilled" && !tech.value.ok ? tech.value.error.kind : "failed"}`);
  if (dom.status === "fulfilled" && dom.value.ok) {
    const d = dom.value.data;
    const reg = d.rdap?.events.find((e) => e.action === "registration")?.date ?? null;
    out.domain = {
      since: reg,
      registrar: d.rdap?.registrar?.name ?? null,
      host: d.geo?.org ?? null,
      spf: d.email.hasSpf,
      dmarc: d.email.hasDmarc,
    };
  } else errors.push(`domain: ${dom.status === "fulfilled" && !dom.value.ok ? dom.value.error : "failed"}`);
  if (speed.status === "fulfilled" && speed.value.ok) {
    const sp = speed.value.data;
    const perf = sp.categories.find((c) => c.id === "performance")?.score;
    out.speed = {
      mobile: perf != null ? Math.round(perf) : null,
      lcp: sp.metrics.find((m) => /largest-contentful-paint/.test(m.id))?.displayValue ?? null,
    };
  } else errors.push("speed: unavailable");
  return out;
}
