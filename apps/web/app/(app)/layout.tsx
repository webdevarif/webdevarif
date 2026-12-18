import "./crm.css";

import { listWorkspaces } from "@kit/database";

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
  const workspaces = await listWorkspaces(user.id);
  const nav = workspaces
    .filter((w) => w.status === "active")
    .map((w) => ({ slug: w.slug, name: w.name, color: w.color }));

  return (
    <div className="crm flex min-h-screen bg-background text-foreground">
      <Sidebar workspaces={nav} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          user={{ username: user.username, email: user.email, fullName: user.fullName }}
          workspaces={nav}
          today={fmtLongToday()}
        />
        <main className="flex-1">{children}</main>
      </div>
    </div>
  );
}
