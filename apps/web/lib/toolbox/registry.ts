import "server-only";

import { z } from "zod";

import { getAISeoVerdict } from "@/lib/ai/ai-seo-verdict";
import { optimizeListing } from "@/lib/ai/app-listing-optimizer";
import { findCompetitors } from "@/lib/ai/competitor-finder";
import { generateCompetitorSummary } from "@/lib/ai/competitor-summary";
import { analyzeEntitySeo } from "@/lib/ai/entity-seo-analyzer";
import { analyzeGeo } from "@/lib/ai/geo-analyzer";
import { analyzeImage } from "@/lib/ai/image-analyzer";
import { generateImage } from "@/lib/ai/image-generator";
import { generatePersonas } from "@/lib/ai/persona-generator";
import { analyzeSemanticSeo } from "@/lib/ai/semantic-seo-analyzer";
import { huntShopifyStores } from "@/lib/ai/shopify-store-hunter";
import { analyzeSocialProfile } from "@/lib/ai/social-profile-analyzer";
import { analyzeAISeo } from "@/lib/audit/ai-seo";
import { auditCompetitor } from "@/lib/audit/competitor-analysis";
import { harvestEmails } from "@/lib/audit/email-harvester";
import { extractEmails, validateEmails } from "@/lib/audit/email-validator";
import { extractEntitySignals } from "@/lib/audit/entity-signals";
import { captureDeviceShots } from "@/lib/audit/microlink-screenshot";
import { analyzeMobileFriendliness } from "@/lib/audit/mobile-friendly";
import { extractContent } from "@/lib/audit/page-content";
import { getPagespeedDetails } from "@/lib/audit/pagespeed-details";
import { fetchRobotsReport, probeLlmsTxt } from "@/lib/audit/robots-parser";
import { scorePlace } from "@/lib/audit/score";
import { scrapeAppListing } from "@/lib/audit/shopify-app-listing";
import { runListingChecks } from "@/lib/audit/shopify-listing-checks";
import { detectTechnologies } from "@/lib/audit/tech-detector";
import { fetchHtml } from "@/lib/audit/website";
import { fetchExtendedReviews } from "@/lib/maps/extra-reviews";
import { getPlaceDetails, searchPlaces } from "@/lib/maps/places";
import { captureDesktopScreenshot } from "@/lib/screenshot/playwright-screenshot";
import { collectDomainInfo } from "@/lib/website-info/collect";

import { botHits, findShortLinkBySlug, findWorkspace, getClickStats, humanClicksSince, listShortLinksBy } from "@kit/database";

import { SOURCES } from "@/lib/links/rules";
import { createLink, LinkError, shortUrlOf } from "@/lib/links/service";
import { titleCheck, wikiPageviews, wikiTop, ytAutocomplete, ytNewUploads, ytOutliers } from "@/lib/youtube-tools/sources";

import { abSampleSize, abSignificance, funnelMetrics } from "./calc";
import { defineTool, ToolError, type ToolDef } from "./types";

// ─── Shared input pieces ──────────────────────────────────────────────

const url = z
  .string()
  .trim()
  .min(3, "url is required")
  .max(2000)
  .describe("Page URL or bare domain, e.g. https://example.com or example.com.");

// ─── Helpers ──────────────────────────────────────────────────────────

async function fetchPageContent(pageUrl: string) {
  const html = await fetchHtml(pageUrl);
  if (!html) throw new ToolError("FETCH_FAILED", "Could not fetch the page.", 502);
  const content = extractContent(html);
  if (content.wordCount < 50) {
    throw new ToolError("CONTENT_TOO_SHORT", "Page has fewer than 50 words.", 422);
  }
  return { html, content };
}

function domainOf(raw: string): string {
  try {
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    return new URL(withScheme).hostname;
  } catch {
    throw new ToolError("INVALID_URL", "Could not extract a domain from that URL.", 400);
  }
}

type LlmResult<T> =
  | { ok: true; data: T; meta: { modelUsed: string } }
  | { ok: false; error: { message: string } };

/** Unwrap an AI-lib result into `{ ...data, modelUsed }` or throw. */
function unwrapLlm<T extends object>(r: LlmResult<T>, code = "ANALYSIS_FAILED") {
  if (!r.ok) throw new ToolError(code, r.error.message, 502);
  return { ...r.data, modelUsed: r.meta.modelUsed };
}

// ─── Google Maps ──────────────────────────────────────────────────────

const gmSearch = defineTool({
  name: "gm_search",
  group: "maps",
  title: "Google Maps business search",
  summary:
    "Search Google Maps for businesses by keyword and location. Each result comes with a 0-100 lead score: how likely the business is to need web/marketing work.",
  howItWorks: [
    "Calls Google Places API (New) Text Search with \"<keyword> in <location>\".",
    "Pages through results 20 at a time until maxResults (each page is one billed Places call).",
    "Scores every place on website presence, review count, rating and whether the profile looks claimed. Low website/review signals = higher lead score.",
  ],
  scope: "gm:read",
  input: z.object({
    keyword: z.string().trim().min(2, "keyword must be ≥ 2 chars").max(80).describe("Business type or search term, e.g. \"dentist\", \"restaurant\"."),
    location: z.string().trim().min(2, "location is required").max(120).describe("City, region or address, e.g. \"Dhaka\" or \"Austin, TX\"."),
    radiusKm: z.coerce.number().positive().max(100).default(10).describe("Search radius hint in km. Default 10, max 100."),
    maxResults: z.coerce.number().int().min(1).max(60).default(20).describe("How many places to return. Default 20, max 60 (every 20 = one billed call)."),
  }),
  inputExample: { keyword: "dentist", location: "Gulshan, Dhaka", maxResults: 20 },
  output: [
    "query: the input that was used.",
    "count: number of places returned.",
    "results[]: placeId, name, formattedAddress, phone, website, rating, reviewCount, lat, lng, types, googleMapsUri, photoName.",
    "results[].score: { score 0-100, band, signals { hasWebsite, reviewCount, rating, gbpClaimed } }.",
  ],
  outputExample: {
    query: { keyword: "dentist", location: "Gulshan, Dhaka", radiusKm: 10, maxResults: 20 },
    count: 20,
    results: [
      {
        placeId: "ChIJ...",
        name: "Smile Dental Care",
        phone: "+880 1711-000000",
        website: null,
        rating: 4.6,
        reviewCount: 38,
        googleMapsUri: "https://maps.google.com/?cid=...",
        score: { score: 78, band: "strong", signals: { hasWebsite: false, reviewCount: 38, rating: 4.6, gbpClaimed: true } },
      },
    ],
  },
  requires: ["GOOGLE_MAPS_API_KEY"],
  cost: "Google Places: 1 Text Search call per 20 results (paid beyond the free monthly credit).",
  speed: "1-4 s",
  legacyPath: "/api/v1/gm/search",
  async run(input) {
    const places = await searchPlaces(input);
    const results = places.map((place) => ({ ...place, score: scorePlace(place) }));
    return { query: input, count: results.length, results };
  },
});

const gmPlace = defineTool({
  name: "gm_place",
  group: "maps",
  title: "Google Maps place details",
  summary:
    "Full details for one Google Maps place: opening hours, editorial summary, photos and the latest reviews Google returns.",
  howItWorks: [
    "Reads the 30-day places_cache first (free).",
    "On a miss, calls Google Places API (New) Place Details and caches the answer.",
  ],
  scope: "gm:read",
  input: z.object({
    placeId: z.string().trim().min(1, "placeId is required").max(400).describe("Google Place ID from gm_search results (starts with ChIJ...)."),
  }),
  inputExample: { placeId: "ChIJN1t_tDeuEmsRUsoyG83frY4" },
  output: [
    "Place summary fields (name, address, phone, website, rating, reviewCount, googleMapsUri ...).",
    "openingHours, editorialSummary, photos[], reviews[] (Google returns at most 5 here; use gm_reviews for more).",
  ],
  outputExample: { placeId: "ChIJ...", name: "Smile Dental Care", rating: 4.6, reviewCount: 38, reviews: [{ rating: 5, text: "Great service" }] },
  requires: ["GOOGLE_MAPS_API_KEY"],
  cost: "Free when cached (30 days); otherwise 1 Place Details call.",
  speed: "<1 s cached, 1-2 s live",
  legacyPath: "/api/v1/gm/place",
  async run({ placeId }) {
    return getPlaceDetails(placeId);
  },
});

const gmReviews = defineTool({
  name: "gm_reviews",
  group: "maps",
  title: "Google Maps reviews (extended)",
  summary:
    "All the reviews of a Google Maps place, beyond the 5 the official API gives. Useful for finding pain points to pitch on.",
  howItWorks: [
    "Looks up the place's Maps URL with gm_place logic (cached).",
    "Reads the 7-day place_reviews_cache; on a miss, runs the google-maps-review-scraper (plain HTTP with a browser fingerprint, no Chromium).",
    "10 reviews per page; stops at `pages`.",
  ],
  scope: "gm:read",
  input: z.object({
    placeId: z.string().trim().min(1).max(400).describe("Google Place ID from gm_search."),
    pages: z.coerce.number().int().min(1).max(20).default(3).describe("Pages of 10 reviews to fetch. Default 3 (30 reviews), max 20."),
    sort: z.enum(["relevant", "newest", "highest_rating", "lowest_rating"]).default("newest").describe("Review order. lowest_rating is handy for finding complaints."),
  }),
  inputExample: { placeId: "ChIJ...", pages: 2, sort: "lowest_rating" },
  output: ["reviews[]: author, rating, text, date and owner response where present.", "fetchedAt and whether it came from cache."],
  outputExample: { reviews: [{ rating: 2, text: "Waited 1 hour past my appointment", date: "2026-11-02" }], fromCache: false },
  requires: ["GOOGLE_MAPS_API_KEY"],
  cost: "1 Place Details call when the place is not cached; the scraper itself is free.",
  speed: "2-15 s depending on pages",
  notes: ["Scraping Google Maps is unofficial and can break when Google changes its pages."],
  async run({ placeId, pages, sort }) {
    const place = await getPlaceDetails(placeId);
    const r = await fetchExtendedReviews({ googleMapsUri: place.googleMapsUri ?? null, placeId }, { pages, sort });
    if (!r.ok) throw new ToolError("REVIEWS_FAILED", `Could not fetch reviews (${r.error.kind}).`, 502);
    return r.data;
  },
});

// ─── Leads ────────────────────────────────────────────────────────────

const emailFinder = defineTool({
  name: "email_finder",
  group: "leads",
  title: "Email finder",
  summary: "Find public contact emails on a website by crawling its home, contact, about and support pages.",
  howItWorks: [
    "Fetches /, /contact, /contact-us, /about, /about-us and /support (8 s timeout each).",
    "Extracts email-shaped strings from text and mailto: links, drops noise (tracking pixels, image names, sentry DSNs).",
    "Rates each email high/medium/low by where it was found and whether it matches the site's domain.",
  ],
  scope: "leads:read",
  input: z.object({
    domain: z.string().trim().min(3, "domain is required").max(200).describe("Bare domain or URL, e.g. example.com."),
  }),
  inputExample: { domain: "example.com" },
  output: ["emails[]: { email, source (page it was found on), confidence high|medium|low }.", "checked[]: the pages that were crawled."],
  outputExample: { emails: [{ email: "hello@example.com", source: "https://example.com/contact", confidence: "high" }], checked: ["https://example.com/", "https://example.com/contact"] },
  requires: [],
  cost: "Free.",
  speed: "2-10 s",
  legacyPath: "/api/v1/leads/email-finder",
  async run({ domain }) {
    const r = await harvestEmails(domain);
    if (!r.ok) throw new ToolError("FIND_FAILED", r.error.message, 502);
    return { emails: r.emails, checked: r.checked };
  },
});

const emailValidator = defineTool({
  name: "email_validator",
  group: "leads",
  title: "Email validator",
  summary: "Check up to 500 emails for syntax, a working mail server (MX), disposable providers and role addresses (info@, sales@).",
  howItWorks: [
    "Pulls every email-shaped string out of the input (comma, newline or CSV all work) and de-duplicates.",
    "Checks syntax, looks up MX records per domain (DNS, cached per run), and matches disposable-domain and role-prefix lists.",
    "Does NOT send mail or open SMTP connections, so it never hurts your sender reputation.",
  ],
  scope: "leads:read",
  input: z.object({
    emails: z.string().trim().min(3, "Provide at least one email address.").max(50_000).describe("Emails separated by commas/newlines, or pasted CSV text. Max 500 are checked."),
  }),
  inputExample: { emails: "hello@example.com, sales@gmail.com, test@mailinator.com" },
  output: [
    "results[]: { email, ok, flags { syntax, mxValid, disposable, role }, reasons[] }.",
    "validCount, invalidCount, truncated (true when more than 500 were given).",
  ],
  outputExample: { results: [{ email: "hello@example.com", ok: true, flags: { syntax: true, mxValid: true, disposable: false, role: false }, reasons: [] }], validCount: 1, invalidCount: 2, truncated: false },
  requires: [],
  cost: "Free.",
  speed: "1-5 s",
  legacyPath: "/api/v1/leads/email-validator",
  async run({ emails }) {
    const list = extractEmails(emails);
    if (list.length === 0) throw new ToolError("NO_EMAILS", "No valid email addresses found in input.", 400);
    const results = await validateEmails(list.slice(0, 500));
    const validCount = results.filter((r) => r.ok).length;
    return { results, validCount, invalidCount: results.length - validCount, truncated: list.length > 500 };
  },
});

const shopifyStoreHunter = defineTool({
  name: "shopify_store_hunter",
  group: "leads",
  title: "Shopify store hunter",
  summary: "Find real Shopify stores in a niche and country to pitch, with a short why-Shopify note and an outreach angle.",
  howItWorks: [
    "Asks an LLM with live web search (OpenRouter agent chain) to find stores that run on Shopify.",
    "Returns at most 20 stores plus a market overview and a suggested outreach angle.",
    "Verify with website_cms before pitching: LLM lists can contain wrong or closed stores.",
  ],
  scope: "leads:read",
  input: z.object({
    niche: z.string().trim().min(2, "niche is required").max(200).describe("What they sell, e.g. \"tyres and wheels\", \"handmade jewellery\"."),
    country: z.string().trim().min(2, "country is required").max(100).describe("Target country, e.g. \"United Kingdom\"."),
  }),
  inputExample: { niche: "tyres and wheels", country: "United Kingdom" },
  output: [
    "stores[]: { name, url, shortDescription, niche, country, estimatedSize, whyShopify, contactHints[] }.",
    "marketOverview, outreachAngle, modelUsed.",
  ],
  outputExample: { stores: [{ name: "Wheel Co", url: "https://wheelco.co.uk", estimatedSize: "growing", whyShopify: "cdn.shopify.com assets" }], marketOverview: "...", outreachAngle: "...", modelUsed: "..." },
  requires: ["OPENROUTER_API_KEY"],
  cost: "1 LLM call with web search (a few cents).",
  speed: "20-60 s",
  legacyPath: "/api/v1/leads/shopify-hunter",
  async run(input) {
    return unwrapLlm(await huntShopifyStores(input), "HUNT_FAILED");
  },
});

// ─── Website ──────────────────────────────────────────────────────────

const websiteCms = defineTool({
  name: "website_cms",
  group: "website",
  title: "CMS & tech stack detector",
  summary: "Detect the CMS, e-commerce platform, frameworks, analytics, CDN and other tech a website uses.",
  howItWorks: [
    "Fetches the page and its headers, then runs Wappalyzer fingerprints (simple-wappalyzer) over HTML, scripts, cookies and headers.",
    "Sorts detections by confidence; categories carry Wappalyzer's priority so CMS/e-commerce come first.",
  ],
  scope: "website:read",
  input: z.object({ url }),
  inputExample: { url: "https://example.com" },
  output: [
    "url, finalUrl (after redirects), statusCode, language, headers.",
    "detected[]: { name, confidence 0-100, version, icon, website, categories }.",
    "categoryPriority, durationMs.",
  ],
  outputExample: { finalUrl: "https://example.com/", statusCode: 200, detected: [{ name: "Shopify", confidence: 100, version: null }] },
  requires: [],
  cost: "Free.",
  speed: "1-5 s",
  legacyPath: "/api/v1/website/cms",
  async run({ url: u }) {
    const r = await detectTechnologies(u);
    if (!r.ok) throw new ToolError("DETECTION_FAILED", r.error.kind, 502);
    return r.data;
  },
});

const websiteSpeed = defineTool({
  name: "website_speed",
  group: "website",
  title: "Website speed (PageSpeed / Lighthouse)",
  summary: "Google PageSpeed Insights for a URL: Core Web Vitals, the 4 Lighthouse scores, every audit, and real-user (CrUX) data when the site has enough traffic.",
  howItWorks: [
    "Calls the PageSpeed Insights v5 API for the chosen strategy (Google runs Lighthouse on its servers, nothing runs on ours).",
    "Normalises metrics, categories and audits into a stable shape.",
  ],
  scope: "website:read",
  input: z.object({
    url,
    strategy: z.enum(["mobile", "desktop"]).default("mobile").describe("Device to test as. Default mobile."),
  }),
  inputExample: { url: "https://example.com", strategy: "mobile" },
  output: [
    "metrics[]: LCP, INP/TBT, CLS, FCP, Speed Index with values and ratings.",
    "categories[]: performance, accessibility, best-practices, seo with score and audits.",
    "fieldData: real-user CrUX data or null. screenshot (data URI, removed in MCP output).",
  ],
  outputExample: { strategy: "mobile", metrics: [{ id: "largest-contentful-paint", displayValue: "2.9 s" }], categories: [{ id: "performance", score: 71 }] },
  requires: ["GOOGLE_MAPS_API_KEY"],
  cost: "Free (PageSpeed API, uses the Google key for quota).",
  speed: "10-40 s",
  legacyPath: "/api/v1/website/speed",
  async run({ url: u, strategy }) {
    const r = await getPagespeedDetails(u, strategy);
    if (!r.ok) throw new ToolError("PAGESPEED_FAILED", r.error.kind, 502);
    return r.data;
  },
});

const websiteDomain = defineTool({
  name: "website_domain",
  group: "website",
  title: "Domain, DNS & hosting",
  summary: "Registrar, creation/expiry dates, DNS records, email security (SPF/DMARC) and hosting location for a domain.",
  howItWorks: [
    "RDAP lookup for registrar and dates (the modern WHOIS).",
    "DNS lookups for A/AAAA/MX/NS/TXT; parses SPF and DMARC.",
    "IP geolocation of the A record to name the host/ASN and country.",
  ],
  scope: "website:read",
  input: z.object({ url }),
  inputExample: { url: "example.com" },
  output: ["domain, rdap (registrar, created, expires ...), rdapError.", "dns records, email { spf, dmarc ... }, geo (ip, org, country), daysToExpiry."],
  outputExample: { domain: "example.com", daysToExpiry: 214, email: { hasSpf: true, hasDmarc: false }, geo: { org: "Cloudflare", country: "US" } },
  requires: [],
  cost: "Free.",
  speed: "1-4 s",
  legacyPath: "/api/v1/website/domain",
  async run({ url: u }) {
    const r = await collectDomainInfo(u);
    if (!r.ok) throw new ToolError("DOMAIN_FAILED", r.error, 502);
    return r.data;
  },
});

const websiteMobile = defineTool({
  name: "website_mobile",
  group: "website",
  title: "Mobile-friendliness check",
  summary: "Score how well a page works on phones (viewport, tap targets, font sizes, horizontal scroll) plus phone/tablet/desktop screenshots.",
  howItWorks: [
    "Fetches the HTML and runs static mobile checks, weighted into a 0-100 score.",
    "In parallel asks Microlink (external screenshot service) for device screenshots, so no Chromium runs on our server.",
  ],
  scope: "website:read",
  input: z.object({ url }),
  inputExample: { url: "https://example.com" },
  output: ["report: { score 0-100, band weak|warming|strong, checks[] }.", "shots[]: { preset, screenshotUrl (CDN link) or error }."],
  outputExample: { report: { score: 82, band: "strong", checks: [{ id: "viewport", pass: true }] }, shots: [{ preset: "iphone", screenshotUrl: "https://iad.microlink.io/..." }] },
  requires: [],
  cost: "Free (Microlink free tier, rate limited).",
  speed: "3-15 s",
  legacyPath: "/api/v1/website/mobile",
  async run({ url: u }) {
    const [html, shots] = await Promise.all([fetchHtml(u), captureDeviceShots(u)]);
    if (!html) throw new ToolError("FETCH_FAILED", "Could not fetch the page.", 502);
    return { report: analyzeMobileFriendliness(u, u, html), shots };
  },
});

const WEBSITE_MODULES = ["cms", "speed", "domain"] as const;

const websiteAnalyze = defineTool({
  name: "website_analyze",
  group: "website",
  title: "Website analysis (all-in-one)",
  summary: "One call that runs CMS detection, PageSpeed (mobile + desktop) and domain/hosting for a URL. A failing module reports its error without failing the rest.",
  howItWorks: [
    "Runs the selected modules in parallel: website_cms, website_speed (both strategies), website_domain.",
    "Each module's result or { error } lands in its own key.",
  ],
  scope: "website:read",
  input: z.object({
    url,
    include: z.array(z.enum(WEBSITE_MODULES)).nonempty("include must list at least one module").optional().describe('Subset of ["cms","speed","domain"]. Omit for all three.'),
  }),
  inputExample: { url: "https://example.com", include: ["cms", "domain"] },
  output: ["url, plus one key per module: cms, speed { mobile, desktop }, domain."],
  outputExample: { url: "https://example.com", cms: { detected: [{ name: "WordPress" }] }, domain: { daysToExpiry: 120 } },
  requires: ["GOOGLE_MAPS_API_KEY (speed only)"],
  cost: "Free.",
  speed: "10-45 s with speed, 2-6 s without",
  legacyPath: "/api/v1/website/analyze",
  async run({ url: u, include }) {
    const mods = include ?? [...WEBSITE_MODULES];
    const out: Record<string, unknown> = { url: u };
    await Promise.all(
      mods.map(async (mod) => {
        try {
          if (mod === "cms") {
            const r = await detectTechnologies(u);
            out.cms = r.ok ? r.data : { error: r.error.kind };
          } else if (mod === "speed") {
            const [m, d] = await Promise.all([getPagespeedDetails(u, "mobile"), getPagespeedDetails(u, "desktop")]);
            out.speed = { mobile: m.ok ? m.data : { error: m.error.kind }, desktop: d.ok ? d.data : { error: d.error.kind } };
          } else {
            const r = await collectDomainInfo(u);
            out.domain = r.ok ? r.data : { error: r.error };
          }
        } catch (err) {
          out[mod] = { error: err instanceof Error ? err.message : "Module failed." };
        }
      }),
    );
    return out;
  },
});

// ─── SEO ──────────────────────────────────────────────────────────────

const seoAi = defineTool({
  name: "seo_ai",
  group: "seo",
  title: "AI-search readiness (AI SEO)",
  summary: "How ready a page is to be read and cited by ChatGPT, Perplexity, Gemini and Google AI Overviews: crawler access, llms.txt, structured data, answer-friendly content, plus an LLM verdict with fixes.",
  howItWorks: [
    "Fetches the page, robots.txt and /llms.txt in parallel.",
    "Programmatic checks (0-100 score): AI bot access per robots.txt (GPTBot, ClaudeBot, PerplexityBot ...), schema.org, headings, FAQ/Q&A patterns, meta, freshness.",
    "One LLM call turns the checks into prioritised issues and improvements. If the LLM fails you still get the programmatic report.",
  ],
  scope: "seo:read",
  input: z.object({ url }),
  inputExample: { url: "https://example.com/blog/post" },
  output: [
    "report: { score, band, checks[], signals, botAccess (per AI bot), hasLlmsTxt }.",
    "verdict: { issues[], improvements[] } or null; verdictError when the LLM step failed.",
  ],
  outputExample: { report: { score: 64, band: "warming", hasLlmsTxt: false }, verdict: { issues: ["GPTBot blocked in robots.txt"], improvements: ["Add FAQPage schema"] }, verdictError: null },
  requires: ["OPENROUTER_API_KEY (verdict only)"],
  cost: "1 small LLM call.",
  speed: "5-20 s",
  legacyPath: "/api/v1/seo/ai",
  async run({ url: u }) {
    const domain = domainOf(u);
    const [html, robots, hasLlmsTxt] = await Promise.all([
      fetchHtml(u, 12_000),
      fetchRobotsReport(domain),
      probeLlmsTxt(domain).catch(() => false),
    ]);
    if (!html) throw new ToolError("FETCH_FAILED", "Could not fetch the page.", 502);
    const report = analyzeAISeo(u, u, html, robots.report, hasLlmsTxt);
    const verdict = await getAISeoVerdict({ url: u, finalUrl: u, score: report.score, signals: report.signals, checks: report.checks });
    return { report, verdict: verdict.ok ? verdict.data : null, verdictError: verdict.ok ? null : verdict.error.message };
  },
});

const seoGeo = defineTool({
  name: "seo_geo",
  group: "seo",
  title: "GEO (generative engine optimisation)",
  summary: "Would an AI answer engine quote this page for questions about a topic? Scores the page, simulates the queries, and lists the top improvements.",
  howItWorks: [
    "Fetches the page and extracts the main readable content (needs 50+ words).",
    "One LLM call: builds realistic queries for the target topic, judges whether the page answers each, writes a sample AI snippet, and ranks fixes.",
  ],
  scope: "seo:read",
  input: z.object({
    url,
    targetTopic: z.string().trim().min(2, "targetTopic is required").max(200).describe("The topic/niche you want to be cited for, e.g. \"shopify tyre fitment app\"."),
  }),
  inputExample: { url: "https://example.com/guide", targetTopic: "tyre fitment on Shopify" },
  output: ["url, content (title, headings, wordCount ...).", "analysis: { oneLiner, geoScore, strengths[], queries[], sampleSnippet, topImprovements[] }, modelUsed."],
  outputExample: { analysis: { geoScore: 58, oneLiner: "Good depth, weak direct answers", topImprovements: ["Add a 2-sentence answer under each H2"] }, modelUsed: "..." },
  requires: ["OPENROUTER_API_KEY"],
  cost: "1 LLM call.",
  speed: "10-30 s",
  legacyPath: "/api/v1/seo/geo",
  async run({ url: u, targetTopic }) {
    const { content } = await fetchPageContent(u);
    const r = await analyzeGeo({ url: u, content, targetTopic });
    if (!r.ok) throw new ToolError("ANALYSIS_FAILED", r.error.message, 502);
    return { url: u, content, analysis: r.data, modelUsed: r.meta.modelUsed };
  },
});

const seoSemantic = defineTool({
  name: "seo_semantic",
  group: "seo",
  title: "Semantic SEO (topical depth)",
  summary: "Finds the page's main topic, which related entities it covers and which it is missing, and what to add to rank as the thorough answer.",
  howItWorks: [
    "Fetches the page and extracts the readable content (needs 50+ words).",
    "One LLM call maps covered vs missing entities, scores topical depth, and suggests additions and related queries.",
  ],
  scope: "seo:read",
  input: z.object({ url }),
  inputExample: { url: "https://example.com/blog/post" },
  output: ["url, content.", "analysis: { mainTopic, topicalDepthScore, oneLiner, coveredEntities[], missingEntities[], suggestedAdditions[], relatedQueries[] }, modelUsed."],
  outputExample: { analysis: { mainTopic: "tyre fitment", topicalDepthScore: 62, missingEntities: [{ name: "PCD" }] } },
  requires: ["OPENROUTER_API_KEY"],
  cost: "1 LLM call.",
  speed: "10-30 s",
  legacyPath: "/api/v1/seo/semantic",
  async run({ url: u }) {
    const { content } = await fetchPageContent(u);
    const r = await analyzeSemanticSeo({ url: u, content });
    if (!r.ok) throw new ToolError("ANALYSIS_FAILED", r.error.message, 502);
    return { url: u, content, analysis: r.data, modelUsed: r.meta.modelUsed };
  },
});

const seoEntity = defineTool({
  name: "seo_entity",
  group: "seo",
  title: "Entity SEO",
  summary: "How clearly a page tells Google who/what it is about (brand, people, products) and what schema and links would strengthen it in the Knowledge Graph.",
  howItWorks: [
    "Fetches the page, extracts content plus existing entity signals (JSON-LD, sameAs links, org/person markup).",
    "One LLM call assesses the primary entity and related entities, scores authority, and lists actions and internal-link ideas.",
  ],
  scope: "seo:read",
  input: z.object({ url }),
  inputExample: { url: "https://example.com/about" },
  output: ["url, content, existingSignals (schema found on the page).", "analysis: { oneLiner, entityAuthorityScore, primaryEntity, entities[], actions[], internalLinkingOpportunities[] }, modelUsed."],
  outputExample: { existingSignals: { jsonLdTypes: ["Organization"] }, analysis: { entityAuthorityScore: 47, actions: [{ action: "Add sameAs to LinkedIn" }] } },
  requires: ["OPENROUTER_API_KEY"],
  cost: "1 LLM call.",
  speed: "10-30 s",
  legacyPath: "/api/v1/seo/entity",
  async run({ url: u }) {
    const { html, content } = await fetchPageContent(u);
    const existingSignals = extractEntitySignals(html);
    const r = await analyzeEntitySeo({ url: u, content, existingSignals });
    if (!r.ok) throw new ToolError("ANALYSIS_FAILED", r.error.message, 502);
    return { url: u, content, existingSignals, analysis: r.data, modelUsed: r.meta.modelUsed };
  },
});

// ─── Strategy ─────────────────────────────────────────────────────────

const competitorFinder = defineTool({
  name: "competitor_finder",
  group: "strategy",
  title: "Competitor finder",
  summary: "Find up to 10 real competitors for a product, with pricing, size, strengths, weaknesses and where you fit.",
  howItWorks: [
    "One LLM call with web search, steered by product type (SaaS → G2/Capterra, Shopify app → App Store, etc.).",
    "Returns competitors plus a market overview and your positioning.",
  ],
  scope: "strategy:read",
  input: z.object({
    productName: z.string().trim().min(2, "productName is required").max(200).describe("Your product's name."),
    productType: z.string().trim().max(200).default("").describe("Optional: website, shopify_app, wordpress_plugin, ecommerce, agency ..."),
    description: z.string().trim().min(10, "description is required (10+ chars)").max(2000).describe("What the product does and for whom."),
  }),
  inputExample: { productName: "GoFitment", productType: "shopify_app", description: "Year/make/model tyre and wheel fitment search for Shopify stores." },
  output: ["competitors[]: { name, url, description, whyCompetitor, pricing, estimatedSize, strengths[], weaknesses[], marketPosition }.", "marketOverview, marketSize, yourPositioning, modelUsed."],
  outputExample: { competitors: [{ name: "Convermax", url: "https://convermax.com", pricing: "from $99/mo" }], yourPositioning: "..." },
  requires: ["OPENROUTER_API_KEY"],
  cost: "1 LLM call with web search.",
  speed: "20-60 s",
  legacyPath: "/api/v1/strategy/competitor-finder",
  async run({ productName, productType, description }) {
    return unwrapLlm(await findCompetitors(productName, productType, description), "FIND_FAILED");
  },
});

const competitorAnalysis = defineTool({
  name: "competitor_analysis",
  group: "strategy",
  title: "Competitor website analysis",
  summary: "Audit 2-5 competitor websites side by side (speed, mobile, tech stack, AI-SEO, domain) and get an LLM summary of who is winning where.",
  howItWorks: [
    "For each URL in parallel: PageSpeed mobile+desktop, mobile check, tech stack, AI-SEO report, domain/email security.",
    "One LLM call compares them into verdicts and quick wins. Any single audit may be null without failing the rest.",
  ],
  scope: "strategy:read",
  input: z.object({
    urls: z.array(z.string().trim().min(3)).min(2, "Provide 2-5 URLs.").max(5, "Max 5 URLs.").describe("2 to 5 competitor URLs."),
  }),
  inputExample: { urls: ["https://competitor-a.com", "https://competitor-b.com"] },
  output: ["results[]: per site { url, domain, speed, mobileFriendly, techStack, aiSeo, domainInfo }.", "summary: { oneLiner, overview, verdicts[], quickWins[] } or null, summaryError."],
  outputExample: { results: [{ domain: "competitor-a.com", aiSeo: { score: 55 } }], summary: { oneLiner: "B is faster, A ranks better in AI search" } },
  requires: ["GOOGLE_MAPS_API_KEY (speed)", "OPENROUTER_API_KEY (summary)"],
  cost: "1 LLM call; PageSpeed is free.",
  speed: "30-90 s (can exceed the 60 s request limit with 5 slow sites; use 2-3 URLs)",
  legacyPath: "/api/v1/strategy/competitor-analysis",
  async run({ urls }) {
    const results = await Promise.all(urls.map((u) => auditCompetitor(u)));
    let summary: unknown = null;
    let summaryError: string | null = null;
    try {
      const s = await generateCompetitorSummary(results);
      if (s.ok) summary = s.data;
      else summaryError = s.error.message;
    } catch (err) {
      summaryError = err instanceof Error ? err.message : "Summary generation failed.";
    }
    return { results, summary, summaryError };
  },
});

const buyerPersona = defineTool({
  name: "buyer_persona",
  group: "strategy",
  title: "Buyer persona generator",
  summary: "2-4 evidence-backed buyer personas for a business: who they are, goals, pains, objections, where to reach them and what message lands.",
  howItWorks: [
    "One LLM call that extracts facts from your inputs before inventing anything, then normalises them into personas.",
    "Every claim carries an evidence note so you can see what is inferred vs given.",
  ],
  scope: "strategy:read",
  input: z.object({
    businessType: z.string().trim().min(2, "businessType is required").max(200).describe("Type of business, e.g. \"Shopify app for tyre shops\"."),
    targetMarket: z.string().trim().min(2, "targetMarket is required").max(500).describe("Who you sell to."),
    currentCustomers: z.string().trim().max(1000).optional().describe("Optional: who buys today."),
    productPrice: z.string().trim().max(100).optional().describe("Optional: price or range."),
    geography: z.string().trim().max(200).optional().describe("Optional: target region."),
    currency: z.string().trim().max(20).optional().describe("Optional: currency code, e.g. USD, BDT."),
    competitors: z.string().trim().max(500).optional().describe("Optional: known competitors."),
    differentiator: z.string().trim().max(500).optional().describe("Optional: what makes you different."),
  }),
  inputExample: { businessType: "Shopify app", targetMarket: "Independent tyre and wheel shops in the US", productPrice: "$19-49/mo" },
  output: ["personas[]: name, age, role, location, goals, pains, objections, channels, messaging, evidence ...", "marketContext, prioritisation, modelUsed."],
  outputExample: { personas: [{ name: "Shop-owner Steve", age: "38-50", role: "Owner of a 2-bay tyre shop" }], marketContext: "...", modelUsed: "..." },
  requires: ["OPENROUTER_API_KEY"],
  cost: "1 LLM call.",
  speed: "15-40 s",
  legacyPath: "/api/v1/strategy/buyer-persona",
  async run(input) {
    return unwrapLlm(await generatePersonas(input), "PERSONA_FAILED");
  },
});

const funnelAnalyze = defineTool({
  name: "funnel_analyze",
  group: "strategy",
  title: "Funnel analyser",
  summary: "Give stage counts (e.g. visitors → installs → paid) and get step conversion, drop-off and the biggest bottleneck.",
  howItWorks: ["Pure maths, no network. Conversion from previous and from top per stage; the worst drop-off is the bottleneck (critical >70%, significant >50%)."],
  scope: "strategy:read",
  input: z.object({
    stages: z
      .array(z.object({ label: z.string().trim().min(1).max(60), value: z.coerce.number().min(0) }))
      .min(2)
      .max(10)
      .describe("Funnel stages in order, top first: [{ label, value }]."),
  }),
  inputExample: { stages: [{ label: "App Store views", value: 1200 }, { label: "Installs", value: 84 }, { label: "Paid", value: 9 }] },
  output: ["stages[]: { label, value, conversionFromPrev %, dropOff, dropOffPct %, conversionFromTop % }.", "overallConversion %, bottleneck { label, dropOffPct, dropOff, severity }."],
  outputExample: { overallConversion: 0.75, bottleneck: { label: "Installs", dropOffPct: 93, dropOff: 1116, severity: "critical" } },
  requires: [],
  cost: "Free.",
  speed: "instant",
  async run({ stages }) {
    return funnelMetrics(stages);
  },
});

const abSignificanceTool = defineTool({
  name: "ab_test_significance",
  group: "strategy",
  title: "A/B test significance",
  summary: "Is variant B really better than A? Two-proportion z-test with lift, p-value, confidence and winner.",
  howItWorks: ["Pure maths, no network. Pooled two-proportion z-test, two-tailed, significant at p < 0.05."],
  scope: "strategy:read",
  input: z.object({
    visitorsA: z.coerce.number().int().positive().describe("Visitors who saw A."),
    conversionsA: z.coerce.number().int().min(0).describe("Conversions from A."),
    visitorsB: z.coerce.number().int().positive().describe("Visitors who saw B."),
    conversionsB: z.coerce.number().int().min(0).describe("Conversions from B."),
  }),
  inputExample: { visitorsA: 1000, conversionsA: 32, visitorsB: 1000, conversionsB: 47 },
  output: ["rateA, rateB (%), lift (%), zScore, pValue, significant, confidence (%), winner A|B|none."],
  outputExample: { rateA: 3.2, rateB: 4.7, lift: 46.88, zScore: 1.722, pValue: 0.085072, significant: false, confidence: 91.49, winner: "none" },
  requires: [],
  cost: "Free.",
  speed: "instant",
  async run(i) {
    if (i.conversionsA > i.visitorsA || i.conversionsB > i.visitorsB) {
      throw new ToolError("VALIDATION_FAILED", "Conversions cannot exceed visitors.", 400);
    }
    return abSignificance(i.visitorsA, i.conversionsA, i.visitorsB, i.conversionsB);
  },
});

const abSampleSizeTool = defineTool({
  name: "ab_test_sample_size",
  group: "strategy",
  title: "A/B test sample-size planner",
  summary: "How many visitors and days a test needs before you can trust the result (95% confidence, 80% power).",
  howItWorks: ["Pure maths, no network. n per variant = (1.96 + 0.84)² × [p1(1-p1) + p2(1-p2)] / (p2-p1)²; days = 2n / daily traffic."],
  scope: "strategy:read",
  input: z.object({
    baselineRate: z.coerce.number().gt(0).lt(1).describe("Current conversion rate as a fraction, e.g. 0.03 for 3%."),
    minDetectableLift: z.coerce.number().gt(0).max(10).describe("Smallest relative lift worth detecting, e.g. 0.2 for +20%."),
    dailyTraffic: z.coerce.number().int().positive().describe("Visitors per day entering the test (split 50/50)."),
  }),
  inputExample: { baselineRate: 0.03, minDetectableLift: 0.2, dailyTraffic: 400 },
  output: ["samplePerVariant, totalSample, daysNeeded."],
  outputExample: { samplePerVariant: 13896, totalSample: 27792, daysNeeded: 70 },
  requires: [],
  cost: "Free.",
  speed: "instant",
  async run(i) {
    return abSampleSize(i.baselineRate, i.minDetectableLift, i.dailyTraffic);
  },
});

// ─── Shopify ──────────────────────────────────────────────────────────

const shopifyListingAudit = defineTool({
  name: "shopify_listing_audit",
  group: "shopify",
  title: "Shopify App Store listing audit",
  summary: "Audit any Shopify App Store listing: instant rule-based checks (title, tagline, screenshots, pricing, reviews) plus an LLM rewrite of title, tagline and hook.",
  howItWorks: [
    "Scrapes the public apps.shopify.com page (plain HTTP).",
    "Runs programmatic listing checks into a 0-100 pulse score (free, instant).",
    "One LLM call scores each section and suggests a better title, tagline and hook. If it fails you still get the checks.",
  ],
  scope: "shopify:read",
  input: z.object({
    app: z.string().trim().min(2).max(300).describe("App Store URL or just the handle, e.g. \"gofitment\" or https://apps.shopify.com/gofitment."),
  }),
  inputExample: { app: "gofitment" },
  output: [
    "listing: { url, handle, name, tagline, description, rating, reviewCount, pricing, categories, screenshots, developerName, builtForShopify ... }.",
    "pulse: { overallScore, categories[] of checks, totalChecks }.",
    "optimization: { oneLiner, overallScore, title, description, pricing, visuals, seo, suggestedTitle, suggestedTagline, suggestedHook } or null; optimizationError, modelUsed.",
  ],
  outputExample: { listing: { name: "GoFitment", rating: 5, reviewCount: 3 }, pulse: { overallScore: 68 }, optimization: { suggestedTagline: "..." } },
  requires: ["OPENROUTER_API_KEY (optimization only)"],
  cost: "1 LLM call.",
  speed: "10-30 s",
  async run({ app }) {
    const slug = app.trim().replace(/^\//, "").replace(/\/$/, "");
    const fullUrl = slug.includes("apps.shopify.com") ? slug : `https://apps.shopify.com/${slug}`;
    const scraped = await scrapeAppListing(fullUrl);
    if (!scraped.ok) {
      const e = scraped.error;
      const msg =
        e.kind === "invalid_url"
          ? "Not a Shopify App Store URL."
          : e.kind === "not_found"
            ? "App listing not found (404)."
            : `${e.kind}: ${"message" in e ? e.message : ""}`;
      throw new ToolError("LISTING_FAILED", msg, e.kind === "not_found" ? 404 : 502);
    }
    const pulse = runListingChecks(scraped.data);
    const opt = await optimizeListing(scraped.data).catch(() => null);
    return {
      listing: scraped.data,
      pulse,
      optimization: opt?.ok ? opt.data : null,
      optimizationError: opt === null ? "LLM analysis failed." : opt.ok ? null : opt.error.message,
      modelUsed: opt?.ok ? opt.meta.modelUsed : null,
    };
  },
});

// ─── Social ───────────────────────────────────────────────────────────

const socialProfileAnalyze = defineTool({
  name: "social_profile_analyze",
  group: "social",
  title: "Social profile review",
  summary: "Score a LinkedIn, Instagram or X profile from a screenshot: section-by-section scores, top priorities and quick wins.",
  howItWorks: [
    "Needs an image of the profile. Pass imageUrl (public image or data: URI) — recommended.",
    "Or pass profileUrl: the server then opens it in headless Chromium to screenshot it. That is heavy on RAM and LinkedIn often shows a login wall, so prefer imageUrl.",
    "One vision-LLM call scores the profile with a platform-specific rubric. Nothing is saved.",
  ],
  scope: "social:read",
  input: z.object({
    platform: z.enum(["linkedin", "instagram", "twitter"]).default("linkedin").describe("Which rubric to use."),
    imageUrl: z.string().trim().min(10).max(8_000_000).optional().describe("Screenshot of the profile: https URL or data:image/... URI."),
    profileUrl: z.string().trim().url().optional().describe("Public profile URL. Only used when imageUrl is missing (starts Chromium)."),
  }),
  inputExample: { platform: "linkedin", imageUrl: "https://example.com/my-profile.png" },
  output: ["overallScore 0-100, verdict, sections[] (score + suggestions per section), topPriorities[], quickWins[], modelUsed."],
  outputExample: { overallScore: 63, verdict: "Strong headline, weak About section", quickWins: ["Add a custom banner"] },
  requires: ["OPENROUTER_API_KEY"],
  cost: "1 vision-LLM call.",
  speed: "10-30 s (more with profileUrl)",
  async run({ platform, imageUrl, profileUrl }) {
    let image = imageUrl;
    if (!image) {
      if (!profileUrl) throw new ToolError("VALIDATION_FAILED", "Give imageUrl (recommended) or profileUrl.", 400);
      const shot = await captureDesktopScreenshot(profileUrl);
      if (!shot.ok) throw new ToolError("SCREENSHOT_FAILED", `Could not capture the profile (${shot.error.kind}). Send a screenshot as imageUrl instead.`, 502);
      image = shot.dataUri;
    }
    return unwrapLlm(await analyzeSocialProfile(image, platform));
  },
});

// ─── Media ────────────────────────────────────────────────────────────

const imageGenerate = defineTool({
  name: "image_generate",
  group: "media",
  title: "Image generator",
  summary: "Generate a marketing image from a prompt (DALL·E 3 via OpenRouter). Returns a temporary image URL.",
  howItWorks: ["One image-model call through OpenRouter (DALL·E 3, falls back to DALL·E 2).", "The returned URL is hosted by the provider and expires; download it if you need to keep it."],
  scope: "media:write",
  input: z.object({
    prompt: z.string().trim().min(5).max(4000).describe("What to draw. Be specific about subject, style, colours and text."),
    size: z.enum(["1024x1024", "1792x1024", "1024x1792"]).default("1792x1024").describe("Square, landscape (default) or portrait."),
    quality: z.enum(["standard", "hd"]).default("standard").describe("hd costs about twice as much."),
    style: z.enum(["vivid", "natural"]).default("vivid"),
  }),
  inputExample: { prompt: "Flat illustration of a tyre shop owner using a laptop, orange and navy palette", size: "1792x1024" },
  output: ["url (temporary), revisedPrompt, modelUsed."],
  outputExample: { url: "https://oaidalleapiprodscus.blob.core.windows.net/...", revisedPrompt: "...", modelUsed: "openai/dall-e-3" },
  requires: ["OPENROUTER_API_KEY"],
  cost: "About $0.04-0.12 per image.",
  speed: "10-30 s",
  async run({ prompt, size, quality, style }) {
    const r = await generateImage(prompt, { size, quality, style });
    if (!r.ok) throw new ToolError("IMAGE_FAILED", r.error.message, 502);
    return r.data;
  },
});

const imageAnalyze = defineTool({
  name: "image_analyze",
  group: "media",
  title: "Image critique",
  summary: "Critique a marketing or app image for design quality and conversion: composition, typography, colour/contrast, issues and fixes.",
  howItWorks: ["One vision-LLM call with a design-review rubric."],
  scope: "media:write",
  input: z.object({
    imageUrl: z.string().trim().min(10).max(8_000_000).describe("https URL or data:image/... URI."),
    context: z.string().trim().max(1000).optional().describe("Optional: what the image is for, e.g. \"App Store screenshot #1\"."),
  }),
  inputExample: { imageUrl: "https://example.com/banner.png", context: "Facebook ad for a Shopify app" },
  output: ["overallScore, verdict, composition, typography, colorAndContrast, issues and suggestions, modelUsed."],
  outputExample: { overallScore: 71, verdict: "Clear message, text too small on mobile" },
  requires: ["OPENROUTER_API_KEY"],
  cost: "1 vision-LLM call.",
  speed: "5-20 s",
  async run({ imageUrl, context }) {
    return unwrapLlm(await analyzeImage(imageUrl, context));
  },
});


// ─── YouTube research ─────────────────────────────────────────────────

const country = z.string().trim().length(2).toUpperCase().default("US").describe("Two-letter country, e.g. US, CA, BD.");
const language = z.string().trim().min(2).max(5).default("en").describe("Language code, e.g. en, bn.");

const ytAutocompleteTool = defineTool({
  name: "yt_autocomplete",
  group: "youtube",
  title: "YouTube search suggestions",
  summary: "What people type into YouTube search around a phrase, for a country and language. Phrases found by more expansions rank higher.",
  howItWorks: [
    "Asks YouTube's search-suggest endpoint (the one the search box uses) for the phrase, and with expand also for \"phrase a\"…\"phrase z\" and \"why/how/what… phrase\".",
    "Merges the lists; each phrase is counted once with how many expansions returned it.",
    "Cached for a day and limited to 300 lookups a day for the whole app, so it stays polite. The endpoint is not an official API.",
  ],
  scope: "youtube:read",
  input: z.object({
    query: z.string().trim().min(2).max(80).describe("Seed phrase, e.g. \"egg prices\"."),
    country,
    language,
    expand: z.enum(["none", "letters", "questions", "both"]).default("none").describe("letters = 26 extra lookups, questions = 6, both = 32."),
  }),
  inputExample: { query: "egg prices", country: "US", language: "en", expand: "questions" },
  output: ["phrases[]: phrase, hits (how many expansions returned it), firstRank (best position, 0 = top).", "lookups: how many suggest calls were spent (cache hits are free)."],
  outputExample: { query: "egg prices", lookups: 7, count: 2, phrases: [{ phrase: "why are egg prices so high", hits: 3, firstRank: 0 }, { phrase: "egg prices 2026", hits: 2, firstRank: 1 }] },
  requires: [],
  cost: "Free (unofficial endpoint; capped at 300 lookups a day).",
  speed: "1 s, up to 10 s with expand",
  notes: ["Unofficial endpoint: use for ideas, not bulk collection."],
  async run(input) {
    return ytAutocomplete(input);
  },
});

const ytNewUploadsTool = defineTool({
  name: "yt_new_uploads",
  group: "youtube",
  title: "Competitor new uploads",
  summary: "The newest videos of up to 15 channels from their public feeds, newest first. No YouTube quota used.",
  howItWorks: ["Reads each channel's public feed (the latest 15 uploads, with view counts).", "@handles and links are turned into channel ids with your connected channel's API key (1 unit each); UC… ids cost nothing."],
  scope: "youtube:read",
  input: z.object({
    channels: z.array(z.string().trim().min(2).max(200)).min(1).max(15).describe("UC… ids, @handles or channel links."),
    sinceDays: z.coerce.number().int().min(1).max(60).default(7),
  }),
  inputExample: { channels: ["@StickerPriceStories", "UCcPDAKjIyFmGwIeGf-pEW7A"], sinceDays: 7 },
  output: ["channels[]: channel, channelId, newVideos (or error).", "videos[]: channel, videoId, title, published, views, url."],
  outputExample: { sinceDays: 7, channels: [{ channel: "Sticker Price Stories", channelId: "UCcPDAKjIyFmGwIeGf-pEW7A", newVideos: 1 }], videos: [{ channel: "Sticker Price Stories", title: "What Happens to Returned Gifts After Christmas?", views: 12 }] },
  requires: [],
  cost: "Free; @handles use 1 Data API unit each.",
  speed: "1-3 s",
  async run(input, ctx) {
    return ytNewUploads(ctx.userId, input);
  },
});

const ytOutliersTool = defineTool({
  name: "yt_outliers",
  group: "youtube",
  title: "Outlier videos of a channel",
  summary: "Which of a channel's recent videos did far better than its usual (views against the channel's own median, Shorts apart). The quickest way to find topics that work in a niche.",
  howItWorks: ["Reads the channel's uploads list and the videos' numbers with your connected channel's API key (about 3 units; never the 100-unit search).", "Compares each video with the median of the same format; videos under 3 days old are listed but not judged."],
  scope: "youtube:read",
  input: z.object({
    channel: z.string().trim().min(2).max(200).describe("UC… id, @handle or channel link."),
    videos: z.coerce.number().int().min(5).max(50).default(50),
    threshold: z.coerce.number().min(1.5).max(20).default(3).describe("Times the median that counts as an outlier."),
  }),
  inputExample: { channel: "@StickerPriceStories", videos: 50, threshold: 3 },
  output: ["median: { short, long } views.", "outliers[]: videoId, title, format, published, views, ratio (x median), url.", "videos[]: every video, best ratio first."],
  outputExample: { channel: "Example", median: { short: 1200, long: 8000 }, outliers: [{ title: "Why rent doubled", ratio: 6.2, views: 49600 }] },
  requires: [],
  cost: "About 3 YouTube Data API units (10,000 free a day).",
  speed: "1-2 s",
  async run(input, ctx) {
    return ytOutliers(ctx.userId, input);
  },
});

const wikiProject = z.string().trim().regex(/^[a-z-]{2,12}\.wikipedia$/, "like en.wikipedia or bn.wikipedia").default("en.wikipedia");

const wikiTrendsTool = defineTool({
  name: "wiki_trends",
  group: "youtube",
  title: "Topic interest (Wikipedia)",
  summary: "Is interest in a topic rising? Daily Wikipedia page views for up to 10 articles: the last 7 days against the 28 before, and the peak.",
  howItWorks: ["Wikimedia's official pageviews API (human readers only).", "ratio = average of the last 7 days ÷ average of the 28 days before (above 1.5 = rising)."],
  scope: "youtube:read",
  input: z.object({
    articles: z.array(z.string().trim().min(1).max(200)).min(1).max(10).describe("Exact article titles, e.g. Shrinkflation."),
    project: wikiProject,
    days: z.coerce.number().int().min(35).max(365).default(90),
  }),
  inputExample: { articles: ["Shrinkflation", "Egg prices"], project: "en.wikipedia", days: 90 },
  output: ["articles[]: article, last7, prev28, ratio, peak { day, views }, total, daily (last 14 days); or error."],
  outputExample: { project: "en.wikipedia", articles: [{ article: "Shrinkflation", last7: 140, prev28: 110, ratio: 1.27, peak: { day: "2026-12-03", views: 210 } }] },
  requires: [],
  cost: "Free (official API).",
  speed: "1-3 s",
  async run(input) {
    return wikiPageviews(input);
  },
});

const wikiTopTool = defineTool({
  name: "wiki_top",
  group: "youtube",
  title: "What people read today (Wikipedia)",
  summary: "The most-read Wikipedia articles of a day in a language, optionally filtered by a word. Spots stories people are curious about.",
  howItWorks: ["Wikimedia's official top-articles list for that day (it comes out a day later).", "Main page, Special: and similar pages are dropped."],
  scope: "youtube:read",
  input: z.object({
    project: wikiProject,
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("YYYY-MM-DD; default yesterday."),
    limit: z.coerce.number().int().min(5).max(100).default(30),
    contains: z.string().trim().max(60).optional().describe("Keep only titles containing this word."),
  }),
  inputExample: { project: "en.wikipedia", limit: 20 },
  output: ["articles[]: article, views, rank."],
  outputExample: { project: "en.wikipedia", date: "2026-12-28", articles: [{ article: "Boxing Day", views: 820000, rank: 2 }] },
  requires: [],
  cost: "Free (official API).",
  speed: "1 s",
  async run(input) {
    return wikiTop(input);
  },
});

const titleCheckTool = defineTool({
  name: "title_check",
  group: "youtube",
  title: "YouTube title check",
  summary: "Scores up to 10 title options on clear rules (whole on a phone, a concrete number, keyword early, no shouting or bait, not a copy of a past title), with optional free-AI advice and alternatives.",
  howItWorks: ["Rule checks run locally; score = share passed.", "With ai=true the free LLM says which is strongest and suggests up to 3 honest alternatives (bait words are filtered out)."],
  scope: "youtube:read",
  input: z.object({
    titles: z.array(z.string().trim().min(3).max(150)).min(1).max(10),
    keyword: z.string().trim().max(60).optional(),
    previous: z.array(z.string().trim().max(150)).max(100).optional().describe("Your past titles, to catch near-copies."),
    ai: z.boolean().default(false),
    audience: z.string().trim().max(120).optional(),
  }),
  inputExample: { titles: ["Why Eggs Cost $6 Now", "EGG PRICES ARE INSANE"], keyword: "eggs", ai: true },
  output: ["results[]: title, score 0-100, chars, checks[] (id, ok, note), closestPrevious.", "ai: verdict, alternatives, model (or null)."],
  outputExample: { results: [{ title: "Why Eggs Cost $6 Now", score: 100 }], ai: { verdict: "The first is clear and concrete.", alternatives: ["Who Gets Your $6 for a Dozen Eggs?"] } },
  requires: [],
  cost: "Free (rules); ai=true uses the free LLM.",
  speed: "instant, 5-20 s with ai",
  async run(input) {
    return titleCheck(input);
  },
});


// ─── Short links ──────────────────────────────────────────────────────

const linkCreateTool = defineTool({
  name: "link_create",
  group: "links",
  title: "Create a tracked short link",
  summary: "Makes webdevarif.com/go/<slug> that redirects to your link and counts clicks (people only; Pinterest/Facebook preview bots are kept apart). With a source, utm tags are added so the destination's analytics sees it too.",
  howItWorks: ["Checks the target is a full http(s) link and not already a short link.", "The redirect is a plain 302 on webdevarif.com, so the pin or post shows your own domain.", "source adds utm_source, utm_medium and utm_campaign=<slug> unless the link already has utm tags."],
  scope: "crm:write",
  input: z.object({
    url: z.string().trim().url().max(2000),
    slug: z.string().trim().toLowerCase().max(100).optional().describe("Leave empty for a random 6-character slug."),
    title: z.string().trim().max(200).optional(),
    workspace: z.string().trim().max(120).optional().describe("Workspace slug or name the link earns for."),
    source: z.enum(SOURCES).optional().describe("Where it is posted."),
  }),
  inputExample: { url: "https://surfacly.com/blog/shopify-seo-checklist", slug: "pin-seo-checklist", workspace: "website-dorkar", source: "pinterest" },
  output: ["shortUrl, slug, id, workspaceId, source."],
  outputExample: { shortUrl: "https://webdevarif.com/go/pin-seo-checklist", slug: "pin-seo-checklist" },
  requires: [],
  cost: "Free.",
  speed: "instant",
  async run(input, ctx) {
    try {
      const r = await createLink(ctx.userId, input);
      return { shortUrl: r.shortUrl, slug: r.slug, id: r.id, workspaceId: r.workspaceId, source: r.source, target: r.originalUrl };
    } catch (err) {
      if (err instanceof LinkError) throw new ToolError("INVALID_LINK", err.message, 400);
      throw err;
    }
  },
});

const linkListTool = defineTool({
  name: "link_list",
  group: "links",
  title: "Short links and their clicks",
  summary: "Your short links, newest first, with people-clicks in total and in the last 7 and 30 days. Filter by workspace or source.",
  howItWorks: ["Counts only clicks from people; link-preview bots are excluded."],
  scope: "crm:read",
  input: z.object({ workspace: z.string().trim().max(120).optional(), source: z.enum(SOURCES).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }),
  inputExample: { workspace: "website-dorkar" },
  output: ["links[]: shortUrl, slug, title, target, source, workspaceId, clicks, clicks7d, clicks30d, active, created."],
  outputExample: { links: [{ shortUrl: "https://webdevarif.com/go/pin-seo-checklist", clicks: 42, clicks7d: 9, clicks30d: 31 }] },
  requires: [],
  cost: "Free.",
  speed: "instant",
  async run(input, ctx) {
    let workspaceId: string | undefined;
    if (input.workspace) {
      const ws = await findWorkspace(ctx.userId, input.workspace);
      if (!ws) throw new ToolError("NOT_FOUND", `No workspace "${input.workspace}".`, 404);
      workspaceId = ws.id;
    }
    const rows = await listShortLinksBy(ctx.userId, { workspaceId, source: input.source, limit: input.limit });
    const ids = rows.map((r) => r.id);
    const [d7, d30] = await Promise.all([humanClicksSince(ids, new Date(Date.now() - 7 * 86_400_000)), humanClicksSince(ids, new Date(Date.now() - 30 * 86_400_000))]);
    return {
      count: rows.length,
      links: rows.map((r) => ({ shortUrl: shortUrlOf(r.slug), slug: r.slug, title: r.title, target: r.originalUrl, source: r.source, workspaceId: r.workspaceId, clicks: r.clickCount, clicks7d: d7.get(r.id) ?? 0, clicks30d: d30.get(r.id) ?? 0, active: r.isActive, created: r.createdAt.toISOString().slice(0, 10) })),
    };
  },
});

const linkStatsTool = defineTool({
  name: "link_stats",
  group: "links",
  title: "Who clicked a short link",
  summary: "People-clicks of one short link by country, device, browser and referrer, the latest clicks, and how many bot previews were set apart.",
  howItWorks: ["Bots (Pinterestbot, facebookexternalhit, Slackbot, scripts…) are counted separately and left out of every breakdown."],
  scope: "crm:read",
  input: z.object({ slug: z.string().trim().toLowerCase().max(100) }),
  inputExample: { slug: "pin-seo-checklist" },
  output: ["clicks, bots, byCountry, byDevice, byBrowser, byReferrer, recent (time, country, device, referrer)."],
  outputExample: { clicks: 42, bots: 6, byCountry: [{ country: "United States", count: 30 }] },
  requires: [],
  cost: "Free.",
  speed: "instant",
  async run(input, ctx) {
    const link = await findShortLinkBySlug(input.slug);
    if (!link || link.userId !== ctx.userId) throw new ToolError("NOT_FOUND", `No short link "${input.slug}".`, 404);
    const [s, bots] = await Promise.all([getClickStats(link.id), botHits(link.id)]);
    return {
      shortUrl: shortUrlOf(link.slug),
      target: link.originalUrl,
      clicks: link.clickCount,
      bots,
      byCountry: s.byCountry,
      byDevice: s.byDevice,
      byBrowser: s.byBrowser,
      byReferrer: s.byReferrer,
      recent: s.recentClicks.slice(0, 20).map((c) => ({ at: c.createdAt.toISOString(), country: c.country, device: c.device, referrer: c.referrer })),
    };
  },
});

// ─── Registry ─────────────────────────────────────────────────────────

export const TOOLS: ToolDef[] = [
  gmSearch,
  gmPlace,
  gmReviews,
  emailFinder,
  emailValidator,
  shopifyStoreHunter,
  websiteAnalyze,
  websiteCms,
  websiteSpeed,
  websiteDomain,
  websiteMobile,
  seoAi,
  seoGeo,
  seoSemantic,
  seoEntity,
  competitorFinder,
  competitorAnalysis,
  buyerPersona,
  funnelAnalyze,
  abSignificanceTool,
  abSampleSizeTool,
  shopifyListingAudit,
  socialProfileAnalyze,
  imageGenerate,
  imageAnalyze,
  ytAutocompleteTool,
  ytNewUploadsTool,
  ytOutliersTool,
  wikiTrendsTool,
  wikiTopTool,
  titleCheckTool,
  linkCreateTool,
  linkListTool,
  linkStatsTool,
] as unknown as ToolDef[];

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export function getTool(name: string): ToolDef | undefined {
  return BY_NAME.get(name);
}
