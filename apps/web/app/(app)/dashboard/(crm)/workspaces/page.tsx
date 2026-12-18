import Link from "next/link";

import { listConnections, listWorkspaces } from "@kit/database";
import { PlusIcon } from "@kit/ui/icons";

import { ProviderLogo } from "@/components/crm/channels";
import { NewWorkspaceDialog } from "@/components/crm/new-workspace";
import { Chip, EmptyState, PageShell, PageTitle, Progress, type ChipTone } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { PROVIDERS, type ProviderId } from "@/lib/crm/channels";
import { ago } from "@/lib/crm/dates";
import { buildOverview, type Health } from "@/lib/crm/insights";
import { colorOf } from "@/lib/crm/palette";
import { typeOf } from "@/lib/crm/workspace-types";
import { WorkspaceAvatar } from "@/components/crm/workspace-avatar";

export const metadata = { title: "Workspaces · webdevarif CRM" };
export const dynamic = "force-dynamic";

const HEALTH: Record<Health, { label: string; tone: ChipTone }> = {
  "on-track": { label: "On track", tone: "green" },
  drifting: { label: "Drifting", tone: "amber" },
  neglected: { label: "Neglected", tone: "rose" },
  new: { label: "New", tone: "neutral" },
};

export default async function WorkspacesPage() {
  const user = await requireUser();
  const [o, all, connections] = await Promise.all([
    buildOverview(user.id),
    listWorkspaces(user.id, { includeArchived: true }),
    listConnections(user.id),
  ]);
  const inactive = all.filter((w) => w.status !== "active");
  const targetSum = o.workspaces.reduce((n, w) => n + w.ws.focusTarget, 0);

  return (
    <PageShell>
      <PageTitle
        title="Workspaces"
        subtitle={`${o.workspaces.length} active · focus targets add up to ${targetSum}% of your week`}
        actions={<NewWorkspace />}
      />

      {o.workspaces.length ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {o.workspaces.map((w) => {
            const c = colorOf(w.ws.color);
            const g = w.goals[0];
            const conns = connections.filter((x) => x.workspaceId === w.ws.id);
            const providers = [...new Set(conns.map((x) => x.provider as ProviderId))].filter((p) => PROVIDERS[p]);
            return (
              <Link key={w.ws.id} href={`/dashboard/workspaces/${w.ws.slug}`} className="crm-card group flex flex-col overflow-hidden">
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <WorkspaceAvatar ws={w.ws} size={40} />
                      <div className="min-w-0">
                        <h2 className="truncate text-[1rem] font-semibold text-foreground">{w.ws.name}</h2>
                        <p className="truncate text-[0.8125rem] text-muted-foreground">{typeOf(w.ws.type).label}</p>
                      </div>
                    </div>
                    <Chip tone={HEALTH[w.health].tone}>{HEALTH[w.health].label}</Chip>
                  </div>

                  <dl className="mt-4 grid grid-cols-3 gap-2">
                    {[
                      ["Open", w.open],
                      ["Overdue", w.overdue],
                      ["Done · 7d", w.doneWeek],
                    ].map(([label, v]) => (
                      <div key={label as string} className="rounded-[7px] border border-[var(--crm-line)] bg-[#f8f8f6] px-3 py-2 shadow-[inset_0_1px_1px_rgb(16_24_40/0.03)]">
                        <dt className="text-[0.75rem] text-muted-foreground">{label}</dt>
                        <dd className={`num mt-0.5 text-[1.125rem] font-semibold ${label === "Overdue" && Number(v) > 0 ? "text-[#dc3d43]" : "text-foreground"}`}>{v}</dd>
                      </div>
                    ))}
                  </dl>

                  <div className="mt-4">
                    <div className="mb-1.5 flex justify-between text-[0.75rem]">
                      <span className="text-muted-foreground">Share of this week</span>
                      <span className="num font-medium">{w.share7}%{w.ws.focusTarget ? ` / ${w.ws.focusTarget}%` : ""}</span>
                    </div>
                    <Progress value={w.ws.focusTarget ? Math.min(100, Math.round((w.share7 / w.ws.focusTarget) * 100)) : w.share7} color={c.solid} />
                  </div>

                  <div className="flex-1" />
                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--crm-line)] pt-3 text-[0.75rem] text-muted-foreground">
                    <span className="flex items-center gap-1">
                      {providers.length ? (
                        providers.slice(0, 5).map((p) => <ProviderLogo key={p} provider={PROVIDERS[p]} size={16} />)
                      ) : (
                        <span>{g ? `${g.title} · ${g.progress}%` : "Nothing connected"}</span>
                      )}
                    </span>
                    <span className="shrink-0">{w.lastAt ? ago(w.lastAt) : "never touched"}</span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="No workspaces yet"
          body="Create one for each thing you run: a Shopify app, a website, a YouTube channel. Each gets its own calendar, outreach and analytics."
          action={<NewWorkspace />}
        />
      )}

      {inactive.length ? (
        <section className="mt-8">
          <h2 className="mb-3 text-[0.9375rem] font-semibold">Paused & archived</h2>
          <ul className="flex flex-wrap gap-2">
            {inactive.map((w) => (
              <li key={w.id}>
                <Link href={`/dashboard/workspaces/${w.slug}`} className="crm-btn crm-btn-secondary crm-btn-sm">
                  <span className="size-2 rounded-[2px]" style={{ background: colorOf(w.color).solid }} />
                  {w.name}
                  <span className="text-muted-foreground">· {w.status}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </PageShell>
  );
}

function NewWorkspace() {
  return <NewWorkspaceDialog trigger={<><PlusIcon /> New workspace</>} />;
}
