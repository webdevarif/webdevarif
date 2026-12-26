import { notFound } from "next/navigation";

import { findWorkspace, listActivity, listConnections, listGoals, listWorkItems, stepCounts } from "@kit/database";
import { PlusIcon, TaskIcon, TargetIcon } from "@kit/ui/icons";

import { createGoalAction, createItemAction, logNoteAction, updateGoalValueAction } from "@/app/(app)/dashboard/_crm/actions";
import { ActionForm } from "@/components/crm/action-form";
import { ConnectDialog } from "@/components/crm/channels";
import { FacebookStrip } from "@/components/crm/facebook/page-view";
import { ChannelStrip } from "@/components/crm/youtube/channel-view";
import { FormDialog } from "@/components/crm/form-dialog";
import { PagedList } from "@/components/crm/paged-list";
import { DropColumn } from "@/components/crm/board-dnd";
import { ItemCard, NewItemFields } from "@/components/crm/items";
import { Card, Chip, Field, MetricGroup, PageShell, Progress, StatTile, type ChipTone } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { addDays, ago, fmtDay, startOfDay, today } from "@/lib/crm/dates";
import { fmtNum, goalProgress } from "@/lib/crm/format";
import { buildOverview, type Health } from "@/lib/crm/insights";
import { colorOf } from "@/lib/crm/palette";
import { toPublic } from "@/lib/crm/public";
import { loadFacebookPage } from "@/lib/crm/facebook";
import { loadChannel } from "@/lib/crm/youtube";
import { DatePicker } from "@/components/crm/pickers";

export const dynamic = "force-dynamic";

const HEALTH: Record<Health, { label: string; tone: ChipTone }> = {
  "on-track": { label: "On track", tone: "green" },
  drifting: { label: "Drifting", tone: "amber" },
  neglected: { label: "Neglected", tone: "rose" },
  new: { label: "New", tone: "neutral" },
};

const COLUMNS = [
  { status: "todo", title: "To do", dot: "#a1a1aa" },
  { status: "doing", title: "In progress", dot: "#f5a524" },
  { status: "done", title: "Done · last 14 days", dot: "#22c55e" },
] as const;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return { title: `${slug} · webdevarif CRM` };
}

export default async function WorkspaceOverview({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug) notFound();

  const t = today();
  const conns = await listConnections(user.id, { workspaceId: ws.id });
  const yt = conns.find((c) => c.provider === "youtube");
  const fbConn = conns.find((c) => c.provider === "facebook");
  const [channel, fb] = await Promise.all([yt ? loadChannel(yt) : null, fbConn ? loadFacebookPage(fbConn) : null]);
  const [open, done, goals, activity, overview] = await Promise.all([
    listWorkItems(user.id, { workspaceId: ws.id, statuses: ["todo", "doing"], limit: 200 }),
    listWorkItems(user.id, { workspaceId: ws.id, statuses: ["done"], completedSince: startOfDay(addDays(t, -13)), limit: 50 }),
    listGoals(user.id, { workspaceId: ws.id }),
    listActivity(user.id, { workspaceId: ws.id, limit: 12 }),
    buildOverview(user.id),
  ]);
  const progress = await stepCounts(user.id, [...open, ...done].map((i) => i.id));
  const h = overview.workspaces.find((w) => w.ws.id === ws.id);
  const c = colorOf(ws.color);
  const activeGoals = goals.filter((g) => g.status === "active");
  const avg = activeGoals.length ? Math.round(activeGoals.reduce((n, g) => n + goalProgress(g), 0) / activeGoals.length) : 0;
  // Posts live on the calendar; the board is for work.
  const work = open.filter((i) => !i.publishStatus);
  const byStatus = {
    todo: work.filter((i) => i.status === "todo"),
    doing: work.filter((i) => i.status === "doing"),
    done: [...done].filter((i) => !i.publishStatus).sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0)),
  };

  return (
    <PageShell>
      {channel?.ok ? (
        <ChannelStrip live={channel.data} href={`/dashboard/workspaces/${ws.slug}/analytics`} />
      ) : channel ? (
        <p className="mb-3 rounded-[var(--crm-r-card)] border border-[#f3d0cc] bg-[#fdecec] px-3.5 py-2.5 text-[0.8125rem] text-[#b42318]">
          YouTube channel: {channel.error}
        </p>
      ) : ws.type === "youtube" ? (
        <section className="crm-well mb-3 flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 className="text-[0.9375rem] font-semibold">Connect your YouTube channel</h2>
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
              Subscribers, total views and every video&apos;s views, live, right here. Free: it only needs the channel&apos;s @handle and a free API key.
            </p>
          </div>
          <ConnectDialog workspaceId={ws.id} connections={conns.map(toPublic)} suggest={["youtube"]} label="Connect YouTube" />
        </section>
      ) : null}
      {fb?.ok ? (
        <FacebookStrip live={fb.data} href={`/dashboard/workspaces/${ws.slug}/analytics`} />
      ) : fb ? (
        <p className="mb-3 rounded-[var(--crm-r-card)] border border-[#f3d0cc] bg-[#fdecec] px-3.5 py-2.5 text-[0.8125rem] text-[#b42318]">
          Facebook Page: {fb.error}
        </p>
      ) : null}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[0.875rem] text-muted-foreground">
          {h ? <Chip tone={HEALTH[h.health].tone}>{HEALTH[h.health].label}</Chip> : null}
          {h?.reason}
        </p>
        <div className="flex flex-wrap gap-2">
          <FormDialog
            trigger={<><TargetIcon /> New goal</>}
            triggerClassName="crm-btn crm-btn-secondary"
            title={`New goal for ${ws.name}`}
            description="A number to move makes drift easy to see."
            action={createGoalAction}
            submitLabel="Add goal"
          >
            <input type="hidden" name="workspace" value={ws.slug} />
            <Field label="Goal">
              <input name="title" required minLength={2} maxLength={200} className="crm-field" placeholder="e.g. Paying stores" />
            </Field>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Now"><input name="currentValue" type="number" step="any" defaultValue={0} className="crm-field" /></Field>
              <Field label="Target"><input name="targetValue" type="number" step="any" required className="crm-field" /></Field>
              <Field label="Unit"><input name="unit" maxLength={20} className="crm-field" placeholder="$, subs" /></Field>
              <Field label="By"><DatePicker name="dueDate" aria-label="By" /></Field>
            </div>
          </FormDialog>
          <FormDialog
            trigger={<><TaskIcon /> Log work</>}
            triggerClassName="crm-btn crm-btn-secondary"
            title="Log what you did"
            description="Work without an item still counts toward this workspace's week."
            action={logNoteAction}
            submitLabel="Log it"
          >
            <input type="hidden" name="workspace" value={ws.slug} />
            <Field label="What happened">
              <input name="summary" required minLength={3} maxLength={500} className="crm-field" placeholder="e.g. Fixed the beta deploy" />
            </Field>
          </FormDialog>
          <FormDialog
            trigger={<><PlusIcon /> Add item</>}
            title={`Add to ${ws.name}`}
            action={createItemAction}
            submitLabel="Add item"
            wide
          >
            <NewItemFields slug={ws.slug} workspaceType={ws.type} />
          </FormDialog>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <MetricGroup title="Work">
          <StatTile label="Open" value={work.length} hint={`${byStatus.doing.length} in progress`} />
          <StatTile label="Overdue" value={<span className={h?.overdue ? "text-[#dc3d43]" : undefined}>{h?.overdue ?? 0}</span>} hint={h?.overdue ? "past their day" : "nothing late"} />
        </MetricGroup>
        <MetricGroup title="Pace">
          <StatTile label="Done · 7 days" value={h?.doneWeek ?? 0} hint={`${h?.touches7 ?? 0} diary entries`} />
          <StatTile label="Share of week" value={`${h?.share7 ?? 0}%`} hint={ws.focusTarget ? `target ${ws.focusTarget}%` : "no target set"} />
        </MetricGroup>
        <MetricGroup title="Goals">
          <StatTile label="Active" value={activeGoals.length} hint={`${goals.length - activeGoals.length} closed`} />
          <StatTile label="Average progress" value={`${avg}%`} hint={h?.lastAt ? `last touch ${ago(h.lastAt)}` : "never touched"} />
        </MetricGroup>
      </div>

      <div className="mt-3 grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {COLUMNS.map((col) => {
            const items = byStatus[col.status];
            return (
              <DropColumn key={col.status} status={col.status} slug={ws.slug} className="crm-well flex min-h-[240px] flex-col p-2 transition-colors">
                <header className="flex items-center justify-between px-2 pb-2 pt-1">
                  <h2 className="flex items-center gap-2 text-[0.875rem] font-semibold">
                    <span className="size-2 rounded-full" style={{ background: col.dot }} />
                    {col.title}
                    <span className="num rounded-[5px] bg-white px-1.5 text-[0.75rem] font-semibold text-muted-foreground shadow-[0_1px_1px_rgb(16_24_40/0.06)]">{items.length}</span>
                  </h2>
                </header>
                <div className="flex flex-1 flex-col gap-2">
                  {items.length ? (
                    <PagedList>{items.map((it) => <ItemCard key={it.id} item={it} slug={ws.slug} progress={progress.get(it.id)} />)}</PagedList>
                  ) : (
                    <p className="m-auto px-4 py-8 text-center text-[0.8125rem] text-muted-foreground">
                      {col.status === "todo" ? "Nothing queued. Add an item." : col.status === "doing" ? "Start something from To do." : "Finished work lands here."}
                    </p>
                  )}
                </div>
              </DropColumn>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3">
          <Card title="Goals">
            {goals.length ? (
              <ul className="space-y-5">
                {goals.map((g) => {
                  const p = goalProgress(g);
                  return (
                    <li key={g.id}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[0.875rem] font-medium">{g.title}</span>
                        {g.status === "active" ? <span className="num text-[0.8125rem] font-semibold">{p}%</span> : <Chip tone={g.status === "achieved" ? "green" : "neutral"}>{g.status}</Chip>}
                      </div>
                      <p className="mb-1.5 mt-0.5 text-[0.75rem] text-muted-foreground">
                        {fmtNum(g.currentValue, g.unit)} of {fmtNum(g.targetValue, g.unit)}
                        {g.dueDate ? ` · by ${fmtDay(g.dueDate)}` : ""}
                      </p>
                      <Progress value={p} color={c.solid} />
                      {g.status === "active" ? (
                        <ActionForm action={updateGoalValueAction} submitLabel="Update" className="mt-2 flex items-end gap-2 space-y-0 [&>div]:pt-0" resetOnSuccess={false} compact small>
                          <input type="hidden" name="id" value={g.id} />
                          <input type="hidden" name="slug" value={ws.slug} />
                          <label className="flex-1">
                            <span className="sr-only">New value for {g.title}</span>
                            <input name="currentValue" type="number" step="any" defaultValue={g.currentValue} className="crm-field crm-field-sm" />
                          </label>
                        </ActionForm>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-2 text-[0.8125rem] text-muted-foreground">No goal yet. Use New goal above.</p>
            )}
          </Card>

          <Card title="Activity">
            {activity.length ? (
              <ol className="space-y-3">
                {activity.map((a) => (
                  <li key={a.id} className="flex gap-2.5">
                    <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: c.solid }} />
                    <div className="min-w-0">
                      <p className="text-[0.8125rem] leading-snug">{a.summary}</p>
                      <p className="mt-0.5 text-[0.75rem] text-muted-foreground">
                        {ago(a.occurredAt)}
                        {a.source === "mcp" ? " · via Hermes" : a.source === "system" ? " · automatic" : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[0.8125rem] text-muted-foreground">Nothing logged yet.</p>
            )}
          </Card>
        </div>
      </div>
    </PageShell>
  );
}
