import { notFound } from "next/navigation";

import { findWorkspace, listConnections } from "@kit/database";

import { ChannelBar } from "@/components/crm/channels";
import { Chip, PAGE_CONTAINER } from "@/components/crm/ui";
import { WorkspaceTabs } from "@/components/crm/workspace-tabs";
import { requireUser } from "@/lib/auth/session";
import { colorOf } from "@/lib/crm/palette";
import { toPublic } from "@/lib/crm/public";
import { WORKSPACE_TYPES, typeOf } from "@/lib/crm/workspace-types";
import { cn } from "@kit/ui/lib/utils";

/**
 * Every workspace screen shares this head: name and type, the accounts it is
 * connected to (logo buttons, plus Connect), and the section tabs.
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
  const c = colorOf(ws.color);
  const t = typeOf(ws.type);
  const hasData = connections.some((x) => x.provider === "website" || x.provider === "shopify_app");
  const analytics = hasData || ws.type === "shopify_app" || ws.type === "website" || ws.type === "youtube";

  return (
    <>
      <div className={cn(PAGE_CONTAINER, "pb-0 lg:pb-0")}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span
              className="flex size-12 shrink-0 items-center justify-center rounded-[11px] text-[1.25rem] font-semibold shadow-[inset_0_1px_0_rgb(255_255_255/0.7),0_1px_2px_rgb(16_24_40/0.08)]"
              style={{ background: c.soft, color: c.ink, border: `1px solid ${c.solid}33` }}
            >
              {ws.name.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[1.625rem] font-semibold leading-tight tracking-[-0.01em]">{ws.name}</h1>
                <Chip>{t.label}</Chip>
                {ws.status !== "active" ? <Chip tone="amber">{ws.status}</Chip> : null}
              </div>
              <p className="mt-0.5 truncate text-[0.9375rem] text-muted-foreground">{ws.description ?? t.blurb}</p>
            </div>
          </div>
          <ChannelBar workspaceId={ws.id} connections={connections} suggest={[...WORKSPACE_TYPES[(ws.type as keyof typeof WORKSPACE_TYPES) ?? "general"]?.suggest ?? []]} />
        </div>
        <div className="mt-5">
          <WorkspaceTabs slug={ws.slug} analytics={analytics} />
        </div>
      </div>
      {children}
    </>
  );
}
