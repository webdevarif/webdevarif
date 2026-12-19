import type { WorkItemRow, WorkspaceRow } from "@kit/database";
import { cn } from "@kit/ui/lib/utils";

import { fmtTime } from "@/lib/crm/dates";
import { dhakaTime, displayTitle, easternTime } from "@/lib/crm/item-display";
import { PROVIDERS, type ProviderId } from "@/lib/crm/channels";

import { ProviderLogo } from "../channels";
import { ItemRow } from "../items";
import { ItemDrawer } from "../item-drawer";
import { CancelSchedule } from "./cancel-schedule";
import type { GhostStep } from "./month-grid";
import { PostActions } from "./post-actions";

const dayLong = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

const STATUS: Record<string, { label: string; className: string }> = {
  scheduled: { label: "Scheduled", className: "bg-[#fff1e9] text-[#b93f08]" },
  publishing: { label: "Posting…", className: "bg-[#fff1e9] text-[#b93f08]" },
  manual: { label: "Reminder", className: "bg-[#f1f1ee] text-[#55575c]" },
  published: { label: "Posted", className: "bg-[#e9f8ef] text-[#15803d]" },
  failed: { label: "Failed", className: "bg-[#fdecec] text-[#b42318]" },
};

/**
 * The short panel beside the calendar: what is on the chosen day. Posts
 * show their account, time and state with one or two actions; tasks are the
 * usual tick-off rows. Creating things happens from the day itself.
 */
type Prog = { done: number; total: number };

export function DayPanel({
  day,
  today,
  items,
  workspaces,
  connectionLabel,
  progress,
  overdue = [],
  steps = [],
}: {
  day: string;
  today: string;
  items: WorkItemRow[];
  workspaces: Map<string, WorkspaceRow>;
  connectionLabel: Map<string, string>;
  progress?: Map<string, Prog>;
  /** Open items from earlier days; shown first when the panel is on today. */
  overdue?: WorkItemRow[];
  /** Open steps due on this day (and, on today, overdue ones). */
  steps?: (GhostStep & { late: boolean })[];
}) {
  const live = items.filter((i) => i.status !== "dropped");
  const isDone = (i: WorkItemRow) => i.status === "done" || (i.publishStatus === "published" && !i.template);
  const byTime = (a: WorkItemRow, b: WorkItemRow) => (a.scheduledAt?.getTime() ?? Infinity) - (b.scheduledAt?.getTime() ?? Infinity);
  const open = live.filter((i) => !isDone(i)).sort(byTime);
  const finished = live.filter(isDone).sort(byTime);
  // The thing that goes out (a video or post with an exact time) is pinned above the plain tasks.
  const pinned = open.filter((i) => i.publishStatus || i.kind === "video");
  const rest = open.filter((i) => !pinned.includes(i));
  const late = day === today ? overdue.filter((i) => !live.some((x) => x.id === i.id)) : [];

  const row = (it: WorkItemRow) => (
    <Row key={it.id} it={it} workspaces={workspaces} connectionLabel={connectionLabel} prog={progress?.get(it.id)} />
  );

  return (
    <section className="crm-card">
      <header className="flex items-baseline justify-between gap-2 border-b border-[var(--crm-line)] px-4 py-3">
        <h2 className="text-[0.9375rem] font-semibold">{dayLong.format(new Date(`${day}T00:00:00Z`))}</h2>
        {day === today ? <span className="text-[0.75rem] font-semibold text-[#f25812]">Today</span> : day < today ? <span className="text-[0.75rem] text-muted-foreground">Past</span> : null}
      </header>
      <div className="space-y-3 p-2">
        {late.length ? (
          <div>
            <h3 className="mb-1 px-2 text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-[#b42318]">Overdue · {late.length}</h3>
            <ul className="space-y-1.5">{late.map(row)}</ul>
          </div>
        ) : null}

        {steps.length ? (
          <div>
            <h3 className="mb-1 px-2 text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Steps due · {steps.length}</h3>
            <ul className="space-y-1">
              {steps.map((g) => (
                <li key={`${g.itemId}${g.stepKey}`}>
                  <ItemDrawer itemId={g.itemId} className="flex w-full items-start gap-2 rounded-[8px] border border-dashed border-[#d6d6d0] bg-white px-2.5 py-1.5 text-left text-[0.75rem] hover:bg-[#f9f9f6]">
                    <span className="num mt-px font-semibold">{g.stepKey}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block leading-snug">{g.label}</span>
                      <span className="block text-[0.6875rem] text-muted-foreground">
                        {displayTitle(g.title)} · {g.owner}
                        {g.late ? <span className="font-semibold text-[#b42318]"> · due {g.dueDate.slice(5)}</span> : null}
                      </span>
                    </span>
                  </ItemDrawer>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {live.length === 0 && !late.length && !steps.length ? (
          <p className="px-2 py-6 text-center text-[0.8125rem] text-muted-foreground">
            {day < today ? "Nothing happened on this day." : "Nothing planned. Click the day in the calendar to add a post or task."}
          </p>
        ) : null}

        {pinned.length ? <ul className="space-y-1.5">{pinned.map(row)}</ul> : null}
        {rest.length ? (
          <ul className={cn(pinned.length && "border-t border-[var(--crm-line)] pt-2")}>
            {rest.map((it) => (
              <ItemRow key={it.id} item={it} workspace={workspaces.get(it.workspaceId ?? "")} />
            ))}
          </ul>
        ) : null}

        {finished.length ? (
          <details className="group rounded-[8px] border border-[var(--crm-line)] bg-[#fafaf8]">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-[0.8125rem] font-medium text-muted-foreground">
              <span>{day === today ? "Done today" : "Done"} · {finished.length}</span>
              <span className="text-[0.6875rem] group-open:hidden">Show</span>
              <span className="hidden text-[0.6875rem] group-open:inline">Hide</span>
            </summary>
            <ul className="space-y-1.5 p-2 opacity-70">{finished.map(row)}</ul>
          </details>
        ) : null}
      </div>
    </section>
  );
}

function Row({ it, workspaces, connectionLabel, prog }: { it: WorkItemRow; workspaces: Map<string, WorkspaceRow>; connectionLabel: Map<string, string>; prog?: Prog }) {
  const p = PROVIDERS[(it.channel ?? "") as ProviderId];
  const st = it.publishStatus ? (STATUS[it.publishStatus] ?? STATUS.manual!) : it.status === "done" ? STATUS.published! : null;
  const ws = workspaces.get(it.workspaceId ?? "");
  const video = it.kind === "video";
  const managed = Boolean(it.template);
  return (
    <li className={cn("rounded-[8px] border px-3 py-2.5", video ? "border-[#ffd9c4] bg-[#fffaf6]" : "border-[var(--crm-line)] bg-[#fcfcfb]")}>
      <div className="flex items-center gap-2">
        {p ? <ProviderLogo provider={p} size={16} /> : null}
        <span className="truncate text-[0.75rem] font-medium text-muted-foreground">
          {connectionLabel.get(it.connectionId ?? "") ?? p?.name ?? it.channel ?? it.kind}
          {ws ? ` · ${ws.name}` : ""}
        </span>
        {it.scheduledAt ? (
          <span className="num ml-auto shrink-0 text-right text-[0.75rem] leading-tight text-muted-foreground">
            {video && it.channel === "youtube" ? (
              <>
                <span className="font-semibold text-foreground">{dhakaTime(it.scheduledAt)}</span> Dhaka
                <span className="block text-[0.6875rem]">{easternTime(it.scheduledAt)}</span>
              </>
            ) : (
              fmtTime(it.scheduledAt)
            )}
          </span>
        ) : null}
      </div>
      <p className="mt-1.5 line-clamp-2 text-[0.8125rem] leading-snug text-foreground">{displayTitle(it.title)}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {st ? <span className={cn("rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-semibold", st.className)}>{st.label}</span> : null}
        <span className="text-[0.6875rem] text-muted-foreground">{video ? "Video" : it.kind === "post" ? "Post" : it.kind}</span>
        {it.externalUrl ? (
          <a href={it.externalUrl} target="_blank" rel="noreferrer" className="text-[0.75rem] font-medium text-[var(--crm-accent-ink)] hover:underline">
            {it.publishStatus === "published" ? "View post" : "Open link"}
          </a>
        ) : null}
      </div>
      {prog ? (
        <ItemDrawer itemId={it.id} className="mt-2 flex w-full items-center gap-2 rounded-[7px] text-left text-[0.75rem] text-muted-foreground hover:text-foreground">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#eceae6]" aria-hidden>
            <span className="block h-full rounded-full bg-[#f25812]" style={{ width: `${Math.round((prog.done / Math.max(1, prog.total)) * 100)}%` }} />
          </span>
          <span className="num shrink-0 font-medium">{prog.done}/{prog.total} steps</span>
        </ItemDrawer>
      ) : null}
      {it.publishError && it.publishStatus === "failed" ? <p className="mt-1.5 text-[0.75rem] text-[#b42318]">{it.publishError}</p> : null}
      {it.publishStatus && !managed ? <PostActions id={it.id} status={it.publishStatus} api={p?.publish === "api"} /> : null}
      {managed && it.publishStatus === "scheduled" ? <CancelSchedule id={it.id} /> : null}
    </li>
  );
}
