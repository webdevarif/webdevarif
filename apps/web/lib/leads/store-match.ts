/**
 * Pure helpers for finding a reviewer's store from its App Store name.
 * No I/O here: the server side (lib/leads/enrich.ts) fetches pages and calls
 * these on the HTML. Every rule is unit-tested in tests/store-match.test.ts.
 */

const LEGAL = new Set([
  "ltd", "limited", "llc", "inc", "incorporated", "co", "company", "corp", "gmbh", "aps", "ab", "as", "bv", "nv",
  "srl", "sl", "sas", "sa", "pty", "plc", "oy", "kg", "ug", "the", "and", "official", "store", "shop", "online",
]);

/** Lower case, accents removed, "&" → "and", only letters/digits/spaces. */
export function normalizeName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Words that carry the name ("Scanlas ApS" → ["scanlas"]). Falls back to all words. */
export function nameTokens(name: string): string[] {
  const all = normalizeName(name).split(" ").filter(Boolean);
  const core = all.filter((t) => !LEGAL.has(t));
  return core.length ? core : all;
}

/** A review name that is itself a myshopify handle ("home-atelier-f31a", "x.myshopify.com"). */
export function myshopifyFromName(name: string): string | null {
  const t = name.trim().toLowerCase();
  const full = /^([a-z0-9][a-z0-9-]*)\.myshopify\.com$/.exec(t);
  if (full) return `${full[1]}.myshopify.com`;
  // Shopify's default handles end in a dash and 4 random chars, or are 6 chars + dash + 2 ("azejz4-rt").
  if (/^[a-z0-9]+(-[a-z0-9]+)*-[a-z0-9]{4}$/.test(t) && /\d/.test(t.slice(-4))) return `${t}.myshopify.com`;
  if (/^[a-z0-9]{6}-[a-z0-9]{2}$/.test(t)) return `${t}.myshopify.com`;
  return null;
}

const COUNTRY_TLDS: Record<string, string[]> = {
  GB: ["co.uk", "uk"], AU: ["com.au"], NZ: ["co.nz"], CA: ["ca"], IE: ["ie"], DE: ["de"], NL: ["nl"], DK: ["dk"],
  SE: ["se"], NO: ["no"], FI: ["fi"], FR: ["fr"], ES: ["es"], IT: ["it"], BE: ["be"], AT: ["at"], CH: ["ch"],
  PL: ["pl"], PT: ["pt"], ZA: ["co.za"], IN: ["in"], SG: ["sg"], AE: ["ae"], TR: ["com.tr"], MX: ["mx"], BR: ["com.br"],
};

/** Free guesses to try before any paid search: slug.com, slug-with-dashes.com, country TLDs. */
export function guessDomains(name: string, countryCode: string | null): string[] {
  const t = nameTokens(name);
  if (!t.length) return [];
  const joined = t.join("");
  const dashed = t.join("-");
  if (joined.length < 3 || joined.length > 40) return [];
  const bases = Array.from(new Set([joined, dashed]));
  const tlds = ["com", "store", "shop", "co", ...(countryCode ? COUNTRY_TLDS[countryCode] ?? [] : [])];
  const out: string[] = [];
  for (const b of bases) for (const tld of tlds) out.push(`${b}.${tld}`);
  return Array.from(new Set(out)).slice(0, 10);
}

/** "Denmark" → "DK", "United Kingdom" → "GB". Null when unknown. */
export function countryCode(name: string | null | undefined): string | null {
  if (!name) return null;
  const want = normalizeName(name);
  if (!want) return null;
  const alias: Record<string, string> = { uk: "GB", "great britain": "GB", england: "GB", usa: "US", "united states of america": "US", turkey: "TR" };
  if (alias[want]) return alias[want]!;
  const dn = new Intl.DisplayNames(["en"], { type: "region" });
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      let label: string | undefined;
      try {
        label = dn.of(code);
      } catch {
        continue;
      }
      if (label && label !== code && normalizeName(label) === want) return code;
    }
  }
  return null;
}

export type ShopifySignals = {
  isShopify: boolean;
  myshopify: string | null;
  /** Shopify.country, two letters. */
  country: string | null;
  currency: string | null;
  title: string | null;
  siteName: string | null;
  passwordPage: boolean;
};

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

/** Reads Shopify markers from a storefront's HTML. */
export function readShopifySignals(html: string): ShopifySignals {
  const myshopify = /Shopify\.shop\s*=\s*["']([a-z0-9-]+\.myshopify\.com)["']/i.exec(html)?.[1]?.toLowerCase() ?? null;
  const isShopify =
    !!myshopify || /cdn\.shopify\.com|Shopify\.theme|shopify-section|myshopify\.com/i.test(html);
  const title = /<title[^>]*>([^<]{1,300})<\/title>/i.exec(html)?.[1];
  const siteName =
    /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{1,200})["']/i.exec(html)?.[1] ??
    /<meta[^>]+content=["']([^"']{1,200})["'][^>]+property=["']og:site_name["']/i.exec(html)?.[1];
  return {
    isShopify,
    myshopify,
    country: /Shopify\.country\s*=\s*["']([A-Z]{2})["']/.exec(html)?.[1] ?? null,
    currency: /Shopify\.currency\s*=\s*\{[^}]*["']active["']\s*:\s*["']([A-Z]{3})["']/.exec(html)?.[1] ?? null,
    title: title ? decode(title) : null,
    siteName: siteName ? decode(siteName) : null,
    passwordPage: /template-password|password-page|\/password["']/i.test(html) && /<form[^>]+\/password/i.test(html),
  };
}

/**
 * How well a site matches the review's store name, 0 to 1.
 * 1 = every name word is in the domain, site name or title; 0 = none.
 */
export function nameMatchScore(storeName: string, site: { domain: string; title: string | null; siteName: string | null; myshopify: string | null }): number {
  const tokens = nameTokens(storeName);
  if (!tokens.length) return 0;
  const joined = tokens.join("");
  const host = site.domain.toLowerCase().replace(/^www\./, "");
  const label = host.split(".")[0]!.replace(/-/g, "");
  const handle = site.myshopify?.split(".")[0]?.replace(/-/g, "") ?? "";
  if (label === joined || (handle && handle === joined)) return 1;
  // One short word ("Vibe", "Nova") is in thousands of names: only an exact
  // domain, handle or site name counts.
  if (tokens.length === 1 && joined.length < 6) {
    return normalizeName(site.siteName ?? "") === joined ? 1 : 0;
  }
  const text = normalizeName(`${site.siteName ?? ""} ${site.title ?? ""}`);
  const words = new Set(text.split(" "));
  const inText = tokens.filter((t) => words.has(t)).length / tokens.length;
  const inHost = label.includes(joined) || (joined.length >= 5 && joined.includes(label) && label.length >= 5) ? 1 : 0;
  return Math.max(inText, inHost * 0.9);
}

const SOCIAL_HOSTS: Record<string, RegExp> = {
  facebook: /^https?:\/\/(?:www\.|m\.)?facebook\.com\/(?!sharer|share|dialog|plugins|tr\b|groups\/?$)([A-Za-z0-9.\-_/]+)/i,
  instagram: /^https?:\/\/(?:www\.)?instagram\.com\/(?!p\/|explore|share)([A-Za-z0-9._]+)/i,
  tiktok: /^https?:\/\/(?:www\.)?tiktok\.com\/@([A-Za-z0-9._]+)/i,
  youtube: /^https?:\/\/(?:www\.)?youtube\.com\/(?:@|c\/|channel\/|user\/)([A-Za-z0-9._\-]+)/i,
  pinterest: /^https?:\/\/(?:[a-z]{2}\.|www\.)?pinterest\.[a-z.]+\/(?!pin\/)([A-Za-z0-9._\-]+)/i,
  linkedin: /^https?:\/\/(?:[a-z]{2}\.|www\.)?linkedin\.com\/company\/([A-Za-z0-9._\-%]+)/i,
  x: /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/(?!intent|share|home)([A-Za-z0-9_]{1,15})(?:[/?#]|$)/i,
  threads: /^https?:\/\/(?:www\.)?threads\.(?:net|com)\/@([A-Za-z0-9._]+)/i,
};

/** Social profile links found in the store's own HTML (one per network, first seen). */
export function extractSocials(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(/href=["']([^"'#\s]{10,300})["']/gi)) {
    const url = m[1]!.replace(/&amp;/g, "&");
    for (const [net, re] of Object.entries(SOCIAL_HOSTS)) {
      if (out[net]) continue;
      if (re.test(url)) out[net] = url.replace(/[?#].*$/, "").replace(/\/$/, "");
    }
  }
  return out;
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi;
const EMAIL_NOISE = /\.(png|jpe?g|gif|webp|svg|css|js)$|@(sentry|example|domain|email|yourdomain|wixpress|shopify)\.|^(u003e|x22)/i;

/** Emails written on the page (text and mailto:). Never guessed. */
export function extractEmailsFromHtml(html: string): string[] {
  const text = html.replace(/\\u0040/g, "@").replace(/&#64;|&#x40;/gi, "@");
  const out = new Set<string>();
  for (const m of text.matchAll(EMAIL_RE)) {
    const e = m[0].toLowerCase().replace(/^mailto:/, "").replace(/\.+$/, "");
    if (!EMAIL_NOISE.test(e)) out.add(e);
  }
  return [...out];
}

const BEST = ["info", "hello", "contact", "sales", "team", "hi", "enquiries", "inquiries", "office", "admin", "shop", "store"];
const WORST = ["orders", "order", "noreply", "no-reply", "donotreply", "returns", "billing", "privacy", "abuse", "postmaster", "careers", "jobs"];

/**
 * Picks the address for outreach: a role address on the store's own domain
 * first (info@, hello@, sales@), then any address on its domain, then
 * support@. Order and no-reply addresses never.
 */
export function pickOutreachEmail(emails: string[], domain: string | null): string | null {
  const own = (e: string) => !!domain && e.endsWith(`@${domain.replace(/^www\./, "")}`);
  const local = (e: string) => e.split("@")[0]!;
  const ok = emails.filter((e) => !WORST.includes(local(e)));
  const rank = (e: string) => {
    const l = local(e);
    let s = own(e) ? 0 : 10;
    const i = BEST.indexOf(l);
    s += i >= 0 ? i / 100 : l === "support" || l === "help" || l === "care" ? 5 : 1;
    if (/@(gmail|outlook|hotmail|yahoo|icloud|aol|proton)\./.test(e)) s += 3;
    return s;
  };
  return ok.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** Fitment / YMM apps a store already runs (from its storefront HTML). */
export function detectFitmentApps(html: string): string[] {
  const found: string[] = [];
  const checks: [string, RegExp][] = [
    ["Convermax", /convermax/i],
    ["EasySearch YMM", /easysearch|ymm-easysearch|esymm/i],
    ["vFitz", /vfitz|tirewheelconnect/i],
    ["AutoFit AI", /autofitai|autofit-ai/i],
    ["PartsFinder", /partsfinder|partfinder|part-finder/i],
    ["SearchAuto YMM", /searchauto|search-auto-ymm/i],
    ["Carthike", /carthike/i],
    ["GoFitment", /gofitment/i],
  ];
  for (const [name, re] of checks) if (re.test(html)) found.push(name);
  // A Year/Make/Model form from an app we do not know by name.
  if (!found.length && /data-ymm-|class="[^"]*\bymm[-_]|gf-ymm-|id="ymm/i.test(html)) found.push("Other YMM search");
  return found;
}

/** Hosts that are never the store's own site (search pages, app listings, link shorteners' targets…). */
const NOT_A_STORE = /(^|\.)(google|bing|duckduckgo|yahoo|baidu|yandex)\.[a-z.]+$|(^|\.)(apps\.shopify\.com|shopify\.com|gstatic\.com|googleusercontent\.com|schema\.org|w3\.org|cloudflare\.com|wa\.me|whatsapp\.com|t\.me|linktr\.ee|maps\.app\.goo\.gl|goo\.gl|bit\.ly)$/i;
const ANY_SOCIAL = /(^|\.)(facebook|fb|instagram|tiktok|youtube|youtu|pinterest|linkedin|twitter|x|threads)\.[a-z.]+$/i;
const TLD_OK = /\.[a-z]{2,24}$/i;

export type PastedLinks = { websites: string[]; socials: Record<string, string>; emails: string[]; ignored: string[] };

/**
 * Sorts whatever the owner pasted (links, bare domains, emails, copied page
 * text, Google results) into the store's website candidates, social profiles
 * and email addresses. Nothing is trusted yet: the caller verifies each.
 */
export function parsePastedLinks(text: string): PastedLinks {
  const out: PastedLinks = { websites: [], socials: {}, emails: [], ignored: [] };
  const emails = new Set<string>();
  const rest = text.replace(/mailto:/gi, " ").replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi, (m) => {
    const e = m.toLowerCase().replace(/\.+$/, "");
    if (!EMAIL_NOISE.test(e)) emails.add(e);
    return " ";
  });
  out.emails = [...emails];
  const seenHosts = new Set<string>();
  const tokens = rest.match(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,24}(?::\d+)?(?:\/[^\s"'<>()\]\[{}|\\^`]*)?/gi) ?? [];
  for (const raw of tokens) {
    const t = raw.replace(/[.,;:!?)\]}'"]+$/, "");
    let u: URL;
    try {
      u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    } catch {
      continue;
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (!TLD_OK.test(host) || /\.(png|jpe?g|gif|webp|svg|css|js|pdf)$/i.test(host)) continue;
    const href = `https://${u.hostname.toLowerCase()}${u.pathname.replace(/\/$/, "")}`;
    if (ANY_SOCIAL.test(host)) {
      const norm = href.replace(/^https:\/\/(m|mobile|web)\./, "https://www.");
      const net = Object.entries(SOCIAL_HOSTS).find(([, re]) => re.test(norm) || re.test(href))?.[0];
      if (net && !out.socials[net]) out.socials[net] = href;
      else if (!net) out.ignored.push(href);
      continue;
    }
    if (NOT_A_STORE.test(host) && !host.endsWith(".myshopify.com")) {
      out.ignored.push(host);
      continue;
    }
    if (seenHosts.has(host)) continue;
    seenHosts.add(host);
    out.websites.push(`https://${host}`);
  }
  // A store's own domain first, its myshopify address after it.
  out.websites.sort((a, b) => Number(a.endsWith(".myshopify.com")) - Number(b.endsWith(".myshopify.com")));
  return out;
}
