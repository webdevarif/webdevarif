import "server-only";

import {
  avgSessionDurationInRange,
  bounceCountInRange,
  countShopifyActiveShops,
  countVisitorsInRange,
  countSessionsInRange,
  findProjectWithSite,
  findShopifyPartnerApp,
  getShopifyAppEventDailyCounts,
  getShopifyAppMRR,
  getShopifyAppTotalCounts,
  topPagesInRange,
  topReferrersInRange,
} from "@kit/database";

/**
 * The headline numbers a workspace shows for each connected website and
 * Shopify app. Read straight from the tracker / Partner sync tables that
 * the old Site analytics and Shopify pages use, so nothing is duplicated.
 */

const DAY = 86_400_000;

export type SiteSummary = {
  kind: "website";
  projectId: string;
  name: string;
  domain: string | null;
  tracking: boolean;
  visitors7: number;
  visitorsPrev7: number;
  sessions7: number;
  bounceRate: number | null;
  avgSeconds: number | null;
  topPages: { key: string; count: number }[];
  topReferrers: { key: string; count: number }[];
};

export type AppSummary = {
  kind: "shopify_app";
  appGid: string;
  name: string;
  activeShops: number;
  installs: number;
  uninstalls: number;
  mrr: number;
  currency: string | null;
  payingStores: number;
  installs30: number;
  uninstalls30: number;
  daily: { day: string; installs: number; uninstalls: number }[];
  lastSyncedAt: Date | null;
  syncError: string | null;
};

export async function siteSummary(userId: string, projectId: string): Promise<SiteSummary | null> {
  const linked = await findProjectWithSite(userId, projectId);
  if (!linked) return null;
  const { project, site } = linked;
  const base = { kind: "website" as const, projectId, name: project.name, domain: project.domain ?? null };
  if (!site || !project.analyticsEnabled) {
    return { ...base, tracking: false, visitors7: 0, visitorsPrev7: 0, sessions7: 0, bounceRate: null, avgSeconds: null, topPages: [], topReferrers: [] };
  }
  const now = new Date();
  const from = new Date(now.getTime() - 7 * DAY);
  const prev = new Date(now.getTime() - 14 * DAY);
  const [visitors7, visitorsPrev7, sessions7, bounce, avg, pages, refs] = await Promise.all([
    countVisitorsInRange(site.id, from, now),
    countVisitorsInRange(site.id, prev, from),
    countSessionsInRange(site.id, from, now),
    bounceCountInRange(site.id, from, now),
    avgSessionDurationInRange(site.id, from, now),
    topPagesInRange(site.id, from, now, 5),
    topReferrersInRange(site.id, from, now, 5),
  ]);
  return {
    ...base,
    tracking: true,
    visitors7,
    visitorsPrev7,
    sessions7,
    bounceRate: bounce.total ? Math.round((bounce.bounced / bounce.total) * 100) : null,
    avgSeconds: typeof avg === "number" ? Math.round(avg) : null,
    topPages: pages.map((p) => ({ key: String(p.key ?? "/"), count: Number(p.count) })),
    topReferrers: refs.map((r) => ({ key: String(r.key ?? "direct"), count: Number(r.count) })),
  };
}

export async function appSummary(userId: string, appGid: string): Promise<AppSummary | null> {
  const app = await findShopifyPartnerApp(userId, appGid);
  if (!app) return null;
  const now = new Date();
  const since = new Date(now.getTime() - 29 * DAY);
  since.setUTCHours(0, 0, 0, 0);
  const [totals, active, mrr, daily] = await Promise.all([
    getShopifyAppTotalCounts(appGid).catch(() => ({ installs: 0, uninstalls: 0 })),
    countShopifyActiveShops(appGid).catch(() => 0),
    getShopifyAppMRR(appGid).catch(() => ({ mrr: 0, currency: null, payingStores: 0 })),
    getShopifyAppEventDailyCounts(appGid, since, now).catch(() => []),
  ]);
  return {
    kind: "shopify_app",
    appGid,
    name: app.appName,
    activeShops: active,
    installs: totals.installs,
    uninstalls: totals.uninstalls,
    mrr: mrr.mrr,
    currency: mrr.currency,
    payingStores: mrr.payingStores,
    installs30: daily.reduce((n, d) => n + d.installs, 0),
    uninstalls30: daily.reduce((n, d) => n + d.uninstalls, 0),
    daily,
    lastSyncedAt: app.lastSyncedAt ?? null,
    syncError: app.lastSyncError ?? null,
  };
}
