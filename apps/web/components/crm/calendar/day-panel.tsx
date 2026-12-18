import type { WorkItemRow, WorkspaceRow } from "@kit/database";
import { cn } from "@kit/ui/lib/utils";

import { fmtTime } from "@/lib/crm/dates";
import { PROVIDERS, type ProviderId } from "@/lib/crm/channels";

import { ProviderLogo } from "../channels";
import { ItemRow } from "../items";
import { PostActions } from "./post-actions";

const dayLong = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

const STATUS: Record<string, { label: string; className: string }> = {
  scheduled: { label: "Scheduled", className: "bg-[#fff1e9] text-[#b93f08]" },
  publishing: { label: "Posting…", className: "bg-[#fff1e9] text-[#b93f08]" },
  manual: { label: "Reminder", className: "bg-[#f1f1ee] text-[#55575c]" },
  published: { label: "Posted", className: "bg-[#e9f8ef] text-[#15803d]" },
  failed: { label: "Failed", className: "bg-[#fdecec] text-[#b42318]" },
};

/**
 * The short panel beside the calendar: what is on the chosen day. Posts
 * show their account, time and state with one or two actions; tasks are the
 * usual tick-off rows. Creating things happens from the day itself.
 */
export function DayPanel({
  day,
  today,
  items,
  workspaces,
  connectionLabel,
}: {
  day: string;
  today: string;
  items: WorkItemRow[];
  workspaces: Map<string, WorkspaceRow>;
  connectionLabel: Map<string, string>;
}) {
  const posts = items.filter((i) => i.publishStatus && i.status !== "dropped");
  const tasks = items.filter((i) => !i.publishStatus && i.status !== "dropped");

  return (
    <section className="crm-card">
      <header className="flex items-baseline justify-between gap-2 border-b border-[var(--crm-line)] px-4 py-3">
        <h2 className="text-[0.9375rem] font-semibold">{dayLong.format(new Date(`${day}T00:00:00Z`))}</h2>
        {day === today ? <span className="text-[0.75rem] font-semibold text-[#f25812]">Today</span> : day < today ? <span className="text-[0.75rem] text-muted-foreground">Past</span> : null}
      </header>
      <div className="p-2">
        {posts.length === 0 && tasks.length === 0 ? (
          <p className="px-2 py-6 text-center text-[0.8125rem] text-muted-foreground">
            {day < today ? "Nothing happened on this day." : "Nothing planned. Click the day in the calendar to add a post or task."}
          </p>
        ) : null}
        {posts.length ? (
          <ul className="space-y-1.5">
            {posts.map((it) => {
              const p = PROVIDERS[(it.channel ?? "") as ProviderId];
              const st = STATUS[it.publishStatus ?? "manual"] ?? STATUS.manual!;
              const ws = workspaces.get(it.workspaceId ?? "");
              return (
                <li key={it.id} className="rounded-[8px] border border-[var(--crm-line)] bg-[#fcfcfb] px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    {p ? <ProviderLogo provider={p} size={16} /> : null}
                    <span className="truncate text-[0.75rem] font-medium text-muted-foreground">
                      {connectionLabel.get(it.connectionId ?? "") ?? p?.name ?? it.channel}
                      {ws ? ` · ${ws.name}` : ""}
                    </span>
                    <span className="num ml-auto shrink-0 text-[0.75rem] text-muted-foreground">{it.scheduledAt ? fmtTime(it.scheduledAt) : ""}</span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[0.8125rem] leading-snug text-foreground">{it.title}</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className={cn("rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-semibold", st.className)}>{st.label}</span>
                    {it.externalUrl && it.publishStatus === "published" ? (
                      <a href={it.externalUrl} target="_blank" rel="noreferrer" className="text-[0.75rem] font-medium text-[var(--crm-accent-ink)] hover:underline">
                        View post
                      </a>
                    ) : null}
                  </div>
                  {it.publishError && it.publishStatus === "failed" ? <p className="mt-1.5 text-[0.75rem] text-[#b42318]">{it.publishError}</p> : null}
                  <PostActions id={it.id} status={it.publishStatus ?? "manual"} api={p?.publish === "api"} />
                </li>
              );
            })}
          </ul>
        ) : null}
        {tasks.length ? (
          <ul className={posts.length ? "mt-2 border-t border-[var(--crm-line)] pt-2" : undefined}>
            {tasks.map((it) => (
              <ItemRow key={it.id} item={it} workspace={workspaces.get(it.workspaceId ?? "")} />
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
