"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";
import { ChevronLeftIcon, ChevronRightIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { moveChapterAction } from "@/app/(app)/dashboard/_crm/roadmap-actions";

/** color is a resolved hex. */
export type TLTrack = { id: string; name: string; color: string };
export type TLTask = { id: string; title: string; status: string; doneOn: string | null; assignee: string | null };
export type TLChapter = {
  id: string;
  code: string | null;
  title: string;
  status: string;
  trackId: string | null;
  start: string | null;
  end: string | null;
  goal: string | null;
  decisionLevel: string | null;
  ownerApproved: boolean;
  dependsOn: string[];
  dropReason: string | null;
  done: number;
  total: number;
  tasks: TLTask[];
  notes: { title: string; body: string }[];
};
export type TLRelease = { id: string; version: string; env: string; day: string | null; trackId: string | null; merchantLine: string | null };

const DAY = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => toDay(toMs(d) + n * DAY);
const diff = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY);
const monday = (d: string) => addDays(d, -((new Date(toMs(d)).getUTCDay() + 6) % 7));
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(toMs(d)));

const ZOOM = { month: { days: 63, px: 22 }, quarter: { days: 126, px: 10 } } as const;
type Zoom = keyof typeof ZOOM;

const BAR: Record<string, string> = {
  planned: "border-[#d6d6d0] bg-white text-foreground",
  active: "border-[#e2621f] bg-gradient-to-b from-[#ff8a50] to-[#f25812] text-white",
  blocked: "border-[#e5a3a0] bg-[#fdecec] text-[#b42318]",
  done: "border-[#bfe3cc] bg-[#e6f6ec] text-[#15803d] opacity-70",
  dropped: "border-[#e2e2dd] bg-[#f4f4f1] text-[#8a8a82] line-through opacity-60",
};
const ENV_DOT: Record<string, string> = { planned: "#a1a19a", beta: "#2f5bd3", production: "#15803d", rolled_back: "#b42318" };

type Drag = { id: string; mode: "move" | "start" | "end"; x0: number; start: string; end: string };

/**
 * One lane per track, chapter bars by status, release diamonds, a today
 * line. Drag a bar to move it, drag an edge to resize; dropping asks for a
 * one-line reason (required when a passed date moves). Mobile shows a list
 * grouped by week instead.
 */
export function Timeline({ slug, today, tracks, chapters, releases }: { slug: string; today: string; tracks: TLTrack[]; chapters: TLChapter[]; releases: TLRelease[] }) {
  const router = useRouter();
  const [zoom, setZoom] = useState<Zoom>("month");
  const [from, setFrom] = useState(() => addDays(monday(today), -7));
  const [open, setOpen] = useState<TLChapter | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [delta, setDelta] = useState(0);
  const [pendingMove, setPendingMove] = useState<{ ch: TLChapter; start: string; end: string } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, start] = useTransition();
  const moved = useRef(false);

  const { days, px } = ZOOM[zoom];
  const to = addDays(from, days);
  const width = days * px;
  const x = (d: string) => diff(from, d) * px;
  const byId = useMemo(() => new Map(chapters.map((c) => [c.id, c])), [chapters]);

  const lanes = [...tracks.map((t) => ({ id: t.id, name: t.name, color: t.color })), ...(chapters.some((c) => !c.trackId) || releases.some((r) => !r.trackId) ? [{ id: "", name: "No track", color: "#64748B" }] : [])];
  const dated = chapters.filter((c) => c.start && c.end);
  // Overlapping chapters in one lane stack in rows instead of hiding each other.
  const rowOf = new Map<string, number>();
  const rowsIn = new Map<string, number>();
  for (const l of lanes) {
    const ends: string[] = [];
    for (const c of dated.filter((c) => (c.trackId ?? "") === l.id).sort((a, b) => a.start!.localeCompare(b.start!))) {
      let r = ends.findIndex((e) => e < c.start!);
      if (r === -1) r = ends.length;
      ends[r] = c.end!;
      rowOf.set(c.id, r);
    }
    rowsIn.set(l.id, Math.max(1, ends.length));
  }
  const filled = new Set([...dated.map((c) => c.trackId ?? ""), ...releases.filter((r) => r.day).map((r) => r.trackId ?? "")]);
  // A track with nothing on it stays as a thin row, so the lanes with work are easy to read.
  const laneH = (id: string) => (filled.has(id) ? 16 + (rowsIn.get(id) ?? 1) * 46 : 34);
  const undated = chapters.filter((c) => !(c.start && c.end) && c.status !== "dropped");

  const weeks: string[] = [];
  for (let d = monday(from); d < to; d = addDays(d, 7)) weeks.push(d);

  const spanOf = (c: TLChapter) => {
    let s = c.start!;
    let e = c.end!;
    if (drag?.id === c.id) {
      if (drag.mode !== "end") s = addDays(drag.start, delta);
      if (drag.mode !== "start") e = addDays(drag.end, delta);
      if (e < s) {
        if (drag.mode === "start") s = e;
        else e = s;
      }
    }
    return { s, e };
  };

  const late = (c: TLChapter, s: string) => c.dependsOn.some((d) => {
    const dep = byId.get(d);
    return dep && dep.status !== "done" && dep.end && dep.end >= s;
  });

  const begin = (e: React.PointerEvent, c: TLChapter, mode: Drag["mode"]) => {
    moved.current = false;
    if (c.status === "done" || c.status === "dropped") return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    moved.current = false;
    setDrag({ id: c.id, mode, x0: e.clientX, start: c.start!, end: c.end! });
    setDelta(0);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const d = Math.round((e.clientX - drag.x0) / px);
    if (d !== delta) {
      moved.current = moved.current || d !== 0;
      setDelta(d);
    }
  };
  const end = () => {
    if (!drag) return;
    const c = byId.get(drag.id)!;
    const { s, e } = spanOf(c);
    setDrag(null);
    setDelta(0);
    if (s !== c.start || e !== c.end) {
      setReason("");
      setPendingMove({ ch: c, start: s, end: e });
    }
  };
  const passed = pendingMove ? (pendingMove.ch.start! < today && pendingMove.start !== pendingMove.ch.start) || (pendingMove.ch.end! < today && pendingMove.end !== pendingMove.ch.end) : false;

  const save = () =>
    start(async () => {
      if (!pendingMove) return;
      const r = await moveChapterAction(slug, pendingMove.ch.id, pendingMove.start, pendingMove.end, reason);
      (r.ok ? toast.success : toast.error)(r.message);
      if (r.ok) {
        setPendingMove(null);
        router.refresh();
      }
    });

  const header = (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Earlier" className="crm-btn crm-btn-secondary crm-btn-sm crm-btn-icon" onClick={() => setFrom(addDays(from, -28))}>
          <ChevronLeftIcon />
        </button>
        <button type="button" className="crm-btn crm-btn-secondary crm-btn-sm" onClick={() => setFrom(addDays(monday(today), -7))}>
          Today
        </button>
        <button type="button" aria-label="Later" className="crm-btn crm-btn-secondary crm-btn-sm crm-btn-icon" onClick={() => setFrom(addDays(from, 28))}>
          <ChevronRightIcon />
        </button>
      </div>
      <span className="text-[0.8125rem] text-muted-foreground">
        {fmt(from, { day: "numeric", month: "short" })} to {fmt(addDays(to, -1), { day: "numeric", month: "short", year: "numeric" })}
      </span>
      <div className="ml-auto hidden rounded-[8px] border border-border bg-white p-0.5 md:flex" role="group" aria-label="Zoom">
        {(["month", "quarter"] as const).map((z) => (
          <button key={z} type="button" aria-pressed={zoom === z} onClick={() => setZoom(z)} className={cn("h-7 rounded-[6px] px-3 text-[0.8125rem] font-medium", zoom === z ? "bg-[#fff1e9] text-[#b93f08]" : "text-muted-foreground hover:text-foreground")}>
            {z === "month" ? "Month" : "Quarter"}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div>
      {header}

      {/* Desktop: lanes */}
      <div className="crm-card hidden overflow-hidden md:block">
        <div className="flex">
          <div className="w-40 shrink-0 border-r border-[var(--crm-line)] bg-[#fafaf8]">
            <div className="h-12 border-b border-[var(--crm-line)]" />
            {lanes.map((l) => (
              <div key={l.id} style={{ height: laneH(l.id) }} className="flex items-center gap-2 border-b border-[var(--crm-line)] px-3 text-[0.8125rem] font-medium last:border-b-0">
                <span className="size-2 shrink-0 rounded-full" style={{ background: l.color }} />
                <span className={cn("truncate", !filled.has(l.id) && "text-muted-foreground")}>{l.name}</span>
              </div>
            ))}
          </div>
          <div className="min-w-0 flex-1 overflow-x-auto" onPointerMove={onMove} onPointerUp={end} onPointerCancel={end}>
            <div className="relative select-none" style={{ width }}>
              <div className="relative h-12 border-b border-[var(--crm-line)]">
                {weeks.map((w) => {
                  const first = Number(w.slice(8)) <= 7;
                  return (
                    <div key={w} className="absolute top-0 h-full border-l border-[var(--crm-line)] pl-1.5" style={{ left: Math.max(0, x(w)) }}>
                      {first || w === weeks[0] ? <span className="block pt-1 text-[0.6875rem] font-semibold">{fmt(w, { month: "short", year: "numeric" })}</span> : <span className="block pt-1 text-[0.6875rem]">&nbsp;</span>}
                      <span className="num block text-[0.6875rem] text-muted-foreground">{fmt(w, { day: "numeric" })}</span>
                    </div>
                  );
                })}
              </div>
              {lanes.map((l) => (
                <div key={l.id} style={{ height: laneH(l.id) }} className="relative border-b border-[var(--crm-line)] last:border-b-0">
                  {weeks.map((w) => (
                    <div key={w} className="absolute inset-y-0 border-l border-[#f3f3f0]" style={{ left: Math.max(0, x(w)) }} />
                  ))}
                  {dated
                    .filter((c) => (c.trackId ?? "") === l.id)
                    .map((c) => {
                      const { s, e } = spanOf(c);
                      if (e < from || s >= to) return null;
                      const left = x(s);
                      const w = (diff(s, e) + 1) * px;
                      const warn = late(c, s);
                      const editable = c.status !== "done" && c.status !== "dropped";
                      return (
                        <div
                          key={c.id}
                          role="button"
                          tabIndex={0}
                          title={`${c.code ? `${c.code} ` : ""}${c.title} · ${s} to ${e}${warn ? " · starts before a chapter it depends on ends" : ""}`}
                          onPointerDown={(ev) => begin(ev, c, "move")}
                          onClick={() => {
                            if (!moved.current) setOpen(c);
                          }}
                          onKeyDown={(ev) => ev.key === "Enter" && setOpen(c)}
                          className={cn(
                            "absolute flex h-10 items-center gap-1.5 overflow-hidden rounded-[8px] border px-2 text-[0.75rem] font-medium shadow-[var(--crm-shadow)]",
                            BAR[c.status] ?? BAR.planned,
                            editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                            drag?.id === c.id && "z-10 ring-2 ring-[#f25812]/50",
                            c.status === "blocked" && "bg-[repeating-linear-gradient(-45deg,#fdecec_0_6px,#fbdcdc_6px_12px)]",
                          )}
                          style={{ left, width: Math.max(w, px * 2), top: 8 + (rowOf.get(c.id) ?? 0) * 46, zIndex: 2 }}
                        >
                          {editable ? <span onPointerDown={(ev) => begin(ev, c, "start")} className="absolute inset-y-0 left-0 w-2 cursor-ew-resize" aria-hidden /> : null}
                          {warn ? <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-[#b42318] text-[0.625rem] font-bold text-white">!</span> : null}
                          <span className="truncate">
                            {c.code ? <span className="mr-1 opacity-70">{c.code}</span> : null}
                            {c.title}
                          </span>
                          {c.total ? <span className="num ml-auto shrink-0 opacity-80">{c.done}/{c.total}</span> : null}
                          {editable ? <span onPointerDown={(ev) => begin(ev, c, "end")} className="absolute inset-y-0 right-0 w-2 cursor-ew-resize" aria-hidden /> : null}
                        </div>
                      );
                    })}
                  {releases
                    .filter((r) => (r.trackId ?? "") === l.id && r.day && r.day >= from && r.day < to)
                    .map((r) => (
                      <div key={r.id} className="group absolute bottom-0.5 -translate-x-1/2" style={{ left: x(r.day!) + px / 2 }} title={`${r.version} · ${r.env.replace("_", " ")}${r.merchantLine ? ` · ${r.merchantLine}` : ""}`}>
                        <span className="block size-2.5 rotate-45 rounded-[2px] border border-white" style={{ background: ENV_DOT[r.env] ?? "#a1a19a" }} />
                      </div>
                    ))}
                </div>
              ))}
              {today >= from && today < to ? (
                <div className="pointer-events-none absolute inset-y-0 z-0 w-px bg-[#f25812]/70" style={{ left: x(today) + px / 2 }}>
                  <span className="absolute -left-[18px] top-0 rounded-b-[4px] bg-[#f25812] px-1 text-[0.5625rem] font-bold uppercase text-white">Today</span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
        <p className="border-t border-[var(--crm-line)] px-3 py-2 text-[0.6875rem] text-muted-foreground">
          Drag a bar to move it, drag its edge to change the length. Diamonds are releases: green production, blue beta, red rolled back.
        </p>
      </div>

      {/* Mobile: a list by week */}
      <MobileList chapters={dated} today={today} onOpen={setOpen} />

      {undated.length ? (
        <section className="crm-card mt-3 px-5 py-4">
          <h2 className="text-[0.9375rem] font-semibold">No dates yet · {undated.length}</h2>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {undated.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => setOpen(c)} className={cn("rounded-[8px] border px-2.5 py-1 text-[0.8125rem]", BAR[c.status] ?? BAR.planned)}>
                  {c.code ? <span className="mr-1 opacity-70">{c.code}</span> : null}
                  {c.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogContent className="max-h-[88vh] max-w-xl overflow-y-auto">
          {open ? (
            <>
              <DialogHeader>
                <DialogTitle className="text-[1.0625rem] font-semibold">
                  {open.code ? <span className="mr-1.5 text-muted-foreground">{open.code}</span> : null}
                  {open.title}
                </DialogTitle>
                <DialogDescription className="text-[0.8125rem] text-muted-foreground">
                  {open.status.replace("_", " ")}
                  {open.start ? ` · ${fmt(open.start, { day: "numeric", month: "short" })} to ${fmt(open.end ?? open.start, { day: "numeric", month: "short" })}` : " · no dates yet"}
                  {open.total ? ` · ${open.done} of ${open.total} tasks` : ""}
                  {open.decisionLevel ? ` · ${open.decisionLevel}${open.ownerApproved ? " approved" : ""}` : ""}
                </DialogDescription>
              </DialogHeader>
              {open.goal ? <p className="text-[0.875rem]">{open.goal}</p> : null}
              {open.dropReason ? <p className="text-[0.8125rem] text-[#8a8a82]">Dropped: {open.dropReason}</p> : null}
              <section>
                <h3 className="mb-1 text-[0.8125rem] font-semibold">Tasks</h3>
                {open.tasks.length ? (
                  <ul className="space-y-1">
                    {open.tasks.map((t) => (
                      <li key={t.id} className="flex items-start gap-2 text-[0.8125rem]">
                        <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[4px] border text-[0.625rem] font-bold", t.status === "done" ? "border-[#d94a0b] bg-[#f25812] text-white" : "border-[#cfcfca]")}>{t.status === "done" ? "✓" : ""}</span>
                        <span className={cn("flex-1", (t.status === "done" || t.status === "dropped") && "text-muted-foreground", t.status === "dropped" && "line-through")}>
                          {t.title}
                          <span className="block text-[0.6875rem] text-muted-foreground">{[t.status === "in_progress" ? "In progress" : t.status === "blocked" ? "Blocked" : null, t.assignee, t.doneOn ? `done ${fmt(t.doneOn, { day: "numeric", month: "short" })}` : null].filter(Boolean).join(" · ")}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[0.8125rem] text-muted-foreground">No tasks yet.</p>
                )}
              </section>
              {open.notes.length ? (
                <section>
                  <h3 className="mb-1 text-[0.8125rem] font-semibold">Notes</h3>
                  <ul className="space-y-1.5">
                    {open.notes.map((n, i) => (
                      <li key={i} className="text-[0.8125rem]">
                        <span className="font-medium">{n.title}</span>
                        {n.body ? <span className="block whitespace-pre-wrap text-muted-foreground">{n.body}</span> : null}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <a href={`/dashboard/workspaces/${slug}/roadmap?tab=chapters`} className="text-[0.8125rem] font-medium text-[var(--crm-accent-ink)] hover:underline">
                Open in Chapters
              </a>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={!!pendingMove} onOpenChange={(v) => !v && setPendingMove(null)}>
        <DialogContent className="max-w-md">
          {pendingMove ? (
            <>
              <DialogHeader>
                <DialogTitle className="text-[1.0625rem] font-semibold">Move {pendingMove.ch.code ?? pendingMove.ch.title}?</DialogTitle>
                <DialogDescription className="text-[0.8125rem] text-muted-foreground">
                  {fmt(pendingMove.ch.start!, { day: "numeric", month: "short" })} to {fmt(pendingMove.ch.end!, { day: "numeric", month: "short" })} becomes{" "}
                  <span className="font-semibold text-foreground">
                    {fmt(pendingMove.start, { day: "numeric", month: "short" })} to {fmt(pendingMove.end, { day: "numeric", month: "short" })}
                  </span>
                  .
                </DialogDescription>
              </DialogHeader>
              <label className="block text-[0.8125rem] font-medium">
                Reason {passed ? <span className="text-[#b42318]">(needed: a date that already passed is moving)</span> : <span className="font-normal text-muted-foreground">(optional)</span>}
                <input autoFocus className="crm-field mt-1" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. waiting for the client's file" maxLength={300} />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" className="crm-btn crm-btn-secondary" onClick={() => setPendingMove(null)}>
                  Cancel
                </button>
                <button type="button" className="crm-btn crm-btn-primary" disabled={busy || (passed && !reason.trim())} onClick={save}>
                  Move
                </button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MobileList({ chapters, today, onOpen }: { chapters: TLChapter[]; today: string; onOpen: (c: TLChapter) => void }) {
  const groups = new Map<string, TLChapter[]>();
  for (const c of [...chapters].sort((a, b) => a.start!.localeCompare(b.start!))) {
    const w = monday(c.start!);
    groups.set(w, [...(groups.get(w) ?? []), c]);
  }
  return (
    <div className="space-y-3 md:hidden">
      {[...groups.entries()].map(([w, list]) => (
        <section key={w}>
          <h3 className="mb-1.5 text-[0.75rem] font-semibold text-muted-foreground">
            Week of {fmt(w, { day: "numeric", month: "short" })}
            {w === monday(today) ? <span className="ml-1.5 text-[#f25812]">This week</span> : null}
          </h3>
          <ul className="space-y-1.5">
            {list.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onOpen(c)} className={cn("w-full rounded-[8px] border px-3 py-2 text-left text-[0.8125rem]", BAR[c.status] ?? BAR.planned)}>
                  <span className="font-medium">
                    {c.code ? <span className="mr-1 opacity-70">{c.code}</span> : null}
                    {c.title}
                  </span>
                  <span className="block text-[0.6875rem] opacity-80">
                    {fmt(c.start!, { day: "numeric", month: "short" })} to {fmt(c.end!, { day: "numeric", month: "short" })}
                    {c.total ? ` · ${c.done} of ${c.total} tasks` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!groups.size ? <p className="text-[0.8125rem] text-muted-foreground">No dated chapters yet.</p> : null}
    </div>
  );
}
