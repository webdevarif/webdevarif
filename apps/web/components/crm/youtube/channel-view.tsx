import Link from "next/link";

import { ArrowUpRightIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { fmtDay } from "@/lib/crm/dates";
import { fmtNum } from "@/lib/crm/format";
import type { ChannelLive, Delta, VideoStat } from "@/lib/crm/youtube";

/**
 * Server-rendered YouTube channel numbers: a compact strip for the top of
 * the workspace Overview, and the full analytics for its Analytics tab.
 * Plain HTML/SVG, no chart library.
 */

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
export const short = (n: number) => (n >= 10_000 ? compact.format(n) : fmtNum(n));

function Gain({ d, unit, label }: { d: Delta; unit?: string; label: string }) {
  if (!d) return <span className="text-[0.75rem] text-muted-foreground">history starts today</span>;
  const up = d.value >= 0;
  return (
    <span className={cn("num text-[0.75rem] font-semibold", d.value === 0 ? "text-muted-foreground" : up ? "text-[#15803d]" : "text-[#dc3d43]")} title={`since ${fmtDay(d.sinceDay)}`}>
      {up ? "+" : ""}
      {fmtNum(d.value)}
      {unit ? ` ${unit}` : ""} <span className="font-normal text-muted-foreground">{label}</span>
    </span>
  );
}

function Kpi({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-[var(--crm-r-card)] border border-border bg-gradient-to-b from-white to-[#fdfdfc] px-3.5 py-3 shadow-[var(--crm-shadow)]">
      <div className="text-[0.8125rem] text-muted-foreground">{label}</div>
      <div className="num mt-1.5 text-[1.5rem] font-semibold leading-none">{value}</div>
      <div className="mt-1.5 min-h-[1.1rem]">{sub}</div>
    </div>
  );
}

function avgViews(videos: VideoStat[], n = 10) {
  const v = videos.slice(0, n);
  return v.length ? Math.round(v.reduce((a, b) => a + b.views, 0) / v.length) : 0;
}

/** Channel head + four numbers. Used on the Overview and at the top of Analytics. */
export function ChannelStrip({ live, href }: { live: ChannelLive; href?: string }) {
  const { info, videos } = live;
  return (
    <section className="crm-well mb-3 p-2" aria-label="YouTube channel">
      <header className="flex items-center justify-between gap-3 px-2.5 pb-2.5 pt-1.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {info.thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={info.thumb} alt="" className="size-8 rounded-full border border-border object-cover" />
          ) : null}
          <div className="min-w-0">
            <h2 className="truncate text-[0.9375rem] font-semibold">{info.title}</h2>
            <p className="truncate text-[0.75rem] text-muted-foreground">
              {info.handle ? `${info.handle} · ` : ""}live from YouTube
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <a
            href={`https://www.youtube.com/channel/${info.channelId}`}
            target="_blank"
            rel="noreferrer"
            className="crm-btn crm-btn-secondary crm-btn-sm"
          >
            Open channel <ArrowUpRightIcon />
          </a>
          {href ? (
            <Link href={href} className="crm-btn crm-btn-secondary crm-btn-sm">
              Full analytics <ArrowUpRightIcon />
            </Link>
          ) : null}
        </div>
      </header>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi
          label="Subscribers"
          value={info.hiddenSubs ? "Hidden" : short(info.subscribers)}
          sub={<Gain d={live.subsGain7} label="this week" />}
        />
        <Kpi label="Total views" value={short(info.views)} sub={<Gain d={live.viewsGain7} label="this week" />} />
        <Kpi label="Videos" value={fmtNum(info.videos)} sub={<span className="text-[0.75rem] text-muted-foreground">public uploads</span>} />
        <Kpi
          label="Avg. views per video"
          value={short(avgViews(videos))}
          sub={<span className="text-[0.75rem] text-muted-foreground">latest {Math.min(10, videos.length)} videos</span>}
        />
      </div>
    </section>
  );
}

// ─── Growth chart ─────────────────────────────────────────────────────

export function Growth({ title, points, field }: { title: string; points: { day: string; v: number }[]; field: string }) {
  const W = 1000;
  const H = 150;
  const pad = { l: 8, r: 8, t: 12, b: 8 };
  const enough = points.length >= 2;
  const vs = points.map((p) => p.v);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const span = Math.max(1, hi - lo);
  const x = (i: number) => pad.l + (i / Math.max(1, points.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - ((v - lo) / span) * (H - pad.t - pad.b);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const area = enough ? `${line} L${x(points.length - 1).toFixed(1)},${H - pad.b} L${x(0).toFixed(1)},${H - pad.b} Z` : "";
  const first = points[0];
  const last = points[points.length - 1];
  return (
    <div className="rounded-[var(--crm-r-card)] border border-border bg-white px-3.5 py-3 shadow-[var(--crm-shadow)]">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-[0.8125rem] font-semibold text-muted-foreground">{title}</h3>
        {last ? <span className="num text-[0.8125rem] font-semibold">{short(last.v)}</span> : null}
      </div>
      {enough ? (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} className="h-36 w-full" role="img" aria-label={`${title} over time`}>
            <path d={area} fill="#fff1e9" />
            <path d={line} fill="none" stroke="#f25812" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {points.length <= 40 ? points.map((p, i) => <circle key={p.day} cx={x(i)} cy={y(p.v)} r="2.5" fill="#f25812"><title>{`${fmtDay(p.day)}: ${fmtNum(p.v)} ${field}`}</title></circle>) : null}
          </svg>
          <div className="mt-1 flex justify-between text-[0.6875rem] text-[var(--crm-faint)]">
            <span>{fmtDay(first!.day)}</span>
            <span>{fmtDay(last!.day)}</span>
          </div>
        </>
      ) : (
        <p className="py-8 text-center text-[0.8125rem] text-muted-foreground">
          The line fills in from today: one snapshot is kept each day, so growth shows from tomorrow.
        </p>
      )}
    </div>
  );
}

function Duration({ sec }: { sec: number }) {
  const short = sec > 0 && sec <= 60;
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, "0");
  return <span className={cn("rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-medium", short ? "bg-[#fff1e9] text-[#c2410c]" : "bg-[#f1f1ee] text-[var(--crm-ink-2)]")}>{short ? "Short" : `${m}:${s}`}</span>;
}

/** Everything the channel API gives for free: totals, growth, and every recent video. */
export function ChannelAnalytics({ live }: { live: ChannelLive }) {
  const { videos, history, info } = live;
  const maxViews = Math.max(1, ...videos.map((v) => v.views));
  const top = [...videos].sort((a, b) => b.views - a.views)[0];
  return (
    <div className="space-y-3">
      <ChannelStrip live={live} />

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi label="Subscribers · 7 days" value={live.subsGain7 ? `${live.subsGain7.value >= 0 ? "+" : ""}${fmtNum(live.subsGain7.value)}` : "–"} sub={<span className="text-[0.75rem] text-muted-foreground">{live.subsGain7 ? `since ${fmtDay(live.subsGain7.sinceDay)}` : "needs a week of history"}</span>} />
        <Kpi label="Subscribers · 28 days" value={live.subsGain28 ? `${live.subsGain28.value >= 0 ? "+" : ""}${fmtNum(live.subsGain28.value)}` : "–"} sub={<span className="text-[0.75rem] text-muted-foreground">{live.subsGain28 ? `since ${fmtDay(live.subsGain28.sinceDay)}` : "needs 4 weeks of history"}</span>} />
        <Kpi label="Views · 7 days" value={live.viewsGain7 ? `${live.viewsGain7.value >= 0 ? "+" : ""}${fmtNum(live.viewsGain7.value)}` : "–"} sub={<span className="text-[0.75rem] text-muted-foreground">{live.viewsGain7 ? `since ${fmtDay(live.viewsGain7.sinceDay)}` : "needs a week of history"}</span>} />
        <Kpi label="Views · 28 days" value={live.viewsGain28 ? `${live.viewsGain28.value >= 0 ? "+" : ""}${fmtNum(live.viewsGain28.value)}` : "–"} sub={<span className="text-[0.75rem] text-muted-foreground">{live.viewsGain28 ? `since ${fmtDay(live.viewsGain28.sinceDay)}` : "needs 4 weeks of history"}</span>} />
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Growth title="Subscribers" field="subscribers" points={history.map((h) => ({ day: h.day, v: h.subscribers }))} />
        <Growth title="Total views" field="views" points={history.map((h) => ({ day: h.day, v: h.views }))} />
      </div>

      <section className="crm-card p-0">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--crm-line)] px-4 py-3">
          <h2 className="text-[0.9375rem] font-semibold">Videos</h2>
          <p className="text-[0.75rem] text-muted-foreground">
            Latest {videos.length} of {fmtNum(info.videos)}
            {top ? <> · best: <a className="font-medium text-[var(--crm-accent-ink)] hover:underline" href={`https://www.youtube.com/watch?v=${top.id}`} target="_blank" rel="noreferrer">{top.title.slice(0, 40)}{top.title.length > 40 ? "…" : ""}</a> ({short(top.views)})</> : null}
          </p>
        </header>
        {videos.length ? (
          <ul className="divide-y divide-[var(--crm-line)]">
            {videos.map((v) => (
              <li key={v.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-4 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                {v.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={v.thumb} alt="" className="h-10 w-[4.5rem] rounded-[5px] border border-border object-cover" />
                ) : <div className="h-10 w-[4.5rem] rounded-[5px] bg-[#f1f1ee]" />}
                <div className="min-w-0">
                  <a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" className="block truncate text-[0.875rem] font-medium hover:underline">
                    {v.title}
                  </a>
                  <div className="mt-1 flex items-center gap-2 text-[0.75rem] text-muted-foreground">
                    <Duration sec={v.durationSec} />
                    <span>{fmtDay(v.publishedAt.slice(0, 10))}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-[#f1f1ee]">
                    <div className="h-full rounded-full bg-[#f25812]" style={{ width: `${Math.max(2, (v.views / maxViews) * 100)}%` }} />
                  </div>
                </div>
                <dl className="num col-span-2 flex gap-5 text-right text-[0.8125rem] sm:col-span-1">
                  <div><dt className="text-[0.6875rem] text-muted-foreground">Views</dt><dd className="font-semibold">{fmtNum(v.views)}</dd></div>
                  <div><dt className="text-[0.6875rem] text-muted-foreground">Likes</dt><dd>{fmtNum(v.likes)}</dd></div>
                  <div><dt className="text-[0.6875rem] text-muted-foreground">Comments</dt><dd>{fmtNum(v.comments)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-8 text-center text-[0.8125rem] text-muted-foreground">No public videos yet. Private and unlisted videos are not visible to the API.</p>
        )}
      </section>

      <p className="px-1 text-[0.75rem] text-muted-foreground">
        Free public numbers from the YouTube Data API. Subscriber counts are rounded by YouTube once a channel passes 1,000.
        Watch time, how much of each video people watch and traffic sources come from YouTube Analytics: connect it in the Channel plan section. Impressions and click-through rate are only in YouTube Studio.
      </p>
    </div>
  );
}
