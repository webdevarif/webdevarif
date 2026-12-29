import { cn } from "@kit/ui/lib/utils";

import { ProviderLogo } from "@/components/crm/channels";
import { PROVIDERS } from "@/lib/crm/channels";
import { TZ } from "@/lib/crm/dates";
import type { ScheduleCard, VideoSchedule } from "@/lib/crm/video-schedule";

/**
 * Top of a channel workspace's Analytics tab: what goes out when. Every
 * video and reel planned in the calendar for the next two weeks, soonest
 * first, with YouTube's own status for the uploaded ones; then what went
 * live in the last week.
 */

const when = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) : "No time set";

const STATE: Record<ScheduleCard["state"], { label: string; tone: string; hint: string }> = {
  planned: { label: "Planned", tone: "bg-[#f1f1ee] text-[var(--crm-ink-2)]", hint: "In the calendar, not uploaded yet" },
  uploaded: { label: "Uploaded, no time", tone: "bg-[#fff7e6] text-[#a16207]", hint: "On YouTube as private or unlisted, no publish time set" },
  scheduled: { label: "Scheduled", tone: "bg-[#ecf8fe] text-[#0369a1]", hint: "Will go public on its own" },
  live: { label: "Live", tone: "bg-[#ecfdf3] text-[#15803d]", hint: "Public" },
  failed: { label: "Failed", tone: "bg-[#fdecec] text-[#b42318]", hint: "Posting failed" },
};

const FORMAT: Record<ScheduleCard["format"], string> = { short: "Short", long: "Video", reel: "Reel", video: "Video" };

function Card({ c }: { c: ScheduleCard }) {
  const s = STATE[c.state];
  // YouTube serves thumbnails only for public videos; private and scheduled ones get a grey stand-in.
  const thumb = c.state === "live" ? c.thumb : null;
  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-[var(--crm-line)] bg-white">
      <div className="relative aspect-[4/3] w-full bg-[#f4f4f1]">
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center px-3 pt-6 text-center text-[0.75rem] text-muted-foreground">
            {c.state === "planned" ? "Not uploaded yet" : c.state === "scheduled" || c.state === "uploaded" ? (c.platform === "youtube" ? "Uploaded; the picture shows once it is public" : "Waiting to post") : c.state === "failed" ? "Did not post" : "No picture"}
          </span>
        )}
        <span className={cn("absolute left-2 top-2 rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-semibold shadow-sm", s.tone)} title={s.hint}>
          {s.label}
        </span>
        <span className="absolute right-2 top-2 flex items-center gap-1 rounded-[5px] bg-white/95 px-1.5 py-0.5 text-[0.6875rem] font-medium shadow-sm">
          {c.platform !== "other" ? <ProviderLogo provider={PROVIDERS[c.platform]} size={12} /> : null}
          {FORMAT[c.format]}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-2.5">
        <p className="text-[0.75rem] font-semibold text-[var(--crm-ink)]">{when(c.at)}</p>
        <p className="line-clamp-2 text-[0.8125rem] leading-snug">{c.title}</p>
        {c.youtubeAt ? <p className="text-[0.75rem] text-[#a16207]">YouTube says {when(c.youtubeAt)}</p> : null}
        {c.note ? <p className="line-clamp-2 text-[0.75rem] text-muted-foreground">{c.note}</p> : null}
        {c.url ? (
          <a href={c.url} target="_blank" rel="noreferrer" className="mt-auto pt-1 text-[0.75rem] font-medium hover:underline">
            Open
          </a>
        ) : null}
      </div>
    </li>
  );
}

export function VideoSchedulePanel({ s, calendarHref, analyticsConnected }: { s: VideoSchedule; calendarHref: string; analyticsConnected: boolean }) {
  const scheduled = s.upcoming.filter((c) => c.state === "scheduled").length;
  const notReady = s.upcoming.filter((c) => c.state === "planned" || c.state === "uploaded").length;
  return (
    <section className="crm-card mb-3 p-0" aria-label="Upload schedule">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--crm-line)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[0.9375rem] font-semibold">Upload schedule</h2>
          <p className="text-[0.75rem] text-muted-foreground">
            {s.upcoming.length
              ? `${s.upcoming.length} in the next 14 days: ${scheduled} scheduled to go out on their own, ${notReady} still to upload or time.`
              : "Nothing planned for the next 14 days."}
            {s.later ? ` ${s.later} more later.` : ""}
            {analyticsConnected ? (s.checkedYoutube ? " Checked against YouTube just now." : "") : " Connect YouTube Analytics to check uploads against YouTube."}
          </p>
          {s.youtubeError ? (
            <p role="alert" className="text-[0.75rem] text-[#b42318]">
              Could not check YouTube: {s.youtubeError}
            </p>
          ) : null}
        </div>
        <a href={calendarHref} className="crm-btn crm-btn-secondary crm-btn-sm">
          Open calendar
        </a>
      </header>
      <div className="px-4 py-3">
        {s.upcoming.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
            {s.upcoming.map((c) => (
              <Card key={c.id} c={c} />
            ))}
          </ul>
        ) : (
          <p className="text-[0.8125rem] text-muted-foreground">Plan videos in the calendar and they show here with their dates.</p>
        )}
      </div>
      {s.recent.length ? (
        <div className="border-t border-[var(--crm-line)] px-4 py-3">
          <h3 className="mb-2 text-[0.8125rem] font-semibold">Went out in the last 7 days</h3>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
            {s.recent.map((c) => (
              <Card key={c.id} c={c} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
