import Link from "next/link";

import type { WorkItemRow } from "@kit/database";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, FlagIcon, PlayGlyphIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { addDays, dayOf, fmtTime } from "@/lib/crm/dates";
import { dhakaTime, displayTitle, easternTime } from "@/lib/crm/item-display";
import { itemNetworks } from "../item-icons";
import { PROVIDERS, type ProviderId } from "@/lib/crm/channels";
import { colorOf } from "@/lib/crm/palette";

import { ProviderLogo } from "../channels";
import { DayMenu, type MenuConnection } from "./day-menu";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export function monthOf(day: string) {
  return day.slice(0, 7);
}
export function shiftMonth(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
export function monthRange(ym: string) {
  const first = `${ym}-01`;
  const start = addDays(first, -new Date(`${first}T00:00:00Z`).getUTCDay());
  return { first, start, end: addDays(start, 41) };
}
export function monthTitle(ym: string) {
  return monthFmt.format(new Date(`${ym}-01T00:00:00Z`));
}

/** The day an item sits on: its scheduled day (Dhaka), else its due day. */
export function itemDay(it: WorkItemRow): string | null {
  return it.scheduledAt ? dayOf(it.scheduledAt) : it.dueDate;
}

/** Social posts are counted per network; everything else (tasks, videos, milestones) gets its own chip. */
const isPost = (it: WorkItemRow) => Boolean(it.publishStatus) && it.kind === "post";
const isDonePost = (it: WorkItemRow) => it.publishStatus === "published";
const isFailed = (it: WorkItemRow) => it.publishStatus === "failed";
const isPending = (it: WorkItemRow) => it.publishStatus === "scheduled" || it.publishStatus === "publishing" || it.publishStatus === "manual";

/**
 * Month grid shared by the main calendar and every workspace calendar.
 * Each day shows the networks it posts to (logo + count), tasks, and at the
 * bottom a green tick count for what went out and an orange count for what
 * is still left. Past days are read-only; today and later open the plan menu.
 */
export type GhostStep = { itemId: string; title: string; stepKey: string; label: string; owner: string; dueDate: string };
/** A blog post on a day (from the blog line, not a work item): planned or live. */
export type BlogMark = { day: string; slug: string; title: string; live: boolean };

export function MonthGrid({
  ym,
  today,
  selected,
  items,
  connections,
  workspaceColor,
  hrefFor,
  taskWorkspace,
  workspaces,
  connectHref,
  progress,
  ghosts,
  blogs,
}: {
  ym: string;
  today: string;
  selected: string;
  items: WorkItemRow[];
  connections: MenuConnection[];
  /** Colour for tasks without a workspace mapping (workspace calendar). */
  workspaceColor?: (workspaceId: string | null) => string;
  hrefFor: (q: { m?: string; d?: string }) => string;
  taskWorkspace?: string;
  workspaces?: { slug: string; name: string }[];
  connectHref?: string;
  /** done / total steps per item id. */
  progress?: Map<string, { done: number; total: number }>;
  /** Open steps with a due day, shown as small ghost entries on that day. */
  ghosts?: GhostStep[];
  /** Blog posts of the blog line, shown with a blog mark. */
  blogs?: BlogMark[];
}) {
  const { start } = monthRange(ym);
  const blogsByDay = new Map<string, BlogMark[]>();
  for (const b of blogs ?? []) blogsByDay.set(b.day, [...(blogsByDay.get(b.day) ?? []), b]);
  const ghostsByDay = new Map<string, GhostStep[]>();
  for (const g of ghosts ?? []) ghostsByDay.set(g.dueDate, [...(ghostsByDay.get(g.dueDate) ?? []), g]);
  const byDay = new Map<string, WorkItemRow[]>();
  for (const it of items) {
    if (it.status === "dropped") continue;
    const d = itemDay(it);
    if (d) byDay.set(d, [...(byDay.get(d) ?? []), it]);
  }

  return (
    <section className="crm-card overflow-hidden">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--crm-line)] px-4 py-3">
        <h2 className="text-[1rem] font-semibold">{monthTitle(ym)}</h2>
        <div className="flex items-center gap-1.5">
          <Link href={hrefFor({ m: shiftMonth(ym, -1) })} scroll={false} aria-label="Previous month" className="crm-btn crm-btn-secondary crm-btn-sm crm-btn-icon">
            <ChevronLeftIcon />
          </Link>
          <Link href={hrefFor({ m: monthOf(today), d: today })} scroll={false} className="crm-btn crm-btn-secondary crm-btn-sm">
            Today
          </Link>
          <Link href={hrefFor({ m: shiftMonth(ym, 1) })} scroll={false} aria-label="Next month" className="crm-btn crm-btn-secondary crm-btn-sm crm-btn-icon">
            <ChevronRightIcon />
          </Link>
        </div>
      </header>
      <div className="grid grid-cols-7 border-b border-[var(--crm-line)] bg-[#fafaf8]">
        {WEEKDAYS.map((d) => (
          <div key={d} className="px-2.5 py-2 text-[0.75rem] font-medium text-muted-foreground">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {Array.from({ length: 42 }, (_, i) => {
          const day = addDays(start, i);
          const list = byDay.get(day) ?? [];
          const past = day < today;
          const inMonth = monthOf(day) === ym;
          const cellClass = cn(
            "group relative flex min-h-[78px] w-full sm:min-h-[118px] flex-col border-b border-r border-[var(--crm-line)] p-1.5 text-left transition-colors [&:nth-child(7n)]:border-r-0",
            past ? "cursor-default bg-[#f9f9f7]" : "cursor-pointer bg-white hover:bg-[#fffaf6]",
            !inMonth && "opacity-55",
            day === selected && "bg-[#fff6f0] ring-1 ring-inset ring-[#ffcfb6]",
          );
          const content = <CellContent day={day} today={today} list={list} workspaceColor={workspaceColor} progress={progress} ghosts={ghostsByDay.get(day)} blogs={blogsByDay.get(day)} />;
          return past ? (
            <Link key={day} href={hrefFor({ d: day })} scroll={false} className={cellClass} aria-label={`${day}, ${list.length} items`}>
              {content}
            </Link>
          ) : (
            <DayMenu
              key={day}
              day={day}
              today={today}
              connections={connections}
              taskWorkspace={taskWorkspace}
              workspaces={workspaces}
              connectHref={connectHref}
              dayHref={hrefFor({ d: day })}
              className={cellClass}
            >
              {content}
            </DayMenu>
          );
        })}
      </div>
    </section>
  );
}

function CellContent({
  day,
  today,
  list,
  workspaceColor,
  progress,
  ghosts,
  blogs,
}: {
  day: string;
  today: string;
  list: WorkItemRow[];
  workspaceColor?: (workspaceId: string | null) => string;
  progress?: Map<string, { done: number; total: number }>;
  ghosts?: GhostStep[];
  blogs?: BlogMark[];
}) {
  const posts = list.filter(isPost);
  const tasks = list.filter((i) => !isPost(i));
  const byChannel = new Map<string, number>();
  for (const p of posts) byChannel.set(p.channel ?? "other", (byChannel.get(p.channel ?? "other") ?? 0) + 1);
  const done = posts.filter(isDonePost).length;
  const left = posts.filter(isPending).length;
  const failed = posts.filter(isFailed).length;

  return (
    <span className="flex h-full w-full flex-col gap-1">
      <span className="flex items-start justify-between gap-1">
        <span
          className={cn(
            "num inline-flex size-6 items-center justify-center rounded-full text-[0.75rem]",
            day === today ? "bg-[#f25812] font-semibold text-white shadow-[0_2px_4px_-1px_rgb(242_88_18/0.5)]" : day < today ? "text-[var(--crm-faint)]" : "text-foreground",
          )}
        >
          {Number(day.slice(8))}
        </span>
        {byChannel.size ? (
          <span className="flex flex-wrap justify-end gap-1">
            {[...byChannel.entries()].map(([ch, n]) => {
              const p = PROVIDERS[ch as ProviderId];
              return (
                <span key={ch} className="relative inline-flex size-[22px] items-center justify-center rounded-[6px] border border-[#e6e6e1] bg-white shadow-[0_1px_1px_rgb(16_24_40/0.06)]" title={`${p?.name ?? ch}: ${n}`}>
                  {p ? <ProviderLogo provider={p} size={13} /> : null}
                  {n > 1 ? (
                    <span className="num absolute -right-1.5 -top-1.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-[#17181a] px-1 text-[0.5625rem] font-bold leading-none text-white ring-2 ring-white">
                      {n}
                    </span>
                  ) : null}
                </span>
              );
            })}
          </span>
        ) : null}
      </span>

      {tasks.length ? (
        <span className="flex flex-col gap-0.5">
          {[...tasks].sort((x, y) => Number(x.status === "done") - Number(y.status === "done") || (x.scheduledAt?.getTime() ?? Infinity) - (y.scheduledAt?.getTime() ?? Infinity)).slice(0, 3).map((t) => (
            <Chip key={t.id} item={t} today={today} dot={workspaceColor?.(t.workspaceId) ?? colorOf(null).solid} prog={progress?.get(t.id)} />
          ))}
          {tasks.length > 3 ? <span className="px-1.5 text-[0.6875rem] font-medium text-muted-foreground">+{tasks.length - 3} more</span> : null}
        </span>
      ) : null}

      {blogs?.length ? (
        <span className="flex flex-col gap-0.5">
          {blogs.slice(0, 2).map((b) => (
            <span key={b.slug} title={`${b.live ? "Blog live" : "Blog planned"}: ${b.title}`} className={cn("flex items-center gap-1 truncate rounded-[5px] px-1 py-px text-[0.625rem] font-medium leading-tight", b.live ? "bg-[#e9f8ef] text-[#15803d]" : "border border-dashed border-[#f6b893] text-[#c2410c]")}>
              <span className="font-semibold">Blog</span>
              <span className="truncate font-normal">{b.title}</span>
            </span>
          ))}
        </span>
      ) : null}

      {ghosts?.length ? (
        <span className="flex flex-col gap-0.5">
          {ghosts.slice(0, 2).map((g) => (
            <span key={`${g.itemId}${g.stepKey}`} title={`${g.stepKey} ${g.label} · ${g.owner} · ${g.title}`} className="flex items-center gap-1 truncate rounded-[5px] border border-dashed border-[#d6d6d0] px-1 py-px text-[0.625rem] leading-tight text-[var(--crm-faint)]">
              <span className="num font-semibold">{g.stepKey}</span>
              <span className="truncate">{g.label}</span>
            </span>
          ))}
          {ghosts.length > 2 ? <span className="px-1.5 text-[0.625rem] text-muted-foreground">+{ghosts.length - 2} steps due</span> : null}
        </span>
      ) : null}

      {posts.length ? (
        <span className="mt-auto flex items-center justify-between gap-1 pt-1">
          {done ? (
            <span className="num inline-flex items-center gap-0.5 rounded-[5px] bg-[#e9f8ef] px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[#15803d]" title={`${done} posted`}>
              <CheckIcon className="size-3" /> {done}
            </span>
          ) : (
            <span />
          )}
          {failed ? (
            <span className="num rounded-[5px] bg-[#fdecec] px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[#b42318]" title={`${failed} failed`}>
              {failed} failed
            </span>
          ) : left ? (
            <span className="num rounded-[5px] bg-[#fff1e9] px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[#b93f08]" title={`${left} still to go`}>
              {left} left
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

/**
 * One item on a calendar day. Video = filled chip with the channel logo and
 * the time (Dhaka, plus US Eastern for YouTube); task = outlined; milestone =
 * flag; done = dimmed. Titles wrap to two lines. Items with a checklist show
 * a progress ring and done/total.
 */
function Chip({ item: t, today, dot, prog }: { item: WorkItemRow; today: string; dot: string; prog?: { done: number; total: number } }) {
  const p = PROVIDERS[(t.channel ?? "") as ProviderId];
  const published = t.publishStatus === "published";
  const video = t.kind === "video";
  // A finished video still waiting for its public time is scheduled, not done: one status everywhere (lib/crm/production).
  const sched = video && t.status === "done" && !published && !!t.scheduledAt && (itemDay(t) ?? "") >= today;
  const done = (t.status === "done" || (published && !t.template)) && !sched;
  const title = displayTitle(t.title);
  const yt = video && t.channel === "youtube" && t.scheduledAt;
  const time = t.scheduledAt ? (yt ? `${dhakaTime(t.scheduledAt)} · ${easternTime(t.scheduledAt).replace(/ (EST|EDT)$/, "")} ET` : fmtTime(t.scheduledAt)) : null;
  const nets = itemNetworks(t);
  const frac = prog ? prog.done / Math.max(1, prog.total) : 0;
  return (
    <span
      className={cn(
        "flex items-start gap-1 rounded-[5px] border px-1 py-0.5 text-[0.6875rem] leading-tight",
        video ? "border-[#ffd2b8] bg-[#fff1e9] text-[#8a3207]" : "border-[#e2e2dd] bg-white text-[var(--crm-ink-2)]",
        sched && "border-[#bbf0cf] bg-[#ecfdf3] text-[#166534]",
        done && "border-transparent bg-[#f4f4f1] text-[var(--crm-faint)] opacity-70",
      )}
      title={`${title}${time ? ` · ${time}` : ""}${prog ? ` · ${prog.done}/${prog.total} steps` : ""}${published ? " · Live" : sched ? " · Scheduled" : ""}`}
    >
      <span className="mt-px shrink-0">
        {p && (video || t.channel) ? <ProviderLogo provider={p} size={12} /> : nets.length ? <ProviderLogo provider={nets[0]!} size={12} /> : t.kind === "milestone" ? <FlagIcon className="size-3 text-[#f25812]" /> : <span className="mt-0.5 block size-1.5 rounded-full" style={{ background: dot }} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("line-clamp-2 break-words", done && "line-through")}>{title}</span>
        {time ? <span className="num block text-[0.625rem] font-medium opacity-80">{time}</span> : null}
      </span>
      {prog ? (
        <span className="flex shrink-0 flex-col items-center gap-px">
          <svg viewBox="0 0 20 20" className="size-4 -rotate-90" aria-hidden>
            <circle cx="10" cy="10" r="7.5" fill="none" stroke="#eceae6" strokeWidth="3" />
            <circle cx="10" cy="10" r="7.5" fill="none" stroke="#f25812" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(frac * 47.12).toFixed(2)} 47.12`} />
          </svg>
          <span className="num text-[0.5625rem] font-semibold leading-none">{prog.done}/{prog.total}</span>
        </span>
      ) : null}
    </span>
  );
}
