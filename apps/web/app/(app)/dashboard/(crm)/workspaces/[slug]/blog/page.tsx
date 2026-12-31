import { notFound } from "next/navigation";

import { findWorkspace } from "@kit/database";

import { BlogView } from "@/components/crm/blog/blog-view";
import { PageShell } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { loadBlog } from "@/lib/crm/blog-data";
import { hasTab } from "@/lib/crm/workspace-types";

export const dynamic = "force-dynamic";

/** The workspace's blog line: plan, topics, articles being made, live results. */
export default async function WorkspaceBlog({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ a?: string }> }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug || !hasTab(ws.type, "blog")) notFound();
  const data = await loadBlog({ userId: user.id, workspaceId: ws.id });
  return (
    <PageShell>
      <BlogView data={data} ws={ws.slug} open={typeof sp.a === "string" ? sp.a : null} />
    </PageShell>
  );
}
