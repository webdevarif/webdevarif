import { notFound } from "next/navigation";

import {
  chapterTaskCounts,
  findWorkspace,
  listAllNotes,
  listNotesFor,
  listChapterTasks,
  listChapters,
  listReleases,
  listScheduleChanges,
  listTracks,
  searchNotes,
  type RoadmapChapterRow,
  type RoadmapReleaseRow,
} from "@kit/database";
import { cn } from "@kit/ui/lib/utils";

import { CopyLine, EnvSelect, ImportChangelog } from "@/components/crm/roadmap/release-controls";
import { TaskCheck } from "@/components/crm/roadmap/task-check";
import { Timeline } from "@/components/crm/roadmap/timeline";
import { EmptyState, PageShell, Progress, Tabs } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { colorOf } from "@/lib/crm/palette";
import { ensureDefaultTracks, roadmapOverview } from "@/lib/crm/roadmap";

export const dynamic = "force-dynamic";

const ENV: Record<string, { label: string; className: string }> = {
  planned: { label: "Planned", className: "bg-[#f0f0ec] text-[#57574f]" },
  beta: { label: "Beta", className: "bg-[#eef4ff] text-[#2f5bd3]" },
  production: { label: "Production", className: "bg-[#e6f6ec] text-[#15803d]" },
  rolled_back: { label: "Rolled back", className: "bg-[#fdecec] text-[#b42318]" },
};

const fmtDay = (d: string | null) =>
  d ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)) : "No date";

function EnvChip({ env }: { env: string }) {
  const e = ENV[env] ?? ENV.planned!;
  return <span className={cn("rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-semibold", e.className)}>{e.label}</span>;
}

/**
 * A workspace's roadmap. Step one: the now-and-next view and the release log.
 * Chapters, the timeline and knowledge come in the next steps.
 */
export default async function RoadmapPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string; track?: string; status?: string; q?: string }> }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug) notFound();
  const scope = { userId: user.id, workspaceId: ws.id };
  await ensureDefaultTracks(scope);
  const tab = (["timeline", "releases", "chapters", "knowledge"] as const).find((t) => t === sp.tab) ?? "now";
  const [o, tracks, releases] = await Promise.all([roadmapOverview(scope), listTracks(scope), tab === "releases" ? listReleases(scope) : Promise.resolve([])]);
  const trackName = new Map(tracks.map((t) => [t.id, t]));
  const base = `/dashboard/workspaces/${ws.slug}/roadmap`;

  return (
    <PageShell>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          current={tab === "now" ? base : `${base}?tab=${tab}`}
          items={[
            { href: base, label: "Now and next" },
            { href: `${base}?tab=timeline`, label: "Timeline" },
            { href: `${base}?tab=chapters`, label: "Chapters", count: o.chapterTotal || undefined },
            { href: `${base}?tab=releases`, label: "Releases", count: tab === "releases" ? releases.length : undefined },
            { href: `${base}?tab=knowledge`, label: "Knowledge" },
          ]}
        />
        <ImportChangelog slug={ws.slug} tracks={tracks.map((t) => ({ id: t.id, name: t.name }))} />
      </div>

      {tab === "now" ? (
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-3">
            <ChapterBlock title="Active" empty="No active chapter yet." list={o.active} counts={o.counts} tracks={trackName} highlight />
            <ChapterBlock title="Next" empty="Nothing planned yet." list={o.next} counts={o.counts} tracks={trackName} />
            {o.blocked.length ? <ChapterBlock title="Blocked" empty="" list={o.blocked} counts={o.counts} tracks={trackName} /> : null}
            <section className="crm-card px-5 py-4">
              <h2 className="text-[0.9375rem] font-semibold">Tracks</h2>
              <ul className="mt-2.5 flex flex-wrap gap-1.5">
                {tracks.map((t) => (
                  <li key={t.id} className="flex items-center gap-1.5 rounded-full border border-border bg-white px-2.5 py-1 text-[0.8125rem]">
                    <span className="size-2 rounded-full" style={{ background: colorOf(t.color).solid }} />
                    {t.name}
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <section className="crm-card self-start">
            <header className="border-b border-[var(--crm-line)] px-4 py-3">
              <h2 className="text-[0.9375rem] font-semibold">Last releases</h2>
            </header>
            {o.releases.length ? (
              <ul className="divide-y divide-[var(--crm-line)]">
                {o.releases.map((r) => (
                  <li key={r.id} className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="num font-semibold">{r.version}</span>
                      <EnvChip env={r.env} />
                      <span className="ml-auto text-[0.75rem] text-muted-foreground">{fmtDay(r.releasedOn)}</span>
                    </div>
                    {r.merchantLine ? <p className="mt-1 line-clamp-2 text-[0.8125rem] text-muted-foreground">{r.merchantLine}</p> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-6 text-center text-[0.8125rem] text-muted-foreground">No releases yet. Import CHANGELOG.md to fill the log.</p>
            )}
          </section>
        </div>
      ) : tab === "timeline" ? (
        <TimelineTab slug={ws.slug} scope={scope} tracks={tracks} />
      ) : tab === "chapters" ? (
        <ChaptersTab slug={ws.slug} scope={scope} tracks={tracks} track={sp.track} status={sp.status} base={base} />
      ) : tab === "knowledge" ? (
        <KnowledgeTab scope={scope} q={sp.q} base={base} />
      ) : releases.length ? (
        <ul className="space-y-2">
          {releases.map((r) => (
            <ReleaseCard key={r.id} r={r} slug={ws.slug} track={r.trackId ? trackName.get(r.trackId) : undefined} />
          ))}
        </ul>
      ) : (
        <EmptyState title="No releases yet" body="Import CHANGELOG.md, or ask Hermes to add a release." />
      )}
    </PageShell>
  );
}

function ChapterBlock({
  title,
  empty,
  list,
  counts,
  tracks,
  highlight,
}: {
  title: string;
  empty: string;
  list: RoadmapChapterRow[];
  counts: Map<string, { done: number; total: number }>;
  tracks: Map<string, { name: string; color: string }>;
  highlight?: boolean;
}) {
  return (
    <section className={cn("crm-card px-5 py-4", highlight && list.length && "ring-1 ring-[#ffd2b8]")}>
      <h2 className="text-[0.9375rem] font-semibold">
        {title} <span className="num text-[0.8125rem] font-normal text-muted-foreground">{list.length || ""}</span>
      </h2>
      {list.length ? (
        <ul className="mt-2.5 space-y-2">
          {list.map((c) => {
            const p = counts.get(c.id);
            const t = c.trackId ? tracks.get(c.trackId) : undefined;
            return (
              <li key={c.id} className="rounded-[8px] border border-[var(--crm-line)] bg-[#fcfcfb] px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {t ? <span className="size-2 rounded-full" style={{ background: colorOf(t.color).solid }} /> : null}
                  <span className="text-[0.875rem] font-medium">
                    {c.code ? <span className="mr-1 text-muted-foreground">{c.code}</span> : null}
                    {c.title}
                  </span>
                  {c.decisionLevel === "L3" ? <span className="rounded-[5px] bg-[#fff1e9] px-1.5 text-[0.6875rem] font-semibold text-[#b93f08]">L3{c.ownerApproved ? " approved" : ""}</span> : null}
                  <span className="ml-auto text-[0.75rem] text-muted-foreground">{t?.name}</span>
                </div>
                {p?.total ? (
                  <div className="mt-2 flex items-center gap-2.5">
                    <Progress value={(p.done / p.total) * 100} className="flex-1" />
                    <span className="num shrink-0 text-[0.75rem] font-medium">
                      {p.done} of {p.total} tasks
                    </span>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1.5 text-[0.8125rem] text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}

function ReleaseCard({ r, slug, track }: { r: RoadmapReleaseRow; slug: string; track?: { name: string; color: string } }) {
  return (
    <li className="crm-card px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="num text-[0.9375rem] font-semibold">{r.version}</span>
        {r.title ? <span className="text-[0.875rem]">{r.title}</span> : null}
        {track ? (
          <span className="flex items-center gap-1 text-[0.75rem] text-muted-foreground">
            <span className="size-2 rounded-full" style={{ background: colorOf(track.color).solid }} />
            {track.name}
          </span>
        ) : null}
        <span className="ml-auto flex items-center gap-2">
          <span className="text-[0.75rem] text-muted-foreground">{fmtDay(r.releasedOn)}</span>
          <EnvSelect slug={slug} id={r.id} env={r.env} />
        </span>
      </div>
      {r.merchantLine ? (
        <div className="mt-2 flex items-start gap-1">
          <p className="flex-1 text-[0.875rem] leading-relaxed text-foreground">{r.merchantLine}</p>
          <CopyLine text={r.merchantLine} />
        </div>
      ) : null}
      <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[0.75rem] text-muted-foreground">
        {r.sha ? (
          <div>
            <dt className="inline">Code </dt>
            <dd className="num inline text-foreground">{r.sha}</dd>
          </div>
        ) : null}
        <div>
          <dt className="inline">Migrations </dt>
          <dd className="inline text-foreground">{r.migrations ?? "not recorded"}</dd>
        </div>
        {r.rollbackTo ? (
          <div>
            <dt className="inline">Rollback to </dt>
            <dd className="num inline text-foreground">{r.rollbackTo}</dd>
          </div>
        ) : null}
        {r.envHistory.length ? (
          <div>
            <dt className="inline">History </dt>
            <dd className="inline">{r.envHistory.map((h) => `${ENV[h.env]?.label ?? h.env} ${h.at.slice(0, 10)}`).join(" → ")}</dd>
          </div>
        ) : null}
      </dl>
      {r.links.length ? (
        <p className="mt-1.5 flex flex-wrap gap-2 text-[0.75rem]">
          {r.links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="font-medium text-[var(--crm-accent-ink)] hover:underline">
              {l.label}
            </a>
          ))}
        </p>
      ) : null}
      {r.uncertain ? <p className="mt-1.5 text-[0.75rem] text-[#b93f08]">Not verified: {r.uncertain}</p> : null}
    </li>
  );
}

const CH_STATUS: Record<string, { label: string; className: string }> = {
  planned: { label: "Planned", className: "bg-[#f0f0ec] text-[#57574f]" },
  active: { label: "Active", className: "bg-[#fff1e9] text-[#b93f08]" },
  blocked: { label: "Blocked", className: "bg-[#fdecec] text-[#b42318]" },
  done: { label: "Done", className: "bg-[#e6f6ec] text-[#15803d]" },
  dropped: { label: "Dropped", className: "bg-[#f0f0ec] text-[#8a8a82]" },
};

const shortDay = (d: string | null) => (d ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)) : null);

async function ChaptersTab({
  slug,
  scope,
  tracks,
  track,
  status,
  base,
}: {
  slug: string;
  scope: { userId: string; workspaceId: string };
  tracks: { id: string; name: string; color: string }[];
  track?: string;
  status?: string;
  base: string;
}) {
  const trackId = tracks.find((t) => t.id === track)?.id;
  const st = CH_STATUS[status ?? ""] ? status : undefined;
  const chapters = await listChapters(scope, { trackId, statuses: st ? [st] : undefined });
  const [tasks, counts, changes] = await Promise.all([
    listChapterTasks(scope.userId, chapters.map((c) => c.id)),
    chapterTaskCounts(scope.userId, chapters.map((c) => c.id)),
    listScheduleChanges(scope, 8),
  ]);
  const tn = new Map(tracks.map((t) => [t.id, t]));
  const name = new Map((await listChapters(scope)).map((c) => [c.id, c.code ?? c.title]));
  const q = (o: { track?: string; status?: string }) => {
    const p = new URLSearchParams({ tab: "chapters" });
    const t = o.track === undefined ? trackId : o.track;
    const s = o.status === undefined ? st : o.status;
    if (t) p.set("track", t);
    if (s) p.set("status", s);
    return `${base}?${p}`;
  };
  const pill = (active: boolean) =>
    cn("rounded-full border px-2.5 py-1 text-[0.8125rem] transition-colors", active ? "border-[#ffb48f] bg-[#fff1e9] text-[#b93f08]" : "border-border bg-white text-muted-foreground hover:text-foreground");

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          <a href={q({ track: "" })} className={pill(!trackId)}>All tracks</a>
          {tracks.map((t) => (
            <a key={t.id} href={q({ track: t.id })} className={pill(trackId === t.id)}>
              {t.name}
            </a>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <a href={q({ status: "" })} className={pill(!st)}>Any status</a>
          {Object.entries(CH_STATUS).map(([k, v]) => (
            <a key={k} href={q({ status: k })} className={pill(st === k)}>
              {v.label}
            </a>
          ))}
        </div>
        {chapters.length ? (
          <ul className="space-y-2">
            {chapters.map((c) => {
              const t = c.trackId ? tn.get(c.trackId) : undefined;
              const p = counts.get(c.id);
              const list = tasks.filter((x) => x.chapterId === c.id);
              const dropped = c.status === "dropped";
              const sd = CH_STATUS[c.status] ?? CH_STATUS.planned!;
              return (
                <li key={c.id} className={cn("crm-card px-5 py-4", c.status === "done" && "opacity-70", dropped && "opacity-55")}>
                  <div className="flex flex-wrap items-center gap-2">
                    {t ? <span className="size-2 rounded-full" style={{ background: colorOf(t.color).solid }} /> : null}
                    <h3 className={cn("text-[0.9375rem] font-semibold", dropped && "line-through decoration-[#b5b5ae]")}>
                      {c.code ? <span className="mr-1.5 text-muted-foreground">{c.code}</span> : null}
                      {c.title}
                    </h3>
                    <span className={cn("rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-semibold", sd.className)}>{sd.label}</span>
                    {c.decisionLevel === "L3" ? <span className="rounded-[5px] bg-[#fff1e9] px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[#b93f08]">L3{c.ownerApproved ? " approved" : " needs approval"}</span> : null}
                    {c.size ? <span className="text-[0.75rem] text-muted-foreground">Size {c.size}</span> : null}
                    <span className="ml-auto text-[0.75rem] text-muted-foreground">
                      {c.plannedStart || c.plannedEnd ? `${shortDay(c.plannedStart) ?? "?"} to ${shortDay(c.plannedEnd) ?? "?"}` : "No dates yet"}
                    </span>
                  </div>
                  {c.goal ? <p className="mt-1.5 text-[0.8125rem] text-muted-foreground">{c.goal}</p> : null}
                  {dropped && c.dropReason ? <p className="mt-1.5 text-[0.8125rem] text-[#8a8a82]">Dropped: {c.dropReason}</p> : null}
                  {p?.total ? (
                    <div className="mt-2.5 flex items-center gap-2.5">
                      <Progress value={(p.done / p.total) * 100} className="flex-1" />
                      <span className="num shrink-0 text-[0.75rem] font-medium">
                        {p.done} of {p.total} tasks
                      </span>
                    </div>
                  ) : null}
                  {list.length ? (
                    <ul className="mt-2 space-y-0.5">
                      {list.map((x) => (
                        <li key={x.id} className="flex items-start gap-2.5 rounded-[7px] px-1 py-1 hover:bg-[#f6f6f3]">
                          <span className="mt-0.5">
                            <TaskCheck slug={slug} chapterId={c.id} taskId={x.id} title={x.title} done={x.status === "done"} disabled={x.status === "dropped" || dropped} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={cn("block text-[0.8125rem]", (x.status === "done" || x.status === "dropped") && "text-muted-foreground", x.status === "dropped" && "line-through")}>{x.title}</span>
                            <span className="block text-[0.6875rem] text-muted-foreground">
                              {[x.status === "in_progress" ? "In progress" : x.status === "blocked" ? "Blocked" : null, x.assignee, x.doneOn ? `done ${shortDay(x.doneOn)}` : null, x.resultNote]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState title="No chapters here" body="Ask Hermes to add chapters, or change the filters." />
        )}
      </div>
      <section className="crm-card self-start">
        <header className="border-b border-[var(--crm-line)] px-4 py-3">
          <h2 className="text-[0.9375rem] font-semibold">Plan changes</h2>
        </header>
        {changes.length ? (
          <ul className="divide-y divide-[var(--crm-line)]">
            {changes.map((x) => (
              <li key={x.id} className="px-4 py-2.5 text-[0.8125rem]">
                <span className="font-medium">{name.get(x.chapterId ?? "") ?? "Chapter"}</span>{" "}
                <span className="text-muted-foreground">
                  {x.field === "inserted" ? `inserted ${x.newValue}` : `${x.field.replace("_", " ")}: ${x.oldValue ?? "none"} → ${x.newValue ?? "none"}`}
                </span>
                {x.reason ? <span className="block text-[0.75rem] text-muted-foreground">{x.reason}</span> : null}
                <span className="block text-[0.6875rem] text-[var(--crm-faint)]">{new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }).format(x.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-center text-[0.8125rem] text-muted-foreground">No changes yet.</p>
        )}
      </section>
    </div>
  );
}

async function KnowledgeTab({ scope, q, base }: { scope: { userId: string; workspaceId: string }; q?: string; base: string }) {
  const term = q?.trim() ?? "";
  const notes = term ? await searchNotes(scope, term, 100) : await listAllNotes(scope, 100);
  return (
    <div className="space-y-3">
      <form action={base} className="flex max-w-xl gap-2">
        <input type="hidden" name="tab" value="knowledge" />
        <input name="q" defaultValue={term} placeholder="Search notes, or a tag" aria-label="Search notes" className="crm-field flex-1" />
        <button type="submit" className="crm-btn crm-btn-secondary">
          Search
        </button>
      </form>
      {notes.length ? (
        <ul className="grid gap-2 lg:grid-cols-2">
          {notes.map((n) => (
            <li key={n.id} className="crm-card px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[0.9375rem] font-semibold">{n.title}</h3>
                {n.attachType ? <span className="rounded-[5px] bg-[#f0f0ec] px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[#57574f]">On a {n.attachType}</span> : null}
                <span className="ml-auto text-[0.75rem] text-muted-foreground">{n.createdAt.toISOString().slice(0, 10)}</span>
              </div>
              {n.body ? <p className="mt-1.5 whitespace-pre-wrap text-[0.8125rem] leading-relaxed text-muted-foreground">{n.body}</p> : null}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {n.tags.map((t) => (
                  <a key={t} href={`${base}?tab=knowledge&q=${encodeURIComponent(t)}`} className="rounded-full border border-border px-2 py-0.5 text-[0.6875rem] text-muted-foreground hover:text-foreground">
                    {t}
                  </a>
                ))}
                {n.sourceUrl ? (
                  <a href={n.sourceUrl} target="_blank" rel="noreferrer" className="text-[0.75rem] font-medium text-[var(--crm-accent-ink)] hover:underline">
                    Source
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title={term ? "No notes match" : "No notes yet"} body={term ? "Try another word." : "Hermes adds lessons and decisions here with note_add."} />
      )}
    </div>
  );
}

async function TimelineTab({ slug, scope, tracks }: { slug: string; scope: { userId: string; workspaceId: string }; tracks: { id: string; name: string; color: string }[] }) {
  const chapters = await listChapters(scope);
  const ids = chapters.map((c) => c.id);
  const [tasks, counts, notes, releases] = await Promise.all([
    listChapterTasks(scope.userId, ids),
    chapterTaskCounts(scope.userId, ids),
    listNotesFor(scope, "chapter", ids),
    listReleases(scope, { limit: 200 }),
  ]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
  return (
    <Timeline
      slug={slug}
      today={today}
      tracks={tracks.map((t) => ({ id: t.id, name: t.name, color: colorOf(t.color).solid }))}
      chapters={chapters.map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        status: c.status,
        trackId: c.trackId,
        start: c.plannedStart,
        end: c.plannedEnd ?? c.plannedStart,
        goal: c.goal,
        decisionLevel: c.decisionLevel,
        ownerApproved: c.ownerApproved,
        dependsOn: c.dependsOn,
        dropReason: c.dropReason,
        done: counts.get(c.id)?.done ?? 0,
        total: counts.get(c.id)?.total ?? 0,
        tasks: tasks.filter((t) => t.chapterId === c.id).map((t) => ({ id: t.id, title: t.title, status: t.status, doneOn: t.doneOn, assignee: t.assignee })),
        notes: notes.filter((n) => n.attachId === c.id).map((n) => ({ title: n.title, body: n.body })),
      }))}
      releases={releases.map((r) => ({ id: r.id, version: r.version, env: r.env, day: r.releasedOn, trackId: r.trackId, merchantLine: r.merchantLine }))}
    />
  );
}
