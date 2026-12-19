import { notFound } from "next/navigation";

import { findWorkspace, listReleases, listTracks, type RoadmapChapterRow, type RoadmapReleaseRow } from "@kit/database";
import { cn } from "@kit/ui/lib/utils";

import { CopyLine, EnvSelect, ImportChangelog } from "@/components/crm/roadmap/release-controls";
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
export default async function RoadmapPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const ws = await findWorkspace(user.id, slug);
  if (!ws || ws.slug !== slug) notFound();
  const scope = { userId: user.id, workspaceId: ws.id };
  await ensureDefaultTracks(scope);
  const tab = sp.tab === "releases" ? "releases" : "now";
  const [o, tracks, releases] = await Promise.all([roadmapOverview(scope), listTracks(scope), tab === "releases" ? listReleases(scope) : Promise.resolve([])]);
  const trackName = new Map(tracks.map((t) => [t.id, t]));
  const base = `/dashboard/workspaces/${ws.slug}/roadmap`;

  return (
    <PageShell>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          current={tab === "releases" ? `${base}?tab=releases` : base}
          items={[
            { href: base, label: "Now and next" },
            { href: `${base}?tab=releases`, label: "Releases", count: tab === "releases" ? releases.length : undefined },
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
