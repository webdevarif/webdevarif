import { notFound } from "next/navigation";

import { findWorkspace, listConnections } from "@kit/database";

import { updateWorkspaceAction } from "@/app/(app)/dashboard/_crm/actions";
import { ActionForm } from "@/components/crm/action-form";
import { ChannelBar } from "@/components/crm/channels";
import { IconUploader } from "@/components/crm/icon-uploader";
import { Card, Field, PageShell } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { WORKSPACE_COLORS, WORKSPACE_COLOR_KEYS } from "@/lib/crm/palette";
import { toPublic } from "@/lib/crm/public";
import { WORKSPACE_TYPES, WORKSPACE_TYPE_KEYS } from "@/lib/crm/workspace-types";

export const dynamic = "force-dynamic";

export default async function WorkspaceSettings({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug) notFound();
  const connections = (await listConnections(user.id, { workspaceId: ws.id })).map(toPublic);
  const suggest = [...(WORKSPACE_TYPES[ws.type as keyof typeof WORKSPACE_TYPES]?.suggest ?? [])];

  return (
    <PageShell>
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title="Workspace">
          <div className="mb-5">
            <IconUploader ws={{ id: ws.id, name: ws.name, color: ws.color, iconKey: ws.iconKey }} />
          </div>
          <ActionForm action={updateWorkspaceAction} submitLabel="Save changes" resetOnSuccess={false}>
            <input type="hidden" name="id" value={ws.id} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Name">
                <input name="name" defaultValue={ws.name} required minLength={2} maxLength={60} className="crm-field" />
              </Field>
              <Field label="Type" hint="Shapes the tabs and suggested connections.">
                <select name="type" defaultValue={ws.type} className="crm-field">
                  {WORKSPACE_TYPE_KEYS.map((k) => (
                    <option key={k} value={k}>{WORKSPACE_TYPES[k].label}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="What it is for">
              <input name="description" defaultValue={ws.description ?? ""} maxLength={300} className="crm-field" />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Focus target (% of your week)">
                <input name="focusTarget" type="number" min={0} max={100} defaultValue={ws.focusTarget} className="crm-field" />
              </Field>
              <Field label="Status">
                <select name="status" defaultValue={ws.status} className="crm-field">
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="archived">Archived</option>
                </select>
              </Field>
            </div>
            <fieldset>
              <legend className="mb-1.5 text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Colour</legend>
              <div className="flex flex-wrap gap-2">
                {WORKSPACE_COLOR_KEYS.map((k) => (
                  <label key={k} className="cursor-pointer">
                    <input type="radio" name="color" value={k} defaultChecked={ws.color === k} className="peer sr-only" />
                    <span
                      className="flex size-8 items-center justify-center rounded-[7px] shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_1px_2px_rgb(16_24_40/0.15)] ring-2 ring-transparent ring-offset-2 transition-shadow peer-checked:ring-[#17181a]/70 peer-focus-visible:ring-[#f25812]"
                      style={{ background: WORKSPACE_COLORS[k].solid }}
                      title={k}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="text-[0.75rem] text-muted-foreground">
              Hermes can use the key <code className="rounded-[5px] bg-[#f1f1ee] px-1 py-0.5">{ws.slug}</code> in MCP calls.
            </p>
          </ActionForm>
        </Card>

        <section id="connections" className="crm-card scroll-mt-24 p-5">
          <h2 className="text-[0.9375rem] font-semibold">Connections</h2>
          <p className="mb-4 mt-1 text-[0.8125rem] text-muted-foreground">
            Social accounts are where scheduled posts go. A website or Shopify app brings its numbers into the Analytics tab. Click a connected account to test or remove it.
          </p>
          <ChannelBar workspaceId={ws.id} connections={connections} suggest={suggest} />
          {connections.some((c) => c.status !== "connected") ? (
            <p className="mt-3 text-[0.8125rem] text-[#b42318]">One account needs attention. Click it to see why.</p>
          ) : null}
        </section>
      </div>
    </PageShell>
  );
}
