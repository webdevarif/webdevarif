import { Chip } from "@/components/crm/ui";
import { ProviderLogo } from "@/components/crm/channels";
import { ApproveControls } from "@/components/crm/youtube/approve-controls";
import { Film, Pipeline, mediaOf } from "@/components/crm/youtube/videos-in-production";
import { PROVIDERS } from "@/lib/crm/channels";
import { cadenceText, type Goal } from "@/lib/crm/cadence";
import { phaseChips, shortTitle, STAGES, statusLine, type Stage } from "@/lib/crm/production";
import type { Production, ProductionEntry } from "@/lib/crm/production-data";
import { dhakaWeek } from "@/lib/crm/youtube-slots";
import { cn } from "@kit/ui/lib/utils";

import { StepsSheet } from "./steps-sheet";
import { MoveControls } from "./move-controls";
import { dhakaIso } from "@/lib/crm/youtube-slots";

/**
 * A channel's production line on one screen, in the order the owner acts on
 * it: this week at a glance, then what waits for him (the only buttons), what
 * the AI is making, what is scheduled, the queue, and what went out lately.
 * Every video is one line; its steps open in a side sheet. Long lists show the
 * soonest few and fold the rest.
 */

const fmt = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Dhaka" }).format(d).replace(",", "");
const dayParts = (d: Date) => {
  const p = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Dhaka" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { wd: g("weekday"), day: `${g("day")} ${g("month")}`, time: `${g("hour")}:${g("minute")}` };
};

type Net = "youtube" | "facebook" | "instagram" | "pinterest" | "linkedin" | null;
const netOf = (e: ProductionEntry): Net => {
  const c = (e.item.channel ?? "").toLowerCase();
  if (c === "youtube" || c === "facebook" || c === "instagram" || c === "pinterest" || c === "linkedin") return c;
  return /^YT\b/i.test(e.item.title) ? "youtube" : /^FB\b/i.test(e.item.title) ? "facebook" : /^IG\b/i.test(e.item.title) ? "instagram" : null;
};
const ytId = (url: string | null) => url?.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/)([A-Za-z0-9_-]{11})/)?.[1] ?? null;
const ACTIVE: Stage[] = ["making", "review", "publishing", "waiting", "failed"];

function Thumb({ e }: { e: ProductionEntry }) {
  const id = e.item.externalId && /^[A-Za-z0-9_-]{11}$/.test(e.item.externalId) ? e.item.externalId : null;
  const yt = e.stage === "live" ? (ytId(e.item.externalUrl) ?? id) : null;
  const postImg = (e.item.payload as { imageKey?: string } | null)?.imageKey;
  const src = postImg ? `/api/crm/post-image?key=${encodeURIComponent(postImg)}` : e.hasCover ? `/api/crm/item-media?item=${e.item.id}&kind=cover` : yt ? `https://i.ytimg.com/vi/${yt}/mqdefault.jpg` : null;
  const net = netOf(e);
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center overflow-hidden rounded-[7px] border border-[var(--crm-line)] bg-[#f4f4f1]", e.item.kind === "post" ? "size-12" : e.reel ? "h-14 w-[2.375rem]" : "h-10 w-[4.25rem]")}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
      ) : net ? (
        <ProviderLogo provider={PROVIDERS[net]} size={14} />
      ) : null}
    </span>
  );
}

function PhaseStrip({ e }: { e: ProductionEntry }) {
  const chips = phaseChips(e.steps);
  if (!chips.length) return null;
  return (
    <ol className="mt-1.5 flex gap-1" aria-label="Steps by phase">
      {chips.map((c) => (
        <li key={c.name} className="min-w-0 flex-1" title={`${c.name}: ${c.state === "done" ? "done" : c.state === "running" ? "AI working" : c.state === "waiting" ? "waiting for you" : "not started"}`}>
          <span
            className={cn(
              "block h-1.5 rounded-full",
              c.state === "done" ? "bg-[#15803d]/70" : c.state === "running" ? "animate-pulse bg-[#f25812]" : c.state === "waiting" ? "bg-[#0ea5e9]" : "bg-[#e7e5e0]",
            )}
          />
          <span className={cn("mt-0.5 hidden truncate text-[0.625rem] leading-tight md:block", c.state === "running" ? "font-semibold text-[#b93f08]" : c.state === "waiting" ? "font-semibold text-[#0369a1]" : "text-[var(--crm-faint)]")}>{c.name}</span>
        </li>
      ))}
    </ol>
  );
}

function Steps({ e, now }: { e: ProductionEntry; now: Date }) {
  const m = mediaOf(e.item);
  return (
    <div className="flex flex-col gap-4">
      {m ? (
        <div className="pt-3">
          <Film item={e.item} m={m} />
        </div>
      ) : null}
      {e.item.status !== "done" && e.stage !== "live" ? <MoveControls itemId={e.item.id} at={e.item.scheduledAt ? dhakaIso(e.item.scheduledAt.getTime()) : null} /> : null}
      <Pipeline itemId={e.item.id} steps={e.steps} now={now} />
    </div>
  );
}

function Line({ e, now, right, sheet = true, chip = true }: { e: ProductionEntry; now: Date; right?: React.ReactNode; sheet?: boolean; chip?: boolean }) {
  const st = STAGES[e.stage];
  const net = netOf(e);
  const body = (
    <span className="flex w-full items-center gap-3 px-4 py-2.5 text-left">
      <Thumb e={e} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          {net ? <ProviderLogo provider={PROVIDERS[net]} size={14} /> : null}
          <span className="line-clamp-2 min-w-0 text-[0.875rem] font-medium leading-snug text-foreground sm:truncate">{shortTitle(e.item.title)}</span>
          {chip ? (
            <Chip tone={st.tone}>
              {e.stage === "making" || e.stage === "review" || e.stage === "publishing" ? <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden /> : null}
              {st.label}
            </Chip>
          ) : null}
          <span className="hidden text-[0.75rem] text-[var(--crm-faint)] sm:inline">{e.item.kind === "post" ? (net ? PROVIDERS[net].name : "Post") : e.reel ? "Reel" : "Long"}</span>
        </span>
        {ACTIVE.includes(e.stage) ? <PhaseStrip e={e} /> : null}
        <span className="mt-1 block truncate text-[0.75rem] text-muted-foreground">{statusLine(e.stage, e.steps, e.item, now, fmt)}</span>
      </span>
      {right ? <span className="shrink-0 text-right">{right}</span> : null}
    </span>
  );
  return (
    <li className="border-t border-[var(--crm-line)] first:border-t-0">
      {e.steps.length && sheet ? (
        <StepsSheet title={shortTitle(e.item.title)} sub={`${st.label} · ${statusLine(e.stage, e.steps, e.item, now, fmt)}`} trigger={body} className="block w-full rounded-none transition-colors hover:bg-[#fafaf8] focus-visible:bg-[#fafaf8] focus-visible:outline-none">
          <Steps e={e} now={now} />
        </StepsSheet>
      ) : (
        body
      )}
    </li>
  );
}

/** The first `n` lines, the rest behind "Show N more" (a long plan must not make the page endless). */
function Capped({ list, n, render }: { list: ProductionEntry[]; n: number; render: (e: ProductionEntry) => React.ReactNode }) {
  const last = list[list.length - 1]?.item.scheduledAt;
  return (
    <>
      {n > 0 ? <ul>{list.slice(0, n).map(render)}</ul> : null}
      {list.length > n ? (
        <details className="group border-t border-[var(--crm-line)]">
          <summary className="cursor-pointer list-none px-4 py-2.5 text-[0.8125rem] font-medium text-[var(--crm-ink-2)] hover:bg-[#fafaf8] [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">
              Show {n > 0 ? `${list.length - n} more` : `all ${list.length}`}
              {last ? ` (up to ${dayParts(last).wd} ${dayParts(last).day})` : ""}
            </span>
            <span className="hidden group-open:inline">Show fewer</span>
          </summary>
          <ul>{list.slice(n).map(render)}</ul>
        </details>
      ) : null}
    </>
  );
}

function Section({ title, hint, count, tone, children }: { title: string; hint?: string; count: number; tone?: "sky" | "neutral"; children: React.ReactNode }) {
  return (
    <section className="crm-card mb-3 overflow-hidden p-0" aria-label={title}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-[var(--crm-line)] px-4 py-3">
        <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold">
          {title}
          <Chip tone={tone ?? "neutral"}>{count}</Chip>
        </h2>
        {hint ? <p className="text-[0.75rem] text-muted-foreground">{hint}</p> : null}
      </header>
      {children}
    </section>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "sky" | "rose" }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <div className="text-[0.75rem] text-muted-foreground">{label}</div>
      <div className={cn("num mt-1 truncate text-[1.25rem] font-semibold leading-tight", tone === "sky" && "text-[#0369a1]", tone === "rose" && "text-[#b42318]")}>{value}</div>
      {hint ? <div className="mt-0.5 truncate text-[0.75rem] text-muted-foreground">{hint}</div> : null}
    </div>
  );
}

function GoalBar({ label, g }: { label: string; g: Goal }) {
  const met = g.done >= g.target;
  return (
    <div className="mt-1.5">
      <div className="flex items-baseline justify-between gap-2 text-[0.75rem]">
        <span className="text-muted-foreground">{label}</span>
        <span className={cn("num font-semibold", met ? "text-[#15803d]" : "text-foreground")}>
          {g.target ? `${g.done}/${g.target}` : `${g.done} (none planned)`}
        </span>
      </div>
      <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-[#eceae6]" aria-hidden>
        <span className={cn("block h-full rounded-full", met ? "bg-[#15803d]/80" : "bg-[#f25812]")} style={{ width: `${g.target ? Math.min(100, Math.round((g.done / g.target) * 100)) : 100}%` }} />
      </span>
    </div>
  );
}

/** Done / target against the channel's posting plan, with a tick when the period is complete. */
function GoalStat({ title, x, unit }: { title: string; x: { reels: Goal; long: Goal; complete: boolean }; unit: "video" | "post" }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.75rem] text-muted-foreground">{title}</span>
        {x.complete ? <Chip tone="green">Done ✓</Chip> : null}
      </div>
      <GoalBar label={unit === "post" ? "Posting days" : "Reels"} g={x.reels} />
      {x.long.target || x.long.done ? <GoalBar label="Long videos" g={x.long} /> : null}
    </div>
  );
}

function WaitingCard({ e, now }: { e: ProductionEntry; now: Date }) {
  const m = mediaOf(e.item);
  const owner = e.steps.find((s) => s.owner === "arif" && !s.done && !s.na);
  const verdicts = e.steps.filter((s) => (s.owner === "argus" || s.owner === "lexi") && s.done && s.note);
  return (
    <li className="flex flex-col gap-4 border-t border-[var(--crm-line)] px-4 py-4 first:border-t-0 sm:flex-row">
      {m ? <Film item={e.item} m={m} /> : null}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[0.9375rem] font-semibold leading-snug">{shortTitle(e.item.title)}</h3>
          <Chip tone="sky">Waiting for you</Chip>
        </div>
        {verdicts.length ? (
          <ul className="mt-2 space-y-1">
            {verdicts.map((s) => (
              <li key={s.id} className="text-[0.8125rem] leading-snug">
                <span className="font-medium">{s.label.replace(/\s*\(.*\)$/, "")}:</span> <span className="text-[var(--crm-ink-2)]">{s.note!.length > 180 ? `${s.note!.slice(0, 180)}…` : s.note}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {owner ? <ApproveControls itemId={e.item.id} stepKey={owner.stepKey} /> : null}
        <StepsSheet title={shortTitle(e.item.title)} sub="Waiting for you" trigger={<span>See all steps</span>} className="mt-2 text-[0.8125rem] font-medium text-[var(--crm-ink-2)] underline-offset-2 hover:underline">
          <Steps e={e} now={now} />
        </StepsSheet>
      </div>
    </li>
  );
}

function When({ d }: { d: Date }) {
  const x = dayParts(d);
  return (
    <span className="block text-[0.8125rem] font-semibold leading-tight">
      {x.wd} {x.day}
      <span className="num block text-[0.75rem] font-normal text-muted-foreground">{x.time}</span>
    </span>
  );
}

export function ProductionView({ p, now = new Date() }: { p: Production; now?: Date }) {
  const working = [...p.by.making, ...p.by.review, ...p.by.publishing, ...p.by.failed];
  const thisWeek = dhakaWeek(now.getTime());
  const nextWeek = dhakaWeek(now.getTime() + 7 * 86_400_000);
  const weekOf = (e: ProductionEntry) => (e.item.scheduledAt ? dhakaWeek(e.item.scheduledAt.getTime()) : "");
  const groups: [string, ProductionEntry[]][] = [
    ["This week", p.by.scheduled.filter((e) => weekOf(e) === thisWeek)],
    ["Next week", p.by.scheduled.filter((e) => weekOf(e) === nextWeek)],
    ["Later", p.by.scheduled.filter((e) => weekOf(e) !== thisWeek && weekOf(e) !== nextWeek)],
  ];
  const n = p.next?.item.scheduledAt ? dayParts(p.next.item.scheduledAt) : null;
  return (
    <>
      {p.alerts.length ? (
        <div role="alert" className="mb-3 rounded-[var(--crm-r-card)] border border-[#f3d0cc] bg-[#fdecec] px-4 py-3 text-[0.8125rem] text-[#b42318]">
          {p.alerts.map((a) => (
            <p key={a.id}>{a.title}</p>
          ))}
        </div>
      ) : null}

      <section className="crm-card mb-1.5 grid grid-cols-2 divide-x divide-y divide-[var(--crm-line)] p-0 lg:grid-cols-5 lg:divide-y-0" aria-label="This week">
        <GoalStat title="This week (Mon to Sun)" x={p.progress.week} unit={p.unit} />
        <GoalStat title={p.progress.month.label} x={p.progress.month} unit={p.unit} />
        <Stat label="Waiting for you" value={p.by.waiting.length} tone={p.by.waiting.length ? "sky" : undefined} hint={p.by.waiting.length ? "approve or ask for changes below" : "nothing to approve"} />
        <Stat label="AI is making" value={working.length} hint={`${p.by.queued.length} in the queue`} tone={p.by.failed.length ? "rose" : undefined} />
        <Stat label="Next upload" value={n ? `${n.wd} ${n.time}` : "None"} hint={p.next ? `${n?.day} · ${shortTitle(p.next.item.title)}` : "nothing scheduled"} />
      </section>
      <p className="mb-3 px-1 text-[0.75rem] text-muted-foreground">
        {p.unit === "post" ? `Plan: posts on ${p.cadence.reelsPerWeek} days a week. A day counts when at least one post is scheduled or out.` : `Plan: ${cadenceText(p.cadence)}. Counts what is scheduled or live; change it with Edit plan in Analytics.`}
      </p>

      {!p.entries.length ? (
        <section className="crm-card mb-3 px-4 py-6 text-center text-[0.875rem] text-muted-foreground">No videos in the line yet. The AI adds them here as it plans and makes them.</section>
      ) : null}

      {p.by.waiting.length ? (
        <Section title="Waiting for you" count={p.by.waiting.length} tone="sky" hint="Watch, then approve. It is scheduled on its own after that. Soonest first.">
          <ul>
            {p.by.waiting.slice(0, 3).map((e) => (
              <WaitingCard key={e.item.id} e={e} now={now} />
            ))}
          </ul>
          {p.by.waiting.length > 3 ? (
            <details className="group border-t border-[var(--crm-line)]">
              <summary className="cursor-pointer list-none px-4 py-2.5 text-[0.8125rem] font-medium text-[var(--crm-ink-2)] hover:bg-[#fafaf8] [&::-webkit-details-marker]:hidden">
                <span className="group-open:hidden">Show {p.by.waiting.length - 3} more waiting</span>
                <span className="hidden group-open:inline">Show fewer</span>
              </summary>
              <ul>
                {p.by.waiting.slice(3).map((e) => (
                  <WaitingCard key={e.item.id} e={e} now={now} />
                ))}
              </ul>
            </details>
          ) : null}
        </Section>
      ) : null}

      {working.length ? (
        <Section title="AI is making" count={working.length} hint="Tap a video to see every step.">
          <ul>
            {working.map((e) => (
              <Line key={e.item.id} e={e} now={now} right={<span className="num text-[0.75rem] font-semibold text-muted-foreground">{e.steps.filter((s) => s.done || s.na).length}/{e.steps.length}</span>} />
            ))}
          </ul>
        </Section>
      ) : null}

      {p.by.scheduled.length ? (
        <Section title="Scheduled" count={p.by.scheduled.length} hint="Goes public on its own at this time (Dhaka).">
          {groups.map(([label, list]) =>
            list.length ? (
              <div key={label} className="border-t border-[var(--crm-line)] first:border-t-0">
                <h3 className="bg-[#fafaf8] px-4 py-1.5 text-[0.75rem] font-semibold text-muted-foreground">
                  {label} · {list.length}
                </h3>
                <Capped list={list} n={label === "Later" ? 0 : 8} render={(e) => <Line key={e.item.id} e={e} now={now} chip={false} right={<When d={e.item.scheduledAt!} />} />} />
              </div>
            ) : null,
          )}
        </Section>
      ) : null}

      {p.by.queued.length ? (
        <Section title="Queue" count={p.by.queued.length} hint="Planned; nothing made yet. Soonest first.">
          <Capped list={p.by.queued} n={6} render={(e) => <Line key={e.item.id} e={e} now={now} chip={false} />} />
        </Section>
      ) : null}

      {p.by.live.length ? (
        <Section title="Went out in the last 7 days" count={p.by.live.length} hint="Views and watch time are in Analytics.">
          <Capped
            list={p.by.live}
            n={6}
            render={(e) => (
              <Line
                key={e.item.id}
                e={e}
                now={now}
                sheet={false}
                chip={false}
                right={e.item.externalUrl ? <a href={e.item.externalUrl} target="_blank" rel="noreferrer" className="text-[0.8125rem] font-medium hover:underline">Open</a> : null}
              />
            )}
          />
        </Section>
      ) : null}
    </>
  );
}

/** One line at the top of Analytics: where production stands, with a way to the Production tab. */
export function ProductionStrip({ p, href }: { p: Production; href: string }) {
  const working = p.by.making.length + p.by.review.length + p.by.publishing.length;
  const n = p.next?.item.scheduledAt ? dayParts(p.next.item.scheduledAt) : null;
  const parts = [
    `this week ${p.progress.week.reels.done}/${p.progress.week.reels.target} ${p.unit === "post" ? "posting days" : "reels"}${p.progress.week.long.target ? `, ${p.progress.week.long.done}/${p.progress.week.long.target} long` : ""}${p.progress.week.complete ? " ✓" : ""}`,
    p.by.waiting.length ? `${p.by.waiting.length} waiting for you` : null,
    working ? `AI making ${working}` : null,
    n ? `next upload ${n.wd} ${n.day} ${n.time}` : null,
  ].filter(Boolean);
  return (
    <a href={href} className="crm-card mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-[#fafaf8]">
      <span className="text-[0.875rem]">
        <span className="font-semibold">Production</span>
        <span className="text-muted-foreground"> · {parts.join(" · ")}</span>
      </span>
      <span className={cn("text-[0.8125rem] font-medium", p.by.waiting.length ? "text-[#0369a1]" : "text-[var(--crm-ink-2)]")}>{p.by.waiting.length ? "Approve now →" : "Open →"}</span>
    </a>
  );
}
