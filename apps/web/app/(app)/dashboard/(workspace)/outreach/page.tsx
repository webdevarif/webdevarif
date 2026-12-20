import Link from "next/link";

import { countOutreachByWorkspace, listWorkspaces } from "@kit/database";
import { cn } from "@kit/ui/lib/utils";

import { OutreachView, type OutreachParams } from "@/components/crm/outreach/outreach-view";
import { PageShell, PageTitle } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { colorOf } from "@/lib/crm/palette";

export const metadata = { title: "Outreach · webdevarif CRM" };
export const dynamic = "force-dynamic";

/**
 * Everyone you are reaching out to. "All" shows every workspace, "Personal"
 * the prospects that belong to no workspace (your own freelance outreach),
 * and each workspace has the same board under its Outreach tab.
 */
export default async function OutreachPage({ searchParams }: { searchParams: Promise<OutreachParams & { view?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const { view } = sp;
  const [workspaces, counts] = await Promise.all([listWorkspaces(user.id), countOutreachByWorkspace(user.id)]);
  const personal = view === "personal";
  const scope = personal ? null : undefined;
  const countOf = (id: string | null) => counts.find((c) => c.workspaceId === id)?.count ?? 0;
  const total = counts.reduce((n, c) => n + c.count, 0);

  return (
    <PageShell>
      <PageTitle title="Outreach" subtitle="Prospects from first contact to won, with follow-ups that do not slip." />
      <nav aria-label="Whose outreach" className="mb-4 flex flex-wrap gap-1.5">
        <Link href="/dashboard/outreach" className={cn("crm-btn crm-btn-sm", !personal ? "crm-btn-secondary" : "crm-btn-ghost")}>
          All <span className="num text-muted-foreground">{total}</span>
        </Link>
        <Link href="/dashboard/outreach?view=personal" className={cn("crm-btn crm-btn-sm", personal ? "crm-btn-secondary" : "crm-btn-ghost")}>
          Personal <span className="num text-muted-foreground">{countOf(null)}</span>
        </Link>
        {workspaces.map((w) => (
          <Link key={w.id} href={`/dashboard/workspaces/${w.slug}/outreach`} className="crm-btn crm-btn-ghost crm-btn-sm">
            <span className="size-2 rounded-[2px]" style={{ background: colorOf(w.color).solid }} />
            {w.name} <span className="num text-muted-foreground">{countOf(w.id)}</span>
          </Link>
        ))}
      </nav>
      <OutreachView userId={user.id} scope={scope} workspaces={workspaces} params={sp} basePath={personal ? "/dashboard/outreach?view=personal" : "/dashboard/outreach"} />
    </PageShell>
  );
}
