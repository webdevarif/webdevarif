"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { moveVideoAction, swapCandidatesAction, swapVideoAction } from "@/app/(app)/dashboard/_crm/production-actions";

/**
 * Move a video to another day or time, or swap it with another one of the channel.
 * Times are Dhaka. A video already on YouTube / Facebook is moved there too.
 */
export function MoveControls({ itemId, at }: { itemId: string; at: string | null }) {
  const [day, setDay] = useState(at ? at.slice(0, 10) : "");
  const [time, setTime] = useState(at ? at.slice(11, 16) : "23:00");
  const [list, setList] = useState<{ id: string; title: string; at: string }[] | null>(null);
  const [other, setOther] = useState("");
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      (r.ok ? toast.success : toast.error)(r.message);
    });
  const loadList = () => {
    if (list) return;
    start(async () => setList(await swapCandidatesAction(itemId)));
  };
  return (
    <section className="rounded-[10px] border border-[var(--crm-line)] p-3">
      <h3 className="text-[0.8125rem] font-semibold text-foreground">Change the time</h3>
      <p className="mt-0.5 text-[0.75rem] text-muted-foreground">Dhaka time. Two uploads must be at least an hour apart. Already uploaded? It moves on YouTube and Facebook too.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Day" className="crm-field h-8 w-[9.5rem] text-[0.8125rem]" />
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time" step={300} className="crm-field h-8 w-[8rem] text-[0.8125rem]" />
        <button type="button" disabled={pending || !day || !time} className="crm-btn crm-btn-primary crm-btn-sm" onClick={() => run(() => moveVideoAction(itemId, day, time))}>
          {pending ? "Saving…" : "Move"}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          value={other}
          onFocus={loadList}
          onMouseDown={loadList}
          onChange={(e) => setOther(e.target.value)}
          aria-label="Swap with"
          className="crm-field h-8 min-w-0 max-w-full flex-1 text-[0.8125rem]"
        >
          <option value="">{list ? (list.length ? "Swap the time with…" : "No other upcoming video") : "Swap the time with…"}</option>
          {(list ?? []).map((o) => (
            <option key={o.id} value={o.id}>
              {o.at.slice(5, 16).replace("T", " ")} · {o.title.slice(0, 60)}
            </option>
          ))}
        </select>
        <button type="button" disabled={pending || !other} className="crm-btn crm-btn-secondary crm-btn-sm" onClick={() => run(() => swapVideoAction(itemId, other))}>
          Swap
        </button>
      </div>
    </section>
  );
}
