import { notFound } from "next/navigation";

import { findWorkspace, listConnections } from "@kit/database";

import { ChannelBar } from "@/components/crm/channels";
import { Chip, PAGE_CONTAINER } from "@/components/crm/ui";
import { WorkspaceAvatar } from "@/components/crm/workspace-avatar";
import { requireUser } from "@/lib/auth/session";
import { toPublic } from "@/lib/crm/public";
import { MONEY_GOALS, typeOf, type MoneyGoal } from "@/lib/crm/workspace-types";
import { cn } from "@kit/ui/lib/utils";

/**
 * Every workspace screen shares this head: icon, name and type, and the
 * accounts it is connected to (logo buttons, plus Connect). Its sections
 * (Overview, Calendar, Outreach, Analytics, Settings) are in the sidebar.
 */
export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug) notFound();
  const connections = (await listConnections(user.id, { workspaceId: ws.id })).map(toPublic);
  const t = typeOf(ws.type);

  return (
    <>
      <div className={cn(PAGE_CONTAINER, "border-b border-[var(--crm-line)] pb-5 lg:pb-5")}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <WorkspaceAvatar ws={ws} size={48} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[1.625rem] font-semibold leading-tight tracking-[-0.01em]">{ws.name}</h1>
                <Chip>{t.label}</Chip>
                {ws.status !== "active" ? <Chip tone="amber">{ws.status}</Chip> : null}
                {ws.moneyGoals.map((g) => (
                  <Chip key={g} tone="green">
                    {MONEY_GOALS[g as MoneyGoal]?.label ?? g}
                  </Chip>
                ))}
              </div>
              <p className="mt-0.5 truncate text-[0.9375rem] text-muted-foreground">{ws.description ?? t.blurb}</p>
            </div>
          </div>
          <ChannelBar workspaceId={ws.id} connections={connections} suggest={[...t.suggest]} />
        </div>
      </div>
      {children}
    </>
  );
}
