import { notFound } from "next/navigation";

import { findWorkspace } from "@kit/database";

import { AutoRefresh } from "@/components/crm/auto-refresh";
import { ProductionView } from "@/components/crm/production/production-view";
import { PageShell } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { loadProduction } from "@/lib/crm/production-data";

export const dynamic = "force-dynamic";

/** The channel's production line: what waits for you, what the AI makes, what goes out when. */
export default async function WorkspaceProduction({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug) notFound();
  const now = new Date();
  const p = await loadProduction(user.id, ws, now);
  const busy = p.entries.some((e) => e.steps.some((s) => s.startedAt && !s.done && !s.na));
  return (
    <PageShell>
      <AutoRefresh on={busy} />
      <ProductionView p={p} now={now} />
    </PageShell>
  );
}
