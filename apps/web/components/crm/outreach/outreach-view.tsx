import Link from "next/link";

import { countPipelineSendsSince, getFollowUpsDue, listActivity, getOutreachById, getOutreachStats, lastOutreachTouch, listCollectedApps, listOutreach, listOutreachEvents, listOutreachLeadStages, listOutreachPage, listOutreachSources, listReviewsOfProspect, type OutreachScope, type OutreachTrackerRow, type WorkspaceRow } from "@kit/database";
import { CallIcon, MailIcon, PersonIcon, UserPlusIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { createProspectAction, moveProspectAction } from "@/app/(app)/dashboard/_crm/outreach-actions";
import { dayOf, relDay, today } from "@/lib/crm/dates";
import { LEAD_STAGE_LABEL, leadFindings, manualView, originLine, sourceLabel } from "@/lib/crm/outreach";
import { colorOf } from "@/lib/crm/palette";

import { FormDialog } from "../form-dialog";
import { FollowUpSlider } from "./followup-slider";
import { OutreachToolbar, type FilterOption } from "./outreach-toolbar";
import { MailboxBar, type MailboxInfo } from "./mailbox-bar";
import { mailboxesOf } from "@/lib/outreach/mailbox";
import { workspaceLearning } from "@/lib/outreach/learn";
import { LearningPanel } from "./learning-panel";
import { ProspectSheet, type ProspectDetail } from "./prospect-sheet";
import { Chip, Field, type ChipTone } from "../ui";

const PRIORITY: Record<string, { label: string; tone: ChipTone }> = {
  low: { label: "Low", tone: "neutral" },
  medium: { label: "Medium", tone: "sky" },
  high: { label: "High", tone: "orange" },
  hot: { label: "Hot", tone: "rose" },
};

function who(r: OutreachTrackerRow) {
  return r.companyName ?? r.contactName ?? r.contactEmail ?? "Prospect";
}

/**
 * Prospects as a pipeline: stats, follow-ups due, and a board from "To
 * contact" to "Won". Used on /dashboard/outreach (all or personal) and on
 * every workspace's Outreach tab, so each workspace is tracked on its own.
 */
export const STATUS_STYLE: Record<string, { label: string; className: string }> = {
  draft: { label: "To contact", className: "bg-[#f0f0ec] text-[#57574f]" },
  sent: { label: "Contacted", className: "bg-[#e8f4fd] text-[#0369a1]" },
  opened: { label: "Contacted", className: "bg-[#e8f4fd] text-[#0369a1]" },
  replied: { label: "Replied", className: "bg-[#fff6e5] text-[#a16207]" },
  interested: { label: "Interested", className: "bg-[#fff1e9] text-[#b93f08]" },
  won: { label: "Won", className: "bg-[#e6f6ec] text-[#15803d]" },
  lost: { label: "Lost", className: "bg-[#fdecec] text-[#b42318]" },
  ghosted: { label: "No answer", className: "bg-[#f0f0ec] text-[#8a8a82]" },
};
const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
const PAGE = 25;
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000);
const TOUCH: Record<string, string> = { sent: "We wrote", followup: "We followed up", reply: "They replied", note: "Note", call: "Call", meeting: "Meeting" };
const ago = (d: Date) => {
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : days < 30 ? `${days} days ago` : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(d);
};

export type OutreachParams = { status?: string; q?: string; sort?: string; page?: string; p?: string; source?: string; stage?: string };

export async function OutreachView({
  userId,
  scope,
  workspaces,
  pinnedWorkspace,
  params = {},
  basePath,
}: {
  userId: string;
  /** undefined = everything, null = personal only, id = one workspace. */
  scope: OutreachScope;
  workspaces: WorkspaceRow[];
  /** Workspace tab: new prospects go here and the picker is hidden. */
  pinnedWorkspace?: WorkspaceRow;
  /** Table filters and the open prospect, from the page's searchParams. */
  params?: OutreachParams;
  /** The page's own path, for filter links. */
  basePath: string;
}) {
  const page = Math.max(1, Number(params.page) || 1);
  const sort = (["recent", "followup", "name", "value"] as const).find((x) => x === params.sort) ?? "recent";
  const [stats, rows, due] = await Promise.all([
    getOutreachStats(userId, scope),
    listOutreach(userId, { scope }),
    getFollowUpsDue(userId, scope),
  ]);
  const { rows: pageRows, total } = await listOutreachPage(userId, { scope, status: params.status, q: params.q, sort, source: params.source, stage: params.stage, limit: PAGE, offset: (page - 1) * PAGE });
  const [apps, sourceRows, stageRows] = await Promise.all([listCollectedApps(userId), listOutreachSources(userId, scope), listOutreachLeadStages(userId, scope)]);
  const appNames = new Map(apps.map((a) => [a.appHandle, a.appName ?? a.appHandle]));
  const sources: FilterOption[] = sourceRows.map((r) => ({ value: r.source ?? "none", label: r.source ? sourceLabel(r.source, appNames)! : "No source", count: r.count }));
  const stages: FilterOption[] = stageRows.filter((r) => r.stage).map((r) => ({ value: r.stage!, label: LEAD_STAGE_LABEL[r.stage!] ?? r.stage!, count: r.count }));
  const touch = await lastOutreachTouch(userId, pageRows.map((r) => r.id));
  const openRow = params.p ? await getOutreachById(params.p, userId) : null;
  const boxes = pinnedWorkspace ? await mailboxesOf(userId, pinnedWorkspace.id) : null;
  const openBoxes = openRow?.workspaceId ? (openRow.workspaceId === pinnedWorkspace?.id ? boxes : await mailboxesOf(userId, openRow.workspaceId)) : null;
  const mailbox: MailboxInfo | null = pinnedWorkspace
    ? {
        workspaceId: pinnedWorkspace.id,
        sender: boxes?.sender
          ? {
              email: boxes.sender.email,
              via: boxes.sender.via,
              mode: boxes.sender.settings.mode,
              cap: boxes.sender.settings.dailyCap,
              sent24h: await countPipelineSendsSince(userId, pinnedWorkspace.id, hoursAgo(24)),
              paused: ((boxes.sender.conn.config as { paused?: { at: string; reason: string } | null }).paused ?? null),
              drafts: stageRows.filter((r) => r.stage === "drafted" || r.stage === "approved").reduce((n, r) => n + r.count, 0),
              inSequence: stageRows.filter((r) => r.stage === "sent").reduce((n, r) => n + r.count, 0),
              log: (await listActivity(userId, { workspaceId: pinnedWorkspace.id, limit: 120 }))
                .filter((a) => a.kind === "outreach_auto")
                .slice(0, 8)
                .map((a) => ({ at: a.occurredAt.toISOString(), text: a.summary })),
            }
          : null,
        reader: boxes?.reader
          ? {
              email: String((boxes.reader.config as { email?: string }).email ?? boxes.reader.label ?? ""),
              lastSync: ((boxes.reader.config as { lastReplySyncAt?: string }).lastReplySyncAt as string | undefined) ?? null,
              lastError: ((boxes.reader.config as { lastReplyError?: string }).lastReplyError as string | undefined) ?? null,
            }
          : null,
      }
    : null;
  const learning = pinnedWorkspace && boxes?.sender ? await workspaceLearning(userId, pinnedWorkspace.id).catch(() => null) : null;
  const sentInfo = (openRow?.leadData as { sent?: { at: string; from: string } } | null)?.sent ?? null;
  const detail: ProspectDetail | null = openRow
    ? {
        id: openRow.id,
        name: who(openRow),
        country: openRow.country,
        contactName: openRow.contactName,
        email: openRow.contactEmail,
        website: openRow.website,
        linkedin: openRow.linkedinUrl,
        channel: openRow.channel,
        status: openRow.status,
        priority: openRow.priority,
        value: openRow.actualValue ?? openRow.estimatedValue,
        source: [sourceLabel(openRow.source, appNames), openRow.country].filter(Boolean).join(" · ") || null,
        workspace: wsName(workspaces, openRow.workspaceId),
        nextFollowUp: openRow.nextFollowUpAt ? dayOf(openRow.nextFollowUpAt) : null,
        followUps: openRow.followUpCount,
        events: (await listOutreachEvents(userId, openRow.id)).map((e) => ({
          id: e.id,
          kind: e.kind,
          direction: e.direction,
          subject: e.subject,
          body: e.body,
          fromStatus: e.fromStatus,
          toStatus: e.toStatus,
          at: e.occurredAt.toISOString(),
          source: e.source,
        })),
        lead: leadFindings(openRow),
        reviews: (await listReviewsOfProspect(userId, openRow.id)).map((v) => ({
          id: v.id,
          app: v.appName ?? v.appHandle,
          appHandle: v.appHandle,
          rating: v.rating,
          on: v.reviewedOn,
          usage: v.usage,
          country: v.country,
          body: v.body,
          reply: v.developerReply,
        })),
        mailbox: openBoxes?.sender ? { email: openBoxes.sender.email, mode: openBoxes.sender.settings.mode } : null,
        sent: sentInfo ? { at: sentInfo.at, from: sentInfo.from } : null,
        ...manualView(openRow.leadData),
      }
    : null;
  const link = (o: Partial<OutreachParams>) => {
    const q = new URLSearchParams();
    const m = { status: params.status, q: params.q, sort: params.sort, source: params.source, stage: params.stage, page: params.page, ...o };
    for (const [k, v] of Object.entries(m)) if (v) q.set(k, v);
    const qs = q.toString();
    return `${basePath}${qs ? `${basePath.includes("?") ? "&" : "?"}${qs}` : ""}`;
  };
  const pages = Math.max(1, Math.ceil(total / PAGE));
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
        <FollowUpSlider count={due.length} late={due.filter((r) => r.nextFollowUpAt && dayOf(r.nextFollowUpAt) < t).length}>
          {due.map((r) => {
            const day = r.nextFollowUpAt ? dayOf(r.nextFollowUpAt) : null;
            const late = day ? day < t : false;
            const st = STATUS_STYLE[r.status] ?? STATUS_STYLE.draft!;
            return (
              <article key={r.id} className="flex w-[248px] shrink-0 snap-start flex-col rounded-[var(--crm-r-card)] border border-[#f6d2bd] bg-white p-3 shadow-[var(--crm-shadow)]">
                <Link href={link({ p: r.id })} scroll={false} className="flex items-center gap-2.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#fff1e9] text-[0.75rem] font-semibold text-[#b93f08]">{initials(who(r))}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[0.875rem] font-semibold hover:underline">{who(r)}</span>
                    <span className="block truncate text-[0.75rem] text-muted-foreground">{r.contactEmail ?? r.website ?? ""}</span>
                  </span>
                </Link>
                <div className="mt-2.5 flex items-center gap-2 text-[0.75rem]">
                  <span className={cn("rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-semibold", st.className)}>{st.label}</span>
                  <span className={cn(late ? "font-semibold text-[#dc3d43]" : "text-muted-foreground")}>{day ? relDay(day) : ""}</span>
                  {r.followUpCount ? <span className="text-muted-foreground">· {r.followUpCount} sent</span> : null}
                </div>
                <div className="mt-3 flex gap-1.5">
                  <form action={moveProspectAction} className="flex-1">
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="step" value="followup" />
                    <button type="submit" className="crm-btn crm-btn-primary crm-btn-sm w-full">Followed up</button>
                  </form>
                  <Link href={link({ p: r.id })} scroll={false} className="crm-btn crm-btn-secondary crm-btn-sm">Open</Link>
                </div>
              </article>
            );
          })}
        </FollowUpSlider>
      ) : null}

      {mailbox ? <MailboxBar info={mailbox} /> : null}
      {learning ? <LearningPanel learning={learning} /> : null}
      <OutreachToolbar basePath={basePath} status={params.status} q={params.q} sort={sort} source={params.source} stage={params.stage} sources={sources} stages={stages} />

      <div className="crm-card mt-3 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-left text-[0.8125rem]">
            <thead className="border-b border-[var(--crm-line)] bg-[#fafaf8] text-[0.75rem] text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Prospect</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Last touch</th>
                <th className="px-3 py-2.5 font-medium">Next follow-up</th>
                <th className="px-3 py-2.5 font-medium">Channel</th>
                {pinnedWorkspace ? null : <th className="px-3 py-2.5 font-medium">Workspace</th>}
                <th className="px-4 py-2.5 text-right font-medium">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--crm-line)]">
              {pageRows.map((r) => {
                const st = STATUS_STYLE[r.status] ?? STATUS_STYLE.draft!;
                const due = r.nextFollowUpAt ? dayOf(r.nextFollowUpAt) : null;
                const late = due ? due < t && !["won", "lost"].includes(r.status) : false;
                const tt = touch.get(r.id);
                const ws = wsById.get(r.workspaceId ?? "");
                const p = PRIORITY[r.priority] ?? PRIORITY.medium!;
                const href = link({ p: r.id });
                return (
                  <tr key={r.id} className={cn("group cursor-pointer transition-colors hover:bg-[#fbfaf8]", params.p === r.id && "bg-[#fff6f0]")}>
                    <td className="px-4 py-2.5">
                      <Link href={href} scroll={false} className="flex items-center gap-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#fff1e9] text-[0.75rem] font-semibold text-[#b93f08]">
                          {initials(who(r))}
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate font-semibold text-foreground">{who(r)}</span>
                            {r.priority === "high" || r.priority === "hot" ? <Chip tone={p.tone}>{p.label}</Chip> : null}
                            {r.leadStage && r.leadStage !== "collected" ? <span className="shrink-0 rounded-[5px] bg-[#f4f1ec] px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">{LEAD_STAGE_LABEL[r.leadStage] ?? r.leadStage}</span> : null}
                          </span>
                          <span className="block truncate text-[0.75rem] text-muted-foreground">{[r.contactName !== who(r) ? r.contactName : null, r.contactEmail ?? r.website?.replace(/^https?:\/\//, "") ?? null, originLine(r, appNames)].filter(Boolean).join(" · ")}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">
                      <Link href={href} scroll={false}>
                        <span className={cn("rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-semibold", st.className)}>{st.label}</span>
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      <Link href={href} scroll={false}>{tt ? <>{TOUCH[tt.kind] ?? tt.kind} <span className="text-[var(--crm-faint)]">· {ago(tt.at)}</span></> : "Nothing yet"}</Link>
                    </td>
                    <td className={cn("px-3 py-2.5", late ? "font-semibold text-[#dc3d43]" : "text-muted-foreground")}>
                      <Link href={href} scroll={false}>{due && !["won", "lost"].includes(r.status) ? relDay(due) : "—"}</Link>
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5"><ChannelGlyph channel={r.channel} />{r.channel === "cold_call" ? "call" : r.channel}</span>
                    </td>
                    {pinnedWorkspace ? null : (
                      <td className="px-3 py-2.5 text-muted-foreground">
                        {ws ? (
                          <span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full" style={{ background: colorOf(ws.color).solid }} />{ws.name}</span>
                        ) : (
                          "Personal"
                        )}
                      </td>
                    )}
                    <td className="num px-4 py-2.5 text-right">{r.actualValue ?? r.estimatedValue ? `$${(r.actualValue ?? r.estimatedValue ?? 0).toLocaleString("en-US")}` : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!pageRows.length ? (
          <p className="px-4 py-10 text-center text-[0.875rem] text-muted-foreground">{params.q || params.status ? "No prospects match. Change the filter or search." : "No prospects yet. Add one, or ask Hermes to add them."}</p>
        ) : null}
        <div className="flex items-center justify-between border-t border-[var(--crm-line)] px-4 py-2.5 text-[0.8125rem] text-muted-foreground">
          <span>
            {total ? `${(page - 1) * PAGE + 1} to ${Math.min(page * PAGE, total)} of ${total}` : "0 prospects"}
          </span>
          <span className="flex items-center gap-1.5">
            {page > 1 ? <Link href={link({ page: String(page - 1) })} scroll={false} className="crm-btn crm-btn-secondary crm-btn-sm">Previous</Link> : <span className="crm-btn crm-btn-secondary crm-btn-sm" aria-disabled="true">Previous</span>}
            <span className="num px-1.5">{page} / {pages}</span>
            {page < pages ? <Link href={link({ page: String(page + 1) })} scroll={false} className="crm-btn crm-btn-secondary crm-btn-sm">Next</Link> : <span className="crm-btn crm-btn-secondary crm-btn-sm" aria-disabled="true">Next</span>}
          </span>
        </div>
      </div>

      {detail ? <ProspectSheet detail={detail} closeHref={link({ p: undefined })} /> : null}
    </div>
  );
}

function wsName(list: WorkspaceRow[], id: string | null) {
  return list.find((w) => w.id === id)?.name ?? "Personal";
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

