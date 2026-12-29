import { cn } from "@kit/ui/lib/utils";

import { VERDICT_LABEL, type NicheRow, type Verdict } from "@/lib/crm/channel-growth";
import { ROLE_LABEL, type ChannelPlan, type Role } from "@/lib/crm/channel-plan";
import { fmtDay } from "@/lib/crm/dates";
import { fmtNum } from "@/lib/crm/format";

import { NicheSelect, PlanDialog } from "./channel-plan-client";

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

export function ChannelPlanView({ plan }: { plan: ChannelPlan }) {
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
    phoneLabel: p?.phoneLabel ?? "",
    phoneVerifiedOn: p?.phoneVerifiedOn ?? "",
    notes: p?.notes ?? "",
  };
  const rough = plan.report.rows.some((r) => !r.measured);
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
                </dl>
                {niches.length ? (
                  <NicheSelect workspaceId={plan.workspace.id} videoId={v.videoId} value={v.microNiche} niches={niches} source={plan.nicheSource[v.videoId] ?? null} />
                ) : (
                  <span className="text-[0.75rem] text-muted-foreground">Add micro-niches to tag</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
