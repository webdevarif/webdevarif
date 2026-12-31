"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";
import { ChevronDownIcon, ChevronUpIcon, PlusIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { blogAddTopicAction, blogApproveAction, blogMoveAction, blogPlanAction, blogSkipAction, blogToggleAction } from "@/app/(app)/dashboard/_crm/blog-actions";

type Res = { ok: boolean; message: string };

function useRun() {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Res>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      (r.ok ? toast.success : toast.error)(r.message);
      if (r.ok) after?.();
    });
  return { pending, run };
}

/** On/off for the whole line. Off means the worker stops before it publishes. */
export function BlogSwitch({ workspace, enabled }: { workspace: string; enabled: boolean }) {
  const { pending, run } = useRun();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      disabled={pending}
      onClick={() => run(() => blogToggleAction(workspace, !enabled))}
      className="inline-flex items-center gap-2 text-[0.8125rem] font-medium text-foreground disabled:opacity-60"
    >
      <span className={cn("relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors", enabled ? "bg-[#15803d]" : "bg-[#d6d6d0]")}>
        <span className={cn("absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform", enabled ? "translate-x-[18px]" : "translate-x-0.5")} />
      </span>
      {enabled ? "On" : "Off"}
    </button>
  );
}

const DAYS: [string, string][] = [
  ["mon", "Mon"],
  ["tue", "Tue"],
  ["wed", "Wed"],
  ["thu", "Thu"],
  ["fri", "Fri"],
  ["sat", "Sat"],
  ["sun", "Sun"],
];

export function EditPlan({ workspace, plan, label = "Edit plan" }: { workspace: string; label?: string; plan: { weekdays: string[]; time: string; mode: string; startsOn: string | null; timezone: string } }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<string[]>(plan.weekdays);
  const [time, setTime] = useState(plan.time);
  const [mode, setMode] = useState(plan.mode);
  const [startsOn, setStartsOn] = useState(plan.startsOn ?? "");
  const { pending, run } = useRun();
  return (
    <>
      <button type="button" className={cn("crm-btn crm-btn-sm", label === "Edit plan" ? "crm-btn-secondary" : "crm-btn-primary")} onClick={() => setOpen(true)}>
        {label}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Blog plan</DialogTitle>
            <DialogDescription>One post on each day you pick, at this time ({plan.timezone}).</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => blogPlanAction(workspace, { weekdays: days, time, mode, startsOn: startsOn || null }), () => setOpen(false));
            }}
          >
            <fieldset>
              <legend className="mb-1.5 text-[0.8125rem] font-medium">Days</legend>
              <div className="flex flex-wrap gap-1.5">
                {DAYS.map(([d, label]) => (
                  <label key={d} className={cn("cursor-pointer rounded-[var(--crm-r-chip)] px-2.5 py-1 text-[0.8125rem] ring-1 ring-inset", days.includes(d) ? "bg-[#fff1ea] font-medium text-[#c2410c] ring-[#ffd9c4]" : "bg-white text-[var(--crm-ink-2)] ring-[#e6e6e2]")}>
                    <input type="checkbox" className="sr-only" checked={days.includes(d)} onChange={(e) => setDays(e.target.checked ? [...days, d] : days.filter((x) => x !== d))} />
                    {label}
                  </label>
                ))}
              </div>
              <p className="mt-1 text-[0.75rem] text-muted-foreground">{days.length} a week</p>
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[0.8125rem] font-medium">
                Time
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="crm-field mt-1 w-full" required />
              </label>
              <label className="block text-[0.8125rem] font-medium">
                First day
                <input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} className="crm-field mt-1 w-full" />
              </label>
            </div>
            <fieldset>
              <legend className="mb-1.5 text-[0.8125rem] font-medium">Publishing</legend>
              <label className="flex items-start gap-2 text-[0.8125rem]">
                <input type="radio" name="mode" checked={mode === "auto"} onChange={() => setMode("auto")} className="mt-0.5" />
                <span>
                  By itself <span className="text-muted-foreground">(you only watch)</span>
                </span>
              </label>
              <label className="mt-1 flex items-start gap-2 text-[0.8125rem]">
                <input type="radio" name="mode" checked={mode === "approve"} onChange={() => setMode("approve")} className="mt-0.5" />
                <span>
                  After my OK <span className="text-muted-foreground">(each post waits for your click)</span>
                </span>
              </label>
            </fieldset>
            <div className="flex justify-end gap-2">
              <button type="button" className="crm-btn crm-btn-secondary crm-btn-sm" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button type="submit" disabled={pending || !days.length} className="crm-btn crm-btn-primary crm-btn-sm">
                {pending ? "Saving…" : "Save plan"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function TopicMoves({ workspace, slug, first, last }: { workspace: string; slug: string; first: boolean; last: boolean }) {
  const { pending, run } = useRun();
  return (
    <span className="inline-flex items-center gap-1">
      <button type="button" disabled={pending || first} aria-label="Move up" title="Move up" className="crm-btn crm-btn-ghost crm-btn-sm size-7 p-0 disabled:opacity-30" onClick={() => run(() => blogMoveAction(workspace, slug, "up"))}>
        <ChevronUpIcon className="size-4" />
      </button>
      <button type="button" disabled={pending || last} aria-label="Move down" title="Move down" className="crm-btn crm-btn-ghost crm-btn-sm size-7 p-0 disabled:opacity-30" onClick={() => run(() => blogMoveAction(workspace, slug, "down"))}>
        <ChevronDownIcon className="size-4" />
      </button>
      <button type="button" disabled={pending} className="crm-btn crm-btn-ghost crm-btn-sm px-2 text-[0.75rem]" onClick={() => run(() => blogSkipAction(workspace, slug, true))}>
        Skip
      </button>
    </span>
  );
}

export function Unskip({ workspace, slug }: { workspace: string; slug: string }) {
  const { pending, run } = useRun();
  return (
    <button type="button" disabled={pending} className="crm-btn crm-btn-ghost crm-btn-sm px-2 text-[0.75rem]" onClick={() => run(() => blogSkipAction(workspace, slug, false))}>
      Bring back
    </button>
  );
}

export function AddTopic({ workspace }: { workspace: string }) {
  const [line, setLine] = useState("");
  const { pending, run } = useRun();
  return (
    <form
      className="flex gap-2 border-t border-[var(--crm-line)] px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => blogAddTopicAction(workspace, line), () => setLine(""));
      }}
    >
      <input value={line} onChange={(e) => setLine(e.target.value)} maxLength={300} placeholder="Add a topic in one line, e.g. How to price used wheels" aria-label="New topic" className="crm-field min-w-0 flex-1 text-[0.8125rem]" />
      <button type="submit" disabled={pending || line.trim().length < 4} className="crm-btn crm-btn-secondary crm-btn-sm shrink-0">
        <PlusIcon className="size-4" />
        Add
      </button>
    </form>
  );
}

export function ApproveBlog({ workspace, slug }: { workspace: string; slug: string }) {
  const { pending, run } = useRun();
  return (
    <button type="button" disabled={pending} className="crm-btn crm-btn-primary crm-btn-sm" onClick={() => run(() => blogApproveAction(workspace, slug))}>
      {pending ? "Saving…" : "Approve"}
    </button>
  );
}
