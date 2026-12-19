"use client";

import { useRouter } from "next/navigation";

/** Track and status filters for the Chapters tab, as two dropdowns. */
export function ChapterFilters({
  base,
  tracks,
  statuses,
  track,
  status,
}: {
  base: string;
  tracks: { id: string; name: string }[];
  statuses: { id: string; label: string }[];
  track?: string;
  status?: string;
}) {
  const router = useRouter();
  const go = (t?: string, s?: string) => {
    const p = new URLSearchParams({ tab: "chapters" });
    if (t) p.set("track", t);
    if (s) p.set("status", s);
    router.push(`${base}?${p}`, { scroll: false });
  };
  return (
    <div className="flex flex-wrap gap-2">
      <label className="flex items-center gap-2 text-[0.8125rem] font-medium text-muted-foreground">
        Track
        <select aria-label="Track" className="crm-field w-48" value={track ?? ""} onChange={(e) => go(e.target.value || undefined, status)}>
          <option value="">All tracks</option>
          {tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-[0.8125rem] font-medium text-muted-foreground">
        Status
        <select aria-label="Status" className="crm-field w-40" value={status ?? ""} onChange={(e) => go(track, e.target.value || undefined)}>
          <option value="">Any status</option>
          {statuses.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
