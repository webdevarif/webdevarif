import type { WorkItemRow, WorkItemStepRow } from "@kit/database";
import { cn } from "@kit/ui/lib/utils";

import { PROVIDERS } from "@/lib/crm/channels";

import { ProviderLogo } from "../channels";
import { ItemDrawer } from "../item-drawer";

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

function phaseOf(states: StepView[]): StepView {
  if (states.includes("running")) return "running";
  if (states.every((x) => x === "done" || x === "na")) return "done";
  if (states.includes("waiting_you") && states.every((x) => x === "done" || x === "na" || x === "waiting_you")) return "waiting_you";
  return "todo";
}

/** One video's line: phases in order, every step with its state; the running one pulses. */
function Pipeline({ steps, now }: { steps: WorkItemStepRow[]; now: Date }) {
  const phases = [...new Set(steps.map((s) => s.phase))];
  return (
    <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {phases.map((ph) => {
        const list = steps.filter((s) => s.phase === ph);
        const ps = phaseOf(list.map(stepState));
        return (
          <li
            key={ph}
            className={cn(
              "rounded-[10px] border px-2.5 py-2",
              ps === "running" ? "border-[#f9b48f] bg-[#fff6f0]" : ps === "done" ? "border-[#cdebd8] bg-[#f5fbf7]" : ps === "waiting_you" ? "border-[#bae6fd] bg-[#f4fbff]" : "border-[var(--crm-line)] bg-white",
            )}
          >
            <p className="mb-1.5 text-[0.75rem] font-semibold">{ph}</p>
            <ul className="space-y-1.5">
              {list.map((s) => {
                const st = stepState(s);
                return (
                  <li key={s.id} className="flex items-start gap-2 text-[0.75rem] leading-snug" title={s.note ?? undefined}>
                    <span className="mt-[1px] flex">
                      <Dot state={st} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn(st === "done" || st === "na" ? "text-muted-foreground" : "text-[var(--crm-ink)]", st === "running" && "font-semibold", st === "na" && "line-through")}>{s.label}</span>
                      <span className="block text-[0.6875rem] text-muted-foreground">
                        {st === "running" && s.startedAt
                          ? `${WHO[s.owner] ?? "AI"} working · ${dur(s.startedAt, now)}`
                          : st === "done" && s.doneAt
                            ? `${s.startedAt && s.doneAt.getTime() - s.startedAt.getTime() >= 1000 ? `took ${dur(s.startedAt, s.doneAt)} · ` : ""}${s.note ? s.note.slice(0, 70) : "done"}`
                            : st === "waiting_you"
                              ? "Waiting for you"
                              : st === "na"
                                ? "Not needed"
                                : (WHO[s.owner] ?? "AI")}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Every video in production, run by the agents: progress, the step working
 * now (animated), what waits for the owner, when it goes out. Read-only:
 * agents tick the steps; Details shows notes and evidence.
 */
export function VideosInProduction({ rows, now = new Date() }: { rows: ProductionRow[]; now?: Date }) {
  if (!rows.length) return null;
  const working = rows.filter((r) => r.steps.some((s) => stepState(s) === "running")).length;
  return (
    <section className="crm-well p-2" aria-label="Videos in production">
      <header className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5 pt-1.5">
        <div>
          <h2 className="text-[0.9375rem] font-semibold">Videos in production</h2>
          <p className="text-[0.75rem] text-muted-foreground">The AI runs every step; the orange dot is the step it is working on now. You only approve.</p>
        </div>
        {working ? (
          <span className="flex items-center gap-1.5 rounded-full bg-[#fff1e9] px-2.5 py-1 text-[0.75rem] font-semibold text-[#b93f08]">
            <Dot state="running" />
            {working} working now
          </span>
        ) : null}
      </header>
      <ul className="grid gap-2">
        {rows.map(({ item, steps }) => {
          const done = steps.filter((s) => s.done || s.na).length;
          const total = steps.length;
          const pct = total ? Math.round((done / total) * 100) : 0;
          const running = steps.find((s) => stepState(s) === "running");
          const waiting = steps.find((s) => stepState(s) === "waiting_you" && steps.filter((x) => x.position < s.position).every((x) => x.done || x.na));
          const live = item.publishStatus === "published";
          const isLine = steps.some((s) => s.stepKey === "R1");
          return (
            <li key={item.id} className="rounded-[var(--crm-r-card)] border border-border bg-white px-3.5 py-3 shadow-[var(--crm-shadow)]">
              <div className="flex items-start gap-3">
                <ProviderLogo provider={PROVIDERS.youtube} size={22} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <h3 className="text-[0.9375rem] font-medium leading-snug">{item.title.replace(/^YT\s*·\s*/i, "")}</h3>
                    <span
                      className={cn(
                        "rounded-[5px] px-1.5 text-[0.6875rem] font-semibold",
                        live ? "bg-[#e6f6ec] text-[#15803d]" : waiting ? "bg-[#ecf8fe] text-[#0369a1]" : running || item.publishStatus === "scheduled" ? "bg-[#fff1e9] text-[#b93f08]" : "bg-[#f0f0ec] text-[#57574f]",
                      )}
                    >
                      {live ? "Public" : waiting ? "Waiting for you" : running ? "Working" : item.publishStatus === "scheduled" ? "Scheduled" : "In production"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-muted-foreground">
                    {running ? `Now: ${running.label}` : waiting ? `Next: ${waiting.label}` : item.scheduledAt ? `${live ? "Went public" : "Goes public"} ${dhaka(item.scheduledAt)} Dhaka` : "No publish time yet"}
                  </p>
                  <div className="mt-2.5 flex items-center gap-2.5">
                    <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[#eceae6]" aria-hidden>
                      <span className="block h-full rounded-full bg-[#f25812] transition-[width] duration-700" style={{ width: `${pct}%` }} />
                      {running ? <span className="absolute inset-y-0 w-1/4 animate-pulse rounded-full bg-[#f25812]/40" style={{ left: `${pct}%` }} /> : null}
                    </span>
                    <span className="num shrink-0 text-[0.75rem] font-semibold">
                      {done}/{total}
                    </span>
                  </div>
                  {isLine ? <Pipeline steps={steps} now={now} /> : null}
                </div>
                <ItemDrawer itemId={item.id} className="crm-btn crm-btn-ghost crm-btn-sm shrink-0">
                  Details
                </ItemDrawer>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
