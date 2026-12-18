import Link from "next/link";

import { listWorkItems, listWorkspaces, type WorkItemRow } from "@kit/database";
import { cn } from "@kit/ui/lib/utils";

import { createItemAction } from "@/app/(app)/dashboard/_crm/actions";
import { ActionForm } from "@/components/crm/action-form";
import { CHANNEL_LABEL, ItemRow, NewItemFields, itemDay } from "@/components/crm/items";
import { Card, PageShell, PageTitle } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { addDays, fmtTime, today } from "@/lib/crm/dates";
import { colorOf } from "@/lib/crm/palette";

export const metadata = { title: "Calendar · webdevarif CRM" };
export const dynamic = "force-dynamic";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const dayLong = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

function monthOf(day: string) {
  return day.slice(0, 7);
}
function shiftMonth(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string; d?: string; w?: string }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const t = today();
  const ym = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : monthOf(t);
  const first = `${ym}-01`;
  const startDow = new Date(`${first}T00:00:00Z`).getUTCDay();
  const gridStart = addDays(first, -startDow);
  const gridEnd = addDays(gridStart, 41);
  const selected = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") ? sp.d! : monthOf(t) === ym ? t : first;

  const [workspaces, items] = await Promise.all([
    listWorkspaces(user.id),
    listWorkItems(user.id, { from: gridStart, to: gridEnd, statuses: ["todo", "doing", "done"], limit: 1000 }),
  ]);
  const filter = workspaces.find((w) => w.slug === sp.w);
  const wsById = new Map(workspaces.map((w) => [w.id, w]));
  const shown = filter ? items.filter((i) => i.workspaceId === filter.id) : items;

  const byDay = new Map<string, WorkItemRow[]>();
  for (const it of shown) {
    const d = itemDay(it);
    if (!d) continue;
    byDay.set(d, [...(byDay.get(d) ?? []), it]);
  }
  const selectedItems = byDay.get(selected) ?? [];
  const q = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { m: ym, w: sp.w, ...o };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/dashboard/calendar?${p.toString()}`;
  };
  const monthCount = shown.filter((i) => monthOf(itemDay(i) ?? "") === ym).length;

  return (
    <PageShell>
      <PageTitle
        title="Calendar"
        subtitle={`${monthCount} item${monthCount === 1 ? "" : "s"} in ${monthFmt.format(new Date(`${first}T00:00:00Z`))}${filter ? ` · ${filter.name}` : ""}`}
        actions={
          <>
            <div className="flex items-center rounded-[10px] border border-border bg-white p-0.5 shadow-[var(--crm-shadow)]">
              <Link href={q({ m: shiftMonth(ym, -1), d: undefined })} className="crm-btn crm-btn-ghost h-8 px-2.5" aria-label="Previous month">‹</Link>
              <Link href={q({ m: monthOf(t), d: t })} className="crm-btn crm-btn-ghost h-8 px-3 text-[0.8125rem]">Today</Link>
              <Link href={q({ m: shiftMonth(ym, 1), d: undefined })} className="crm-btn crm-btn-ghost h-8 px-2.5" aria-label="Next month">›</Link>
            </div>
            <a href="#add" className="crm-btn crm-btn-primary">Schedule</a>
          </>
        }
      />

      <div className="mb-3 flex flex-wrap gap-1.5">
        <Link href={q({ w: undefined })} className={cn("crm-btn crm-btn-sm", !filter ? "crm-btn-secondary" : "crm-btn-ghost")}>All</Link>
        {workspaces.map((w) => (
          <Link key={w.id} href={q({ w: w.slug })} className={cn("crm-btn crm-btn-sm", filter?.id === w.id ? "crm-btn-secondary" : "crm-btn-ghost")}>
            <span className="size-2 rounded-[2px]" style={{ background: colorOf(w.color).solid }} />
            {w.name}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="crm-card overflow-hidden">
          <div className="grid grid-cols-7 border-b border-[var(--crm-line)] bg-[#fafaf8]">
            {WEEKDAYS.map((d) => (
              <div key={d} className="px-3 py-2 text-[0.75rem] font-medium text-muted-foreground">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: 42 }, (_, i) => {
              const day = addDays(gridStart, i);
              const inMonth = monthOf(day) === ym;
              const list = byDay.get(day) ?? [];
              const isToday = day === t;
              const isSel = day === selected;
              return (
                <Link
                  key={day}
                  href={q({ d: day })}
                  scroll={false}
                  className={cn(
                    "group relative min-h-[116px] border-b border-r border-[var(--crm-line)] p-1.5 transition-colors [&:nth-child(7n)]:border-r-0",
                    inMonth ? "bg-white hover:bg-[#fcfcfa]" : "bg-[#fafaf8] text-muted-foreground",
                    isSel && "bg-[#fff8f4] ring-1 ring-inset ring-[#ffd2bd]",
                  )}
                >
                  <span
                    className={cn(
                      "num mb-1 inline-flex size-6 items-center justify-center rounded-full text-[0.75rem]",
                      isToday ? "bg-[#ff5b14] font-semibold text-white" : inMonth ? "text-foreground" : "text-[var(--crm-faint)]",
                    )}
                  >
                    {Number(day.slice(8))}
                  </span>
                  <ul className="space-y-1">
                    {list.slice(0, 3).map((it) => {
                      const ws = wsById.get(it.workspaceId ?? "");
                      const col = colorOf(ws?.color);
                      return (
                        <li
                          key={it.id}
                          className={cn("truncate rounded-[6px] px-1.5 py-0.5 text-[0.6875rem] leading-[1.35rem]", it.status === "done" && "line-through opacity-60")}
                          style={{ background: col.soft, color: col.ink, boxShadow: `inset 2px 0 0 ${col.solid}` }}
                          title={`${it.title}${it.channel ? ` · ${CHANNEL_LABEL[it.channel]}` : ""}`}
                        >
                          {it.scheduledAt ? <span className="num font-semibold">{fmtTime(it.scheduledAt)} </span> : null}
                          {it.title}
                        </li>
                      );
                    })}
                    {list.length > 3 ? <li className="px-1.5 text-[0.6875rem] font-medium text-muted-foreground">+{list.length - 3} more</li> : null}
                  </ul>
                </Link>
              );
            })}
          </div>
        </section>

        <div className="grid grid-cols-1 content-start gap-3">
          <Card title={dayLong.format(new Date(`${selected}T00:00:00Z`))} action={selected === t ? <span className="text-[0.75rem] font-medium text-[#ff5b14]">Today</span> : null} bodyClassName="px-2.5 pt-2">
            {selectedItems.length ? (
              <ul>{selectedItems.map((it) => <ItemRow key={it.id} item={it} workspace={wsById.get(it.workspaceId ?? "")} />)}</ul>
            ) : (
              <p className="px-2.5 py-6 text-center text-sm text-muted-foreground">Nothing on this day.</p>
            )}
          </Card>

          <section id="add" className="crm-card scroll-mt-24 p-5">
            <h2 className="mb-4 text-[0.9375rem] font-semibold">Schedule something</h2>
            <ActionForm action={createItemAction} submitLabel="Add to calendar">
              <NewItemFields workspaces={workspaces} defaultDay={selected} />
            </ActionForm>
          </section>
        </div>
      </div>
    </PageShell>
  );
}
