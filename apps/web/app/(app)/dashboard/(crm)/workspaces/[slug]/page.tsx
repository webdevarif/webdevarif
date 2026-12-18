import { notFound } from "next/navigation";

import { findWorkspace, listActivity, listGoals, listWorkItems } from "@kit/database";

import {
  createGoalAction,
  createItemAction,
  logNoteAction,
  updateGoalValueAction,
  updateWorkspaceAction,
} from "@/app/(app)/dashboard/_crm/actions";
import { ActionForm } from "@/components/crm/action-form";
import { ItemCard, NewItemFields } from "@/components/crm/items";
import { Card, Chip, EmptyState, Field, MetricGroup, PageShell, Progress, StatTile, type ChipTone } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { addDays, ago, fmtDay, startOfDay, today } from "@/lib/crm/dates";
import { fmtNum, goalProgress } from "@/lib/crm/format";
import { buildOverview, type Health } from "@/lib/crm/insights";
import { WORKSPACE_COLORS, WORKSPACE_COLOR_KEYS, colorOf } from "@/lib/crm/palette";

export const dynamic = "force-dynamic";

const HEALTH: Record<Health, { label: string; tone: ChipTone }> = {
  "on-track": { label: "On track", tone: "green" },
  drifting: { label: "Drifting", tone: "amber" },
  neglected: { label: "Neglected", tone: "rose" },
  new: { label: "New", tone: "neutral" },
};

const COLUMNS = [
  { status: "todo", title: "To do", accent: "#a1a1aa" },
  { status: "doing", title: "In progress", accent: "#f5a524" },
  { status: "done", title: "Done · last 14 days", accent: "#22c55e" },
] as const;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return { title: `${slug} · webdevarif CRM` };
}

export default async function WorkspacePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug) notFound();

  const t = today();
  const [open, done, goals, activity, overview] = await Promise.all([
    listWorkItems(user.id, { workspaceId: ws.id, statuses: ["todo", "doing"], limit: 200 }),
    listWorkItems(user.id, { workspaceId: ws.id, statuses: ["done"], completedSince: startOfDay(addDays(t, -13)), limit: 50 }),
    listGoals(user.id, { workspaceId: ws.id }),
    listActivity(user.id, { workspaceId: ws.id, limit: 12 }),
    buildOverview(user.id),
  ]);
  const h = overview.workspaces.find((w) => w.ws.id === ws.id);
  const c = colorOf(ws.color);
  const activeGoals = goals.filter((g) => g.status === "active");
  const avg = activeGoals.length ? Math.round(activeGoals.reduce((n, g) => n + goalProgress(g), 0) / activeGoals.length) : 0;
  const byStatus = {
    todo: open.filter((i) => i.status === "todo"),
    doing: open.filter((i) => i.status === "doing"),
    done: [...done].sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0)),
  };

  return (
    <PageShell>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px] text-[1.25rem] font-semibold" style={{ background: c.soft, color: c.ink, boxShadow: `inset 0 0 0 1px ${c.solid}22` }}>
            {ws.name.slice(0, 1)}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.01em]">{ws.name}</h1>
              {ws.status !== "active" ? <Chip>{ws.status}</Chip> : h ? <Chip tone={HEALTH[h.health].tone}>{HEALTH[h.health].label}</Chip> : null}
            </div>
            <p className="mt-0.5 text-[0.9375rem] text-muted-foreground">
              {ws.description ?? "No description"}
              {h ? <span className="text-[var(--crm-faint)]"> · {h.reason}</span> : null}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <a href="#settings" className="crm-btn crm-btn-secondary">Settings</a>
          <a href="#add" className="crm-btn crm-btn-primary">Add item</a>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <MetricGroup title="Work">
          <StatTile label="Open" value={open.length} hint={`${byStatus.doing.length} in progress`} />
          <StatTile label="Overdue" value={<span className={h?.overdue ? "text-[#e5484d]" : undefined}>{h?.overdue ?? 0}</span>} hint={h?.overdue ? "past their day" : "nothing late"} />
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

      <div className="mt-3 grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {COLUMNS.map((col) => {
            const items = byStatus[col.status];
            return (
              <section key={col.status} className="crm-well flex min-h-[220px] flex-col p-2" style={{ borderTop: `3px solid ${col.accent}` }}>
                <header className="flex items-center justify-between px-2 pb-2 pt-1">
                  <h2 className="flex items-center gap-2 text-[0.875rem] font-semibold">
                    <span className="size-2 rounded-full" style={{ background: col.accent }} />
                    {col.title}
                    <span className="num font-normal text-muted-foreground">{items.length}</span>
                  </h2>
                  {col.status === "todo" ? (
                    <a href="#add" aria-label="Add item" className="flex size-6 items-center justify-center rounded-[6px] text-muted-foreground hover:bg-white hover:text-foreground">+</a>
                  ) : null}
                </header>
                <div className="flex flex-1 flex-col gap-2">
                  {items.length ? (
                    items.map((it) => <ItemCard key={it.id} item={it} slug={ws.slug} />)
                  ) : (
                    <p className="m-auto px-4 py-8 text-center text-[0.8125rem] text-muted-foreground">
                      {col.status === "todo" ? "Nothing queued." : col.status === "doing" ? "Nothing in progress." : "Nothing finished lately."}
                    </p>
                  )}
                </div>
              </section>
            );
          })}
        </div>

        <div className="grid grid-cols-1 content-start gap-3">
          <Card title="Goals" action={<a href="#goal" className="text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground">Add</a>}>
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
                        <ActionForm action={updateGoalValueAction} submitLabel="Update" className="mt-2 flex items-end gap-2 space-y-0 [&>div]:pt-0" resetOnSuccess={false} compact>
                          <input type="hidden" name="id" value={g.id} />
                          <input type="hidden" name="slug" value={ws.slug} />
                          <label className="flex-1">
                            <span className="sr-only">New value for {g.title}</span>
                            <input name="currentValue" type="number" step="any" defaultValue={g.currentValue} className="crm-field h-[1.875rem] text-[0.8125rem]" />
                          </label>
                        </ActionForm>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-3 text-[0.8125rem] text-muted-foreground">No goal yet. A number to move makes drift easy to see.</p>
            )}
          </Card>

          <Card title="Activity">
            {activity.length ? (
              <ol className="relative space-y-3 border-l border-[var(--crm-line)] pl-4">
                {activity.map((a) => (
                  <li key={a.id} className="relative">
                    <span aria-hidden className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-white" style={{ background: c.solid }} />
                    <p className="text-[0.8125rem] leading-snug">{a.summary}</p>
                    <p className="mt-0.5 text-[0.75rem] text-muted-foreground">
                      {ago(a.occurredAt)}
                      {a.source !== "manual" ? ` · via ${a.source === "mcp" ? "Hermes" : a.source}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[0.8125rem] text-muted-foreground">Nothing logged yet.</p>
            )}
          </Card>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <section id="add" className="crm-card scroll-mt-24 p-5">
          <h2 className="mb-4 text-[0.9375rem] font-semibold">Add to {ws.name}</h2>
          <ActionForm action={createItemAction} submitLabel="Add item">
            <NewItemFields slug={ws.slug} />
          </ActionForm>
        </section>

        <div className="grid grid-cols-1 content-start gap-3">
          <section className="crm-card p-5">
            <h2 className="mb-4 text-[0.9375rem] font-semibold">Log what you did</h2>
            <ActionForm action={logNoteAction} submitLabel="Log it">
              <input type="hidden" name="workspace" value={ws.slug} />
              <Field label="What happened">
                <input name="summary" required minLength={3} maxLength={500} className="crm-field" placeholder="e.g. Fixed the beta deploy" />
              </Field>
            </ActionForm>
          </section>

          <section id="goal" className="crm-card scroll-mt-24 p-5">
            <h2 className="mb-4 text-[0.9375rem] font-semibold">New goal</h2>
            <ActionForm action={createGoalAction} submitLabel="Add goal">
              <input type="hidden" name="workspace" value={ws.slug} />
              <Field label="Goal">
                <input name="title" required minLength={2} maxLength={200} className="crm-field" placeholder="e.g. Paying stores" />
              </Field>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field label="Now">
                  <input name="currentValue" type="number" step="any" defaultValue={0} className="crm-field" />
                </Field>
                <Field label="Target">
                  <input name="targetValue" type="number" step="any" required className="crm-field" />
                </Field>
                <Field label="Unit">
                  <input name="unit" maxLength={20} className="crm-field" placeholder="$, subs" />
                </Field>
                <Field label="By">
                  <input name="dueDate" type="date" className="crm-field" />
                </Field>
              </div>
            </ActionForm>
          </section>
        </div>
      </div>

      <section id="settings" className="crm-card mt-3 scroll-mt-24 p-5">
        <h2 className="mb-4 text-[0.9375rem] font-semibold">Settings</h2>
        {ws.slug ? (
          <ActionForm action={updateWorkspaceAction} submitLabel="Save settings" resetOnSuccess={false}>
            <input type="hidden" name="id" value={ws.id} />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <Field label="Name">
                <input name="name" defaultValue={ws.name} required minLength={2} maxLength={60} className="crm-field" />
              </Field>
              <Field label="Focus target (%)">
                <input name="focusTarget" type="number" min={0} max={100} defaultValue={ws.focusTarget} className="crm-field" />
              </Field>
              <Field label="Status">
                <select name="status" defaultValue={ws.status} className="crm-field">
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="archived">Archived</option>
                </select>
              </Field>
              <Field label="Colour">
                <select name="color" defaultValue={ws.color} className="crm-field">
                  {WORKSPACE_COLOR_KEYS.map((k) => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Description">
              <input name="description" defaultValue={ws.description ?? ""} maxLength={300} className="crm-field" />
            </Field>
          </ActionForm>
        ) : (
          <EmptyState title="Missing workspace" />
        )}
        <p className="mt-3 flex items-center gap-2 text-[0.75rem] text-muted-foreground">
          <span className="size-2.5 rounded-[3px]" style={{ background: WORKSPACE_COLORS[ws.color as keyof typeof WORKSPACE_COLORS]?.solid }} />
          slug <code className="rounded bg-[#f2f2ef] px-1 py-0.5 text-[0.75rem]">{ws.slug}</code> — Hermes can use this name in MCP calls.
        </p>
      </section>
    </PageShell>
  );
}
