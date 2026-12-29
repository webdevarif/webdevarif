import "./crm.css";

import { listConnections, listWorkspaces, workspaceUsage } from "@kit/database";

import { Sidebar } from "@/components/dashboard/sidebar";
import { Topbar } from "@/components/dashboard/topbar";
import { requireUser } from "@/lib/auth/session";
import { fmtLongToday } from "@/lib/crm/dates";
import { typeOf, type WorkspaceTab } from "@/lib/crm/workspace-types";

/**
 * The dashboard shell. `.crm` switches the whole subtree (and, via
 * html:has(.crm), anything portalled into <body>) to the CRM theme in
 * crm.css; the public site keeps its own dark look.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [workspaces, connections, usage] = await Promise.all([listWorkspaces(user.id), listConnections(user.id), workspaceUsage(user.id)]);
  const hasData = new Set(connections.filter((c) => c.provider === "website" || c.provider === "shopify_app").map((c) => c.workspaceId));
  const nav = workspaces
    .filter((w) => w.status === "active")
    .map((w) => ({
      id: w.id,
      slug: w.slug,
      name: w.name,
      color: w.color,
      type: w.type,
      iconKey: w.iconKey,
      // The type decides the tabs; a tab that already holds data stays visible whatever the type.
      tabs: [
        ...new Set<WorkspaceTab>([
          ...typeOf(w.type).tabs,
          ...(usage.outreach.has(w.id) ? (["outreach"] as const) : []),
          ...(usage.roadmap.has(w.id) ? (["roadmap"] as const) : []),
          ...(hasData.has(w.id) ? (["analytics"] as const) : []),
        ]),
      ],
    }));

  const account = { name: user.fullName || user.username, email: user.email };

  return (
    <div className="crm flex min-h-screen bg-background text-foreground">
      <Sidebar workspaces={nav} user={account} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          user={account}
          workspaces={nav}
          today={fmtLongToday()}
        />
        <main className="flex-1">{children}</main>
      </div>
    </div>
  );
}
