import Link from "next/link";

import { listConnections, listWorkItems, listWorkspaces } from "@kit/database";
import { cn } from "@kit/ui/lib/utils";

import { DayPanel } from "@/components/crm/calendar/day-panel";
import { MonthGrid, itemDay, monthOf, monthRange, monthTitle } from "@/components/crm/calendar/month-grid";
import { ProviderLogo } from "@/components/crm/channels";
import { PageShell, PageTitle } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { PROVIDERS } from "@/lib/crm/channels";
import { today as todayFn } from "@/lib/crm/dates";
import { colorOf } from "@/lib/crm/palette";
import { toPublic } from "@/lib/crm/public";

export const metadata = { title: "Calendar · webdevarif CRM" };
export const dynamic = "force-dynamic";

/**
 * Everything you are doing, across every workspace: posts per network per
 * day, tasks, and what went out. Click a day from today on to plan.
 */
export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ m?: string; d?: string; w?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const t = todayFn();
  const ym = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : monthOf(t);
  const { start, end } = monthRange(ym);
  const selected = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") ? sp.d! : monthOf(t) === ym ? t : `${ym}-01`;

  const [workspaces, items, connections] = await Promise.all([
    listWorkspaces(user.id),
    listWorkItems(user.id, { from: start, to: end, statuses: ["todo", "doing", "done"], limit: 2000 }),
    listConnections(user.id),
  ]);
  const filter = workspaces.find((w) => w.slug === sp.w);
  const wsById = new Map(workspaces.map((w) => [w.id, w]));
  const shown = filter ? items.filter((i) => i.workspaceId === filter.id) : items;
  const conns = (filter ? connections.filter((c) => c.workspaceId === filter.id) : connections).map((c) => ({
    ...toPublic(c),
    workspaceName: wsById.get(c.workspaceId)?.name,
    workspaceSlug: wsById.get(c.workspaceId)?.slug,
  }));
  const social = conns.filter((c) => PROVIDERS[c.provider]?.group === "social");

  const href = (o: { m?: string; d?: string; w?: string | null }) => {
    const p = new URLSearchParams();
    const m = o.m ?? ym;
    if (m !== monthOf(t)) p.set("m", m);
    if (o.d) p.set("d", o.d);
    const w = o.w === null ? undefined : (o.w ?? sp.w);
    if (w) p.set("w", w);
    const q = p.toString();
    return `/dashboard/calendar${q ? `?${q}` : ""}`;
  };

  const inMonth = shown.filter((i) => monthOf(itemDay(i) ?? "") === ym);
  const postsInMonth = inMonth.filter((i) => i.publishStatus);
  const posted = postsInMonth.filter((i) => i.publishStatus === "published").length;
  const dayItems = shown.filter((i) => itemDay(i) === selected);

  return (
    <PageShell>
      <PageTitle
        title="Calendar"
        subtitle={`${monthTitle(ym)}: ${postsInMonth.length} posts (${posted} out), ${inMonth.length - postsInMonth.length} tasks${filter ? ` · ${filter.name}` : " · all workspaces"}`}
      />

      <nav aria-label="Filter by workspace" className="mb-4 flex flex-wrap gap-1.5">
        <Link href={href({ w: null })} className={cn("crm-btn crm-btn-sm", !filter ? "crm-btn-secondary" : "crm-btn-ghost")}>
          All workspaces
        </Link>
        {workspaces.map((w) => (
          <Link key={w.id} href={href({ w: w.slug })} className={cn("crm-btn crm-btn-sm", filter?.id === w.id ? "crm-btn-secondary" : "crm-btn-ghost")}>
            <span className="size-2 rounded-[2px]" style={{ background: colorOf(w.color).solid }} />
            {w.name}
          </Link>
        ))}
      </nav>

      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
        <MonthGrid
          ym={ym}
          today={t}
          selected={selected}
          items={shown}
          connections={conns}
          workspaceColor={(id) => colorOf(wsById.get(id ?? "")?.color).solid}
          hrefFor={(q) => href(q)}
          taskWorkspace={filter?.slug}
          workspaces={workspaces.map((w) => ({ slug: w.slug, name: w.name }))}
          connectHref={filter ? `/dashboard/workspaces/${filter.slug}/settings#connections` : "/dashboard/workspaces"}
        />
        <div className="grid grid-cols-1 gap-3">
          <DayPanel
            day={selected}
            today={t}
            items={dayItems}
            workspaces={wsById}
            connectionLabel={new Map(conns.map((c) => [c.id, c.label]))}
          />
          <section className="crm-card px-4 py-3">
            <h2 className="mb-2 text-[0.8125rem] font-semibold text-muted-foreground">Posting to</h2>
            {social.length ? (
              <ul className="space-y-1.5">
                {social.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 text-[0.8125rem]">
                    <ProviderLogo provider={PROVIDERS[c.provider]} size={16} />
                    <span className="truncate">{c.label}</span>
                    <span className="ml-auto shrink-0 text-[0.75rem] text-muted-foreground">{c.workspaceName}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[0.8125rem] text-muted-foreground">
                No accounts yet. Open a workspace, then Settings, then Connect.
              </p>
            )}
          </section>
        </div>
      </div>
    </PageShell>
  );
}
