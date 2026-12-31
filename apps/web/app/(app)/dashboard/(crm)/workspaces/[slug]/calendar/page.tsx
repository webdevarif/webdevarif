import Link from "next/link";
import { notFound } from "next/navigation";

import { findWorkspace, listConnections, listOpenSteps, listWorkItems, listWorkspaces, stepCounts } from "@kit/database";

import { DayPanel } from "@/components/crm/calendar/day-panel";
import { MonthGrid, itemDay, monthOf, monthRange, type BlogMark } from "@/components/crm/calendar/month-grid";
import { blogMarks } from "@/lib/crm/blog-marks";
import { hasTab } from "@/lib/crm/workspace-types";
import { PageShell } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { PROVIDERS } from "@/lib/crm/channels";
import { today as todayFn } from "@/lib/crm/dates";
import { colorOf } from "@/lib/crm/palette";
import { toPublic } from "@/lib/crm/public";

export const dynamic = "force-dynamic";

/** This workspace's plan: its posts per network per day and its tasks. */
export default async function WorkspaceCalendar({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ m?: string; d?: string }>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug) notFound();

  const t = todayFn();
  const ym = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : monthOf(t);
  const { start, end } = monthRange(ym);
  const selected = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") ? sp.d! : monthOf(t) === ym ? t : `${ym}-01`;
  const [items, connections, all] = await Promise.all([
    listWorkItems(user.id, { workspaceId: ws.id, from: start, to: end, statuses: ["todo", "doing", "done"], limit: 2000 }),
    listConnections(user.id, { workspaceId: ws.id }),
    listWorkspaces(user.id),
  ]);
  const blogs: BlogMark[] = hasTab(ws.type, "blog") ? await blogMarks({ userId: user.id, workspaceId: ws.id }, start, end) : [];
  const dayBlogs = blogs.filter((b) => b.day === selected);
  const overdue = selected === t ? await listWorkItems(user.id, { workspaceId: ws.id, overdueBefore: t, limit: 30 }) : [];
  const progress = await stepCounts(user.id, [...items, ...overdue].map((i) => i.id));
  const dueSteps = (await listOpenSteps(user.id, { workspaceId: ws.id, to: end, withDueOnly: true })).filter((s) => s.dueDate);
  const ghosts = dueSteps.filter((s) => s.dueDate! >= start).map((s) => ({ itemId: s.itemId, title: s.title, stepKey: s.stepKey, label: s.label, owner: s.owner, dueDate: s.dueDate! }));
  const panelSteps = dueSteps
    .filter((s) => s.dueDate === selected || (selected === t && s.dueDate! < t))
    .map((s) => ({ itemId: s.itemId, title: s.title, stepKey: s.stepKey, label: s.label, owner: s.owner, dueDate: s.dueDate!, late: s.dueDate! < t }));
  const conns = connections.map(toPublic);
  const social = conns.filter((c) => PROVIDERS[c.provider]?.group === "social");
  const color = colorOf(ws.color).solid;
  const base = `/dashboard/workspaces/${ws.slug}/calendar`;
  const href = (o: { m?: string; d?: string }) => {
    const p = new URLSearchParams();
    const m = o.m ?? ym;
    if (m !== monthOf(t)) p.set("m", m);
    if (o.d) p.set("d", o.d);
    const q = p.toString();
    return `${base}${q ? `?${q}` : ""}`;
  };

  return (
    <PageShell>
      {social.length === 0 ? (
        <p className="mb-3 rounded-[var(--crm-r-card)] border border-[#ffd9c4] bg-[#fff6f0] px-4 py-2.5 text-[0.8125rem] text-[#8a3207]">
          Connect Facebook, LinkedIn or another account with the Connect button above, then click any day from today on to schedule a post.
        </p>
      ) : null}
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
        <MonthGrid
          ym={ym}
          today={t}
          selected={selected}
          items={items}
          connections={conns.map((c) => ({ ...c, workspaceName: undefined }))}
          workspaceColor={() => color}
          hrefFor={href}
          taskWorkspace={ws.slug}
          connectHref={`/dashboard/workspaces/${ws.slug}/settings#connections`}
          progress={progress}
          ghosts={ghosts}
          blogs={blogs}
        />
        <DayPanel
          day={selected}
          today={t}
          items={items.filter((i) => itemDay(i) === selected)}
          workspaces={new Map(all.map((w) => [w.id, w]))}
          connectionLabel={new Map(conns.map((c) => [c.id, c.label]))}
          progress={progress}
          overdue={overdue}
          steps={panelSteps}
        />
      </div>
      {dayBlogs.length ? (
        <section className="crm-card mt-3 p-0" aria-label="Blog on this day">
          <h2 className="border-b border-[var(--crm-line)] px-4 py-3 text-[0.9375rem] font-semibold">Blog on this day</h2>
          <ul>
            {dayBlogs.map((b) => (
              <li key={b.slug} className="border-t border-[var(--crm-line)] first:border-t-0">
                <Link href={`/dashboard/workspaces/${ws.slug}/blog?a=${encodeURIComponent(b.slug)}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[0.875rem] hover:bg-[#fafaf8]">
                  <span className="min-w-0 truncate font-medium">{b.title}</span>
                  <span className="shrink-0 text-[0.75rem] text-muted-foreground">{b.live ? "Live" : "Planned"} · open</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </PageShell>
  );
}
