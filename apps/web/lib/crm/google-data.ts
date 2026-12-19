import "server-only";

import type { ConnectionRow } from "@kit/database";

import { accessTokenFor, GoogleError, openGrant } from "./google";

/** Read-only Google Analytics 4 and Search Console numbers for a workspace, last 28 days against the 28 before. */

const DAYS = 28;
const TIMEOUT_MS = 20_000;

export type Totals = Record<string, number>;
export type Series = { day: string; v: number }[];

export type Ga4Data = {
  propertyId: string;
  totals: { users: number; sessions: number; views: number; engagement: number };
  previous: { users: number; sessions: number; views: number; engagement: number };
  daily: Series;
  topPages: { key: string; count: number }[];
  sources: { key: string; count: number }[];
};
export type GscData = {
  site: string;
  totals: { clicks: number; impressions: number; ctr: number; position: number };
  previous: { clicks: number; impressions: number; ctr: number; position: number };
  daily: Series;
  queries: { key: string; count: number; impressions: number }[];
  pages: { key: string; count: number }[];
};
export type GoogleLive = { ga4: Ga4Data | { error: string } | null; gsc: GscData | { error: string } | null; email: string | null };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

async function post<T>(url: string, token: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch {
    throw new GoogleError("Google did not answer in time.");
  }
  const j = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!res.ok) throw new GoogleError(j?.error?.message?.slice(0, 180) ?? `Google answered ${res.status}.`);
  return j as T;
}

type GaRow = { dimensionValues?: { value: string }[]; metricValues: { value: string }[] };
type GaRes = { rows?: GaRow[] };
const n = (v: string | undefined) => Number(v ?? 0) || 0;

async function loadGa4(token: string, id: string): Promise<Ga4Data> {
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`;
  const cur = { startDate: `${DAYS - 1}daysAgo`, endDate: "today", name: "cur" };
  const prev = { startDate: `${DAYS * 2 - 1}daysAgo`, endDate: `${DAYS}daysAgo`, name: "prev" };
  const metrics = [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }, { name: "engagementRate" }];
  const [tot, daily, pages, src] = await Promise.all([
    post<GaRes>(url, token, { dateRanges: [cur, prev], metrics }),
    post<GaRes>(url, token, { dateRanges: [cur], dimensions: [{ name: "date" }], metrics: [{ name: "screenPageViews" }] }),
    post<GaRes>(url, token, { dateRanges: [cur], dimensions: [{ name: "pagePath" }], metrics: [{ name: "screenPageViews" }], orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }], limit: 6 }),
    post<GaRes>(url, token, { dateRanges: [cur], dimensions: [{ name: "sessionDefaultChannelGroup" }], metrics: [{ name: "sessions" }], orderBys: [{ metric: { metricName: "sessions" }, desc: true }], limit: 6 }),
  ]);
  const zero = { users: 0, sessions: 0, views: 0, engagement: 0 };
  const by: Record<string, typeof zero> = {};
  for (const r of tot.rows ?? []) {
    const range = r.dimensionValues?.[0]?.value ?? "cur";
    by[range] = { users: n(r.metricValues[0]?.value), sessions: n(r.metricValues[1]?.value), views: n(r.metricValues[2]?.value), engagement: n(r.metricValues[3]?.value) };
  }
  const per = new Map<string, number>();
  for (const r of daily.rows ?? []) {
    const d = r.dimensionValues?.[0]?.value ?? "";
    per.set(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, n(r.metricValues[0]?.value));
  }
  const today = new Date();
  return {
    propertyId: id,
    totals: by.cur ?? zero,
    previous: by.prev ?? zero,
    daily: Array.from({ length: DAYS }, (_, i) => {
      const day = iso(addDays(today, i - (DAYS - 1)));
      return { day, v: per.get(day) ?? 0 };
    }),
    topPages: (pages.rows ?? []).map((r) => ({ key: r.dimensionValues?.[0]?.value ?? "", count: n(r.metricValues[0]?.value) })),
    sources: (src.rows ?? []).map((r) => ({ key: r.dimensionValues?.[0]?.value ?? "", count: n(r.metricValues[0]?.value) })),
  };
}

type GscRow = { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number };

async function loadGsc(token: string, site: string): Promise<GscData> {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`;
  const end = addDays(new Date(), -2); // Search Console lags about two days
  const start = addDays(end, -(DAYS - 1));
  const pEnd = addDays(start, -1);
  const pStart = addDays(pEnd, -(DAYS - 1));
  const range = { startDate: iso(start), endDate: iso(end) };
  const [tot, ptot, daily, q, pg] = await Promise.all([
    post<{ rows?: GscRow[] }>(url, token, range),
    post<{ rows?: GscRow[] }>(url, token, { startDate: iso(pStart), endDate: iso(pEnd) }),
    post<{ rows?: GscRow[] }>(url, token, { ...range, dimensions: ["date"] }),
    post<{ rows?: GscRow[] }>(url, token, { ...range, dimensions: ["query"], rowLimit: 8 }),
    post<{ rows?: GscRow[] }>(url, token, { ...range, dimensions: ["page"], rowLimit: 6 }),
  ]);
  const pick = (r?: GscRow) => ({ clicks: r?.clicks ?? 0, impressions: r?.impressions ?? 0, ctr: r?.ctr ?? 0, position: r?.position ?? 0 });
  const per = new Map<string, number>();
  for (const r of daily.rows ?? []) per.set(r.keys?.[0] ?? "", r.clicks);
  return {
    site,
    totals: pick(tot.rows?.[0]),
    previous: pick(ptot.rows?.[0]),
    daily: Array.from({ length: DAYS }, (_, i) => {
      const day = iso(addDays(end, i - (DAYS - 1)));
      return { day, v: per.get(day) ?? 0 };
    }),
    queries: (q.rows ?? []).map((r) => ({ key: r.keys?.[0] ?? "", count: r.impressions, impressions: r.impressions })),
    pages: (pg.rows ?? []).map((r) => ({ key: (r.keys?.[0] ?? "").replace(/^https?:\/\/[^/]+/, "") || "/", count: r.clicks })),
  };
}

const message = (e: unknown) => (e instanceof GoogleError ? e.message : "Could not read this from Google.");

/** One token, both reads in parallel. A failure is a value, never a zero. */
export async function loadGoogle(conn: ConnectionRow): Promise<GoogleLive> {
  const cfg = (conn.config ?? {}) as { ga4?: string; gsc?: string; email?: string };
  if (!conn.secret) return { ga4: null, gsc: null, email: null };
  let token: string;
  try {
    token = await accessTokenFor(openGrant(conn.secret));
  } catch (e) {
    const error = message(e);
    return { ga4: cfg.ga4 ? { error } : null, gsc: cfg.gsc ? { error } : null, email: cfg.email ?? null };
  }
  const [ga4, gsc] = await Promise.all([
    cfg.ga4 ? loadGa4(token, cfg.ga4).catch((e) => ({ error: message(e) })) : null,
    cfg.gsc ? loadGsc(token, cfg.gsc).catch((e) => ({ error: message(e) })) : null,
  ]);
  return { ga4, gsc, email: cfg.email ?? null };
}
