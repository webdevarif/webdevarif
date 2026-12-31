import { cn } from "@kit/ui/lib/utils";

import { VERDICT_LABEL, type NicheRow, type Verdict } from "@/lib/crm/channel-growth";
import { ROLE_LABEL, type ChannelPlan, type Role } from "@/lib/crm/channel-plan";
import { cadenceOf, cadenceText } from "@/lib/crm/cadence";
import { TRAFFIC_LABEL } from "@/lib/crm/youtube-analytics";
import { fmtDay } from "@/lib/crm/dates";
import { fmtNum } from "@/lib/crm/format";

import { DisconnectButton, IdeaButtons, PlanDialog, ScanButton, SyncButton } from "./channel-plan-client";

/**
 * The channel plan on a YouTube workspace's Analytics tab: role, promise,
 * micro-niches, paired Pages, the phone ledger, the micro-niche verdict
 * and each video's 48-hour / 7-day views with its micro-niche select.
 */

const VERDICT_TONE: Record<Verdict, string> = {
  grow: "bg-[#e6f6ec] text-[#15803d]",
  keep: "bg-[#eef4fb] text-[#1d5fa8]",
  test_more: "bg-[#f1f1ee] text-[var(--crm-ink-2)]",
  drop: "bg-[#fdecec] text-[#b42318]",
};

const n = (v: number | null) => (v == null ? "–" : fmtNum(Math.round(v)));

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 py-1.5 text-[0.8125rem]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

export function ChannelPlanView({ plan, ytError }: { plan: ChannelPlan; ytError?: string | null }) {
  const p = plan.profile;
  const niches = p?.microNiches ?? [];
  const label = (k: string | null) => (k ? (niches.find((x) => x.key === k)?.label ?? k) : "Untagged");
  const values = {
    workspaceId: plan.workspace.id,
    role: p?.role ?? "core",
    audience: p?.audience ?? "",
    language: p?.language ?? "",
    promise: p?.promise ?? "",
    microNiches: niches.map((x) => x.label).join("\n"),
    competitors: (p?.competitors ?? []).map((c) => `https://www.youtube.com/channel/${c.id}`).join("\n"),
    phoneLabel: p?.phoneLabel ?? "",
    phoneVerifiedOn: p?.phoneVerifiedOn ?? "",
    notes: p?.notes ?? "",
    ...cadenceOf(p?.cadence),
  };
  const rough = plan.report.rows.some((r) => !r.measured);
  const a = plan.analytics;
  const hasRetention = plan.report.rows.some((r) => r.retention != null);
  const traffic = a.summary?.traffic ?? [];
  const trafficTotal = traffic.reduce((x, t) => x + t.views, 0);
  return (
    <section className="crm-card mb-3 p-0" aria-label="Channel plan">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--crm-line)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[0.9375rem] font-semibold">Channel plan</h2>
          <p className="text-[0.75rem] text-muted-foreground">One format, rotating micro-niches. The verdict compares each micro-niche with this channel&apos;s own median.</p>
        </div>
        <PlanDialog v={values} label={p ? "Edit plan" : "Set up the plan"} />
      </header>

      <div className="grid gap-x-6 px-4 py-2 lg:grid-cols-2">
        <dl>
          <Row label="Role">{p ? ROLE_LABEL[p.role as Role] ?? p.role : <span className="text-muted-foreground">Not set</span>}</Row>
          <Row label="Posting plan">{cadenceText(cadenceOf(p?.cadence))}</Row>
          <Row label="Promise">{p?.promise ?? <span className="text-muted-foreground">Not set</span>}</Row>
          <Row label="Audience">
            {p?.audience ?? <span className="text-muted-foreground">Not set</span>}
            {p?.language ? <span className="text-muted-foreground"> · {p.language}</span> : null}
          </Row>
        </dl>
        <dl>
          <Row label="Micro-niches">
            {niches.length ? (
              <span className="flex flex-wrap gap-1.5">
                {niches.map((x) => (
                  <span key={x.key} className="rounded-[5px] bg-[#f1f1ee] px-2 py-0.5 text-[0.75rem]">
                    {x.label}
                  </span>
                ))}
              </span>
            ) : (
              <span className="text-muted-foreground">None yet</span>
            )}
          </Row>
          <Row label="Facebook Page">{plan.facebookPages.length ? plan.facebookPages.join(", ") : <span className="text-muted-foreground">None connected</span>}</Row>
          <Row label="Phone">
            {p?.phoneLabel ? (
              <>
                {p.phoneLabel}
                {p.phoneVerifiedOn ? ` · verified ${fmtDay(p.phoneVerifiedOn)}` : ""}
                {plan.phone ? (
                  <span className={cn("ml-1.5 rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-medium", plan.phone.full ? "bg-[#fdecec] text-[#b42318]" : "bg-[#e6f6ec] text-[#15803d]")}>
                    {plan.phone.inLastYear}/2 this year{plan.phone.full && plan.phone.nextFreeOn ? `, free again ${fmtDay(plan.phone.nextFreeOn)}` : ""}
                  </span>
                ) : null}
              </>
            ) : (
              <span className="text-muted-foreground">Not recorded</span>
            )}
          </Row>
        </dl>
      </div>

      {p?.notes ? (
        <div className="border-t border-[var(--crm-line)] px-4 py-3">
          <h3 className="text-[0.8125rem] font-semibold">Rules</h3>
          <p className="mt-1 max-w-[75ch] whitespace-pre-line break-words text-[0.8125rem] leading-relaxed">{p.notes}</p>
        </div>
      ) : null}

      {plan.youtube ? (
        <div className="border-t border-[var(--crm-line)] px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[0.8125rem] font-semibold">YouTube Analytics</h3>
              <p className="text-[0.75rem] text-muted-foreground">
                {a.connected
                  ? `Connected${a.email ? ` as ${a.email}` : ""}${a.syncedAt ? ` · updated ${fmtDay(a.syncedAt.slice(0, 10))}` : ""}. How much of each video people watch, and where viewers come from.`
                  : "Connect to see how much of each video people watch and where viewers come from. Read-only, except title translations you write yourself."}
              </p>
            </div>
            {a.connected ? (
              <div className="flex gap-1.5">
                <SyncButton workspaceId={plan.workspace.id} />
                <DisconnectButton workspaceId={plan.workspace.id} />
              </div>
            ) : (
              <a href={`/api/connect/google/start?workspace=${encodeURIComponent(plan.workspace.slug)}&flow=yt`} className="crm-btn crm-btn-primary crm-btn-sm">
                Connect YouTube Analytics
              </a>
            )}
          </div>
          {ytError || a.lastError ? (
            <p role="alert" className="mt-2 text-[0.75rem] text-[#b42318]">
              {ytError ?? a.lastError}
            </p>
          ) : null}
          {a.summary ? (
            <div className="mt-3 grid gap-4 lg:grid-cols-[auto_minmax(0,1fr)]">
              <dl className="num flex gap-5 text-[0.8125rem]">
                <div>
                  <dt className="text-[0.6875rem] text-muted-foreground">Views, 28 days</dt>
                  <dd className="font-semibold">{fmtNum(a.summary.views)}</dd>
                </div>
                <div>
                  <dt className="text-[0.6875rem] text-muted-foreground">Minutes watched</dt>
                  <dd className="font-semibold">{fmtNum(a.summary.minutes)}</dd>
                </div>
                <div>
                  <dt className="text-[0.6875rem] text-muted-foreground">Subscribers</dt>
                  <dd className="font-semibold">
                    +{fmtNum(a.summary.subsGained)} / −{fmtNum(a.summary.subsLost)}
                  </dd>
                </div>
              </dl>
              {traffic.length ? (
                <ul className="min-w-0 space-y-1" aria-label="Where viewers came from">
                  {traffic.slice(0, 6).map((t) => {
                    const pct = trafficTotal ? Math.round((t.views / trafficTotal) * 100) : 0;
                    return (
                      <li key={t.source} className="grid grid-cols-[9.5rem_minmax(0,1fr)_3rem] items-center gap-2 text-[0.75rem]">
                        <span className="truncate">{TRAFFIC_LABEL[t.source] ?? t.source}</span>
                        <span className="h-1.5 rounded-full bg-[#f1f1ee]">
                          <span className="block h-1.5 rounded-full bg-[var(--crm-ink-2)]" style={{ width: `${Math.max(2, pct)}%` }} />
                        </span>
                        <span className="num text-right text-muted-foreground">{pct}%</span>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="border-t border-[var(--crm-line)] px-4 py-3">
        <h3 className="mb-2 text-[0.8125rem] font-semibold">Micro-niche verdict</h3>
        {plan.report.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-[0.8125rem]">
              <thead>
                <tr className="text-left text-[0.6875rem] text-muted-foreground">
                  <th className="pb-1.5 font-medium">Micro-niche</th>
                  <th className="pb-1.5 font-medium">Format</th>
                  <th className="pb-1.5 text-right font-medium">Videos</th>
                  <th className="pb-1.5 text-right font-medium">Median views</th>
                  <th className="pb-1.5 text-right font-medium">vs channel</th>
                  {hasRetention ? <th className="pb-1.5 text-right font-medium">Watched</th> : null}
                  <th className="pb-1.5 pl-3 font-medium">Verdict</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--crm-line)]">
                {plan.report.rows.map((r: NicheRow) => (
                  <tr key={`${r.microNiche}|${r.format}`}>
                    <td className="py-1.5">{label(r.microNiche)}</td>
                    <td className="py-1.5 text-muted-foreground">{r.format === "short" ? "Shorts" : "Long"}</td>
                    <td className="num py-1.5 text-right">{r.videos}</td>
                    <td className="num py-1.5 text-right">
                      {n(r.median)}
                      {r.measured ? "" : "*"}
                    </td>
                    <td className="num py-1.5 text-right">{r.ratio == null ? "–" : `${r.ratio.toFixed(1)}×`}</td>
                    {hasRetention ? <td className="num py-1.5 text-right">{r.retention == null ? "–" : `${Math.round(r.retention)}%`}</td> : null}
                    <td className="py-1.5 pl-3">
                      <span className={cn("rounded-[5px] px-2 py-0.5 text-[0.75rem] font-semibold", VERDICT_TONE[r.verdict])}>{VERDICT_LABEL[r.verdict]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[0.8125rem] text-muted-foreground">No video is old enough to judge yet (7 days).</p>
        )}
        <p className="mt-2 text-[0.75rem] text-muted-foreground">
          Judged on views 7 days after upload, Shorts and long videos apart. A micro-niche needs 3 videos for a verdict and 5 to be dropped.
          {rough ? " * Videos from before tracking started use lifetime views, so those numbers are rough." : ""}
          {plan.trackedSince ? ` Tracking since ${fmtDay(plan.trackedSince)}.` : ""}
        </p>
      </div>

      <div className="border-t border-[var(--crm-line)] px-4 py-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[0.8125rem] font-semibold">Ideas from competitors</h3>
            <p className="text-[0.75rem] text-muted-foreground">
              {p?.competitors.length
                ? `Videos that got at least 3× their channel's usual views, from ${p.competitors.length} channel${p.competitors.length === 1 ? "" : "s"} you watch. Checked daily.`
                : "Add competitor channels in Edit plan; their breakout videos show up here."}
            </p>
          </div>
          {p?.competitors.length ? <ScanButton workspaceId={plan.workspace.id} /> : null}
        </div>
        {plan.ideas.length ? (
          <ul className="divide-y divide-[var(--crm-line)]">
            {plan.ideas.map((i) => (
              <li key={i.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <a href={`https://www.youtube.com/watch?v=${i.videoId}`} target="_blank" rel="noreferrer" className="block truncate text-[0.8125rem] font-medium hover:underline">
                    {i.title}
                  </a>
                  <span className="text-[0.75rem] text-muted-foreground">
                    {i.channelTitle} · {i.format === "short" ? "Short" : "Long"} · {fmtNum(i.views)} views
                    {i.ratio != null ? ` · ${i.ratio.toFixed(1)}× usual` : ""}
                    {i.status === "saved" ? " · saved" : ""}
                  </span>
                </div>
                <IdeaButtons workspaceId={plan.workspace.id} id={i.id} status={i.status} />
              </li>
            ))}
          </ul>
        ) : p?.competitors.length ? (
          <p className="text-[0.8125rem] text-muted-foreground">No breakout videos found yet.</p>
        ) : null}
      </div>

      {plan.youtube && plan.videos.length ? (
        <div className="border-t border-[var(--crm-line)]">
          <h3 className="px-4 pb-1 pt-3 text-[0.8125rem] font-semibold">Early views by video</h3>
          <ul className="divide-y divide-[var(--crm-line)]">
            {plan.videos.slice(0, 50).map((v) => (
              <li key={v.videoId} className="grid grid-cols-1 items-center gap-2 px-4 py-2 sm:grid-cols-[minmax(0,1fr)_auto_11rem]">
                <div className="min-w-0">
                  <a href={`https://www.youtube.com/watch?v=${v.videoId}`} target="_blank" rel="noreferrer" className="block truncate text-[0.8125rem] font-medium hover:underline">
                    {v.title}
                  </a>
                  <span className="text-[0.75rem] text-muted-foreground">
                    {v.format === "short" ? "Short" : "Long"} · {fmtDay(v.publishedDay)}
                  </span>
                </div>
                <dl className="num flex gap-4 text-right text-[0.8125rem]">
                  <div>
                    <dt className="text-[0.6875rem] text-muted-foreground">48 h</dt>
                    <dd>{n(v.views48h)}</dd>
                  </div>
                  <div>
                    <dt className="text-[0.6875rem] text-muted-foreground">7 days</dt>
                    <dd>{n(v.views7d)}</dd>
                  </div>
                  <div>
                    <dt className="text-[0.6875rem] text-muted-foreground">Now</dt>
                    <dd className="font-semibold">{n(v.views)}</dd>
                  </div>
                  {a.connected ? (
                    <div>
                      <dt className="text-[0.6875rem] text-muted-foreground">Watched</dt>
                      <dd>{v.avgViewPct == null ? "–" : `${Math.round(v.avgViewPct)}%`}</dd>
                    </div>
                  ) : null}
                </dl>
                {v.microNiche ? (
                  <span className="truncate text-[0.75rem] text-muted-foreground" title="Tagged by the AI">
                    {niches.find((x) => x.key === v.microNiche)?.label ?? v.microNiche}
                  </span>
                ) : (
                  <span className="text-[0.75rem] text-muted-foreground">Not tagged yet</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
