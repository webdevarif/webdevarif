import { notFound } from "next/navigation";

import { findWorkspace, listWorkspaces } from "@kit/database";

import { OutreachView } from "@/components/crm/outreach/outreach-view";
import { PageShell } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** The same outreach board as /dashboard/outreach, only this workspace's prospects. */
export default async function WorkspaceOutreach({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug) notFound();
  const workspaces = await listWorkspaces(user.id);
  return (
    <PageShell>
      <OutreachView userId={user.id} scope={ws.id} workspaces={workspaces} pinnedWorkspace={ws} />
    </PageShell>
  );
}
