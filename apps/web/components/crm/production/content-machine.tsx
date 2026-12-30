import Link from "next/link";

import { cn } from "@kit/ui/lib/utils";

import { Card, Chip } from "@/components/crm/ui";
import { WorkspaceAvatar } from "@/components/crm/workspace-avatar";
import type { Progress } from "@/lib/crm/cadence";
import { shortTitle } from "@/lib/crm/production";
import type { MachineRow } from "@/lib/crm/production-data";

/**
 * Home: every channel's production line in one table, so the owner sees in
 * one look what goes out this week, what waits for him and whether anything
 * is stuck. Each row opens that channel's Production tab.
 */

const when = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Dhaka" }).format(d).replace(",", "");

/** "3/3 reels ✓ · 0/1 long": done against the channel's plan, green when the period is complete. */
function Goals({ x, unit }: { x: Progress["week"]; unit: "video" | "post" }) {
  return (
    <span className="whitespace-nowrap">
      <span className={cn("font-semibold", x.reels.done >= x.reels.target ? "text-[#15803d]" : "text-foreground")}>
        {x.reels.done}/{x.reels.target}
      </span>{" "}
      <span className="text-muted-foreground">{unit === "post" ? "days" : "reels"}</span>
      {x.long.target || x.long.done ? (
        <>
          <span className="text-muted-foreground"> · </span>
          <span className={cn("font-semibold", x.long.done >= x.long.target ? "text-[#15803d]" : "text-foreground")}>
            {x.long.target ? `${x.long.done}/${x.long.target}` : x.long.done}
          </span>{" "}
          <span className="text-muted-foreground">long</span>
        </>
      ) : null}
      {x.complete ? <span className="ml-1.5 font-semibold text-[#15803d]">✓</span> : null}
    </span>
  );
}

export function ContentMachine({ rows }: { rows: MachineRow[] }) {
  if (!rows.length) return null;
  const waiting = rows.reduce((n, r) => n + r.p.by.waiting.length, 0);
  return (
    <Card
      className="mt-3"
      title="Content machine"
      action={<span className="text-[0.8125rem] text-muted-foreground">{waiting ? `${waiting} video${waiting > 1 ? "s" : ""} waiting for you` : "nothing waiting for you"}</span>}
      bodyClassName="px-0 pb-1"
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-[0.875rem]">
          <thead>
            <tr className="border-y border-[var(--crm-line)] bg-[#fafaf8] text-[0.75rem] text-muted-foreground">
              <th className="px-5 py-2.5 font-medium">Channel</th>
              <th className="px-3 py-2.5 font-medium">This week</th>
              <th className="px-3 py-2.5 font-medium">This month</th>
              <th className="px-3 py-2.5 font-medium">Waiting for you</th>
              <th className="px-3 py-2.5 font-medium">AI making</th>
              <th className="px-3 py-2.5 font-medium">Next upload</th>
              <th className="px-5 py-2.5 font-medium">Health</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ ws, p }) => {
              const href = `/dashboard/workspaces/${ws.slug}/production`;
              const making = p.by.making.length + p.by.review.length + p.by.publishing.length;
              const bad = p.alerts.length + p.by.failed.length;
              return (
                <tr key={ws.id} className="border-b border-[var(--crm-line)] last:border-b-0 hover:bg-[#fafaf8]">
                  <td className="px-5 py-3">
                    <Link href={href} className="flex min-w-0 items-center gap-2.5 font-medium hover:underline">
                      <WorkspaceAvatar ws={ws} size={26} />
                      <span className="truncate">{ws.name}</span>
                    </Link>
                  </td>
                  <td className="num px-3 py-3">
                    <Goals x={p.progress.week} unit={p.unit} />
                  </td>
                  <td className="num px-3 py-3">
                    <Goals x={p.progress.month} unit={p.unit} />
                  </td>
                  <td className="px-3 py-3">
                    {p.by.waiting.length ? (
                      <Link href={href}>
                        <Chip tone="sky">{p.by.waiting.length} to approve</Chip>
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">–</span>
                    )}
                  </td>
                  <td className="num px-3 py-3">
                    {making ? making : <span className="text-muted-foreground">–</span>}
                    {p.by.queued.length ? <span className="text-[0.75rem] text-muted-foreground"> · {p.by.queued.length} queued</span> : null}
                  </td>
                  <td className="max-w-[260px] px-3 py-3">
                    {p.next?.item.scheduledAt ? (
                      <span className="block truncate" title={p.next.item.title}>
                        <span className="font-medium">{when(p.next.item.scheduledAt)}</span>
                        <span className="text-muted-foreground"> · {shortTitle(p.next.item.title)}</span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Nothing scheduled</span>
                    )}
                  </td>
                  <td className="px-5 py-3">
                    <Chip tone={bad ? "rose" : p.next || making || p.by.waiting.length ? "green" : "amber"} className={cn(bad && "font-semibold")}>
                      {bad ? `${bad} stuck` : p.next || making || p.by.waiting.length ? "Running" : "No upload set"}
                    </Chip>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
