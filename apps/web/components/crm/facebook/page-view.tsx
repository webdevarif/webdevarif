import Link from "next/link";

import { ArrowUpRightIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { Growth, short } from "@/components/crm/youtube/channel-view";
import { fmtDay } from "@/lib/crm/dates";
import { fmtNum } from "@/lib/crm/format";
import type { Delta, PageLive, PostKind, PostStat } from "@/lib/crm/facebook";

/**
 * Server-rendered Facebook Page numbers, built like the YouTube channel view:
 * a strip for the workspace Overview and the full report for Analytics.
 */

function Gain({ d, label }: { d: Delta; label: string }) {
  if (!d) return <span className="text-[0.75rem] text-muted-foreground">history starts today</span>;
  return (
    <span className={cn("num text-[0.75rem] font-semibold", d.value === 0 ? "text-muted-foreground" : d.value > 0 ? "text-[#15803d]" : "text-[#dc3d43]")} title={`since ${fmtDay(d.sinceDay)}`}>
      {d.value > 0 ? "+" : ""}
      {fmtNum(d.value)} <span className="font-normal text-muted-foreground">{label}</span>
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

const engagement = (p: PostStat) => p.reactions + p.comments + (p.shares ?? 0);

function avg(posts: PostStat[], f: (p: PostStat) => number | null, n = 10): number | null {
  const v = posts.slice(0, n).map(f).filter((x): x is number => x != null);
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
}

/** Page head + four numbers. Used on the Overview and at the top of Analytics. */
export function FacebookStrip({ live, href }: { live: PageLive; href?: string }) {
  const { info, posts } = live;
  const plays = avg(posts.filter((p) => p.kind === "reel" || p.kind === "video"), (p) => p.views);
  return (
    <section className="crm-well mb-3 p-2" aria-label="Facebook Page">
      <header className="flex items-center justify-between gap-3 px-2.5 pb-2.5 pt-1.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {info.picture ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={info.picture} alt="" className="size-8 rounded-full border border-border object-cover" />
          ) : null}
          <div className="min-w-0">
            <h2 className="truncate text-[0.9375rem] font-semibold">{info.name}</h2>
            <p className="truncate text-[0.75rem] text-muted-foreground">Facebook Page · live from Facebook</p>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <a href={info.link} target="_blank" rel="noreferrer" className="crm-btn crm-btn-secondary crm-btn-sm">
            Open Page <ArrowUpRightIcon />
          </a>
          {href ? (
            <Link href={href} className="crm-btn crm-btn-secondary crm-btn-sm">
              Full analytics <ArrowUpRightIcon />
            </Link>
          ) : null}
        </div>
      </header>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi label="Followers" value={short(info.followers)} sub={<Gain d={live.followersGain7} label="this week" />} />
        <Kpi label="Page likes" value={short(info.likes)} sub={<span className="text-[0.75rem] text-muted-foreground">people who liked the Page</span>} />
        <Kpi
          label="Posts"
          value={fmtNum(info.posts ?? posts.length)}
          sub={<span className="text-[0.75rem] text-muted-foreground">{info.posts == null ? `latest ${posts.length} listed` : "published"}</span>}
        />
        <Kpi
          label="Avg. plays per video"
          value={plays == null ? "–" : short(plays)}
          sub={<span className="text-[0.75rem] text-muted-foreground">{plays == null ? "no videos yet" : "latest videos and Reels"}</span>}
        />
      </div>
    </section>
  );
}

const KIND: Record<PostKind, { label: string; cls: string }> = {
  reel: { label: "Reel", cls: "bg-[#fff1e9] text-[#c2410c]" },
  video: { label: "Video", cls: "bg-[#fff1e9] text-[#c2410c]" },
  photo: { label: "Photo", cls: "bg-[#eef4ff] text-[#1d4ed8]" },
  link: { label: "Link", cls: "bg-[#f1f1ee] text-[var(--crm-ink-2)]" },
  post: { label: "Post", cls: "bg-[#f1f1ee] text-[var(--crm-ink-2)]" },
};

const plus = (d: Delta) => (d ? `${d.value > 0 ? "+" : ""}${fmtNum(d.value)}` : "–");

/** Everything the Page token gives: totals, growth, and each recent post with views, reactions, comments and shares. */
export function FacebookAnalytics({ live }: { live: PageLive }) {
  const { posts, history } = live;
  const score = (p: PostStat) => p.views ?? engagement(p);
  const maxScore = Math.max(1, ...posts.map(score));
  const top = [...posts].sort((a, b) => score(b) - score(a))[0];
  return (
    <div className="space-y-3">
      <FacebookStrip live={live} />

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi label="Followers · 7 days" value={plus(live.followersGain7)} sub={<span className="text-[0.75rem] text-muted-foreground">{live.followersGain7 ? `since ${fmtDay(live.followersGain7.sinceDay)}` : "needs a week of history"}</span>} />
        <Kpi label="Followers · 28 days" value={plus(live.followersGain28)} sub={<span className="text-[0.75rem] text-muted-foreground">{live.followersGain28 ? `since ${fmtDay(live.followersGain28.sinceDay)}` : "needs 4 weeks of history"}</span>} />
        <Kpi label="Video plays · 7 days" value={plus(live.viewsGain7)} sub={<span className="text-[0.75rem] text-muted-foreground">{live.viewsGain7 ? `since ${fmtDay(live.viewsGain7.sinceDay)}` : "needs a week of history"}</span>} />
        <Kpi label="Video plays · 28 days" value={plus(live.viewsGain28)} sub={<span className="text-[0.75rem] text-muted-foreground">{live.viewsGain28 ? `since ${fmtDay(live.viewsGain28.sinceDay)}` : "needs 4 weeks of history"}</span>} />
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Growth title="Followers" field="followers" points={history.map((h) => ({ day: h.day, v: h.followers }))} />
        <Growth title="Video plays" field="plays" points={history.map((h) => ({ day: h.day, v: h.views }))} />
      </div>

      <section className="crm-card p-0">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--crm-line)] px-4 py-3">
          <h2 className="text-[0.9375rem] font-semibold">Posts</h2>
          <p className="text-[0.75rem] text-muted-foreground">
            Latest {posts.length} published
            {live.scheduled ? ` · ${live.scheduled} more scheduled, not public yet` : ""}
            {top ? (
              <>
                {" "}· best:{" "}
                <a className="font-medium text-[var(--crm-accent-ink)] hover:underline" href={top.url} target="_blank" rel="noreferrer">
                  {(top.text || KIND[top.kind].label).slice(0, 40)}
                  {top.text.length > 40 ? "…" : ""}
                </a>{" "}
                ({top.views != null ? `${short(top.views)} plays` : `${fmtNum(engagement(top))} reactions, comments and shares`})
              </>
            ) : null}
          </p>
        </header>
        {posts.length ? (
          <ul className="divide-y divide-[var(--crm-line)]">
            {posts.map((p) => (
              <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-4 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                {p.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.thumb} alt="" className="h-10 w-[4.5rem] rounded-[5px] border border-border object-cover" />
                ) : (
                  <div className="h-10 w-[4.5rem] rounded-[5px] bg-[#f1f1ee]" />
                )}
                <div className="min-w-0">
                  <a href={p.url} target="_blank" rel="noreferrer" className="block truncate text-[0.875rem] font-medium hover:underline">
                    {p.text || `${KIND[p.kind].label} without text`}
                  </a>
                  <div className="mt-1 flex items-center gap-2 text-[0.75rem] text-muted-foreground">
                    <span className={cn("rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-medium", KIND[p.kind].cls)}>{KIND[p.kind].label}</span>
                    <span>{fmtDay(p.createdAt.slice(0, 10))}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-[#f1f1ee]">
                    <div className="h-full rounded-full bg-[#f25812]" style={{ width: `${Math.max(2, (score(p) / maxScore) * 100)}%` }} />
                  </div>
                </div>
                <dl className="num col-span-2 flex gap-5 text-right text-[0.8125rem] sm:col-span-1">
                  <div title={p.views == null ? "Meta gives views for videos and Reels; other posts get views from Page Insights once the Page has 100 likes." : undefined}>
                    <dt className="text-[0.6875rem] text-muted-foreground">Views</dt>
                    <dd className="font-semibold">{p.views == null ? "–" : fmtNum(p.views)}</dd>
                  </div>
                  <div><dt className="text-[0.6875rem] text-muted-foreground">Reactions</dt><dd>{fmtNum(p.reactions)}</dd></div>
                  <div><dt className="text-[0.6875rem] text-muted-foreground">Comments</dt><dd>{fmtNum(p.comments)}</dd></div>
                  <div><dt className="text-[0.6875rem] text-muted-foreground">Shares</dt><dd>{p.shares == null ? "–" : fmtNum(p.shares)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-8 text-center text-[0.8125rem] text-muted-foreground">No posts on this Page yet.</p>
        )}
      </section>

      <p className="px-1 text-[0.75rem] text-muted-foreground">
        Live from the Facebook Page. Only published posts are listed; Reels scheduled in Meta Business Suite show up here once they go public. Video and Reel views are play counts. Views of photo and text posts come from Page Insights, which Meta
        fills only for Pages with 100 or more likes, about once a day.
        {!live.allPosts ? " This Page was connected before full post reading was added: reconnect it from the header to list every post with shares." : ""}
      </p>
    </div>
  );
}
