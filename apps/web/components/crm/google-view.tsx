import type { Ga4Data, GoogleLive, GscData } from "@/lib/crm/google-data";

import { Growth, short } from "./youtube/channel-view";

function Kpi({ label, value, now, prev, invert }: { label: string; value: string; now?: number; prev?: number; invert?: boolean }) {
  const d = now !== undefined && prev ? Math.round(((now - prev) / prev) * 100) : null;
  const good = d !== null && (invert ? d <= 0 : d >= 0);
  return (
    <div className="rounded-[var(--crm-r-card)] border border-border bg-gradient-to-b from-white to-[#fdfdfc] px-3.5 py-3 shadow-[var(--crm-shadow)]">
      <div className="text-[0.8125rem] text-muted-foreground">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className="num text-[1.5rem] font-semibold leading-none">{value}</span>
        {d !== null && d !== 0 ? <span className={`num text-[0.75rem] font-semibold ${good ? "text-[#15803d]" : "text-[#dc3d43]"}`}>{d > 0 ? "+" : ""}{d}%</span> : null}
      </div>
    </div>
  );
}

function List({ title, rows }: { title: string; rows: { key: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className="rounded-[var(--crm-r-card)] border border-border bg-white px-3.5 py-3 shadow-[var(--crm-shadow)]">
      <h3 className="mb-2 text-[0.8125rem] font-semibold text-muted-foreground">{title}</h3>
      {rows.length ? (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li key={r.key} className="relative flex items-center justify-between gap-3 overflow-hidden rounded-[5px] px-2 py-1 text-[0.8125rem]">
              <span aria-hidden className="absolute inset-y-0 left-0 rounded-[5px] bg-[#fff1e9]" style={{ width: `${(r.count / max) * 100}%` }} />
              <span className="relative truncate">{r.key || "(not set)"}</span>
              <span className="num relative shrink-0 font-medium">{short(r.count)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[0.8125rem] text-muted-foreground">No data in this period.</p>
      )}
    </div>
  );
}

const Err = ({ what, error }: { what: string; error: string }) => (
  <p className="rounded-[var(--crm-r-card)] border border-[#f3d0cc] bg-[#fdecec] px-3.5 py-2.5 text-[0.8125rem] text-[#b42318]">
    {what}: {error} Use the Google button in the header to reconnect it.
  </p>
);

function Ga4({ d }: { d: Ga4Data }) {
  return (
    <section className="crm-well p-2">
      <header className="px-2.5 pb-2.5 pt-1.5">
        <h2 className="text-[0.9375rem] font-semibold">Google Analytics 4</h2>
        <p className="text-[0.75rem] text-muted-foreground">Last 28 days against the 28 before. Property {d.propertyId}.</p>
      </header>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi label="Visitors" value={short(d.totals.users)} now={d.totals.users} prev={d.previous.users} />
        <Kpi label="Sessions" value={short(d.totals.sessions)} now={d.totals.sessions} prev={d.previous.sessions} />
        <Kpi label="Page views" value={short(d.totals.views)} now={d.totals.views} prev={d.previous.views} />
        <Kpi label="Engagement rate" value={`${Math.round(d.totals.engagement * 100)}%`} now={d.totals.engagement} prev={d.previous.engagement} />
      </div>
      <div className="mt-2">
        <Growth title="Page views per day" points={d.daily} field="views" />
      </div>
      <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
        <List title="Top pages" rows={d.topPages} />
        <List title="Where visitors come from" rows={d.sources} />
      </div>
    </section>
  );
}

function Gsc({ d }: { d: GscData }) {
  return (
    <section className="crm-well p-2">
      <header className="px-2.5 pb-2.5 pt-1.5">
        <h2 className="text-[0.9375rem] font-semibold">Search Console</h2>
        <p className="text-[0.75rem] text-muted-foreground">{d.site.replace(/^sc-domain:/, "")}. Last 28 days; Google reports with a two-day delay.</p>
      </header>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi label="Clicks" value={short(d.totals.clicks)} now={d.totals.clicks} prev={d.previous.clicks} />
        <Kpi label="Impressions" value={short(d.totals.impressions)} now={d.totals.impressions} prev={d.previous.impressions} />
        <Kpi label="Click rate" value={`${(d.totals.ctr * 100).toFixed(1)}%`} now={d.totals.ctr} prev={d.previous.ctr} />
        <Kpi label="Average position" value={d.totals.position ? d.totals.position.toFixed(1) : "-"} now={d.totals.position} prev={d.previous.position} invert />
      </div>
      <div className="mt-2">
        <Growth title="Clicks per day" points={d.daily} field="clicks" />
      </div>
      <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
        <List title="Top searches (impressions)" rows={d.queries} />
        <List title="Top pages from search" rows={d.pages} />
      </div>
    </section>
  );
}

export function GoogleAnalytics({ live }: { live: GoogleLive }) {
  return (
    <div className="grid grid-cols-1 gap-3">
      {live.ga4 ? "error" in live.ga4 ? <Err what="Google Analytics" error={live.ga4.error} /> : <Ga4 d={live.ga4} /> : null}
      {live.gsc ? "error" in live.gsc ? <Err what="Search Console" error={live.gsc.error} /> : <Gsc d={live.gsc} /> : null}
    </div>
  );
}
