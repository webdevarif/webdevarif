/**
 * Short link rules, pure (tested in tests/short-links.test.ts): slugs,
 * bot detection, and the UTM tags added on redirect.
 */

export const SLUG_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
export const RESERVED_SLUGS = new Set(["api", "go", "dashboard", "login", "signup", "admin"]);

export const SOURCES = ["pinterest", "youtube", "facebook", "instagram", "linkedin", "email", "website", "other"] as const;
export type LinkSource = (typeof SOURCES)[number];
const MEDIUM: Record<LinkSource, string> = {
  pinterest: "social",
  youtube: "video",
  facebook: "social",
  instagram: "social",
  linkedin: "social",
  email: "email",
  website: "referral",
  other: "link",
};

export function slugProblem(slug: string): string | null {
  if (slug.length < 2 || slug.length > 100) return "Slug must be 2-100 characters.";
  if (!SLUG_RE.test(slug)) return "Slug can only contain lowercase letters, numbers and hyphens.";
  if (RESERVED_SLUGS.has(slug)) return "This slug is reserved.";
  return null;
}

/** Only http(s) targets; never another short link of ours (loops). */
export function targetProblem(url: string, ownHosts: string[]): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "Enter a full link starting with https://";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "Only http and https links can be shortened.";
  if (ownHosts.includes(u.hostname.replace(/^www\./, "")) && u.pathname.startsWith("/go/")) return "That is already one of our short links.";
  return null;
}

/**
 * Link-preview fetchers, crawlers and scripts. Pinterest, Facebook, Slack
 * and others open a link once to build its preview; those are not people.
 * An empty user agent counts as a bot.
 */
const BOT =
  /bot\b|bot\/|crawler|spider|crawl|slurp|facebookexternalhit|facebookcatalog|meta-externalagent|pinterestbot|pinterest\/0\.|embedly|quora link preview|whatsapp|telegrambot|discordbot|slackbot|skypeuripreview|vkshare|redditbot|applebot|bingpreview|headlesschrome|lighthouse|python-requests|python-urllib|aiohttp|curl\/|wget\/|go-http-client|okhttp|java\/|axios\/|node-fetch|undici|postmanruntime|preview/i;

export function isBotAgent(ua: string | null | undefined): boolean {
  const s = (ua ?? "").trim();
  return !s || BOT.test(s);
}

/**
 * Adds utm_source / utm_medium / utm_campaign (the slug) so the destination's
 * own analytics (GA4, Shopify) can tell where the visit came from. Tags
 * already on the link are left as they are.
 */
export function withUtm(url: string, source: string | null | undefined, slug: string): string {
  if (!source) return url;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (u.searchParams.has("utm_source")) return url;
  u.searchParams.set("utm_source", source);
  if (!u.searchParams.has("utm_medium")) u.searchParams.set("utm_medium", MEDIUM[source as LinkSource] ?? "link");
  if (!u.searchParams.has("utm_campaign")) u.searchParams.set("utm_campaign", slug);
  return u.toString();
}

export function randomSlug(length = 6): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += chars[b % chars.length];
  return out;
}
