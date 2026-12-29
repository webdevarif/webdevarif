"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { CallIcon, CheckIcon, LinkIcon, MailIcon, MailSendIcon, NoteIcon, PersonIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@kit/ui/sheet";

import {
  decideDraftAction,
  discardManualDraftAction,
  findStoreNowAction,
  logProspectEventAction,
  optOutAction,
  pasteLinksAction,
  rewriteDraftAction,
  saveDraftAction,
  saveManualDraftAction,
  sendManualNowAction,
  sendProspectNowAction,
  setFollowUpAction,
  setProspectKindAction,
  setProspectStatusAction,
} from "@/app/(app)/dashboard/_crm/outreach-actions";

import type { LeadFindings, ManualView } from "@/lib/crm/outreach";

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
export type ProspectDetail = ManualView & {
  id: string;
  name: string;
  country: string | null;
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
  /** The workspace mailbox that would send this draft, if one is connected. */
  mailbox: { email: string; mode: string } | null;
  sent: { at: string; from: string } | null;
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
              <div className="flex min-w-0 items-center gap-1.5">
                <SheetTitle className="truncate text-[1.125rem] font-semibold">{d.name}</SheetTitle>
                <a
                  href={googleSearchUrl(d.name, d.country)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Search Google for ${d.name}`}
                  title={`Search Google for "${d.name}"${d.country ? ` ${d.country}` : ""}`}
                  className="flex size-7 shrink-0 items-center justify-center rounded-[7px] border border-[var(--crm-line)] bg-white hover:bg-[#fff1e9]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/google.svg" alt="" className="size-3.5" />
                </a>
              </div>
              <SheetDescription className="text-[0.8125rem] text-muted-foreground">
                {[d.contactName !== d.name ? d.contactName : null, d.workspace, d.source].filter(Boolean).join(" · ")}
              </SheetDescription>
            </div>
            <span className="mr-8 flex shrink-0 flex-col items-end gap-1">
              <span className={cn("rounded-[5px] px-2 py-1 text-[0.75rem] font-semibold", st.className)}>{st.label}</span>
              {d.kind === "winback" ? <span className="rounded-[5px] bg-[#e8f4fd] px-2 py-0.5 text-[0.6875rem] font-semibold text-[#0369a1]">Win-back</span> : null}
            </span>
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

        {d.optOut ? (
          <div className="border-b border-[#f5c2c0] bg-[#fdecec] px-5 py-3 text-[0.8125rem] text-[#b42318]">
            <span className="font-semibold">Do not contact. </span>
            {d.optOut.reason}
            {/[.!?]$/.test(d.optOut.reason) ? " " : ". "}
            {d.optOut.scope === "domain" ? "Nobody at this company or store gets mail from the CRM again." : "This address gets no mail from the CRM again."}
          </div>
        ) : null}
        {d.reviews.length ? <ReviewSection reviews={d.reviews} /> : null}
        {d.lead?.fit ? <FitSection lead={d.lead} pending={pending} onRewrite={() => run(() => rewriteDraftAction(d.id))} /> : null}
        {d.lead?.draft ? (
          <DraftSection
            key={`${d.lead.draft.subject}|${d.lead.draft.body.length}`}
            stage={d.lead.stage}
            draft={d.lead.draft}
            winback={d.kind === "winback"}
            meta={d.draftMeta}
            to={d.email}
            mailbox={d.mailbox}
            sent={d.sent}
            pending={pending}
            onSend={() => run(() => sendProspectNowAction(d.id))}
            onSave={(subject, body) => run(() => saveDraftAction(d.id, subject, body))}
            onDecide={(x) => run(() => decideDraftAction(d.id, x))}
          />
        ) : null}
        {!d.optOut && d.status !== "lost" && d.email && (d.manual || (d.status === "draft" ? !d.lead?.draft : true)) ? (
          <ManualSection
            key={d.manual ? `${d.manual.at}` : "none"}
            d={d}
            pending={pending}
            onSave={(v, done) => run(() => saveManualDraftAction(d.id, v), done)}
            onSend={() => run(() => sendManualNowAction(d.id))}
            onDiscard={() => run(() => discardManualDraftAction(d.id))}
          />
        ) : null}
        {d.lead ? <LeadSection lead={d.lead} pending={pending} onFind={() => run(() => findStoreNowAction(d.id))} onPaste={(text, done) => run(() => pasteLinksAction(d.id, text), done)} /> : null}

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

        <TypeSection d={d} pending={pending} onKind={(k) => run(() => setProspectKindAction(d.id, k))} onOptOut={(reason, done) => run(() => optOutAction(d.id, reason), done)} />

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
  drafted: "bg-[#fff1e9] text-[#b93f08]",
  sent: "bg-[#e6f6ec] text-[#15803d]",
  sending: "bg-[#fff6e5] text-[#a16207]",
  send_failed: "bg-[#fdecec] text-[#b42318]",
  approved: "bg-[#e6f6ec] text-[#15803d]",
  not_fit: "bg-[#f0f0ec] text-[#8a8a82]",
  hold: "bg-[#f0f0ec] text-[#8a8a82]",
  rejected: "bg-[#fdecec] text-[#b42318]",
  fit_no_email: "bg-[#fff6e5] text-[#a16207]",
  enriched: "bg-[#e6f6ec] text-[#15803d]",
  check: "bg-[#fff6e5] text-[#a16207]",
  customer: "bg-[#e8f4fd] text-[#0369a1]",
  no_site: "bg-[#f0f0ec] text-[#8a8a82]",
};
const NETWORK: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", pinterest: "Pinterest", linkedin: "LinkedIn", x: "X", threads: "Threads" };

/** Google results for the store name, in quotes, with its country. */
const googleSearchUrl = (name: string, country: string | null) => `https://www.google.com/search?q=${encodeURIComponent(`"${name}"${country ? ` ${country}` : ""}`)}`;

/** A social profile is confirmed when the store's own site links to it. */
const confirmed = (check: string | null) => check == null || /^(pasted, )?linked from the site$/.test(check);

/** What the lead finder found on the store's own site. */
function LeadSection({ lead, pending, onFind, onPaste }: { lead: LeadFindings; pending: boolean; onFind: () => void; onPaste: (text: string, done: () => void) => void }) {
  const canRun = ["collected", "needs_search", "no_site"].includes(lead.stage);
  const canPaste = !["sending", "sent", "send_failed", "approved"].includes(lead.stage);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  return (
    <section className="border-b border-[var(--crm-line)] px-5 py-4 text-[0.8125rem]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-semibold">Lead finder</h3>
        <span className="flex items-center gap-2">
          {canPaste ? (
            <button
              type="button"
              aria-label="Add links by hand"
              title="Add links by hand (website, social, email)"
              aria-expanded={pasting}
              onClick={() => setPasting((v) => !v)}
              className={cn("crm-btn crm-btn-sm px-2.5", pasting ? "crm-btn-primary" : "crm-btn-secondary")}
            >
              <LinkIcon />
            </button>
          ) : null}
          {canRun ? (
            <button type="button" disabled={pending} onClick={onFind} className="crm-btn crm-btn-secondary crm-btn-sm">
              {pending ? "Looking…" : lead.stage === "no_site" ? "Try again" : "Find store now"}
            </button>
          ) : null}
          <span className={cn("rounded-[5px] px-2 py-0.5 text-[0.75rem] font-semibold", STAGE_TONE[lead.stage] ?? "bg-[#f0f0ec] text-[#57574f]")}>{lead.stageLabel}</span>
        </span>
      </div>
      {pasting ? (
        <div className="mb-3 grid gap-2 rounded-[10px] border border-[var(--crm-line)] bg-[#fcfbf9] p-3">
          <label className="grid gap-1.5">
            <span className="font-medium">Paste the store&apos;s links</span>
            <span className="text-muted-foreground">Website, Facebook, Instagram, TikTok, emails… in any order, even copied page text. Each site is opened and checked before it is saved.</span>
            <textarea
              aria-label="Links to add"
              className="crm-field"
              rows={5}
              maxLength={20000}
              autoFocus
              placeholder={"mmxperformance.co.uk\nhttps://www.facebook.com/mmxperformance\ninfo@mmxperformance.co.uk"}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending || text.trim().length < 4}
              className="crm-btn crm-btn-primary crm-btn-sm"
              onClick={() =>
                onPaste(text, () => {
                  setText("");
                  setPasting(false);
                })
              }
            >
              {pending ? "Checking…" : "Check and save"}
            </button>
            <button type="button" className="crm-btn crm-btn-ghost crm-btn-sm" onClick={() => setPasting(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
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
            <dt className="inline text-muted-foreground">Emails </dt>
            <dd className="inline">{lead.emails.map((e) => `${e.email}${e.ok ? "" : " (no mail server)"}${e.pasted ? " (pasted)" : ""}`).join(", ")}</dd>
          </div>
        ) : lead.domain ? (
          <div className="text-muted-foreground">No email written on the site.</div>
        ) : null}
        {lead.socials.length ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <dt className="text-muted-foreground">Social </dt>
            {lead.socials.map((s) => (
              <dd key={s.network}>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  title={s.check ?? "linked from the site"}
                  className={cn("inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 hover:underline", confirmed(s.check) ? "bg-[#f4f1ec]" : "bg-[#fff6e5] text-[#a16207]")}
                >
                  {confirmed(s.check) ? <CheckIcon className="size-3 text-[#15803d]" /> : null}
                  {NETWORK[s.network] ?? s.network}
                </a>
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

const FIT_TONE: Record<string, string> = { good: "bg-[#e6f6ec] text-[#15803d]", maybe: "bg-[#fff6e5] text-[#a16207]", no: "bg-[#f0f0ec] text-[#8a8a82]" };
const FIT_LABEL: Record<string, string> = { good: "Good fit", maybe: "Maybe", no: "Not a fit" };
const SITUATION_LABEL: Record<string, string> = {
  removed: "Removed their vehicle search",
  unhappy: "Unhappy with their app",
  happy: "Happy with their app",
  switched: "Moved to another app",
  uses_other: "Has a vehicle search",
  no_ymm: "No vehicle search",
  customer: "Already a customer",
};

/** The AI's fit check: does this store need GoFitment, and why. */
function FitSection({ lead, pending, onRewrite }: { lead: LeadFindings; pending: boolean; onRewrite: () => void }) {
  const f = lead.fit!;
  return (
    <section className="border-b border-[var(--crm-line)] px-5 py-4 text-[0.8125rem]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-semibold">Fit check</h3>
        <span className="flex items-center gap-2">
          {["sent", "sending"].includes(lead.stage) ? null : (
            <button type="button" disabled={pending} onClick={onRewrite} className="crm-btn crm-btn-secondary crm-btn-sm">
              {pending ? "Working…" : "Check again"}
            </button>
          )}
          <span className={cn("rounded-[5px] px-2 py-0.5 text-[0.75rem] font-semibold", FIT_TONE[f.fit] ?? FIT_TONE.no)}>
            {FIT_LABEL[f.fit] ?? f.fit} · <span className="num">{f.score}</span>/100
          </span>
        </span>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        {f.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {lead.situation ? (
        <p className={cn("mt-2 rounded-[7px] px-2.5 py-1.5", lead.situation.action === "hold" ? "bg-[#f0f0ec]" : "bg-[#fff1e9]")}>
          <span className="font-semibold">{SITUATION_LABEL[lead.situation.kind] ?? lead.situation.kind}. </span>
          {lead.situation.summary}
        </p>
      ) : null}
      {f.currentTool ? <p className="mt-1.5"><span className="text-muted-foreground">Uses now </span>{f.currentTool}</p> : null}
      {f.angle ? <p className="mt-1"><span className="text-muted-foreground">Angle </span>{f.angle}</p> : null}
    </section>
  );
}

/** The email draft in the store's template: preview, edit, approve or reject. */
function DraftSection({
  stage,
  draft,
  winback,
  meta,
  to,
  mailbox,
  sent,
  pending,
  onSend,
  onSave,
  onDecide,
}: {
  stage: string;
  draft: NonNullable<LeadFindings["draft"]>;
  winback: boolean;
  meta: ProspectDetail["draftMeta"];
  to: string | null;
  mailbox: ProspectDetail["mailbox"];
  sent: ProspectDetail["sent"];
  pending: boolean;
  onSend: () => void;
  onSave: (subject: string, body: string) => void;
  onDecide: (x: "approve" | "reject" | "reopen") => void;
}) {
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const done = stage === "sent" || stage === "sending";
  const canSend = !!mailbox && !!to && !draft.problems.length && !!draft.html;
  const sendBtn = (label: string) => (
    <button
      type="button"
      disabled={pending || !canSend}
      title={!mailbox ? "Connect an email to this workspace first" : !canSend ? "Fix the draft first" : `Send from ${mailbox.email}`}
      className="crm-btn crm-btn-primary crm-btn-sm"
      onClick={() => {
        if (window.confirm(`Send this email to ${to} from ${mailbox?.email}?`)) onSend();
      }}
    >
      <MailSendIcon /> {pending ? "Sending…" : label}
    </button>
  );
  const chip = (text: string, tone: string) => <span className={cn("rounded-[5px] px-2 py-1 text-[0.75rem] font-semibold", tone)}>{text}</span>;
  const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  return (
    <section className="border-b border-[var(--crm-line)] px-5 py-4 text-[0.8125rem]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-semibold">Email draft</h3>
        <span className="text-muted-foreground">{draft.templateName}{meta?.manual ? " · hand-written" : draft.edited ? " · edited by you" : ""}{meta?.language && meta.language !== "en" ? ` · ${LANG_NAME[meta.language] ?? meta.language}` : ""}</span>
      </div>
      <p className="mb-1"><span className="text-muted-foreground">To </span>{to ?? "no email"}</p>
      <p className="mb-1"><span className="text-muted-foreground">From </span>{sent?.from ?? mailbox?.email ?? "no email connected to this workspace"}</p>
      {draft.problems.length ? <p className="mb-2 text-[#a16207]">Check before sending: {draft.problems.join("; ")}.</p> : null}
      {draft.renderError ? <p className="mb-2 text-[#a16207]">Template preview not available: {draft.renderError}</p> : null}
      {editing ? (
        <div className="grid gap-2">
          <input aria-label="Subject" className="crm-field" value={subject} maxLength={90} onChange={(e) => setSubject(e.target.value)} />
          <textarea aria-label="Body" className="crm-field" rows={10} maxLength={1500} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" disabled={pending} className="crm-btn crm-btn-primary crm-btn-sm" onClick={() => { onSave(subject, body); setEditing(false); }}>Save</button>
            <button type="button" className="crm-btn crm-btn-ghost crm-btn-sm" onClick={() => { setSubject(draft.subject); setBody(draft.body); setEditing(false); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          <p className="mb-2 font-medium">{draft.subject}</p>
          {draft.html ? (
            <iframe title="Email preview" sandbox="" srcDoc={draft.html} className="h-[520px] w-full rounded-[10px] border border-[var(--crm-line)] bg-white" />
          ) : (
            <p className="whitespace-pre-line rounded-[10px] border border-[var(--crm-line)] bg-white p-3">{draft.body}</p>
          )}
        </>
      )}
      {!editing ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {stage === "sent" ? chip(sent ? `Sent ${when(sent.at)}` : "Sent", "bg-[#e6f6ec] text-[#15803d]") : null}
          {stage === "sending" ? (
            <>
              {chip("Sending", "bg-[#fff6e5] text-[#a16207]")}
              <span className="text-muted-foreground">If this stays, look in the mailbox&apos;s Sent folder before sending again.</span>
            </>
          ) : null}
          {stage === "send_failed" ? (
            <>
              {chip("Sending failed (see history)", "bg-[#fdecec] text-[#b42318]")}
              {sendBtn("Send again")}
              <button type="button" disabled={pending} className="crm-btn crm-btn-secondary crm-btn-sm" onClick={() => setEditing(true)}>Edit</button>
            </>
          ) : null}
          {stage === "approved" ? (
            <>
              {chip(winback ? "Approved, goes only when you press Send" : mailbox && mailbox.mode !== "off" ? "Approved, goes out by itself" : "Approved", "bg-[#e6f6ec] text-[#15803d]")}
              {sendBtn("Send now")}
              <button type="button" disabled={pending} className="crm-btn crm-btn-ghost crm-btn-sm" onClick={() => onDecide("reopen")}>Undo</button>
            </>
          ) : null}
          {stage === "rejected" ? (
            <>
              {chip("Rejected", "bg-[#fdecec] text-[#b42318]")}
              <button type="button" disabled={pending} className="crm-btn crm-btn-ghost crm-btn-sm" onClick={() => onDecide("reopen")}>Undo</button>
            </>
          ) : null}
          {!done && !["approved", "rejected", "send_failed"].includes(stage) ? (
            <>
              {sendBtn("Send now")}
              <button type="button" disabled={pending || !to} className="crm-btn crm-btn-secondary crm-btn-sm" onClick={() => onDecide("approve")}>Approve</button>
              <button type="button" disabled={pending} className="crm-btn crm-btn-secondary crm-btn-sm" onClick={() => setEditing(true)}>Edit</button>
              <button type="button" disabled={pending} className="crm-btn crm-btn-ghost crm-btn-sm text-[#b42318]" onClick={() => onDecide("reject")}>Reject</button>
            </>
          ) : null}
        </div>
      ) : null}
      {!mailbox && !done ? <p className="mt-2 text-muted-foreground">To send, connect an email to this workspace: Connect at the top of the workspace → Email outreach.</p> : null}
    </section>
  );
}

const LANGS: [string, string][] = [
  ["en", "English"],
  ["fr", "French"],
  ["de", "German"],
  ["es", "Spanish"],
  ["it", "Italian"],
  ["pt", "Portuguese"],
  ["nl", "Dutch"],
];
const LANG_NAME: Record<string, string> = Object.fromEntries(LANGS);
const BY: Record<string, string> = { owner: "Written by you", mcp: "Written by Hermes", pipeline: "Drafted by the CRM" };

/** Cold lead or win-back, and "Do not contact". */
function TypeSection({ d, pending, onKind, onOptOut }: { d: ProspectDetail; pending: boolean; onKind: (k: string) => void; onOptOut: (reason: string, done: () => void) => void }) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <section className="border-b border-[var(--crm-line)] px-5 py-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[200px] flex-1">
          <h3 className="mb-1.5 text-[0.8125rem] font-semibold">Type</h3>
          <select aria-label="Type" className="crm-field" value={d.kind} disabled={pending} onChange={(e) => onKind(e.target.value)}>
            <option value="cold">Cold lead</option>
            <option value="winback">Win-back (installed before)</option>
          </select>
        </div>
        {!d.optOut ? (
          <button type="button" disabled={pending} aria-expanded={asking} className="crm-btn crm-btn-secondary text-[#b42318]" onClick={() => setAsking((v) => !v)}>
            Do not contact
          </button>
        ) : null}
      </div>
      {d.kind === "winback" ? <p className="mt-2 text-[0.75rem] text-muted-foreground">Win-back mails go only when you press Send, up to 3 a day, apart from the cold limit. Follow-ups are drafted for you.</p> : null}
      {asking && !d.optOut ? (
        <div className="mt-3 grid gap-2 rounded-[10px] border border-[#f5c2c0] bg-[#fffafa] p-3 text-[0.8125rem]">
          <label className="grid gap-1.5">
            <span className="font-medium">Why? Their words, so it is on record.</span>
            <span className="text-muted-foreground">No mail goes to {d.email ?? "this store"} again, nor to anyone at its company or store (a gmail-type address blocks only itself).</span>
            <input aria-label="Reason" className="crm-field" autoFocus maxLength={500} value={reason} placeholder="Replied: please don't email me again" onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={pending || reason.trim().length < 3} className="crm-btn crm-btn-primary crm-btn-sm" onClick={() => onOptOut(reason, () => { setReason(""); setAsking(false); })}>
              Stop all mail
            </button>
            <button type="button" className="crm-btn crm-btn-ghost crm-btn-sm" onClick={() => setAsking(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

type ManualSave = { kind: "first" | "followup"; subject: string; body: string; language: string };

/** A mail written by hand (or a follow-up the CRM drafted): read, edit, send on your click. */
function ManualSection({
  d,
  pending,
  onSave,
  onSend,
  onDiscard,
}: {
  d: ProspectDetail;
  pending: boolean;
  onSave: (v: ManualSave, done: () => void) => void;
  onSend: () => void;
  onDiscard: () => void;
}) {
  const m = d.manual;
  const kind: ManualSave["kind"] = d.status === "draft" ? "first" : "followup";
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(m?.subject ?? "");
  const [body, setBody] = useState(m?.body ?? "");
  const [lang, setLang] = useState(m?.language ?? "en");
  const winback = d.kind === "winback";
  const canSend = !!d.mailbox && !!d.email && !!m && !m.problems.length && !m.sending;
  const title = kind === "first" ? "First mail" : m ? "Follow-up draft" : "Follow-up";
  return (
    <section className="border-b border-[var(--crm-line)] px-5 py-4 text-[0.8125rem]">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 className="font-semibold">{title}</h3>
        {m ? <span className="text-muted-foreground">{[BY[m.by] ?? m.by, LANG_NAME[m.language] ?? m.language, m.threaded ? "reply in the first thread" : "new mail"].join(" · ")}</span> : null}
      </div>
      {editing ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Mail subject"
              className="crm-field min-w-[220px] flex-1"
              value={subject}
              maxLength={90}
              placeholder={kind === "first" ? "Subject" : m?.threaded ? "Subject (not needed: it goes in the first thread)" : "Subject (needed: it goes as a new mail)"}
              onChange={(e) => setSubject(e.target.value)}
            />
            <select aria-label="Mail language" className="crm-field w-40" value={lang} onChange={(e) => setLang(e.target.value)}>
              {LANGS.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <textarea aria-label="Mail text" className="crm-field" rows={10} maxLength={4000} value={body} placeholder="Plain text. No signature: it is added." onChange={(e) => setBody(e.target.value)} />
          <p className="text-muted-foreground">Checked like an AI draft{lang !== "en" ? ", plus an AI facts check for this language" : ""}. Saving sends nothing.</p>
          <div className="flex gap-2">
            <button type="button" disabled={pending || body.trim().length < 20} className="crm-btn crm-btn-primary crm-btn-sm" onClick={() => onSave({ kind, subject, body, language: lang }, () => setEditing(false))}>
              {pending ? "Checking…" : "Check and save"}
            </button>
            <button type="button" className="crm-btn crm-btn-ghost crm-btn-sm" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : m ? (
        <>
          <p className="mb-1"><span className="text-muted-foreground">To </span>{d.email}</p>
          <p className="mb-1"><span className="text-muted-foreground">From </span>{d.mailbox?.email ?? "no email connected to this workspace"}</p>
          {m.problems.length ? <p className="mb-2 text-[#a16207]">Fix before sending: {m.problems.join("; ")}.</p> : null}
          {m.failed ? <p className="mb-2 text-[#b42318]">Last try failed: {m.failed}</p> : null}
          {m.subject ? <p className="mb-2 font-medium">{m.subject}</p> : null}
          <p className="whitespace-pre-line rounded-[10px] border border-[var(--crm-line)] bg-white p-3 leading-relaxed">{m.body}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {m.sending ? (
              <span className="text-muted-foreground">Sending… if this stays, look in the mailbox&apos;s Sent folder before trying again.</span>
            ) : (
              <>
                <button
                  type="button"
                  disabled={pending || !canSend}
                  title={!d.mailbox ? "Connect an email to this workspace first" : !canSend ? "Fix the draft first" : `Send from ${d.mailbox.email}`}
                  className="crm-btn crm-btn-primary crm-btn-sm"
                  onClick={() => {
                    if (window.confirm(`Send this ${winback ? "win-back " : ""}follow-up to ${d.email} from ${d.mailbox?.email}?`)) onSend();
                  }}
                >
                  <MailSendIcon /> {pending ? "Sending…" : "Send now"}
                </button>
                <button type="button" disabled={pending} className="crm-btn crm-btn-secondary crm-btn-sm" onClick={() => setEditing(true)}>
                  Edit
                </button>
                <button type="button" disabled={pending} className="crm-btn crm-btn-ghost crm-btn-sm text-[#b42318]" onClick={onDiscard}>
                  Discard
                </button>
              </>
            )}
          </div>
          {winback ? <p className="mt-2 text-muted-foreground">Win-back: it goes only when you press Send.</p> : null}
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={pending} className="crm-btn crm-btn-secondary crm-btn-sm" onClick={() => setEditing(true)}>
            <NoteIcon /> {kind === "first" ? "Write the first mail by hand" : "Write a follow-up"}
          </button>
          {kind === "followup" ? <span className="text-muted-foreground">{d.lead?.fit ? "A hand-written one replaces the next automatic follow-up." : "On the follow-up day the CRM drafts one for you to check."}</span> : null}
        </div>
      )}
    </section>
  );
}
