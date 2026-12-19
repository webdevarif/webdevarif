import type { WorkItemRow, WorkItemStepRow } from "@kit/database";
import { cn } from "@kit/ui/lib/utils";

import { PROVIDERS } from "@/lib/crm/channels";

import { ProviderLogo } from "../channels";
import { ItemDrawer } from "../item-drawer";

export type ProductionRow = { item: WorkItemRow; steps: WorkItemStepRow[] };

const dhaka = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }).format(d);
const eastern = (d: Date) =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: "America/New_York" }).format(d);

/** Every video that has a production checklist: how far along it is, what is next, when it goes out. */
export function VideosInProduction({ rows }: { rows: ProductionRow[] }) {
  if (!rows.length) return null;
  return (
    <section className="crm-well p-2">
      <header className="px-2.5 pb-2.5 pt-1.5">
        <h2 className="text-[0.9375rem] font-semibold">Videos in production</h2>
        <p className="text-[0.75rem] text-muted-foreground">Each episode&rsquo;s checklist. Hermes ticks steps as the work is done; you can tick them too.</p>
      </header>
      <ul className="grid gap-2">
        {rows.map(({ item, steps }) => {
          const done = steps.filter((s) => s.done).length;
          const total = steps.length;
          const next = steps.find((s) => !s.done);
          const pct = total ? Math.round((done / total) * 100) : 0;
          const live = item.publishStatus === "published";
          return (
            <li key={item.id} className="rounded-[var(--crm-r-card)] border border-border bg-white px-3.5 py-3 shadow-[var(--crm-shadow)]">
              <div className="flex items-start gap-3">
                <ProviderLogo provider={PROVIDERS.youtube} size={22} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <h3 className="text-[0.9375rem] font-medium leading-snug">{item.title.replace(/^YT\s*·\s*/i, "")}</h3>
                    <span
                      className={cn(
                        "rounded-[5px] px-1.5 text-[0.6875rem] font-semibold",
                        live ? "bg-[#e6f6ec] text-[#15803d]" : item.publishStatus === "scheduled" ? "bg-[#fff1e9] text-[#b93f08]" : "bg-[#f0f0ec] text-[#57574f]",
                      )}
                    >
                      {live ? "Public" : item.publishStatus === "scheduled" ? "Scheduled" : "In production"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-muted-foreground">
                    {item.scheduledAt ? `${live ? "Went public" : "Goes public"} ${dhaka(item.scheduledAt)} Dhaka · ${eastern(item.scheduledAt)}` : "No publish time yet"}
                  </p>
                  <div className="mt-2.5 flex items-center gap-2.5">
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#eceae6]" aria-hidden>
                      <span className="block h-full rounded-full bg-[#f25812]" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="num shrink-0 text-[0.75rem] font-semibold">{done}/{total}</span>
                  </div>
                  {next ? (
                    <p className="mt-1.5 truncate text-[0.75rem] text-muted-foreground" title={next.label}>
                      Next: <span className="num font-semibold">{next.stepKey}</span> {next.label}
                    </p>
                  ) : null}
                </div>
                <ItemDrawer itemId={item.id} className="crm-btn crm-btn-secondary crm-btn-sm shrink-0">
                  Checklist
                </ItemDrawer>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
