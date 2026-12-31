/**
 * Daily Google Maps lead source (pure, tested): which search runs next, which
 * sites are never worth opening, and the per-day limits. From Google only the
 * website is kept (its terms limit storing names, phones and ratings); the
 * store's own pages supply everything else.
 */

/** Most likely to sell online first: a plain "auto parts store" is usually a shop front without Shopify (first staging run: 0 of 10). */
export const MAPS_KEYWORDS = [
  "truck accessories store",
  "off road parts shop",
  "jeep parts store",
  "performance car parts",
  "custom wheels shop",
  "motorcycle parts store",
  "powersports parts",
  "overland gear store",
  "RV parts store",
  "boat parts store",
] as const;

/** Cities in countries where a business-to-business first mail to an address the business publishes is allowed. */
export const MAPS_PLACES: { location: string; country: string }[] = [
  ...[
    "Houston, TX", "Dallas, TX", "Phoenix, AZ", "Los Angeles, CA", "San Diego, CA", "Denver, CO", "Atlanta, GA", "Charlotte, NC",
    "Nashville, TN", "Salt Lake City, UT", "Las Vegas, NV", "Tampa, FL", "Orlando, FL", "Jacksonville, FL", "Columbus, OH",
    "Indianapolis, IN", "Kansas City, MO", "Oklahoma City, OK", "Albuquerque, NM", "Boise, ID", "Spokane, WA", "Portland, OR",
    "Sacramento, CA", "Fresno, CA", "Tucson, AZ", "San Antonio, TX", "Austin, TX", "Fort Worth, TX", "El Paso, TX", "Louisville, KY",
    "Birmingham, AL", "Knoxville, TN", "Greenville, SC", "Raleigh, NC", "Richmond, VA", "Pittsburgh, PA", "Detroit, MI",
    "Grand Rapids, MI", "Milwaukee, WI", "Minneapolis, MN",
  ].map((location) => ({ location, country: "United States" })),
  ...["Calgary, AB", "Edmonton, AB", "Vancouver, BC", "Toronto, ON", "Winnipeg, MB"].map((location) => ({ location, country: "Canada" })),
  ...["Brisbane, QLD", "Perth, WA", "Melbourne, VIC", "Sydney, NSW", "Adelaide, SA"].map((location) => ({ location, country: "Australia" })),
];

/** Search number n (keeps going round): the keyword changes every search, the city every full keyword round; no pair repeats before all are done. */
export function mapsQuery(n: number): { keyword: string; location: string; country: string } {
  const total = MAPS_KEYWORDS.length * MAPS_PLACES.length;
  const i = ((n % total) + total) % total;
  const keyword = MAPS_KEYWORDS[i % MAPS_KEYWORDS.length]!;
  const place = MAPS_PLACES[Math.floor(i / MAPS_KEYWORDS.length) % MAPS_PLACES.length]!;
  return { keyword, ...place };
}

/** Chains, marketplaces and site builders: never a small store to write to. */
const SKIP_HOST =
  /(^|\.)(autozone|oreillyauto|napaonline|advanceautoparts|pepboys|carquest|rockauto|carparts|partsgeek|summitracing|jegs|4wheelparts|realtruck|walmart|amazon|ebay|costco|harborfreight|discounttire|firestonecompleteautocare|goodyear|tirerack|lesschwab|bigotires|mavis|jiffylube|camping ?world|bassprostores|westmarine|cabelas|tractorsupply|facebook|instagram|google|yelp|linktr|wixsite|squarespace|godaddysites|business\.site|carfax|cargurus|cars|autotrader)\.[a-z.]+$/i;

export function skipMapsHost(host: string | null | undefined): boolean {
  if (!host) return true;
  return SKIP_HOST.test(host.toLowerCase());
}

export type MapsState = {
  enabled: boolean;
  /** Stores with an email to add per day. */
  perDay: number;
  /** UTC day these counters belong to. */
  day: string | null;
  added: number;
  calls: number;
  /** Next search number (mapsQuery). */
  next: number;
  /** Hosts already opened (Shopify or not), newest first; never opened twice. */
  seen: string[];
  last?: { at: string; query: string; places: number; shopify: number; added: number } | null;
};

export const MAPS_MAX_CALLS_PER_DAY = 20;
export const MAPS_MAX_PER_DAY = 30;
export const MAPS_SEEN_KEEP = 3000;

export function mapsStateOf(config: Record<string, unknown> | null | undefined, today: string): MapsState {
  const raw = ((config as { mapsLeads?: Partial<MapsState> } | null)?.mapsLeads ?? {}) as Partial<MapsState>;
  const sameDay = raw.day === today;
  return {
    enabled: raw.enabled === true,
    perDay: Math.min(MAPS_MAX_PER_DAY, Math.max(1, Math.round(Number(raw.perDay ?? 15)) || 15)),
    day: today,
    added: sameDay ? Number(raw.added ?? 0) : 0,
    calls: sameDay ? Number(raw.calls ?? 0) : 0,
    next: Math.max(0, Number(raw.next ?? 0) || 0),
    seen: Array.isArray(raw.seen) ? raw.seen.filter((x): x is string => typeof x === "string").slice(0, MAPS_SEEN_KEEP) : [],
    last: raw.last ?? null,
  };
}

/** Why today's Maps work is done, or null when it may run one more search. */
export function mapsDoneReason(s: MapsState): string | null {
  if (!s.enabled) return "off";
  if (s.added >= s.perDay) return "today's stores are in";
  if (s.calls >= MAPS_MAX_CALLS_PER_DAY) return "today's searches are used up";
  return null;
}
