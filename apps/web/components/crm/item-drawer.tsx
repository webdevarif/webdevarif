"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";
import { CheckIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { displayTitle } from "@/lib/crm/item-display";

import { getItemDetailAction, tickStepAction, type ItemDetail, type StepView } from "@/app/(app)/dashboard/_crm/actions";

const BY: Record<string, string> = { manual: "you", arif: "Arif", hermes: "Hermes", argus: "Argus", mcp: "Hermes (MCP)", auto: "auto" };
const OWNER: Record<string, string> = { hermes: "Hermes", argus: "Argus", arif: "Arif" };

const when = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }).format(new Date(iso)) : "";

/** A button (or any child) that opens the item's checklist. */
export function ItemDrawer({ itemId, children, className }: { itemId: string; children: React.ReactNode; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [pending, start] = useTransition();

  const load = () =>
    start(async () => {
      const d = await getItemDetailAction(itemId);
      setDetail(d);
      setMissing(!d);
    });

  const tick = (s: StepView, done: boolean) =>
    start(async () => {
      setDetail((d) => (d ? { ...d, steps: d.steps.map((x) => (x.stepKey === s.stepKey ? { ...x, done, na: false, doneBy: done ? "manual" : null, doneAt: done ? new Date().toISOString() : null } : x)) } : d));
      await tickStepAction(itemId, s.stepKey, done);
      const d = await getItemDetailAction(itemId);
      if (d) setDetail(d);
      router.refresh();
    });

  const phases = detail ? [...new Set(detail.steps.map((s) => s.phase))] : [];
  const done = detail?.steps.filter((s) => s.done || s.na).length ?? 0;
  const total = detail?.steps.length ?? 0;

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          setOpen(true);
          load();
        }}
      >
        {children}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[1.0625rem] font-semibold">{detail ? displayTitle(detail.title) : "Item"}</DialogTitle>
            <DialogDescription className="text-[0.8125rem] text-muted-foreground">
              {detail ? `${detail.status}${detail.scheduledAt ? ` · ${when(detail.scheduledAt)} (Dhaka)` : ""}${total ? ` · ${done} of ${total} steps` : ""}` : missing ? "This item no longer exists." : "Loading…"}
            </DialogDescription>
          </DialogHeader>

          {detail?.externalUrl ? (
            <a href={detail.externalUrl} target="_blank" rel="noreferrer" className="text-[0.8125rem] font-medium text-[var(--crm-accent-ink)] hover:underline">
              Open the video
            </a>
          ) : null}

          {total ? (
            <div className="h-1.5 overflow-hidden rounded-full bg-[#eceae6]" aria-hidden>
              <div className="h-full rounded-full bg-[#f25812]" style={{ width: `${Math.round((done / total) * 100)}%` }} />
            </div>
          ) : null}

          {detail && !total ? <p className="text-[0.8125rem] text-muted-foreground">This item has no checklist.</p> : null}

          <div className="space-y-4">
            {phases.map((ph) => {
              const list = detail!.steps.filter((s) => s.phase === ph);
              const d = list.filter((s) => s.done || s.na).length;
              return (
                <section key={ph}>
                  <h3 className="mb-1.5 flex items-center justify-between text-[0.8125rem] font-semibold">
                    <span>{ph}</span>
                    <span className={cn("num text-[0.75rem]", d === list.length ? "text-[#15803d]" : "text-muted-foreground")}>
                      {d}/{list.length}
                    </span>
                  </h3>
                  <ul className="space-y-0.5">
                    {list.map((s) => (
                      <li key={s.stepKey} className="rounded-[7px] px-1.5 py-1 hover:bg-[#f6f6f3]">
                        <label className="flex cursor-pointer items-start gap-2.5">
                          <input type="checkbox" className="sr-only" checked={s.done} disabled={pending} onChange={(e) => tick(s, e.target.checked)} />
                          <span
                            aria-hidden
                            className={cn(
                              "mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border",
                              s.done || s.na ? "border-[#d94a0b] bg-gradient-to-b from-[#ff7c3d] to-[#f25812] text-white" : "border-[#cfcfca] bg-white",
                            )}
                          >
                            {s.done ? <CheckIcon className="size-3" strokeWidth={2.5} /> : s.na ? <span className="text-[0.5625rem] font-bold leading-none">n/a</span> : null}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={cn("block text-[0.8125rem] leading-snug", (s.done || s.na) && "text-muted-foreground")}>
                              <span className="num mr-1.5 text-[0.6875rem] font-semibold text-[var(--crm-faint)]">{s.stepKey}</span>
                              {s.label}
                              <span className={cn("ml-1.5 rounded-[4px] px-1 text-[0.625rem] font-semibold", s.owner === "arif" ? "bg-[#fff1e9] text-[#b93f08]" : "bg-[#f0f0ec] text-[#57574f]")}>{OWNER[s.owner] ?? s.owner}</span>
                              {!s.done && !s.na && s.dueDate ? <span className="num ml-1.5 text-[0.6875rem] text-muted-foreground">due {s.dueDate.slice(5)}</span> : null}
                            </span>
                            {s.done || s.na ? (
                              <span className="block text-[0.6875rem] text-muted-foreground">
                                {s.na ? "n/a · " : ""}{BY[s.doneBy ?? ""] ?? s.doneBy} · {when(s.doneAt)}
                                {s.note ? ` · ${s.note}` : ""}
                                {s.evidenceUrl ? (
                                  <>
                                    {" · "}
                                    <a href={s.evidenceUrl} target="_blank" rel="noreferrer" className="text-[var(--crm-accent-ink)] hover:underline">
                                      evidence
                                    </a>
                                  </>
                                ) : null}
                              </span>
                            ) : s.note ? (
                              <span className="block text-[0.6875rem] text-muted-foreground">{s.note}</span>
                            ) : null}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>

          {detail?.notes ? (
            <section>
              <h3 className="mb-1 text-[0.8125rem] font-semibold">Notes</h3>
              <p className="whitespace-pre-wrap text-[0.8125rem] text-muted-foreground">{detail.notes}</p>
            </section>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
