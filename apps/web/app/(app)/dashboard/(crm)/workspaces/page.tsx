import Link from "next/link";

import { listConnections, listWorkspaces } from "@kit/database";
import { PlusIcon } from "@kit/ui/icons";

import { createWorkspaceAction } from "@/app/(app)/dashboard/_crm/actions";
import { ProviderLogo } from "@/components/crm/channels";
import { FormDialog } from "@/components/crm/form-dialog";
import { Chip, EmptyState, Field, PageShell, PageTitle, Progress, type ChipTone } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { PROVIDERS, type ProviderId } from "@/lib/crm/channels";
import { ago } from "@/lib/crm/dates";
import { buildOverview, type Health } from "@/lib/crm/insights";
import { WORKSPACE_COLORS, WORKSPACE_COLOR_KEYS, colorOf } from "@/lib/crm/palette";
import { WORKSPACE_TYPES, WORKSPACE_TYPE_KEYS, typeOf } from "@/lib/crm/workspace-types";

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
                      <span
                        className="flex size-10 shrink-0 items-center justify-center rounded-[9px] text-[1rem] font-semibold shadow-[inset_0_1px_0_rgb(255_255_255/0.7),0_1px_2px_rgb(16_24_40/0.08)]"
                        style={{ background: c.soft, color: c.ink, border: `1px solid ${c.solid}33` }}
                      >
                        {w.ws.name.slice(0, 1)}
                      </span>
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
  return (
    <FormDialog
      trigger={<><PlusIcon /> New workspace</>}
      title="New workspace"
      description="One per project. The type sets up its tabs and suggests what to connect; you can connect anything later."
      action={createWorkspaceAction}
      submitLabel="Create workspace"
      wide
    >
      <fieldset>
        <legend className="mb-1.5 text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Type</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {WORKSPACE_TYPE_KEYS.map((k, i) => {
            const t = WORKSPACE_TYPES[k];
            const logo = t.suggest[0] ? PROVIDERS[t.suggest[0]] : null;
            return (
              <label key={k} className="cursor-pointer">
                <input type="radio" name="type" value={k} defaultChecked={i === 0} className="peer sr-only" />
                <span className="flex h-full flex-col gap-1 rounded-[8px] border border-border bg-white p-2.5 shadow-[inset_0_1px_0_#fff,0_1px_2px_rgb(16_24_40/0.05)] transition-[border-color,box-shadow] peer-checked:border-[#f25812] peer-checked:shadow-[0_0_0_3px_rgb(242_88_18/0.14)] peer-focus-visible:border-[#f25812]">
                  <span className="flex items-center gap-1.5 text-[0.8125rem] font-semibold">
                    {logo ? <ProviderLogo provider={logo} size={14} /> : null}
                    {t.label}
                  </span>
                  <span className="text-[0.6875rem] leading-snug text-muted-foreground">{t.blurb}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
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
                className="flex size-7 items-center justify-center rounded-[6px] shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_1px_2px_rgb(16_24_40/0.15)] ring-2 ring-transparent ring-offset-2 transition-shadow peer-checked:ring-[#17181a]/70 peer-focus-visible:ring-[#f25812]"
                style={{ background: WORKSPACE_COLORS[k].solid }}
                title={k}
              />
            </label>
          ))}
        </div>
      </fieldset>
    </FormDialog>
  );
}
