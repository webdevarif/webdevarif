import type { WorkItemRow, WorkItemStepRow } from "@kit/database";
import { cn } from "@kit/ui/lib/utils";

import { PROVIDERS } from "@/lib/crm/channels";

import { ProviderLogo } from "../channels";
import { ApproveControls } from "./approve-controls";

export type ProductionRow = { item: WorkItemRow; steps: WorkItemStepRow[] };

const dhaka = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }).format(d);

export type StepView = "done" | "running" | "waiting_you" | "todo" | "na";

/** What a step is doing now. "running" = an agent marked it started and has not finished it. */
export function stepState(s: Pick<WorkItemStepRow, "done" | "na" | "startedAt" | "owner">): StepView {
  if (s.na) return "na";
  if (s.done) return "done";
  if (s.startedAt) return "running";
  return s.owner === "arif" ? "waiting_you" : "todo";
}

const dur = (a: Date, b: Date) => {
  const s = Math.max(0, Math.round((b.getTime() - a.getTime()) / 1000));
  return s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`;
};

const WHO: Record<string, string> = { hermes: "AI", argus: "Reviewer AI", arif: "You" };

function Dot({ state }: { state: StepView }) {
  if (state === "running")
    return (
      <span className="relative flex size-3.5 shrink-0 items-center justify-center" aria-hidden>
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#f25812] opacity-50" />
        <span className="relative inline-flex size-2.5 rounded-full bg-[#f25812]" />
      </span>
    );
  if (state === "done")
    return (
      <span className="flex size-3.5 shrink-0 items-center justify-center rounded-full bg-[#15803d] text-[0.5rem] font-bold text-white" aria-hidden>
        ✓
      </span>
    );
  if (state === "waiting_you") return <span className="inline-block size-3.5 shrink-0 rounded-full border-2 border-[#0369a1] bg-[#ecf8fe]" aria-hidden />;
  return <span className={cn("inline-block size-3.5 shrink-0 rounded-full border-2", state === "na" ? "border-dashed border-[#c9c7c1]" : "border-[#d9d7d1]")} aria-hidden />;
}

const hm = (d: Date) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }).format(d);

/**
 * One video's line as a timeline (same look as the Outreach timeline): steps
 * top to bottom in the order they happen, a line joining them, the phase
 * named where it starts, times on the right. The running step pulses; the
 * line is coloured up to where the work has reached.
 */
function Pipeline({ itemId, steps, now }: { itemId: string; steps: WorkItemStepRow[]; now: Date }) {
  const ordered = [...steps].sort((a, b) => a.position - b.position);
  const reached = ordered.reduce((n, s, i) => (stepState(s) === "done" || stepState(s) === "na" || stepState(s) === "running" ? i : n), -1);
  return (
    <ol className="relative mt-3">
      {ordered.map((s, i) => {
        // Your turn only once everything before it is finished; until then it is just a later step.
        const raw = stepState(s);
        const st: StepView = raw === "waiting_you" && ordered.slice(0, i).some((x) => !x.done && !x.na) ? "todo" : raw;
        const newPhase = i === 0 || ordered[i - 1]!.phase !== s.phase;
        const last = i === ordered.length - 1;
        return (
          <li key={s.id} className="relative flex gap-3 pb-2.5" title={s.note ?? undefined}>
            {!last ? <span className={cn("absolute bottom-0 left-[13px] top-7 w-px", i < reached ? "bg-[#15803d]/40" : "bg-[var(--crm-line)]")} aria-hidden /> : null}
            <span
              className={cn(
                "z-[1] flex size-7 shrink-0 items-center justify-center rounded-full border",
                st === "done" ? "border-[#cdebd8] bg-[#e6f6ec]" : st === "running" ? "border-[#f9b48f] bg-[#fff1e9]" : st === "waiting_you" ? "border-[#bae6fd] bg-[#ecf8fe]" : "border-[var(--crm-line)] bg-white",
              )}
            >
              <Dot state={st} />
            </span>
            <div
              className={cn(
                "min-w-0 flex-1 rounded-[10px] border px-3 py-2",
                st === "running" ? "border-[#f9b48f] bg-[#fff6f0]" : st === "waiting_you" ? "border-[#bae6fd] bg-[#f4fbff]" : st === "done" ? "border-[var(--crm-line)] bg-white" : "border-dashed border-[var(--crm-line)] bg-transparent",
              )}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className={cn("text-[0.8125rem]", st === "running" ? "font-semibold" : "font-medium", (st === "todo" || st === "na") && "text-muted-foreground", st === "na" && "line-through")}>
                  {newPhase ? <span className="mr-1.5 text-[0.6875rem] font-semibold uppercase tracking-wide text-[var(--crm-faint)]">{s.phase.replace(/^\d+\.\s*/, "")}</span> : null}
                  {s.label}
                </span>
                <span className="text-[0.6875rem] text-[var(--crm-faint)]">
                  {st === "running" && s.startedAt
                    ? `${WHO[s.owner] ?? "AI"} working · started ${hm(s.startedAt)} · ${dur(s.startedAt, now)}`
                    : st === "done" && s.doneAt
                      ? `${hm(s.doneAt)}${s.startedAt && s.doneAt.getTime() - s.startedAt.getTime() >= 1000 ? ` · took ${dur(s.startedAt, s.doneAt)}` : ""} · ${WHO[s.doneBy ?? s.owner] ?? WHO[s.owner] ?? "AI"}`
                      : st === "waiting_you"
                        ? "Waiting for you"
                        : st === "na"
                          ? "Not needed"
                          : `Later · ${WHO[s.owner] ?? "AI"}`}
                </span>
              </div>
              {s.note ? <p className="mt-0.5 text-[0.75rem] leading-relaxed text-[var(--crm-ink-2)]">{s.note}</p> : null}
              {st === "waiting_you" ? <ApproveControls itemId={itemId} stepKey={s.stepKey} /> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

type Media = { videoKey?: string; coverKey?: string; durationS?: number; vertical?: boolean };
const mediaOf = (item: WorkItemRow): Media | null => ((item.payload as { media?: Media } | null)?.media?.videoKey ? (item.payload as { media: Media }).media : null);

function Film({ item, m }: { item: WorkItemRow; m: Media }) {
  const src = `/api/crm/item-media?item=${item.id}`;
  return (
    <figure className={cn("shrink-0", m.vertical === false ? "w-full sm:w-[320px]" : "w-[168px]")}>
      <video
        controls
        preload="metadata"
        playsInline
        src={`${src}&kind=video`}
        poster={m.coverKey ? `${src}&kind=cover` : undefined}
        className={cn("w-full rounded-[10px] border border-border bg-black object-contain", m.vertical === false ? "aspect-video" : "aspect-[9/16]")}
        aria-label={`Watch ${item.title}`}
      />
      <figcaption className="mt-1 text-center text-[0.6875rem] text-muted-foreground">{m.durationS ? `${m.durationS.toFixed(1)} s · ` : ""}{item.externalUrl ? <a href={item.externalUrl} target="_blank" rel="noreferrer" className="underline">on YouTube</a> : "not uploaded"}</figcaption>
    </figure>
  );
}

/** A video the AI is making: header, progress, the film once rendered, and the step timeline. */
function LineCard({ item, steps, now }: ProductionRow & { now: Date }) {
  const done = steps.filter((s) => s.done || s.na).length;
  const total = steps.length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const running = steps.find((s) => stepState(s) === "running");
  const waiting = steps.find((s) => stepState(s) === "waiting_you" && steps.filter((x) => x.position < s.position).every((x) => x.done || x.na));
  const m = mediaOf(item);
  const isLine = steps.some((s) => s.stepKey === "R1");
  const sched = item.publishStatus === "scheduled" && !!item.scheduledAt && item.scheduledAt > now && done === total;
  return (
    <li className="rounded-[var(--crm-r-card)] border border-border bg-white px-3.5 py-3 shadow-[var(--crm-shadow)]">
      <div className="flex items-start gap-3">
        <ProviderLogo provider={PROVIDERS.youtube} size={22} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className="text-[0.9375rem] font-medium leading-snug">{item.title.replace(/^YT\s*·\s*/i, "")}</h3>
            <span className={cn("rounded-[5px] px-1.5 text-[0.6875rem] font-semibold", waiting && !running ? "bg-[#ecf8fe] text-[#0369a1]" : running ? "bg-[#fff1e9] text-[#b93f08]" : sched ? "bg-[#e6f6ec] text-[#15803d]" : "bg-[#f0f0ec] text-[#57574f]")}>
              {running ? "Working" : waiting ? "Waiting for you" : sched ? "Scheduled" : "In production"}
            </span>
          </div>
          <p className="mt-0.5 text-[0.75rem] text-muted-foreground">{running ? `Now: ${running.label}` : waiting ? `Your turn: ${waiting.label}` : sched ? `Goes public ${dhaka(item.scheduledAt!)} Dhaka` : (() => { const n = [...steps].sort((a, b) => a.position - b.position).find((x) => !x.done && !x.na); return n ? `Next: ${n.label}` : "All steps done"; })()}</p>
          <div className="mt-2.5 flex items-center gap-2.5">
            <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[#eceae6]" aria-hidden>
              <span className="block h-full rounded-full bg-[#f25812] transition-[width] duration-700" style={{ width: `${pct}%` }} />
              {running ? <span className="absolute inset-y-0 w-1/4 animate-pulse rounded-full bg-[#f25812]/40" style={{ left: `${pct}%` }} /> : null}
            </span>
            <span className="num shrink-0 text-[0.75rem] font-semibold">
              {done}/{total}
            </span>
          </div>
        </div>
      </div>
      {isLine || m ? (
        <div className="mt-1 flex flex-col gap-4 sm:flex-row sm:pl-[34px]">
          {m ? (
            <div className="pt-3">
              <Film item={item} m={m} />
            </div>
          ) : null}
          {isLine ? (
            <div className="min-w-0 flex-1">
              <Pipeline itemId={item.id} steps={steps} now={now} />
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/**
 * Videos in production, run by the agents. Three groups so it reads at a
 * glance: being made now (timeline, film once rendered), planned but not
 * started (one line each), and already public (count only; they live in
 * the upload schedule). Read-only: agents tick the steps.
 */
export function VideosInProduction({ rows, now = new Date() }: { rows: ProductionRow[]; now?: Date }) {
  if (!rows.length) return null;
  // Public = went out already. A finished video still waiting for its YouTube time stays on top as "Scheduled".
  const published = rows.filter((r) => r.item.publishStatus === "published" || (r.item.status === "done" && !(r.item.scheduledAt && r.item.scheduledAt > now)));
  const rest = rows.filter((r) => !published.includes(r));
  const active = rest.filter((r) => r.steps.some((s) => s.done || s.na || s.startedAt) || mediaOf(r.item));
  const planned = rest.filter((r) => !active.includes(r)).sort((a, b) => (a.item.scheduledAt?.getTime() ?? 0) - (b.item.scheduledAt?.getTime() ?? 0));
  const working = active.filter((r) => r.steps.some((s) => stepState(s) === "running")).length;
  return (
    <section className="crm-well p-2" aria-label="Videos in production">
      <header className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5 pt-1.5">
        <div>
          <h2 className="text-[0.9375rem] font-semibold">Videos in production</h2>
          <p className="text-[0.75rem] text-muted-foreground">The AI runs every step in order, top to bottom; the orange dot is the step it is working on now. You only approve.</p>
        </div>
        {working ? (
          <span className="flex items-center gap-1.5 rounded-full bg-[#fff1e9] px-2.5 py-1 text-[0.75rem] font-semibold text-[#b93f08]">
            <Dot state="running" />
            {working} working now
          </span>
        ) : null}
      </header>
      {active.length ? (
        <ul className="grid gap-2">
          {active.map((r) => (
            <LineCard key={r.item.id} {...r} now={now} />
          ))}
        </ul>
      ) : (
        <p className="px-2.5 pb-2 text-[0.8125rem] text-muted-foreground">Nothing is being made right now.</p>
      )}
      {planned.length ? (
        <div className="mt-2 rounded-[var(--crm-r-card)] border border-border bg-white px-3.5 py-3">
          <h3 className="text-[0.8125rem] font-semibold">Planned, not started ({planned.length})</h3>
          <p className="mb-2 text-[0.75rem] text-muted-foreground">Ideas on the calendar. Nothing is made for these yet; a date that has passed was not filled.</p>
          <ul className="divide-y divide-[var(--crm-line)]">
            {planned.map(({ item }) => {
              const passed = item.scheduledAt && item.scheduledAt < now;
              return (
                <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5 text-[0.8125rem]">
                  <span className="min-w-0">{item.title.replace(/\s*\(working title\)\s*$/i, "")}</span>
                  <span className={cn("shrink-0 text-[0.75rem]", passed ? "font-medium text-[#b42318]" : "text-muted-foreground")}>
                    {item.scheduledAt ? `${passed ? "Date passed · was " : "Planned "}${dhaka(item.scheduledAt)}` : "No date"}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {published.length ? (
        <p className="px-2.5 pb-1 pt-2.5 text-[0.75rem] text-muted-foreground">
          {published.length} already public ({published.map((r) => r.item.title.replace(/^YT\s*(Short\s*)?·\s*/i, "").split(" · ")[0]).join(", ")}): see Upload schedule below.
        </p>
      ) : null}
    </section>
  );
}
