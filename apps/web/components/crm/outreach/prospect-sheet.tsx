"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { CallIcon, CheckIcon, MailIcon, MailSendIcon, NoteIcon, PersonIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@kit/ui/sheet";

import { logProspectEventAction, setFollowUpAction, setProspectStatusAction } from "@/app/(app)/dashboard/_crm/outreach-actions";

import { DatePicker, TimePicker } from "../pickers";

export type ProspectEvent = {
  id: string;
  kind: string;
  direction: string | null;
  subject: string | null;
  body: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  at: string;
  source: string;
};
export type ProspectDetail = {
  id: string;
  name: string;
  contactName: string | null;
  email: string | null;
  website: string | null;
  linkedin: string | null;
  channel: string;
  status: string;
  priority: string;
  value: number | null;
  source: string | null;
  workspace: string;
  nextFollowUp: string | null;
  followUps: number;
  events: ProspectEvent[];
};

const STATUS: { id: string; label: string; className: string }[] = [
  { id: "draft", label: "To contact", className: "bg-[#f0f0ec] text-[#57574f]" },
  { id: "sent", label: "Contacted", className: "bg-[#e8f4fd] text-[#0369a1]" },
  { id: "replied", label: "Replied", className: "bg-[#fff6e5] text-[#a16207]" },
  { id: "interested", label: "Interested", className: "bg-[#fff1e9] text-[#b93f08]" },
  { id: "won", label: "Won", className: "bg-[#e6f6ec] text-[#15803d]" },
  { id: "lost", label: "Lost", className: "bg-[#fdecec] text-[#b42318]" },
  { id: "ghosted", label: "No answer", className: "bg-[#f0f0ec] text-[#8a8a82]" },
];
const statusOf = (id: string | null) => STATUS.find((s) => s.id === (id === "opened" ? "sent" : id)) ?? STATUS[0]!;

const KINDS = [
  { id: "sent", label: "We sent" },
  { id: "reply", label: "They replied" },
  { id: "followup", label: "Follow-up" },
  { id: "call", label: "Call" },
  { id: "note", label: "Note" },
] as const;

const SOURCE: Record<string, string> = { manual: "you", hermes: "Hermes", mcp: "Hermes", email: "email" };
const dhakaDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
const dhakaTime = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }).format(new Date(iso));

/** A prospect's sheet: contact, status, next follow-up, and the full history as a timeline. */
export function ProspectSheet({ detail: d, closeHref }: { detail: ProspectDetail; closeHref: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<(typeof KINDS)[number]["id"]>("sent");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [day, setDay] = useState(dhakaDay());
  const [time, setTime] = useState(dhakaTime());
  const st = statusOf(d.status);

  const run = (fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      (r.ok ? toast.success : toast.error)(r.message);
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });

  return (
    <Sheet open onOpenChange={(v) => !v && router.push(closeHref, { scroll: false })}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[560px]">
        <SheetHeader className="border-b border-[var(--crm-line)] px-5 pb-4 pt-5">
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#fff1e9] text-[0.875rem] font-semibold text-[#b93f08]">{d.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("")}</span>
            <div className="min-w-0 flex-1">
              <SheetTitle className="truncate text-[1.125rem] font-semibold">{d.name}</SheetTitle>
              <SheetDescription className="text-[0.8125rem] text-muted-foreground">
                {[d.contactName !== d.name ? d.contactName : null, d.workspace, d.source].filter(Boolean).join(" · ")}
              </SheetDescription>
            </div>
            <span className={cn("mr-8 shrink-0 rounded-[5px] px-2 py-1 text-[0.75rem] font-semibold", st.className)}>{st.label}</span>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[0.8125rem]">
            {d.email ? (
              <div className="col-span-2 flex items-center gap-2">
                <MailIcon className="size-4 text-muted-foreground" />
                <a href={`mailto:${d.email}`} className="truncate text-[var(--crm-accent-ink)] hover:underline">{d.email}</a>
              </div>
            ) : null}
            {d.website ? (
              <div className="truncate">
                <dt className="inline text-muted-foreground">Site </dt>
                <dd className="inline"><a href={d.website.startsWith("http") ? d.website : `https://${d.website}`} target="_blank" rel="noreferrer" className="hover:underline">{d.website.replace(/^https?:\/\//, "")}</a></dd>
              </div>
            ) : null}
            {d.value ? (
              <div>
                <dt className="inline text-muted-foreground">Value </dt>
                <dd className="num inline font-medium">${d.value.toLocaleString("en-US")}</dd>
              </div>
            ) : null}
            <div>
              <dt className="inline text-muted-foreground">Follow-ups </dt>
              <dd className="num inline">{d.followUps}</dd>
            </div>
          </dl>
        </SheetHeader>

        <section className="space-y-3 border-b border-[var(--crm-line)] px-5 py-4">
          <div>
            <h3 className="mb-1.5 text-[0.8125rem] font-semibold">Status</h3>
            <div className="flex flex-wrap gap-1.5">
              {STATUS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  disabled={pending}
                  aria-pressed={statusOf(d.status).id === s.id}
                  onClick={() => run(() => setProspectStatusAction(d.id, s.id))}
                  className={cn(
                    "h-8 rounded-[7px] border px-2.5 text-[0.8125rem] font-medium transition-colors",
                    statusOf(d.status).id === s.id ? cn(s.className, "border-transparent ring-2 ring-[#f25812]/40") : "border-border bg-white text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[0.8125rem] font-semibold">Next follow-up</span>
            <DatePicker small value={d.nextFollowUp ?? ""} min={dhakaDay()} placeholder="None" aria-label="Next follow-up" className="w-56" onChange={(v) => run(() => setFollowUpAction(d.id, v))} />
          </div>
        </section>

        <section className="border-b border-[var(--crm-line)] px-5 py-4">
          <h3 className="mb-2 text-[0.8125rem] font-semibold">Add to the history</h3>
          <div className="mb-2 flex flex-wrap gap-1 rounded-[8px] border border-border bg-[#fafaf8] p-0.5" role="group" aria-label="What happened">
            {KINDS.map((k) => (
              <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)} className={cn("h-7 flex-1 rounded-[6px] px-2 text-[0.8125rem] font-medium", kind === k.id ? "bg-white text-foreground shadow-[var(--crm-shadow)]" : "text-muted-foreground")}>
                {k.label}
              </button>
            ))}
          </div>
          {kind === "sent" || kind === "reply" || kind === "followup" ? (
            <input aria-label="Subject" className="crm-field mb-2" placeholder="Subject (optional)" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} />
          ) : null}
          <textarea
            aria-label="What was said"
            className="crm-field"
            rows={3}
            maxLength={5000}
            placeholder={kind === "reply" ? "Paste what they wrote" : kind === "note" ? "What you learned or decided" : "What you wrote or said"}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <DatePicker small value={day} max={dhakaDay()} onChange={setDay} required aria-label="Day" className="w-48" />
            <TimePicker small value={time} onChange={setTime} aria-label="Time" className="w-40" />
            <button
              type="button"
              disabled={pending}
              className="crm-btn crm-btn-primary crm-btn-sm ml-auto"
              onClick={() =>
                run(
                  () => logProspectEventAction(d.id, { kind, subject, body, day, time }),
                  () => {
                    setSubject("");
                    setBody("");
                  },
                )
              }
            >
              Add
            </button>
          </div>
        </section>

        <section className="px-5 py-4">
          <h3 className="mb-3 text-[0.8125rem] font-semibold">Timeline</h3>
          {d.events.length ? (
            <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-[var(--crm-line)]">
              {d.events.map((e) => (
                <TimelineRow key={e.id} e={e} />
              ))}
            </ol>
          ) : (
            <p className="text-[0.8125rem] text-muted-foreground">Nothing yet. Log the first message above.</p>
          )}
        </section>
      </SheetContent>
    </Sheet>
  );
}

function TimelineRow({ e }: { e: ProspectEvent }) {
  if (e.kind === "status") {
    const to = statusOf(e.toStatus);
    return (
      <li className="relative flex items-center gap-3 pl-0">
        <span className="z-[1] flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-white">
          <CheckIcon className="size-3.5 text-muted-foreground" />
        </span>
        <span className="text-[0.8125rem] text-muted-foreground">
          Status {e.fromStatus ? <>{statusOf(e.fromStatus).label} → </> : null}
          <span className={cn("rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-semibold", to.className)}>{to.label}</span>
          {e.body ? <span className="block text-[0.75rem]">{e.body}</span> : null}
          <span className="block text-[0.6875rem] text-[var(--crm-faint)]">{when(e.at)} · {SOURCE[e.source] ?? e.source}</span>
        </span>
      </li>
    );
  }
  const theirs = e.direction === "in";
  const Icon = e.kind === "call" || e.kind === "meeting" ? CallIcon : e.kind === "note" ? NoteIcon : theirs ? MailIcon : e.direction === "out" ? MailSendIcon : PersonIcon;
  const title = { sent: "We sent", followup: "We followed up", reply: "They replied", call: "Call", meeting: "Meeting", note: "Note" }[e.kind] ?? e.kind;
  return (
    <li className="relative flex gap-3">
      <span className={cn("z-[1] flex size-7 shrink-0 items-center justify-center rounded-full", theirs ? "bg-[#e8f4fd] text-[#0369a1]" : e.direction === "out" ? "bg-[#fff1e9] text-[#b93f08]" : "bg-[#f0f0ec] text-[#57574f]")}>
        <Icon className="size-3.5" />
      </span>
      <div className={cn("min-w-0 flex-1 rounded-[10px] border px-3 py-2.5", theirs ? "border-[#cfe6f7] bg-[#f6fbfe]" : "border-[var(--crm-line)] bg-white")}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-[0.8125rem] font-semibold">{title}</span>
          <span className="text-[0.6875rem] text-[var(--crm-faint)]">{when(e.at)} · {SOURCE[e.source] ?? e.source}</span>
        </div>
        {e.subject ? <p className="mt-0.5 text-[0.8125rem] font-medium">{e.subject}</p> : null}
        {e.body ? <p className="mt-1 whitespace-pre-wrap text-[0.8125rem] leading-relaxed text-[var(--crm-ink-2)]">{e.body}</p> : null}
      </div>
    </li>
  );
}
