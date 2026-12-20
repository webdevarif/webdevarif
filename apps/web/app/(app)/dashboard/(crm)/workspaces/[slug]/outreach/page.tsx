import { notFound } from "next/navigation";

import { findWorkspace, listWorkspaces } from "@kit/database";

import { OutreachView, type OutreachParams } from "@/components/crm/outreach/outreach-view";
import { PageShell } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** The same outreach board as /dashboard/outreach, only this workspace's prospects. */
export default async function WorkspaceOutreach({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<OutreachParams> }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug) notFound();
  const workspaces = await listWorkspaces(user.id);
  return (
    <PageShell>
      <OutreachView userId={user.id} scope={ws.id} workspaces={workspaces} pinnedWorkspace={ws} params={sp} basePath={`/dashboard/workspaces/${ws.slug}/outreach`} />
    </PageShell>
  );
}
