import "./crm.css";

import { listConnections, listWorkspaces } from "@kit/database";

import { Sidebar } from "@/components/dashboard/sidebar";
import { Topbar } from "@/components/dashboard/topbar";
import { requireUser } from "@/lib/auth/session";
import { fmtLongToday } from "@/lib/crm/dates";

/**
 * The dashboard shell. `.crm` switches the whole subtree (and, via
 * html:has(.crm), anything portalled into <body>) to the CRM theme in
 * crm.css; the public site keeps its own dark look.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [workspaces, connections] = await Promise.all([listWorkspaces(user.id), listConnections(user.id)]);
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
      analytics: hasData.has(w.id) || ["shopify_app", "website", "youtube"].includes(w.type),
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
