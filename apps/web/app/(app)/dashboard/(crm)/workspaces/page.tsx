import Link from "next/link";

import { createWorkspaceAction } from "@/app/(app)/dashboard/_crm/actions";
import { ActionForm } from "@/components/crm/action-form";
import { Chip, EmptyState, Field, PageShell, PageTitle, Progress, type ChipTone } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { ago } from "@/lib/crm/dates";
import { buildOverview, type Health } from "@/lib/crm/insights";
import { WORKSPACE_COLORS, WORKSPACE_COLOR_KEYS, colorOf } from "@/lib/crm/palette";
import { listWorkspaces } from "@kit/database";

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
  const [o, all] = await Promise.all([buildOverview(user.id), listWorkspaces(user.id, { includeArchived: true })]);
  const inactive = all.filter((w) => w.status !== "active");
  const targetSum = o.workspaces.reduce((n, w) => n + w.ws.focusTarget, 0);

  return (
    <PageShell>
      <PageTitle
        title="Workspaces"
        subtitle={`${o.workspaces.length} active · focus targets add up to ${targetSum}% of your week`}
        actions={<a href="#new" className="crm-btn crm-btn-primary">New workspace</a>}
      />

      {o.workspaces.length ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {o.workspaces.map((w) => {
            const c = colorOf(w.ws.color);
            const g = w.goals[0];
            return (
              <Link key={w.ws.id} href={`/dashboard/workspaces/${w.ws.slug}`} className="crm-card group flex flex-col overflow-hidden">
                <div className="h-1" style={{ background: c.solid }} />
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-[11px] text-[1rem] font-semibold" style={{ background: c.soft, color: c.ink }}>
                        {w.ws.name.slice(0, 1)}
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate text-[1rem] font-semibold text-foreground">{w.ws.name}</h2>
                        <p className="truncate text-[0.8125rem] text-muted-foreground">{w.ws.description ?? "No description"}</p>
                      </div>
                    </div>
                    <Chip tone={HEALTH[w.health].tone}>{HEALTH[w.health].label}</Chip>
                  </div>

                  <dl className="mt-5 grid grid-cols-3 gap-2">
                    {[
                      ["Open", w.open],
                      ["Overdue", w.overdue],
                      ["Done · 7d", w.doneWeek],
                    ].map(([label, v]) => (
                      <div key={label as string} className="rounded-[10px] bg-[#f7f7f5] px-3 py-2">
                        <dt className="text-[0.75rem] text-muted-foreground">{label}</dt>
                        <dd className={`num mt-0.5 text-[1.125rem] font-semibold ${label === "Overdue" && Number(v) > 0 ? "text-[#e5484d]" : "text-foreground"}`}>{v}</dd>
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

                  <div className="mt-auto flex items-center justify-between gap-3 pt-4 text-[0.75rem] text-muted-foreground">
                    <span className="truncate">{g ? `${g.title} · ${g.progress}%` : "No goal yet"}</span>
                    <span className="shrink-0">{w.lastAt ? ago(w.lastAt) : "never touched"}</span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <EmptyState title="No workspaces yet" body="Create one for each thing you run. The home screen compares each one's share of your week with its target." />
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

      <section id="new" className="crm-card mt-8 scroll-mt-24 p-5 lg:max-w-3xl">
        <h2 className="text-[0.9375rem] font-semibold">New workspace</h2>
        <p className="mb-4 mt-1 text-[0.8125rem] text-muted-foreground">
          One per project or area. The focus target is how much of your week it should get; the home screen flags it when it gets much less.
        </p>
        <ActionForm action={createWorkspaceAction} submitLabel="Create workspace">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Name">
              <input name="name" required minLength={2} maxLength={60} className="crm-field" placeholder="e.g. GoFitment" />
            </Field>
            <Field label="Focus target (% of week)">
              <input name="focusTarget" type="number" min={0} max={100} defaultValue={20} className="crm-field" />
            </Field>
          </div>
          <Field label="What it is for">
            <input name="description" maxLength={300} className="crm-field" placeholder="One line" />
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Colour</legend>
            <div className="flex flex-wrap gap-2">
              {WORKSPACE_COLOR_KEYS.map((k, i) => (
                <label key={k} className="cursor-pointer">
                  <input type="radio" name="color" value={k} defaultChecked={i === 0} className="peer sr-only" />
                  <span
                    className="flex size-8 items-center justify-center rounded-[9px] ring-2 ring-transparent ring-offset-2 transition-shadow peer-checked:ring-[#17181a]/70 peer-focus-visible:ring-[#ff5b14]"
                    style={{ background: WORKSPACE_COLORS[k].solid }}
                    title={k}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        </ActionForm>
      </section>
    </PageShell>
  );
}
