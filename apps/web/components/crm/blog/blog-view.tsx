import { cn } from "@kit/ui/lib/utils";

import { AutoRefresh } from "@/components/crm/auto-refresh";
import { Chip } from "@/components/crm/ui";
import { BAR_STAGES, KIND_LABEL, STAGE_LABEL, isApproved, type Kind, type Stage } from "@/lib/crm/blog-rules";
import { googleFor, lastGoogleDay, type BlogArticle, type BlogData, type Read } from "@/lib/crm/blog-data";

import { ArticleButton } from "./article-dialog";
import { AddTopic, ApproveBlog, BlogSwitch, EditPlan, TopicMoves, Unskip } from "./blog-controls";

/**
 * The Blog tab: the plan, the topic list, the articles being made, the live
 * articles with their results, and a small calendar. Same look as Production.
 * The owner only watches, orders, skips, adds (and approves in approve mode).
 */

const TZ = "Asia/Dhaka";
const dayFmt = (iso: string, tz = TZ) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz }).format(new Date(iso));
const timeFmt = (iso: string, tz = TZ) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }).format(new Date(iso));
const dateOnly = (d: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
const WD: Record<string, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };

function Section({ title, hint, count, children, id }: { title: string; hint?: React.ReactNode; count?: number; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="crm-card mb-3 overflow-hidden p-0" aria-label={title}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-[var(--crm-line)] px-4 py-3">
        <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold">
          {title}
          {count !== undefined ? <Chip>{count}</Chip> : null}
        </h2>
        {hint ? <div className="text-[0.75rem] text-muted-foreground">{hint}</div> : null}
      </header>
      {children}
    </section>
  );
}

function ReadNote<T>({ r, what }: { r: Read<T>; what: string }) {
  if (r.state === "ok") return null;
  return (
    <p className={cn("text-[0.75rem]", r.state === "failed" ? "text-[#b42318]" : "text-muted-foreground")}>
      {what}: {r.state === "failed" ? `could not read (${r.error})` : r.why}
    </p>
  );
}

/** One bar per article, Topic to Live; the running step pulses, a failed one is red. */
function StageBar({ a }: { a: BlogArticle }) {
  const by = new Map(a.stages.map((s) => [s.stage, s.state]));
  return (
    <ol className="mt-1.5 flex gap-1" aria-label="Steps">
      {BAR_STAGES.map((s) => {
        const st = by.get(s);
        return (
          <li key={s} className="min-w-0 flex-1" title={`${STAGE_LABEL[s]}: ${st ?? "not started"}`}>
            <span className={cn("block h-1.5 rounded-full", st === "done" ? "bg-[#15803d]/70" : st === "running" ? "animate-pulse bg-[#f25812]" : st === "failed" ? "bg-[#be123c]" : "bg-[#e7e5e0]")} />
            <span className={cn("mt-0.5 hidden truncate text-[0.625rem] leading-tight md:block", st === "running" ? "font-semibold text-[#b93f08]" : st === "failed" ? "font-semibold text-[#b42318]" : "text-[var(--crm-faint)]")}>{STAGE_LABEL[s]}</span>
          </li>
        );
      })}
    </ol>
  );
}

function statusLine(a: BlogArticle, plan: BlogData["plan"]): string {
  const t = a.topic;
  const failed = a.stages.find((s) => s.state === "failed");
  if (failed) return `${STAGE_LABEL[failed.stage as Stage] ?? failed.stage} failed${failed.note ? `: ${failed.note}` : ""}`;
  const running = a.stages.find((s) => s.state === "running");
  const when = a.plannedFor ? `goes live ${dayFmt(a.plannedFor, plan.timezone)} ${timeFmt(a.plannedFor, plan.timezone)}` : null;
  if (t?.status === "ready") {
    const review = a.stages.find((s) => s.stage === "review" && s.state === "done");
    const since = review?.finishedAt ? `Ready since ${dayFmt(review.finishedAt.toISOString(), plan.timezone)}` : "Ready";
    if (plan.mode === "approve" && !isApproved(t)) return `${since}, waiting for your OK${when ? `, ${when}` : ""}`;
    return `${since}${when ? `, ${when}` : ""}`;
  }
  if (running) return `${STAGE_LABEL[running.stage as Stage] ?? running.stage} in progress${when ? `, ${when}` : ""}`;
  if (a.writingFrom && when) return `Writing starts ${dateOnly(a.writingFrom)}, ${when}`;
  return when ?? "Not planned yet";
}

function Thumb({ a }: { a: BlogArticle }) {
  const cover = a.images.find((i) => i.role === "cover") ?? a.images[0];
  const src = cover ? `/api/crm/blog-image?id=${cover.id}` : a.feed?.cover ?? null;
  return (
    <span className="relative block h-[42px] w-[74px] shrink-0 overflow-hidden rounded-[6px] bg-[#efeeea] ring-1 ring-inset ring-black/5">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- small private or site picture
        <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <span className="flex h-full items-center justify-center text-[0.625rem] font-medium uppercase tracking-wide text-[var(--crm-faint)]">Blog</span>
      )}
    </span>
  );
}

function ArticleLine({ a, ws, data, right, autoOpen }: { a: BlogArticle; ws: string; data: BlogData; right?: React.ReactNode; autoOpen: boolean }) {
  const sub = statusLine(a, data.plan);
  const tracked = Boolean(a.topic);
  const body = (
    <span className="flex w-full items-center gap-3 px-4 py-2.5 text-left">
      <Thumb a={a} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="line-clamp-2 min-w-0 text-[0.875rem] font-medium leading-snug text-foreground sm:truncate">{a.title}</span>
          {a.progress.failed ? <Chip tone="rose">Failed</Chip> : a.progress.running ? (
            <Chip tone="orange">
              <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden />
              Working
            </Chip>
          ) : a.topic?.status === "ready" ? <Chip tone="green">Ready</Chip> : null}
        </span>
        <StageBar a={a} />
        <span className={cn("mt-1 block truncate text-[0.75rem]", a.progress.failed ? "text-[#b42318]" : "text-muted-foreground")}>{sub}</span>
      </span>
    </span>
  );
  // An action (Approve) sits beside the row, never inside it: a button may not hold another button.
  return (
    <li className="flex items-center border-t border-[var(--crm-line)] first:border-t-0">
      <div className="min-w-0 flex-1">
        {tracked ? (
          <ArticleButton workspace={ws} slug={a.slug} title={a.title} sub={sub} autoOpen={autoOpen} className="block w-full rounded-none transition-colors hover:bg-[#fafaf8] focus-visible:bg-[#fafaf8] focus-visible:outline-none">
            {body}
          </ArticleButton>
        ) : (
          body
        )}
      </div>
      {right ? <div className="shrink-0 pr-4 text-right">{right}</div> : null}
    </li>
  );
}

const n = (v: number | null | undefined) => (v === null || v === undefined ? "–" : v.toLocaleString("en-US"));

function LiveRow({ a, ws, data, autoOpen }: { a: BlogArticle; ws: string; data: BlogData; autoOpen: boolean }) {
  const url = a.feed?.url ?? a.topic?.url ?? `${data.site ?? ""}/blog/${a.slug}/`;
  const g = data.google.state === "ok" ? googleFor(data.google.value, url) : null;
  const logged = a.results[0] ?? null; // worker's last row, used only when our own Google read failed
  const indexed = a.results.find((r) => r.indexed !== null)?.indexed ?? null;
  const codes = a.feed?.links ?? {};
  const clicks = data.clicks.state === "ok" ? data.clicks.value : null;
  const per = (["side", "top", "mid", "end"] as const).map((p) => ({ p, v: codes[p] ? (clicks?.find((c) => c.code === codes[p])?.humanClicks ?? (clicks ? 0 : null)) : undefined }));
  const day = a.topic?.liveAt ? dayFmt(a.topic.liveAt.toISOString()) : a.feed?.published ? dateOnly(a.feed.published) : "–";
  const title = (
    <span className="flex min-w-0 items-center gap-3 text-left">
      <Thumb a={a} />
      <span className="min-w-0">
        <span className="line-clamp-2 text-[0.875rem] font-medium leading-snug">{a.title}</span>
        <span className="block text-[0.75rem] text-muted-foreground">
          {day}
          {a.feed?.keyword ? ` · ${a.feed.keyword}` : ""}
        </span>
      </span>
    </span>
  );
  return (
    <tr className="border-t border-[var(--crm-line)] align-middle">
      <td className="px-4 py-2.5">
        {a.topic ? (
          <ArticleButton workspace={ws} slug={a.slug} title={a.title} sub={`Live ${day}`} autoOpen={autoOpen} className="block w-full rounded-[6px] hover:bg-[#fafaf8]">
            {title}
          </ArticleButton>
        ) : (
          <a href={url} target="_blank" rel="noopener noreferrer" className="block rounded-[6px] hover:bg-[#fafaf8]">
            {title}
          </a>
        )}
      </td>
      <td className="num px-2 py-2.5 text-right text-[0.8125rem]">
        {g ? (
          <>
            {n(g.now.impressions)}
            <span className="block text-[0.6875rem] text-muted-foreground">before {n(g.before.impressions)}</span>
          </>
        ) : data.google.state === "ok" ? (
          <span className="text-muted-foreground">not shown yet</span>
        ) : logged?.impressions !== null && logged ? (
          <span title={`From the worker, ${logged.day}`}>{n(logged.impressions)}*</span>
        ) : (
          <span className="text-muted-foreground">–</span>
        )}
      </td>
      <td className="num px-2 py-2.5 text-right text-[0.8125rem]">
        {g ? (
          <>
            {n(g.now.clicks)}
            <span className="block text-[0.6875rem] text-muted-foreground">before {n(g.before.clicks)}</span>
          </>
        ) : (
          <span className="text-muted-foreground">–</span>
        )}
      </td>
      <td className="num px-2 py-2.5 text-right text-[0.8125rem]">
        {g?.now.position ? (
          <>
            {g.now.position.toFixed(1)}
            <span className="block text-[0.6875rem] text-muted-foreground">before {g.before.position ? g.before.position.toFixed(1) : "–"}</span>
          </>
        ) : (
          <span className="text-muted-foreground">–</span>
        )}
      </td>
      <td className="px-2 py-2.5 text-center text-[0.8125rem]">{indexed === true ? <Chip tone="green">Yes</Chip> : indexed === false ? <Chip tone="rose">No</Chip> : <span className="text-[0.75rem] text-muted-foreground">not read</span>}</td>
      <td className="px-4 py-2.5 text-right">
        {data.clicks.state === "absent" ? (
          <span className="text-[0.75rem] text-muted-foreground">–</span>
        ) : data.clicks.state === "failed" ? (
          <span className="text-[0.75rem] text-[#b42318]">could not read</span>
        ) : per.every((x) => x.v === undefined) ? (
          <span className="text-[0.75rem] text-muted-foreground">no buttons</span>
        ) : (
          <span className="inline-flex gap-1.5">
            {per
              .filter((x) => x.v !== undefined)
              .map((x) => (
                <span key={x.p} className="num inline-flex flex-col items-center rounded-[5px] bg-[#f5f5f2] px-1.5 py-0.5 text-[0.75rem] font-semibold leading-tight" title={`Install button ${x.p}: people, bots left out`}>
                  {n(x.v ?? null)}
                  <span className="text-[0.5625rem] font-normal uppercase text-muted-foreground">{x.p}</span>
                </span>
              ))}
          </span>
        )}
      </td>
    </tr>
  );
}

function MiniCalendar({ data }: { data: BlogData }) {
  const marks = [
    ...data.articles.filter((a) => a.plannedFor).map((a) => ({ day: a.plannedFor!.slice(0, 10), title: a.title, live: false })),
    ...data.articles
      .filter((a) => a.topic?.liveAt || a.feed?.published)
      .map((a) => ({ day: a.topic?.liveAt ? a.topic.liveAt.toISOString().slice(0, 10) : a.feed!.published!, title: a.title, live: true })),
  ];
  const now = new Date(data.now);
  const ym = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", timeZone: data.plan.timezone }).format(now);
  const months = [ym, nextMonth(ym)];
  return (
    <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
      {months.map((m) => {
        const first = new Date(`${m}-01T12:00:00Z`);
        const lead = (first.getUTCDay() + 6) % 7;
        const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
        return (
          <div key={m}>
            <div className="mb-1.5 text-[0.8125rem] font-semibold">{new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(first)}</div>
            <div className="grid grid-cols-7 gap-px overflow-hidden rounded-[8px] border border-[var(--crm-line)] bg-[var(--crm-line)] text-[0.6875rem]">
              {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                <div key={i} className="bg-[#fafaf8] py-1 text-center text-muted-foreground">
                  {d}
                </div>
              ))}
              {Array.from({ length: lead }, (_, i) => (
                <div key={`l${i}`} className="bg-white" />
              ))}
              {Array.from({ length: days }, (_, i) => {
                const day = `${m}-${String(i + 1).padStart(2, "0")}`;
                const hit = marks.filter((x) => x.day === day);
                return (
                  <div key={day} className={cn("min-h-[44px] bg-white p-1", hit.length && "bg-[#fffaf6]")} title={hit.map((h) => `${h.live ? "Live" : "Planned"}: ${h.title}`).join("\n") || undefined}>
                    <div className="num text-[0.6875rem] text-muted-foreground">{i + 1}</div>
                    {hit.slice(0, 1).map((h) => (
                      <span key={h.title} className={cn("mt-0.5 block truncate rounded-[4px] px-1 text-[0.625rem] font-medium leading-[1.4]", h.live ? "bg-[#e9f8ef] text-[#15803d]" : "border border-dashed border-[#f6b893] text-[#c2410c]")}>
                        Blog
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      <p className="text-[0.75rem] text-muted-foreground md:col-span-2">
        <span className="mr-3 inline-flex items-center gap-1">
          <span className="inline-block h-2.5 w-4 rounded-[3px] bg-[#e9f8ef]" /> live
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2.5 w-4 rounded-[3px] border border-dashed border-[#f6b893]" /> planned
        </span>
      </p>
    </div>
  );
}

function nextMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

export function BlogView({ data, ws, open }: { data: BlogData; ws: string; open?: string | null }) {
  const plan = data.plan;
  const byStatus = (s: string) => data.articles.filter((a) => a.topic?.status === s);
  const working = data.articles.filter((a) => a.topic && (a.topic.status === "writing" || a.topic.status === "ready" || a.progress.failed) && a.topic.status !== "live" && a.topic.status !== "skipped");
  const topics = data.articles.filter((a) => a.topic && (a.topic.status === "idea" || a.topic.status === "next") && !a.progress.failed);
  const skipped = byStatus("skipped");
  const live = data.articles
    .filter((a) => (a.topic ? a.topic.status === "live" : Boolean(a.feed)))
    .sort((x, y) => ((y.topic?.liveAt?.toISOString() ?? y.feed?.published ?? "") < (x.topic?.liveAt?.toISOString() ?? x.feed?.published ?? "") ? -1 : 1));
  const waiting = plan.mode === "approve" ? working.filter((a) => a.topic?.status === "ready" && !isApproved(a.topic)) : [];
  const gDay = data.google.state === "ok" ? lastGoogleDay(data.google.value) : null;
  const anyRunning = working.some((a) => a.progress.running);
  const planText = plan.weekdays.length ? `${plan.perWeek} a week, ${plan.weekdays.map((d) => WD[d]).join(" and ")} ${plan.time}` : "No days set";

  if (!plan.exists && !data.topics.length) {
    return (
      <section className="crm-card px-5 py-8 text-center" aria-label="Blog plan">
        <h2 className="text-[1rem] font-semibold">No blog line yet</h2>
        <p className="mx-auto mt-1 max-w-[46ch] text-[0.875rem] text-muted-foreground">
          Set the days and the time. The worker then picks topics, writes, checks and publishes by itself, and every article shows up here.
        </p>
        <div className="mt-4 flex justify-center">
          <EditPlan workspace={ws} label="Set up the plan" plan={{ weekdays: [], time: plan.time, mode: plan.mode, startsOn: null, timezone: plan.timezone }} />
        </div>
        {data.site ? null : <p className="mt-3 text-[0.75rem] text-muted-foreground">No site is connected yet: connect Search Console in Settings so live articles and Google numbers show here.</p>}
      </section>
    );
  }

  return (
    <>
      <AutoRefresh on={anyRunning} seconds={60} />
      <section className="crm-card mb-3 grid grid-cols-1 divide-y divide-[var(--crm-line)] p-0 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x" aria-label="Blog plan">
        <div className="min-w-0 px-4 py-3">
          <div className="text-[0.75rem] text-muted-foreground">Next post</div>
          {data.next ? (
            <>
              <div className="num mt-1 text-[1.25rem] font-semibold leading-tight">
                {dayFmt(data.next.at, plan.timezone)} {timeFmt(data.next.at, plan.timezone)}
              </div>
              <div className="mt-0.5 truncate text-[0.75rem] text-muted-foreground">{data.next.title ?? "No topic left: add one below"}</div>
            </>
          ) : (
            <div className="mt-1 text-[0.9375rem] font-semibold leading-tight text-muted-foreground">{plan.enabled ? "No day planned" : "Line is off"}</div>
          )}
        </div>
        <div className="min-w-0 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[0.75rem] text-muted-foreground">Blog line</span>
            <BlogSwitch workspace={ws} enabled={plan.enabled} />
          </div>
          <div className="mt-1.5 text-[0.875rem] font-medium leading-snug">{planText}</div>
          <div className="mt-0.5 text-[0.75rem] text-muted-foreground">{plan.mode === "approve" ? "Each post waits for your OK" : "Goes out by itself; you only watch"}</div>
        </div>
        <div className="min-w-0 px-4 py-3">
          <div className="text-[0.75rem] text-muted-foreground">{data.month.label}</div>
          <div className="mt-1.5 flex items-baseline justify-between text-[0.75rem]">
            <span className="text-muted-foreground">Posts live</span>
            <span className={cn("num font-semibold", data.month.planned && data.month.done >= data.month.planned ? "text-[#15803d]" : "")}>
              {data.month.planned ? `${data.month.done}/${data.month.planned}` : `${data.month.done} (none planned)`}
            </span>
          </div>
          <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-[#eceae6]" aria-hidden>
            <span className="block h-full rounded-full bg-[#f25812]" style={{ width: `${data.month.planned ? Math.min(100, Math.round((data.month.done / data.month.planned) * 100)) : 0}%` }} />
          </span>
        </div>
        <div className="flex min-w-0 flex-col justify-between gap-2 px-4 py-3">
          <div className="text-[0.75rem] text-muted-foreground">
            {working.length} being made · {topics.length} {topics.length === 1 ? "topic" : "topics"} waiting
          </div>
          <div>
            <EditPlan workspace={ws} plan={{ weekdays: plan.weekdays, time: plan.time, mode: plan.mode, startsOn: plan.startsOn, timezone: plan.timezone }} />
          </div>
        </div>
      </section>

      {waiting.length ? (
        <Section title="Waiting for you" count={waiting.length} hint="Approve mode: each post goes out only after your click.">
          <ul>
            {waiting.map((a) => (
              <ArticleLine key={a.slug} a={a} ws={ws} data={data} right={<ApproveBlog workspace={ws} slug={a.slug} />} autoOpen={open === a.slug} />
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="Being made" count={working.length} hint="Click an article to read it, with its keywords and SEO checks.">
        {working.length ? (
          <ul>
            {working.map((a) => (
              <ArticleLine key={a.slug} a={a} ws={ws} data={data} autoOpen={open === a.slug} />
            ))}
          </ul>
        ) : (
          <p className="px-4 py-4 text-[0.8125rem] text-muted-foreground">Nothing is being written right now.</p>
        )}
      </Section>

      <Section title="Topics" count={topics.length} hint="In this order. Move, skip or add one; the worker does the rest.">
        {topics.length ? (
          <ol>
            {topics.map((a, i) => {
              const t = a.topic!;
              return (
                <li key={a.slug} className="flex items-start gap-3 border-t border-[var(--crm-line)] px-4 py-2.5 first:border-t-0">
                  <span className="num mt-0.5 w-5 shrink-0 text-right text-[0.8125rem] font-semibold text-[var(--crm-faint)]">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-[0.875rem] font-medium leading-snug">{t.title}</span>
                      {t.kind ? <Chip>{KIND_LABEL[t.kind as Kind] ?? t.kind}</Chip> : null}
                      {t.source === "owner" ? <Chip tone="sky">yours</Chip> : null}
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[0.75rem] text-muted-foreground">
                      <span>{t.keyword ? `“${t.keyword}”` : "keyword not set yet"}</span>
                      <span className="num">{t.volume === null ? "searches not read yet" : `${t.volume.toLocaleString("en-US")} searches a month`}</span>
                      <span className="num">{t.difficulty === null ? "difficulty not read yet" : `difficulty ${t.difficulty}/100`}</span>
                      {a.plannedFor ? <span>for {dayFmt(a.plannedFor, plan.timezone)}</span> : null}
                    </div>
                    {t.why ? <p className="mt-0.5 text-[0.75rem] leading-snug text-[var(--crm-ink-2)]">{t.why}</p> : null}
                  </div>
                  <TopicMoves workspace={ws} slug={t.slug} first={i === 0} last={i === topics.length - 1} />
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="px-4 py-4 text-[0.8125rem] text-muted-foreground">No topics waiting. Add one below; the worker also adds topics from Google data.</p>
        )}
        <AddTopic workspace={ws} />
        {skipped.length ? (
          <details className="group border-t border-[var(--crm-line)]">
            <summary className="cursor-pointer list-none px-4 py-2.5 text-[0.8125rem] font-medium text-[var(--crm-ink-2)] hover:bg-[#fafaf8] [&::-webkit-details-marker]:hidden">Skipped ({skipped.length})</summary>
            <ul>
              {skipped.map((a) => (
                <li key={a.slug} className="flex items-center justify-between gap-3 border-t border-[var(--crm-line)] px-4 py-2 text-[0.8125rem] text-muted-foreground">
                  <span className="min-w-0 truncate">{a.title}</span>
                  <Unskip workspace={ws} slug={a.slug} />
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </Section>

      <Section
        title="Live"
        count={live.length}
        hint={
          <span className="flex flex-col items-end gap-0.5">
            <span>Google: last 7 days{gDay ? ` up to ${dateOnly(gDay)}` : ""} and the 7 before. Install clicks are people only.</span>
            <ReadNote r={data.google} what="Google" />
            <ReadNote r={data.clicks} what="Install clicks" />
            <ReadNote r={data.feed} what="Site articles" />
            {data.feed.state === "ok" && data.feed.source === "sitemap.xml" ? <span>Site articles from the sitemap (no feed yet).</span> : null}
          </span>
        }
      >
        {live.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead className="text-left text-[0.6875rem] text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Article</th>
                  <th className="px-2 py-2 text-right font-medium">Shown</th>
                  <th className="px-2 py-2 text-right font-medium">Clicks</th>
                  <th className="px-2 py-2 text-right font-medium">Position</th>
                  <th className="px-2 py-2 text-center font-medium">In Google</th>
                  <th className="px-4 py-2 text-right font-medium">Install clicks</th>
                </tr>
              </thead>
              <tbody>
                {live.map((a) => (
                  <LiveRow key={a.slug} a={a} ws={ws} data={data} autoOpen={open === a.slug} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-4 py-4 text-[0.8125rem] text-muted-foreground">No article is live yet.</p>
        )}
      </Section>

      <Section title="Calendar" hint="Planned and published posts.">
        <MiniCalendar data={data} />
      </Section>
    </>
  );
}
