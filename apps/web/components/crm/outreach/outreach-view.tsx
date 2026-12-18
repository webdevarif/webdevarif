import Link from "next/link";

import { getFollowUpsDue, getOutreachStats, listOutreach, type OutreachScope, type OutreachTrackerRow, type WorkspaceRow } from "@kit/database";
import { CallIcon, MailIcon, PersonIcon, PlusIcon, RemoveIcon, TimeIcon, UserPlusIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { createProspectAction, deleteProspectAction, moveProspectAction } from "@/app/(app)/dashboard/_crm/outreach-actions";
import { dayOf, fmtDay, relDay, today } from "@/lib/crm/dates";
import { colorOf } from "@/lib/crm/palette";

import { FormDialog } from "../form-dialog";
import { Chip, Field, type ChipTone } from "../ui";

const COLUMNS = [
  { id: "draft", label: "To contact", dot: "#a1a1aa" },
  { id: "sent", label: "Contacted", dot: "#0ea5e9" },
  { id: "replied", label: "Replied", dot: "#f5a524" },
  { id: "interested", label: "Interested", dot: "#f25812" },
  { id: "won", label: "Won", dot: "#22c55e" },
  { id: "lost", label: "Lost", dot: "#c4c4bd" },
] as const;

const PRIORITY: Record<string, { label: string; tone: ChipTone }> = {
  low: { label: "Low", tone: "neutral" },
  medium: { label: "Medium", tone: "sky" },
  high: { label: "High", tone: "orange" },
  hot: { label: "Hot", tone: "rose" },
};

const NEXT_STEPS: Record<string, { step: string; label: string; primary?: boolean }[]> = {
  draft: [{ step: "sent", label: "Mark contacted", primary: true }],
  sent: [
    { step: "replied", label: "Got a reply", primary: true },
    { step: "followup", label: "Followed up" },
  ],
  opened: [
    { step: "replied", label: "Got a reply", primary: true },
    { step: "followup", label: "Followed up" },
  ],
  replied: [
    { step: "interested", label: "Interested", primary: true },
    { step: "lost", label: "Not now" },
  ],
  interested: [
    { step: "won", label: "Won", primary: true },
    { step: "lost", label: "Lost" },
  ],
  won: [{ step: "draft", label: "Reopen" }],
  lost: [{ step: "draft", label: "Reopen" }],
  ghosted: [{ step: "followup", label: "Followed up" }],
};

function who(r: OutreachTrackerRow) {
  return r.companyName ?? r.contactName ?? r.contactEmail ?? "Prospect";
}

/**
 * Prospects as a pipeline: stats, follow-ups due, and a board from "To
 * contact" to "Won". Used on /dashboard/outreach (all or personal) and on
 * every workspace's Outreach tab, so each workspace is tracked on its own.
 */
export async function OutreachView({
  userId,
  scope,
  workspaces,
  pinnedWorkspace,
}: {
  userId: string;
  /** undefined = everything, null = personal only, id = one workspace. */
  scope: OutreachScope;
  workspaces: WorkspaceRow[];
  /** Workspace tab: new prospects go here and the picker is hidden. */
  pinnedWorkspace?: WorkspaceRow;
}) {
  const [stats, rows, due] = await Promise.all([
    getOutreachStats(userId, scope),
    listOutreach(userId, { scope }),
    getFollowUpsDue(userId, scope),
  ]);
  const wsById = new Map(workspaces.map((w) => [w.id, w]));
  const t = today();
  const active = (stats.sent ?? 0) + (stats.opened ?? 0) + (stats.replied ?? 0) + (stats.interested ?? 0);
  const replyRate = (stats.sent ?? 0) + (stats.replied ?? 0) + (stats.interested ?? 0) + (stats.won ?? 0) + (stats.lost ?? 0)
    ? Math.round((((stats.replied ?? 0) + (stats.interested ?? 0) + (stats.won ?? 0)) / ((stats.sent ?? 0) + (stats.opened ?? 0) + (stats.replied ?? 0) + (stats.interested ?? 0) + (stats.won ?? 0) + (stats.lost ?? 0))) * 100)
    : 0;
  const pipeline = rows.filter((r) => r.status === "interested").reduce((n, r) => n + (r.estimatedValue ?? 0), 0);
  const wonValue = rows.filter((r) => r.status === "won").reduce((n, r) => n + (r.actualValue ?? r.estimatedValue ?? 0), 0);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[0.875rem] text-muted-foreground">
          {stats.total ?? 0} prospects · {active} in conversation · {due.length} follow-up{due.length === 1 ? "" : "s"} due
        </p>
        <FormDialog
          trigger={<><UserPlusIcon /> Add prospect</>}
          title="Add a prospect"
          description={pinnedWorkspace ? `Tracked under ${pinnedWorkspace.name}.` : "Pick a workspace, or leave it as personal outreach."}
          action={createProspectAction}
          submitLabel="Add prospect"
          wide
        >
          {pinnedWorkspace ? <input type="hidden" name="workspace" value={pinnedWorkspace.slug} /> : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Company / store"><input name="companyName" maxLength={200} className="crm-field" placeholder="e.g. Tyre Hub Ltd" /></Field>
            <Field label="Contact name"><input name="contactName" maxLength={150} className="crm-field" /></Field>
            <Field label="Email"><input name="contactEmail" type="email" maxLength={255} className="crm-field" /></Field>
            <Field label="Website"><input name="website" maxLength={500} className="crm-field" placeholder="store.com" /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Channel">
              <select name="channel" defaultValue="email" className="crm-field">
                <option value="email">Email</option>
                <option value="linkedin">LinkedIn</option>
                <option value="facebook">Facebook</option>
                <option value="call">Call</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Priority">
              <select name="priority" defaultValue="medium" className="crm-field">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="hot">Hot</option>
              </select>
            </Field>
            <Field label="Stage">
              <select name="status" defaultValue="draft" className="crm-field">
                <option value="draft">To contact</option>
                <option value="sent">Already contacted</option>
              </select>
            </Field>
            <Field label="Follow up in (days)"><input name="followUpDays" type="number" min={0} max={60} className="crm-field" placeholder="3" /></Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Deal value ($)"><input name="estimatedValue" type="number" min={0} className="crm-field" /></Field>
            {pinnedWorkspace ? (
              <Field label="Source"><input name="source" maxLength={100} className="crm-field" placeholder="e.g. Shopify app store" /></Field>
            ) : (
              <Field label="Workspace">
                <select name="workspace" defaultValue="" className="crm-field">
                  <option value="">Personal</option>
                  {workspaces.map((w) => (
                    <option key={w.id} value={w.slug}>{w.name}</option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          <Field label="Notes"><textarea name="notes" rows={2} maxLength={3000} className="crm-field" /></Field>
        </FormDialog>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="To contact" value={stats.draft ?? 0} />
        <Stat label="In conversation" value={active} />
        <Stat label="Reply rate" value={`${replyRate}%`} />
        <Stat label="Won" value={stats.won ?? 0} tone="green" />
        <Stat label="Pipeline" value={`$${pipeline.toLocaleString("en-US")}`} />
        <Stat label="Won value" value={`$${wonValue.toLocaleString("en-US")}`} tone="green" />
      </div>

      {due.length ? (
        <section className="mt-3 rounded-[var(--crm-r-card)] border border-[#ffd9c4] bg-gradient-to-b from-[#fff8f3] to-[#fff3ea] p-3 shadow-[var(--crm-shadow)]">
          <h2 className="mb-2 flex items-center gap-2 text-[0.875rem] font-semibold text-[#8a3207]">
            <TimeIcon className="size-4" /> Follow up today
          </h2>
          <ul className="flex flex-wrap gap-2">
            {due.map((r) => {
              const late = r.nextFollowUpAt ? dayOf(r.nextFollowUpAt) < t : false;
              return (
                <li key={r.id} className="flex items-center gap-2 rounded-[7px] border border-[#f6d2bd] bg-white px-2.5 py-1.5 text-[0.8125rem] shadow-[0_1px_1px_rgb(16_24_40/0.05)]">
                  <span className="font-medium">{who(r)}</span>
                  <span className={cn("text-[0.75rem]", late ? "font-semibold text-[#dc3d43]" : "text-muted-foreground")}>
                    {r.nextFollowUpAt ? relDay(dayOf(r.nextFollowUpAt)) : ""}
                  </span>
                  <form action={moveProspectAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="step" value="followup" />
                    <input type="hidden" name="who" value={who(r)} />
                    <input type="hidden" name="workspaceId" value={r.workspaceId ?? ""} />
                    <button type="submit" className="crm-btn crm-btn-secondary crm-btn-sm h-6 px-2 text-[0.75rem]">Done</button>
                  </form>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <div className="mt-3 overflow-x-auto pb-2">
        <div className="grid min-w-[1080px] grid-cols-6 gap-2.5">
          {COLUMNS.map((col) => {
            const list = rows.filter((r) => (col.id === "sent" ? r.status === "sent" || r.status === "opened" || r.status === "ghosted" : r.status === col.id));
            return (
              <section key={col.id} className="crm-well flex min-h-[320px] flex-col p-2">
                <header className="flex items-center justify-between px-1.5 pb-2 pt-1">
                  <h2 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
                    <span className="size-2 rounded-full" style={{ background: col.dot }} />
                    {col.label}
                  </h2>
                  <span className="num rounded-[5px] bg-white px-1.5 text-[0.75rem] font-semibold text-muted-foreground shadow-[0_1px_1px_rgb(16_24_40/0.06)]">{list.length}</span>
                </header>
                <div className="flex flex-1 flex-col gap-2">
                  {list.length ? (
                    list.map((r) => <ProspectCard key={r.id} r={r} ws={wsById.get(r.workspaceId ?? "")} showWorkspace={!pinnedWorkspace} today={t} />)
                  ) : (
                    <p className="m-auto px-2 py-6 text-center text-[0.75rem] text-muted-foreground">
                      {col.id === "draft" ? (
                        <span className="inline-flex items-center gap-1"><PlusIcon className="size-3.5" /> Add prospects</span>
                      ) : (
                        "Empty"
                      )}
                    </p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "green" }) {
  return (
    <div className="rounded-[var(--crm-r-card)] border border-border bg-gradient-to-b from-white to-[#fdfdfc] px-3.5 py-2.5 shadow-[var(--crm-shadow)]">
      <div className="text-[0.75rem] text-muted-foreground">{label}</div>
      <div className={cn("num mt-1 text-[1.25rem] font-semibold leading-none", tone === "green" && "text-[#15803d]")}>{value}</div>
    </div>
  );
}

function ChannelGlyph({ channel }: { channel: string }) {
  if (channel === "linkedin" || channel === "facebook") {
    // eslint-disable-next-line @next/next/no-img-element -- static brand SVG
    return <img src={`/brand/${channel}.svg`} alt={channel} width={14} height={14} className="shrink-0" />;
  }
  if (channel === "call" || channel === "cold_call") return <CallIcon className="size-3.5 text-muted-foreground" />;
  if (channel === "email") return <MailIcon className="size-3.5 text-muted-foreground" />;
  return <PersonIcon className="size-3.5 text-muted-foreground" />;
}

function ProspectCard({ r, ws, showWorkspace, today: t }: { r: OutreachTrackerRow; ws?: WorkspaceRow; showWorkspace: boolean; today: string }) {
  const due = r.nextFollowUpAt ? dayOf(r.nextFollowUpAt) : null;
  const late = due ? due < t && !["won", "lost"].includes(r.status) : false;
  const p = PRIORITY[r.priority] ?? PRIORITY.medium!;
  const steps = NEXT_STEPS[r.status] ?? [];
  return (
    <article className="group rounded-[var(--crm-r-card)] border border-border bg-gradient-to-b from-white to-[#fdfdfc] p-3 shadow-[var(--crm-shadow)] transition-[transform,box-shadow] hover:-translate-y-px hover:shadow-[var(--crm-shadow-lift)]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-[0.875rem] font-semibold leading-snug">{who(r)}</h3>
          {r.contactName && r.companyName ? <p className="truncate text-[0.75rem] text-muted-foreground">{r.contactName}</p> : null}
        </div>
        <Chip tone={p.tone}>{p.label}</Chip>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.75rem] text-muted-foreground">
        <span className="inline-flex items-center gap-1"><ChannelGlyph channel={r.channel} />{r.channel === "cold_call" ? "call" : r.channel}</span>
        {r.followUpCount ? <span>{r.followUpCount} follow-up{r.followUpCount > 1 ? "s" : ""}</span> : null}
        {r.estimatedValue ? <span className="num">${r.estimatedValue.toLocaleString("en-US")}</span> : null}
        {showWorkspace ? (
          ws ? (
            <Link href={`/dashboard/workspaces/${ws.slug}/outreach`} className="inline-flex items-center gap-1 hover:text-foreground">
              <span className="size-1.5 rounded-full" style={{ background: colorOf(ws.color).solid }} />
              {ws.name}
            </Link>
          ) : (
            <span>Personal</span>
          )
        ) : null}
      </div>
      {due && !["won", "lost"].includes(r.status) ? (
        <p className={cn("mt-1.5 text-[0.75rem]", late ? "font-semibold text-[#dc3d43]" : "text-muted-foreground")}>
          Follow up {relDay(due)} · {fmtDay(due)}
        </p>
      ) : null}
      {r.notes ? <p className="mt-1.5 line-clamp-2 text-[0.75rem] text-[var(--crm-ink-2)]">{r.notes}</p> : null}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--crm-line)] pt-2.5">
        {steps.map((s) => (
          <form key={s.step} action={moveProspectAction}>
            <input type="hidden" name="id" value={r.id} />
            <input type="hidden" name="step" value={s.step} />
            <input type="hidden" name="who" value={who(r)} />
            <input type="hidden" name="workspaceId" value={r.workspaceId ?? ""} />
            {s.step === "won" ? <input type="hidden" name="value" value={r.estimatedValue ?? 0} /> : null}
            <button type="submit" className={cn("crm-btn crm-btn-sm h-7 px-2.5 text-[0.75rem]", s.primary ? "crm-btn-secondary" : "crm-btn-ghost")}>
              {s.label}
            </button>
          </form>
        ))}
        <form action={deleteProspectAction} className="ml-auto opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <input type="hidden" name="id" value={r.id} />
          <button type="submit" aria-label={`Delete ${who(r)}`} className="crm-btn crm-btn-ghost crm-btn-sm crm-btn-icon h-7 w-7 text-muted-foreground">
            <RemoveIcon className="size-3.5" />
          </button>
        </form>
      </div>
    </article>
  );
}
