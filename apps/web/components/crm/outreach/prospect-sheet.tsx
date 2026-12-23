"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { CallIcon, CheckIcon, MailIcon, MailSendIcon, NoteIcon, PersonIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@kit/ui/sheet";

import { findStoreNowAction, logProspectEventAction, setFollowUpAction, setProspectStatusAction } from "@/app/(app)/dashboard/_crm/outreach-actions";

import type { LeadFindings } from "@/lib/crm/outreach";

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
  lead: LeadFindings | null;
  reviews: ProspectReview[];
};
export type ProspectReview = {
  id: string;
  app: string;
  appHandle: string;
  rating: number | null;
  on: string | null;
  usage: string | null;
  country: string | null;
  body: string | null;
  reply: string | null;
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

const SOURCE: Record<string, string> = { manual: "you", hermes: "Hermes", mcp: "Hermes", email: "email", extension: "Cockpit extension", pipeline: "lead finder" };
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

        {d.reviews.length ? <ReviewSection reviews={d.reviews} /> : null}
        {d.lead ? <LeadSection lead={d.lead} pending={pending} onFind={() => run(() => findStoreNowAction(d.id))} /> : null}

        <section className="grid grid-cols-1 gap-3 border-b border-[var(--crm-line)] px-5 py-4 sm:grid-cols-2">
          <div>
            <h3 className="mb-1.5 text-[0.8125rem] font-semibold">Status</h3>
            <select
              aria-label="Status"
              className="crm-field"
              value={statusOf(d.status).id}
              disabled={pending}
              onChange={(e) => {
                const v = e.target.value;
                run(() => setProspectStatusAction(d.id, v));
              }}
            >
              {STATUS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <h3 className="mb-1.5 text-[0.8125rem] font-semibold">Next follow-up</h3>
            <DatePicker value={d.nextFollowUp ?? ""} min={dhakaDay()} placeholder="None" aria-label="Next follow-up" onChange={(v) => run(() => setFollowUpAction(d.id, v))} />
          </div>
        </section>

        <section className="border-b border-[var(--crm-line)] px-5 py-4">
          <h3 className="mb-2 text-[0.8125rem] font-semibold">Add to the history</h3>
          <select aria-label="What happened" className="crm-field mb-2 w-56" value={kind} onChange={(e) => setKind(e.target.value as (typeof KINDS)[number]["id"])}>
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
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
            <DatePicker value={day} max={dhakaDay()} onChange={setDay} required aria-label="Day" className="w-48" />
            <TimePicker value={time} onChange={setTime} aria-label="Time" className="w-40" />
            <button
              type="button"
              disabled={pending}
              className="crm-btn crm-btn-primary ml-auto"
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

const STAGE_TONE: Record<string, string> = {
  enriched: "bg-[#e6f6ec] text-[#15803d]",
  check: "bg-[#fff6e5] text-[#a16207]",
  customer: "bg-[#e8f4fd] text-[#0369a1]",
  no_site: "bg-[#f0f0ec] text-[#8a8a82]",
};
const NETWORK: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", pinterest: "Pinterest", linkedin: "LinkedIn", x: "X" };

/** What the lead finder found on the store's own site. */
function LeadSection({ lead, pending, onFind }: { lead: LeadFindings; pending: boolean; onFind: () => void }) {
  const canRun = ["collected", "needs_search", "no_site"].includes(lead.stage);
  return (
    <section className="border-b border-[var(--crm-line)] px-5 py-4 text-[0.8125rem]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-semibold">Lead finder</h3>
        <span className="flex items-center gap-2">
          {canRun ? (
            <button type="button" disabled={pending} onClick={onFind} className="crm-btn crm-btn-secondary crm-btn-sm">
              {pending ? "Looking…" : lead.stage === "no_site" ? "Try again" : "Find store now"}
            </button>
          ) : null}
          <span className={cn("rounded-[5px] px-2 py-0.5 text-[0.75rem] font-semibold", STAGE_TONE[lead.stage] ?? "bg-[#f0f0ec] text-[#57574f]")}>{lead.stageLabel}</span>
        </span>
      </div>
      {lead.stage === "collected" || lead.stage === "enriching" ? <p className="text-muted-foreground">Waiting in line. The lead finder looks up each new store a minute or two after it is collected.</p> : null}
      {lead.why ? <p className="mb-2 text-[#a16207]">{lead.why}</p> : null}
      <dl className="grid gap-1.5">
        {lead.domain ? (
          <div>
            <dt className="inline text-muted-foreground">Store </dt>
            <dd className="inline">
              <a href={`https://${lead.domain}`} target="_blank" rel="noreferrer" className="hover:underline">{lead.domain}</a>
              {lead.myshopify ? <span className="text-muted-foreground"> · {lead.myshopify}</span> : null}
            </dd>
          </div>
        ) : null}
        {lead.emails.length ? (
          <div>
            <dt className="inline text-muted-foreground">Emails on the site </dt>
            <dd className="inline">{lead.emails.map((e) => `${e.email}${e.ok ? "" : " (no mail server)"}`).join(", ")}</dd>
          </div>
        ) : lead.domain ? (
          <div className="text-muted-foreground">No email written on the site.</div>
        ) : null}
        {lead.socials.length ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <dt className="text-muted-foreground">Social </dt>
            {lead.socials.map((s) => (
              <dd key={s.network}>
                <a href={s.url} target="_blank" rel="noreferrer" className="rounded-[5px] bg-[#f4f1ec] px-1.5 py-0.5 hover:underline">{NETWORK[s.network] ?? s.network}</a>
              </dd>
            ))}
          </div>
        ) : null}
        {lead.fitmentApps.length ? (
          <div>
            <dt className="inline text-muted-foreground">Already uses </dt>
            <dd className="inline">{lead.fitmentApps.join(", ")}</dd>
          </div>
        ) : null}
        {lead.products ? (
          <div>
            <dt className="inline text-muted-foreground">Sells </dt>
            <dd className="inline">{lead.products}</dd>
          </div>
        ) : null}
        {lead.speed != null ? (
          <div>
            <dt className="inline text-muted-foreground">Mobile speed </dt>
            <dd className={cn("num inline font-medium", lead.speed < 50 ? "text-[#b42318]" : lead.speed < 90 ? "text-[#a16207]" : "text-[#15803d]")}>{lead.speed}/100</dd>
          </div>
        ) : null}
        {lead.domainLine ? (
          <div>
            <dt className="inline text-muted-foreground">Domain </dt>
            <dd className="inline">{lead.domainLine}</dd>
          </div>
        ) : null}
        {lead.tech.length ? (
          <div>
            <dt className="inline text-muted-foreground">Runs on </dt>
            <dd className="inline">{lead.tech.join(", ")}</dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}

/** The App Store review(s) this lead came from, shown first. */
function ReviewSection({ reviews }: { reviews: ProspectReview[] }) {
  return (
    <section className="border-b border-[var(--crm-line)] bg-[#fcfbf9] px-5 py-4 text-[0.8125rem]">
      <h3 className="mb-2 font-semibold">{reviews.length === 1 ? "Where this lead came from" : `Where this lead came from (${reviews.length} reviews)`}</h3>
      <div className="grid gap-3">
        {reviews.map((r) => (
          <article key={r.id}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <a href={`https://apps.shopify.com/${r.appHandle}/reviews`} target="_blank" rel="noreferrer" className="font-medium hover:underline">Review of {r.app}</a>
              {r.rating != null ? <span className={cn("font-semibold", r.rating <= 2 ? "text-[#b42318]" : r.rating === 3 ? "text-[#a16207]" : "text-[#15803d]")}>{"★".repeat(r.rating)}<span className="text-[#d9d1c5]">{"★".repeat(5 - r.rating)}</span></span> : null}
              <span className="text-muted-foreground">{[r.on ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${r.on}T12:00:00Z`)) : null, r.usage, r.country].filter(Boolean).join(" · ")}</span>
            </div>
            {r.body ? <p className="mt-1 whitespace-pre-line">{r.body}</p> : <p className="mt-1 text-muted-foreground">No text, stars only.</p>}
            {r.reply ? <p className="mt-1.5 border-l-2 border-[var(--crm-line)] pl-2 text-muted-foreground">Developer replied: {r.reply}</p> : null}
          </article>
        ))}
      </div>
    </section>
  );
}
