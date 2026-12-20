"use client";

import { Popover } from "@base-ui/react/popover";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";
import { ArrowRightIcon, PlugIcon, TaskIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { createItemAction } from "@/app/(app)/dashboard/_crm/actions";
import { PROVIDERS, type PublicConnection } from "@/lib/crm/channels";

import { ProviderLogo } from "../channels";
import { PostComposer, defaultTime } from "./post-composer";
import { TimePicker } from "@/components/crm/pickers";

export type MenuConnection = PublicConnection & { workspaceName?: string; workspaceSlug?: string };

const dayLabel = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/**
 * A calendar day you can still plan. Clicking it opens a small menu: post
 * on one of the connected accounts, add a task, or open the day.
 */
export function DayMenu({
  day,
  today,
  connections,
  taskWorkspace,
  workspaces,
  connectHref,
  dayHref,
  className,
  children,
}: {
  day: string;
  today: string;
  connections: MenuConnection[];
  /** Pin new tasks to this workspace slug (workspace calendar). */
  taskWorkspace?: string;
  /** Or let the task pick one (global calendar). */
  workspaces?: { slug: string; name: string }[];
  connectHref?: string;
  dayHref: string;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [compose, setCompose] = useState<MenuConnection | null>(null);
  const [task, setTask] = useState(false);
  const social = connections.filter((c) => PROVIDERS[c.provider]?.group === "social" && c.status === "connected");

  return (
    <>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger className={className} aria-label={`Plan ${dayLabel.format(new Date(`${day}T00:00:00Z`))}`}>
          {children}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="start" sideOffset={6} className="pointer-events-auto z-[60]">
            <Popover.Popup className="w-[280px] origin-[var(--transform-origin)] rounded-[10px] border border-border bg-white p-1.5 shadow-[var(--crm-shadow-pop)] outline-none transition-[transform,opacity] duration-150 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
              <p className="px-2.5 pb-1.5 pt-1 text-[0.75rem] font-semibold text-muted-foreground">
                {dayLabel.format(new Date(`${day}T00:00:00Z`))}
                {day === today ? " · today" : ""}
              </p>
              {social.length ? (
                <>
                  <p className="px-2.5 pb-1 text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-[var(--crm-faint)]">Post on</p>
                  <ul className="max-h-[240px] overflow-y-auto">
                    {social.map((c) => {
                      const p = PROVIDERS[c.provider];
                      return (
                        <li key={c.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              setCompose(c);
                            }}
                            className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left transition-colors hover:bg-[#f4f4f1]"
                          >
                            <ProviderLogo provider={p} size={18} />
                            <span className="min-w-0 flex-1">
                              <span className="block text-[0.8125rem] font-medium">{p.name}</span>
                              <span className="block truncate text-[0.6875rem] text-muted-foreground">
                                {c.label}
                                {c.workspaceName ? ` · ${c.workspaceName}` : ""}
                              </span>
                            </span>
                            {p.publish !== "api" ? <span className="text-[0.625rem] font-medium text-[var(--crm-faint)]">reminder</span> : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : (
                <div className="mx-1 mb-1 rounded-[7px] bg-[#f8f8f6] px-2.5 py-2 text-[0.75rem] text-muted-foreground">
                  No accounts connected yet.
                  {connectHref ? (
                    <Link href={connectHref} className="mt-1 flex items-center gap-1 font-medium text-[var(--crm-accent-ink)] hover:underline">
                      <PlugIcon className="size-3.5" /> Connect Facebook, LinkedIn…
                    </Link>
                  ) : null}
                </div>
              )}
              <div className="my-1 h-px bg-[var(--crm-line)]" />
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setTask(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left text-[0.8125rem] font-medium transition-colors hover:bg-[#f4f4f1]"
              >
                <TaskIcon className="size-[18px] text-muted-foreground" /> Add a task
              </button>
              <Link
                href={dayHref}
                scroll={false}
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-[0.8125rem] font-medium transition-colors hover:bg-[#f4f4f1]"
              >
                <ArrowRightIcon className="size-[18px] text-muted-foreground" /> Open this day
              </Link>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>

      {compose ? (
        <PostComposer
          open={!!compose}
          onOpenChange={(o) => !o && setCompose(null)}
          connection={compose}
          day={day}
          today={today}
          workspaceName={compose.workspaceName}
        />
      ) : null}
      <TaskDialog open={task} onOpenChange={setTask} day={day} today={today} taskWorkspace={taskWorkspace} workspaces={workspaces} />
    </>
  );
}

function TaskDialog({
  open,
  onOpenChange,
  day,
  today,
  taskWorkspace,
  workspaces,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  day: string;
  today: string;
  taskWorkspace?: string;
  workspaces?: { slug: string; name: string }[];
}) {
  const router = useRouter();
  const [state, action] = useActionState(async (prev: Awaited<ReturnType<typeof createItemAction>>, fd: FormData) => {
    const r = await createItemAction(prev, fd);
    if (r?.ok) {
      onOpenChange(false);
      router.refresh();
    }
    return r;
  }, null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[1.0625rem] font-semibold">Add a task</DialogTitle>
          <DialogDescription className="text-[0.8125rem] text-muted-foreground">{dayLabel.format(new Date(`${day}T00:00:00Z`))}</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-3">
          <input type="hidden" name="scheduledDay" value={day} />
          {taskWorkspace ? <input type="hidden" name="workspace" value={taskWorkspace} /> : null}
          <label className="block">
            <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">What needs doing</span>
            <input name="title" required minLength={2} maxLength={300} autoFocus className="crm-field" placeholder="e.g. Reply to store owners" />
          </label>
          <div className={cn("grid gap-3", !taskWorkspace && workspaces?.length ? "grid-cols-3" : "grid-cols-2")}>
            <label className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Time</span>
              <TimePicker name="scheduledTime" defaultValue={defaultTime(day, today)} aria-label="Time" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Priority</span>
              <select name="priority" defaultValue="normal" className="crm-field">
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </label>
            {!taskWorkspace && workspaces?.length ? (
              <label className="block">
                <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Workspace</span>
                <select name="workspace" defaultValue="" className="crm-field">
                  <option value="">Personal</option>
                  {workspaces.map((w) => (
                    <option key={w.slug} value={w.slug}>{w.name}</option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-[var(--crm-line)] pt-4">
            {state && !state.ok ? <p role="alert" className="mr-auto text-[0.8125rem] text-[#dc3d43]">{state.message}</p> : null}
            <button type="button" onClick={() => onOpenChange(false)} className="crm-btn crm-btn-secondary">Cancel</button>
            <SaveButton />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="crm-btn crm-btn-primary">
      {pending ? "Saving…" : "Add task"}
    </button>
  );
}
