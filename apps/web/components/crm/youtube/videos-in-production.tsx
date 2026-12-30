import type { WorkItemRow, WorkItemStepRow } from "@kit/database";
import { cn } from "@kit/ui/lib/utils";

import { ApproveControls } from "./approve-controls";

export type ProductionRow = { item: WorkItemRow; steps: WorkItemStepRow[] };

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
export function Pipeline({ itemId, steps, now }: { itemId: string; steps: WorkItemStepRow[]; now: Date }) {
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

export type Media = { videoKey?: string; coverKey?: string; durationS?: number; vertical?: boolean };
export const mediaOf = (item: WorkItemRow): Media | null => ((item.payload as { media?: Media } | null)?.media?.videoKey ? (item.payload as { media: Media }).media : null);

export function Film({ item, m }: { item: WorkItemRow; m: Media }) {
  const src = `/api/crm/item-media?item=${item.id}`;
  return (
    <figure className={cn("shrink-0", m.vertical === false ? "w-full sm:w-[320px]" : "w-[168px]")}>
      <video
        controls
        preload={m.coverKey ? "none" : "metadata"}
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
