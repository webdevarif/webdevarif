import Link from "next/link";
import { notFound } from "next/navigation";

import { findWorkspace, listConnections, listSteps, listTemplatedItems, listShortLinksBy } from "@kit/database";
import { ArrowUpRightIcon, PlugIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { ConnectDialog, ProviderLogo } from "@/components/crm/channels";
import { ShopifyAppActions } from "@/components/crm/shopify-app-actions";
import { EmptyState, PageShell } from "@/components/crm/ui";
import { FacebookAnalytics } from "@/components/crm/facebook/page-view";
import { ChannelAnalytics } from "@/components/crm/youtube/channel-view";
import { ChannelPlanView } from "@/components/crm/youtube/channel-plan-view";
import { WorkspaceLinks } from "@/components/crm/workspace-links";
import { PinterestPanel } from "@/components/crm/pinterest/pinterest-panel";
import { loadPinterestOverview } from "@/lib/crm/pinterest-overview";
import { VideoSchedulePanel } from "@/components/crm/youtube/video-schedule-panel";
import { loadVideoSchedule } from "@/lib/crm/video-schedule";
import { analyticsLink } from "@/lib/crm/youtube-analytics";
import { requireUser } from "@/lib/auth/session";
import { appSummary, siteSummary, type AppSummary, type SiteSummary } from "@/lib/crm/analytics";
import { PROVIDERS } from "@/lib/crm/channels";
import { ago } from "@/lib/crm/dates";
import { toPublic } from "@/lib/crm/public";
import { GoogleAnalytics } from "@/components/crm/google-view";
import { AutoRefresh } from "@/components/crm/auto-refresh";
import { VideosInProduction } from "@/components/crm/youtube/videos-in-production";
import { loadGoogle } from "@/lib/crm/google-data";
import { loadFacebookPage } from "@/lib/crm/facebook";
import { loadChannel } from "@/lib/crm/youtube";
import { loadChannelPlan } from "@/lib/crm/channel-plan";

export const dynamic = "force-dynamic";

/**
 * Numbers for whatever this workspace is connected to: a tracked website
 * (visitors, sessions, top pages) and/or a Shopify app (installs, MRR,
 * churn). Each card opens the full report.
 */
export default async function WorkspaceAnalytics({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const ytError = typeof sp.yt_error === "string" ? sp.yt_error.slice(0, 300) : null;
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug) notFound();
  const connections = await listConnections(user.id, { workspaceId: ws.id });
  const data = connections.filter((c) => c.provider === "website" || c.provider === "shopify_app");
  const summaries = await Promise.all(
    data.map((c) => (c.provider === "website" ? siteSummary(user.id, c.externalId ?? "") : appSummary(user.id, c.externalId ?? ""))),
  );
  const base = `/dashboard/workspaces/${ws.slug}/analytics`;
  const yt = connections.find((c) => c.provider === "youtube");
  const fbConns = connections.filter((c) => c.provider === "facebook");
  const [channel, pages] = await Promise.all([yt ? loadChannel(yt) : null, Promise.all(fbConns.map((c) => loadFacebookPage(c)))]);
  const production = await Promise.all(
    [...(await listTemplatedItems(user.id, ws.id, "auto_reel")), ...(await listTemplatedItems(user.id, ws.id, "youtube_video"))].map(async (item) => ({ item, steps: await listSteps(user.id, item.id) })),
  );
  // After loadChannel, so today's video points are already saved.
  const plan = ws.type === "youtube" || yt ? await loadChannelPlan(user.id, ws, connections) : null;
  const hasLinks = (await listShortLinksBy(user.id, { workspaceId: ws.id, limit: 1 })).length > 0;
  const showLinks = hasLinks || ws.type === "social" || ws.type === "youtube";
  const pinterest = connections.find((c) => c.provider === "pinterest");
  const pinOverview = pinterest ? await loadPinterestOverview(user.id, ws, connections) : null;
  const schedule = ws.type === "youtube" || yt ? await loadVideoSchedule(user.id, ws, { connections }) : null;
  const googleConn = connections.find((c) => c.provider === "google");
  const google = googleConn ? await loadGoogle(googleConn) : null;

  return (
    <PageShell>
      <AutoRefresh on={production.some((r) => r.steps.some((x) => x.startedAt && !x.done && !x.na))} />
      {production.length ? (
        <div className="mb-3">
          <VideosInProduction rows={production} />
        </div>
      ) : null}
      {schedule ? <VideoSchedulePanel s={schedule} calendarHref={`/dashboard/workspaces/${ws.slug}/calendar`} analyticsConnected={!!(yt && analyticsLink(yt))} /> : null}
      {channel?.ok ? (
        <div className="mb-3">
          <ChannelAnalytics live={channel.data} />
        </div>
      ) : channel ? (
        <p className="mb-3 rounded-[var(--crm-r-card)] border border-[#f3d0cc] bg-[#fdecec] px-3.5 py-2.5 text-[0.8125rem] text-[#b42318]">
          YouTube channel: {channel.error} Open the channel button in the header to reconnect it.
        </p>
      ) : ws.type === "youtube" ? (
        <EmptyState
          title="Connect your YouTube channel"
          body="Subscribers, total views and each video's views show up here live, with a growth line that builds up day by day. It needs the channel's @handle and a free YouTube Data API key."
          action={<ConnectDialog workspaceId={ws.id} connections={connections.map(toPublic)} suggest={["youtube"]} label="Connect YouTube" />}
        />
      ) : null}
      {plan ? <ChannelPlanView plan={plan} ytError={ytError} /> : null}
      {pages.map((fb, i) =>
        fb.ok ? (
          <div key={fbConns[i]!.id} className="mb-3">
            <FacebookAnalytics live={fb.data} />
          </div>
        ) : (
          <p key={fbConns[i]!.id} className="mb-3 rounded-[var(--crm-r-card)] border border-[#f3d0cc] bg-[#fdecec] px-3.5 py-2.5 text-[0.8125rem] text-[#b42318]">
            Facebook Page {fbConns[i]!.label}: {fb.error} Open the Facebook button in the header to reconnect it.
          </p>
        ),
      )}
      {ws.type === "social" && !pinterest ? (
        <div className="mb-3">
        <EmptyState
          title="Connect the Pinterest account"
          body="Its pins go out from the CRM, and each pin's link is a tracked short link, so you can see which pins send people to your products."
          action={<ConnectDialog workspaceId={ws.id} connections={connections.map(toPublic)} suggest={["pinterest", "instagram"]} label="Connect Pinterest" />}
        />
        </div>
      ) : null}
      {pinOverview ? <PinterestPanel o={pinOverview} workspaceId={ws.id} hasIcon={!!ws.iconKey} calendarHref={`/dashboard/workspaces/${ws.slug}/calendar`} /> : null}
      {showLinks ? <WorkspaceLinks userId={user.id} workspaceId={ws.id} workspaceName={ws.name} /> : null}
      {google ? (
        <div className="mb-3">
          <GoogleAnalytics live={google} />
        </div>
      ) : null}
      {summaries.filter(Boolean).length === 0 ? channel || pages.length || google || production.length || showLinks || pinOverview || schedule || ws.type === "youtube" ? null : (
        <EmptyState
          title="Nothing connected to measure yet"
          body="Connect a website from the tracker or a Shopify app. Its visitors, installs, MRR and churn then show up here on their own."
          action={<ConnectDialog workspaceId={ws.id} connections={connections.map(toPublic)} suggest={["website", "shopify_app", "google"]} label="Connect a source" />}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {summaries.map((s) =>
            !s ? null : s.kind === "website" ? (
              <SiteCard key={s.projectId} s={s} href={`${base}/site/${s.projectId}`} />
            ) : (
              <AppCard key={s.appGid} s={s} href={`${base}/app/${encodeURIComponent(s.appGid)}`} />
            ),
          )}
        </div>
      )}
    </PageShell>
  );
}

function Delta({ now, prev }: { now: number; prev: number }) {
  if (prev < 3) return null;
  const d = Math.round(((now - prev) / prev) * 100);
  return <span className={cn("num text-[0.75rem] font-semibold", d >= 0 ? "text-[#15803d]" : "text-[#dc3d43]")}>{d >= 0 ? "+" : ""}{d}%</span>;
}

function Kpi({ label, value, extra }: { label: string; value: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <div className="rounded-[var(--crm-r-card)] border border-border bg-gradient-to-b from-white to-[#fdfdfc] px-3.5 py-3 shadow-[var(--crm-shadow)]">
      <div className="text-[0.8125rem] text-muted-foreground">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className="num text-[1.5rem] font-semibold leading-none">{value}</span>
        {extra}
      </div>
    </div>
  );
}

function CardHead({ logo, title, sub, href, warn, extra }: { extra?: React.ReactNode; logo: React.ReactNode; title: string; sub: string; href: string; warn?: string | null }) {
  return (
    <header className="flex items-center justify-between gap-3 px-2.5 pb-2.5 pt-1.5">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {logo}
        <div className="min-w-0">
          <h2 className="truncate text-[0.9375rem] font-semibold">{title}</h2>
          <p className={cn("truncate text-[0.75rem]", warn ? "text-[#b42318]" : "text-muted-foreground")} title={warn ?? undefined}>{sub}</p>
        </div>
      </div>
      {extra}
      <Link href={href} className="crm-btn crm-btn-secondary crm-btn-sm shrink-0">
        Full report <ArrowUpRightIcon />
      </Link>
    </header>
  );
}

function TopList({ title, rows }: { title: string; rows: { key: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className="rounded-[var(--crm-r-card)] border border-border bg-white px-3.5 py-3 shadow-[var(--crm-shadow)]">
      <h3 className="mb-2 text-[0.8125rem] font-semibold text-muted-foreground">{title}</h3>
      {rows.length ? (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li key={r.key} className="relative flex items-center justify-between gap-3 overflow-hidden rounded-[5px] px-2 py-1 text-[0.8125rem]">
              <span aria-hidden className="absolute inset-y-0 left-0 rounded-[5px] bg-[#fff1e9]" style={{ width: `${(r.count / max) * 100}%` }} />
              <span className="relative truncate">{r.key}</span>
              <span className="num relative shrink-0 font-medium">{r.count}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[0.8125rem] text-muted-foreground">No data this week.</p>
      )}
    </div>
  );
}

function SiteCard({ s, href }: { s: SiteSummary; href: string }) {
  return (
    <section className="crm-well p-2">
      <CardHead
        logo={<ProviderLogo provider={PROVIDERS.website} size={28} />}
        title={s.name}
        sub={s.tracking ? `${s.domain ?? "website"} · last 7 days` : "Visitor tracking is off for this site. Turn it on in its Setup."}
        href={href}
      />
      {s.tracking ? (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Kpi label="Visitors" value={s.visitors7} extra={<Delta now={s.visitors7} prev={s.visitorsPrev7} />} />
            <Kpi label="Sessions" value={s.sessions7} />
            <Kpi label="Bounce rate" value={s.bounceRate == null ? "–" : `${s.bounceRate}%`} />
            <Kpi label="Avg. visit" value={s.avgSeconds == null ? "–" : `${Math.floor(s.avgSeconds / 60)}m ${s.avgSeconds % 60}s`} />
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
            <TopList title="Top pages" rows={s.topPages} />
            <TopList title="Where visitors come from" rows={s.topReferrers} />
          </div>
        </>
      ) : null}
    </section>
  );
}

function AppCard({ s, href }: { s: AppSummary; href: string }) {
  const max = Math.max(1, ...s.daily.map((d) => Math.max(d.installs, d.uninstalls)));
  const money = s.currency ? new Intl.NumberFormat("en-US", { style: "currency", currency: s.currency, maximumFractionDigits: 0 }).format(s.mrr) : `$${Math.round(s.mrr)}`;
  return (
    <section className="crm-well p-2">
      <CardHead
        logo={<ProviderLogo provider={PROVIDERS.shopify_app} size={28} />}
        title={s.name}
        sub={s.syncError ? "Partner sync needs attention. Open the full report to fix it." : s.lastSyncedAt ? `Shopify Partner data · synced ${ago(s.lastSyncedAt)}` : "Not synced yet"}
        warn={s.syncError}
        extra={<ShopifyAppActions appGid={s.appGid} name={s.name} />}
        href={href}
      />
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi label="Active stores" value={s.activeShops} />
        <Kpi label="MRR" value={money} extra={<span className="text-[0.75rem] text-muted-foreground">{s.payingStores} paying</span>} />
        <Kpi label="Installs · 30 days" value={s.installs30} />
        <Kpi
          label="Uninstalls · 30 days"
          value={<span className={s.uninstalls30 > s.installs30 ? "text-[#dc3d43]" : undefined}>{s.uninstalls30}</span>}
        />
      </div>
      <div className="mt-2 rounded-[var(--crm-r-card)] border border-border bg-white px-3.5 py-3 shadow-[var(--crm-shadow)]">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-[0.8125rem] font-semibold text-muted-foreground">Installs and uninstalls, last 30 days</h3>
          <span className="flex items-center gap-3 text-[0.75rem] text-muted-foreground">
            <span className="flex items-center gap-1"><span className="crm-hatch size-2.5 rounded-[2px]" />Installs</span>
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-[2px] bg-[#d4d4ce]" />Uninstalls</span>
          </span>
        </div>
        {s.daily.length ? (
          <div className="flex h-28 items-end gap-[3px]">
            {s.daily.map((d) => (
              <div key={d.day} className="flex h-full flex-1 items-end gap-px" title={`${d.day}: +${d.installs} / -${d.uninstalls}`}>
                <div className="crm-hatch w-1/2 rounded-t-[2px]" style={{ height: d.installs ? `${Math.max(4, (d.installs / max) * 100)}%` : "2px" }} />
                <div className="w-1/2 rounded-t-[2px] bg-[#d4d4ce]" style={{ height: d.uninstalls ? `${Math.max(4, (d.uninstalls / max) * 100)}%` : "2px" }} />
              </div>
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-[0.8125rem] text-muted-foreground">
            <PlugIcon className="mr-1 inline size-4" /> No events in the last 30 days.
          </p>
        )}
      </div>
    </section>
  );
}
