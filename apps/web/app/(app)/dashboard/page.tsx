import Link from "next/link";

import { listWorkspaces } from "@kit/database";

import { createItemAction, logNoteAction } from "@/app/(app)/dashboard/_crm/actions";
import { ActionForm } from "@/components/crm/action-form";
import { Donut, WeekBars } from "@/components/crm/charts";
import { ItemRow, NewItemFields } from "@/components/crm/items";
import {
  Card,
  Chip,
  EmptyState,
  Field,
  MetricGroup,
  PageShell,
  PageTitle,
  Progress,
  StatTile,
  TextLink,
  type ChipTone,
} from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { TZ, ago, fmtDay } from "@/lib/crm/dates";
import { fmtNum } from "@/lib/crm/format";
import { buildOverview, type Health } from "@/lib/crm/insights";
import { colorOf } from "@/lib/crm/palette";
import { NewWorkspaceDialog } from "@/components/crm/new-workspace";
import { ContentMachine } from "@/components/crm/production/content-machine";
import { loadMachine } from "@/lib/crm/production-data";

export const metadata = { title: "Home · webdevarif CRM" };
export const dynamic = "force-dynamic";

const HEALTH: Record<Health, { label: string; tone: ChipTone }> = {
  "on-track": { label: "On track", tone: "green" },
  drifting: { label: "Drifting", tone: "amber" },
  neglected: { label: "Neglected", tone: "rose" },
  new: { label: "New", tone: "neutral" },
};

function greeting(): string {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  if (h < 5) return "Working late";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function pctDelta(now: number, prev: number): { text: string; good: boolean | null } | null {
  // Under a handful of entries a percentage is noise ("↑1300%"), not news.
  if (prev < 3) return null;
  const d = Math.round(((now - prev) / prev) * 100);
  return { text: `${d >= 0 ? "↑" : "↓"} ${Math.abs(d)}%`, good: d === 0 ? null : d > 0 };
}

export default async function HomePage() {
  const user = await requireUser();
  const [o, allWs, machine] = await Promise.all([buildOverview(user.id), listWorkspaces(user.id), loadMachine(user.id)]);
  const wsById = new Map(allWs.map((w) => [w.id, w]));
  const name = (user.fullName || user.username).split(" ")[0];

  const needYou = o.workspaces.filter((w) => w.health === "drifting" || w.health === "neglected");
  const openToday = o.todayItems.filter((i) => i.status === "todo" || i.status === "doing");
  const avgGoal = o.goals.length ? Math.round(o.goals.reduce((n, g) => n + g.progress, 0) / o.goals.length) : 0;

  const summary = [
    `${openToday.length} open today`,
    o.overdue.length ? `${o.overdue.length} overdue` : null,
    needYou.length ? `${needYou.length} workspace${needYou.length > 1 ? "s" : ""} need${needYou.length > 1 ? "" : "s"} you` : "every workspace on track",
  ]
    .filter(Boolean)
    .join(" · ");

  const donut = o.workspaces.map((w) => ({
    key: w.ws.id,
    value: w.touches7,
    color: colorOf(w.ws.color).solid,
    label: w.ws.name,
  }));

  return (
    <PageShell>
      <PageTitle
        title={`${greeting()}, ${name}`}
        subtitle={summary}
        actions={
          <>
            <a href="#log" className="crm-btn crm-btn-secondary">Log what I did</a>
            <a href="#new-item" className="crm-btn crm-btn-primary">New item</a>
          </>
        }
      />

      {allWs.length === 0 ? (
        <div className="mb-6">
          <EmptyState
            title="Start with your first workspace"
            body="One per thing you run: Surfacly, GoFitment, TablePilot, Outreach, YouTube. Give each a share of your week and the home screen will tell you when one is being ignored."
            action={<NewWorkspaceDialog trigger="Create a workspace" />}
          />
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <MetricGroup title="Today">
          <StatTile label="Planned today" value={o.todayItems.length} hint={`${openToday.length} still open`} />
          <StatTile
            label="Overdue"
            value={<span className={o.overdue.length ? "text-[#e5484d]" : undefined}>{o.overdue.length}</span>}
            hint={o.overdue.length ? "clear these first" : "nothing late"}
          />
        </MetricGroup>
        <MetricGroup title="This week">
          <StatTile label="Finished" value={o.totals.doneWeek} hint="last 7 days" />
          <StatTile label="Activity" value={o.totals.touchesWeek} trend={pctDelta(o.totals.touchesWeek, o.totals.touchesPrevWeek)} hint="vs previous week" />
        </MetricGroup>
        <MetricGroup title="Direction">
          <StatTile label="Active goals" value={o.goals.length} hint={o.goals.length ? `avg ${avgGoal}% there` : "none yet"} />
          <StatTile
            label="Need attention"
            value={<span className={needYou.length ? "text-[#d97706]" : undefined}>{needYou.length}</span>}
            hint={`of ${o.workspaces.length} workspaces`}
          />
        </MetricGroup>
      </div>

      <ContentMachine rows={machine} />

      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <Card title="Weekly activity" action={<span className="text-[0.8125rem] text-muted-foreground">Last 7 days</span>}>
          <div className="mb-4 flex items-baseline gap-2">
            <span className="num text-[1.75rem] font-semibold leading-none">{o.totals.touchesWeek}</span>
            {pctDelta(o.totals.touchesWeek, o.totals.touchesPrevWeek) ? (
              <span className={`num text-[0.8125rem] font-semibold ${o.totals.touchesWeek >= o.totals.touchesPrevWeek ? "text-[#16a34a]" : "text-[#e5484d]"}`}>
                {pctDelta(o.totals.touchesWeek, o.totals.touchesPrevWeek)!.text}
              </span>
            ) : null}
            <span className="text-[0.8125rem] text-muted-foreground">vs last week</span>
          </div>
          <WeekBars data={o.week} today={o.today} />
        </Card>

        <Card title="Focus split" action={<span className="text-[0.8125rem] text-muted-foreground">Share vs target</span>}>
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center xl:flex-col 2xl:flex-row">
            <Donut segments={donut} total={o.totals.touchesWeek} label="Touches" />
            <ul className="w-full min-w-0 flex-1 space-y-2.5">
              {o.workspaces.length ? (
                o.workspaces.map((w) => (
                  <li key={w.ws.id} className="text-[0.8125rem]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: colorOf(w.ws.color).solid }} />
                        <span className="truncate text-foreground">{w.ws.name}</span>
                      </span>
                      <span className="num shrink-0 text-muted-foreground">
                        <span className="font-semibold text-foreground">{w.share7}%</span>
                        {w.ws.focusTarget ? ` / ${w.ws.focusTarget}%` : ""}
                      </span>
                    </div>
                    <div className="relative mt-1.5">
                      <Progress value={w.share7} color={colorOf(w.ws.color).solid} />
                      {w.ws.focusTarget ? (
                        <span
                          aria-hidden
                          className="absolute -top-0.5 h-2.5 w-[2px] rounded-full bg-[#17181a]/45"
                          style={{ left: `${Math.min(99, w.ws.focusTarget)}%` }}
                        />
                      ) : null}
                    </div>
                  </li>
                ))
              ) : (
                <li className="text-sm text-muted-foreground">No workspaces yet.</li>
              )}
            </ul>
          </div>
        </Card>
      </div>

      <Card
        className="mt-3"
        title="Workspaces"
        action={<TextLink href="/dashboard/workspaces">Manage</TextLink>}
        bodyClassName="px-0 pb-1"
      >
        {o.workspaces.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[0.875rem]">
              <thead>
                <tr className="border-y border-[var(--crm-line)] bg-[#fafaf8] text-[0.75rem] text-muted-foreground">
                  <th className="px-5 py-2.5 font-medium">Workspace</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">This week</th>
                  <th className="px-3 py-2.5 font-medium">Open</th>
                  <th className="px-3 py-2.5 font-medium">Overdue</th>
                  <th className="px-3 py-2.5 font-medium">Last touch</th>
                  <th className="px-5 py-2.5 font-medium">Goal</th>
                </tr>
              </thead>
              <tbody>
                {o.workspaces.map((w) => {
                  const g = w.goals[0];
                  const c = colorOf(w.ws.color);
                  return (
                    <tr key={w.ws.id} className="border-b border-[var(--crm-line)] last:border-0 hover:bg-[#fafaf8]">
                      <td className="px-5 py-3">
                        <Link href={`/dashboard/workspaces/${w.ws.slug}`} className="flex items-center gap-2.5 font-medium text-foreground hover:underline">
                          <span className="flex size-7 items-center justify-center rounded-[8px] text-[0.75rem] font-semibold" style={{ background: c.soft, color: c.ink }}>
                            {w.ws.name.slice(0, 1)}
                          </span>
                          {w.ws.name}
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <Chip tone={HEALTH[w.health].tone}>{HEALTH[w.health].label}</Chip>
                        <div className="mt-1 max-w-[220px] text-[0.75rem] text-muted-foreground">{w.reason}</div>
                      </td>
                      <td className="num px-3 py-3">
                        <span className="font-medium">{w.share7}%</span>
                        <span className="text-muted-foreground">{w.ws.focusTarget ? ` of ${w.ws.focusTarget}%` : ""}</span>
                      </td>
                      <td className="num px-3 py-3">{w.open}</td>
                      <td className={`num px-3 py-3 ${w.overdue ? "font-semibold text-[#e5484d]" : "text-muted-foreground"}`}>{w.overdue}</td>
                      <td className="px-3 py-3 text-muted-foreground">{w.lastAt ? ago(w.lastAt) : "never"}</td>
                      <td className="px-5 py-3">
                        {g ? (
                          <div className="w-40">
                            <div className="mb-1 flex justify-between gap-2 text-[0.75rem]">
                              <span className="truncate text-muted-foreground">{g.title}</span>
                              <span className="num font-medium">{g.progress}%</span>
                            </div>
                            <Progress value={g.progress} color={c.solid} />
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-5 pb-4">
            <EmptyState title="No workspaces yet" action={<NewWorkspaceDialog trigger="Create one" />} />
          </div>
        )}
      </Card>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Card title="Today" action={<TextLink href="/dashboard/calendar">Calendar</TextLink>} bodyClassName="px-2.5 pt-2">
          {o.todayItems.length ? (
            <ul>{o.todayItems.map((it) => <ItemRow key={it.id} item={it} workspace={wsById.get(it.workspaceId ?? "")} />)}</ul>
          ) : (
            <div className="flex flex-col items-center gap-3 px-2.5 py-8 text-center">
              <p className="text-sm text-muted-foreground">Nothing planned for today.</p>
              <a href="#new-item" className="crm-btn crm-btn-secondary crm-btn-sm">Plan something</a>
            </div>
          )}
        </Card>

        <Card title={o.overdue.length ? `Overdue · ${o.overdue.length}` : "Next 7 days"} bodyClassName="px-2.5 pt-2">
          {o.overdue.length ? (
            <ul className="mb-2">{o.overdue.map((it) => <ItemRow key={it.id} item={it} workspace={wsById.get(it.workspaceId ?? "")} />)}</ul>
          ) : null}
          {o.overdue.length ? <p className="px-2.5 pb-1 pt-2 text-[0.75rem] font-medium text-muted-foreground">Next 7 days</p> : null}
          {o.upcoming.length ? (
            <ul>{o.upcoming.map((it) => <ItemRow key={it.id} item={it} workspace={wsById.get(it.workspaceId ?? "")} />)}</ul>
          ) : (
            <p className="px-2.5 py-6 text-center text-sm text-muted-foreground">Nothing scheduled this week.</p>
          )}
        </Card>

        <Card title="Goals" action={<span className="text-[0.8125rem] text-muted-foreground">{o.goals.length} active</span>}>
          {o.goals.length ? (
            <ul className="space-y-4">
              {o.goals.map((g) => {
                const ws = wsById.get(g.workspaceId ?? "");
                return (
                  <li key={g.id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[0.875rem] font-medium">{g.title}</span>
                      <span className="num shrink-0 text-[0.8125rem] font-semibold">{g.progress}%</span>
                    </div>
                    <div className="mb-1.5 mt-0.5 flex justify-between gap-2 text-[0.75rem] text-muted-foreground">
                      <span className="truncate">{ws?.name ?? "Personal"}</span>
                      <span className="num shrink-0">
                        {fmtNum(g.currentValue, g.unit)} / {fmtNum(g.targetValue, g.unit)}
                        {g.dueDate ? ` · ${fmtDay(g.dueDate)}` : ""}
                      </span>
                    </div>
                    <Progress value={g.progress} color={ws ? colorOf(ws.color).solid : undefined} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">Add a goal inside a workspace.</p>
          )}
        </Card>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section id="new-item" className="crm-card scroll-mt-24 p-5">
          <h2 className="mb-4 text-[0.9375rem] font-semibold">New item</h2>
          <ActionForm action={createItemAction} submitLabel="Add item">
            <NewItemFields workspaces={allWs.filter((w) => w.status !== "archived")} />
          </ActionForm>
        </section>

        <div className="grid grid-cols-1 gap-3">
          <section id="log" className="crm-card scroll-mt-24 p-5">
            <h2 className="mb-1 text-[0.9375rem] font-semibold">Log what you did</h2>
            <p className="mb-4 text-[0.8125rem] text-muted-foreground">Work without an item still counts. Hermes writes here too.</p>
            <ActionForm action={logNoteAction} submitLabel="Log it">
              <Field label="What happened">
                <input name="summary" required minLength={3} maxLength={500} className="crm-field" placeholder="আজকে 5টা prospect email পাঠালাম" />
              </Field>
              <Field label="Workspace">
                <select name="workspace" className="crm-field" defaultValue="">
                  <option value="">None</option>
                  {allWs.filter((w) => w.status !== "archived").map((w) => (
                    <option key={w.id} value={w.slug}>{w.name}</option>
                  ))}
                </select>
              </Field>
            </ActionForm>
          </section>

          <Card title="Recent activity">
            {o.activity.length ? (
              <ol className="relative space-y-3 border-l border-[var(--crm-line)] pl-4">
                {o.activity.slice(0, 8).map((a) => {
                  const ws = wsById.get(a.workspaceId ?? "");
                  return (
                    <li key={a.id} className="relative">
                      <span
                        aria-hidden
                        className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-white"
                        style={{ background: ws ? colorOf(ws.color).solid : "#c8c8c3" }}
                      />
                      <p className="text-[0.8125rem] leading-snug text-foreground">{a.summary}</p>
                      <p className="mt-0.5 text-[0.75rem] text-muted-foreground">
                        {ws?.name ?? "Personal"} · {ago(a.occurredAt)}
                        {a.source !== "manual" ? ` · via ${a.source === "mcp" ? "Hermes" : a.source}` : ""}
                      </p>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="py-4 text-center text-sm text-muted-foreground">Nothing logged yet.</p>
            )}
          </Card>
        </div>
      </div>
    </PageShell>
  );
}
