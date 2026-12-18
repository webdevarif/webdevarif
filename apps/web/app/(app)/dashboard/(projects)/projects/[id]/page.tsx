import { notFound, redirect } from "next/navigation";

import { findTrackedProject, listConnections, listWorkspaces } from "@kit/database";

import { attachWebsiteAction } from "@/app/(app)/dashboard/_crm/site-actions";
import { PageShell } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Website · webdevarif CRM" };

/**
 * Old address of a website report. Websites live inside workspaces now, so
 * this forwards to the workspace the site belongs to, keeping the tab. A
 * site that is in no workspace yet gets asked where it should live.
 */
export default async function OldProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const project = await findTrackedProject(user.id, id);
  if (!project) notFound();
  const [conns, workspaces] = await Promise.all([listConnections(user.id, { provider: "website" }), listWorkspaces(user.id, { includeArchived: true })]);
  const home = workspaces.find((w) => conns.some((c) => c.externalId === id && c.workspaceId === w.id));
  if (home) redirect(`/dashboard/workspaces/${home.slug}/analytics/site/${id}${tab ? `?tab=${encodeURIComponent(tab)}` : ""}`);

  const active = workspaces.filter((w) => w.status === "active");
  return (
    <PageShell>
      <section className="crm-card mx-auto max-w-lg p-6">
        <h1 className="text-[1.25rem] font-semibold">Which workspace is {project.name} part of?</h1>
        <p className="mt-1 text-[0.875rem] text-muted-foreground">
          Websites live inside a workspace now. Pick one and {project.domain ?? "the site"} moves there with all its data.
        </p>
        {active.length ? (
          <form action={attachWebsiteAction} className="mt-4 flex flex-wrap items-center gap-2">
            <input type="hidden" name="projectId" value={project.id} />
            <select name="workspace" defaultValue={active[0]!.slug} aria-label="Workspace" className="crm-field min-w-0 flex-1">
              {active.map((w) => (
                <option key={w.id} value={w.slug}>
                  {w.name}
                </option>
              ))}
            </select>
            <button type="submit" className="crm-btn crm-btn-primary">
              Move it there
            </button>
          </form>
        ) : (
          <p className="mt-4 text-[0.875rem]">Create a workspace first, then come back to this link.</p>
        )}
      </section>
    </PageShell>
  );
}
