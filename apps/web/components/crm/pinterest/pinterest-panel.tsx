import { cn } from "@kit/ui/lib/utils";

import type { PinCard, PinterestOverview } from "@/lib/crm/pinterest-overview";
import { TZ } from "@/lib/crm/dates";
import { fmtNum } from "@/lib/crm/format";

import { UseProfilePictureButton } from "./pinterest-panel-client";

/**
 * The top of a Pinterest workspace's Analytics tab: the account's numbers
 * and a grid of its pins, the ones still to go out first (with when), then
 * what was posted.
 */

const when = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) : "No time set";

const STATUS: Record<PinCard["status"], { label: string; tone: string }> = {
  scheduled: { label: "Scheduled", tone: "bg-[#ecf8fe] text-[#0369a1]" },
  publishing: { label: "Posting…", tone: "bg-[#fff7e6] text-[#a16207]" },
  draft: { label: "Draft", tone: "bg-[#f1f1ee] text-[var(--crm-ink-2)]" },
  published: { label: "Posted", tone: "bg-[#ecfdf3] text-[#15803d]" },
  failed: { label: "Failed", tone: "bg-[#fdecec] text-[#b42318]" },
  dropped: { label: "Removed", tone: "bg-[#f1f1ee] text-[var(--crm-ink-2)]" },
};

function Pin({ p }: { p: PinCard }) {
  const s = STATUS[p.status];
  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-[var(--crm-line)] bg-white">
      <div className="relative aspect-[2/3] w-full bg-[#f4f4f1]">
        {p.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.image} alt={p.title} loading="lazy" className="absolute inset-0 size-full object-cover" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center text-[0.75rem] text-muted-foreground">No picture</span>
        )}
        <span className={cn("absolute left-2 top-2 rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-semibold shadow-sm", s.tone)}>{s.label}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-2.5">
        <p className="line-clamp-2 text-[0.8125rem] font-medium leading-snug">{p.title}</p>
        <p className="text-[0.75rem] text-muted-foreground">{p.status === "published" ? "Posted " : p.status === "failed" ? "Tried " : "Goes out "}{when(p.at)}</p>
        {p.board ? <p className="truncate text-[0.75rem] text-muted-foreground" title={p.board}>{p.board}</p> : null}
        {p.error ? <p className="line-clamp-2 text-[0.75rem] text-[#b42318]">{p.error}</p> : null}
        <div className="mt-auto flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[0.75rem]">
          {p.pinUrl ? (
            <a href={p.pinUrl} target="_blank" rel="noreferrer" className="font-medium hover:underline">
              Open pin
            </a>
          ) : null}
          {p.link ? (
            <a href={p.link} target="_blank" rel="noreferrer" className="truncate text-muted-foreground hover:underline" title={p.link}>
              {p.link.replace(/^https?:\/\//, "").replace(/\/$/, "")}
            </a>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: number | null }) {
  return (
    <div>
      <dt className="text-[0.6875rem] text-muted-foreground">{label}</dt>
      <dd className="num text-[1.125rem] font-semibold leading-tight">{value == null ? "–" : fmtNum(value)}</dd>
    </div>
  );
}

export function PinterestPanel({ o, workspaceId, hasIcon, calendarHref }: { o: PinterestOverview; workspaceId: string; hasIcon: boolean; calendarHref: string }) {
  const a = o.account;
  return (
    <section className="crm-card mb-3 p-0" aria-label="Pinterest">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--crm-line)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          {a?.profileImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={a.profileImage} alt="" className="size-10 shrink-0 rounded-full border border-[var(--crm-line)] object-cover" />
          ) : null}
          <div className="min-w-0">
            <h2 className="text-[0.9375rem] font-semibold">
              Pinterest{a?.username ? ` · @${a.username}` : ""}
              {o.connection?.sandbox || a?.sandbox ? <span className="ml-2 rounded-[5px] bg-[#fff7e6] px-1.5 py-0.5 text-[0.6875rem] font-medium text-[#a16207]">Trial: pins visible only to you</span> : null}
            </h2>
            <p className="text-[0.75rem] text-muted-foreground">
              {o.engines.some((e) => e.enabled)
                ? `Pin engine: ${o.engines
                    .filter((e) => e.enabled)
                    .map((e) => `${e.perDay} a day to “${e.board}”`)
                    .join(", ")}. `
                : o.connection?.board
                  ? `Pins go to the board “${o.connection.board}”. `
                  : ""}
              {o.counts.scheduled ? `${o.counts.scheduled} scheduled, ${o.counts.next7} in the next 7 days.` : "Nothing scheduled yet."}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {!hasIcon && a?.profileImage ? <UseProfilePictureButton workspaceId={workspaceId} url={a.profileImage} /> : null}
          <a href={calendarHref} className="crm-btn crm-btn-primary crm-btn-sm">
            Plan a pin
          </a>
        </div>
      </header>

      {a ? (
        <dl className="grid grid-cols-2 gap-4 border-b border-[var(--crm-line)] px-4 py-3 sm:grid-cols-5">
          <Stat label="Monthly views" value={a.monthlyViews} />
          <Stat label="Followers" value={a.followers} />
          <Stat label="Pins" value={a.pins} />
          <Stat label="Boards" value={a.boards} />
          <Stat label="Posted from the CRM" value={o.counts.published} />
        </dl>
      ) : o.accountError ? (
        <p role="alert" className="border-b border-[var(--crm-line)] px-4 py-2.5 text-[0.75rem] text-[#b42318]">
          Could not read the account: {o.accountError}
        </p>
      ) : null}

      <div className="px-4 py-3">
        <h3 className="mb-2 text-[0.8125rem] font-semibold">Coming up</h3>
        {o.upcoming.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
            {o.upcoming.map((p) => (
              <Pin key={p.id} p={p} />
            ))}
          </ul>
        ) : (
          <p className="text-[0.8125rem] text-muted-foreground">No pins waiting. Plan one from the calendar, or let Hermes fill the week.</p>
        )}
      </div>

      {o.done.length ? (
        <div className="border-t border-[var(--crm-line)] px-4 py-3">
          <h3 className="mb-2 text-[0.8125rem] font-semibold">
            Posted{o.counts.failed ? ` · ${o.counts.failed} failed` : ""}
          </h3>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
            {o.done.map((p) => (
              <Pin key={p.id} p={p} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
