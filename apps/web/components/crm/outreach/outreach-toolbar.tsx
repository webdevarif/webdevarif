"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { SearchIcon } from "@kit/ui/icons";

const STATUSES = [
  ["", "Any status"],
  ["draft", "To contact"],
  ["contacted", "Contacted"],
  ["replied", "Replied"],
  ["interested", "Interested"],
  ["won", "Won"],
  ["lost", "Lost"],
  ["ghosted", "No answer"],
] as const;
const SORTS = [
  ["recent", "Recently updated"],
  ["followup", "Next follow-up"],
  ["name", "Name"],
  ["value", "Deal value"],
] as const;

/** Status and sort dropdowns plus a search box; all live in the URL. */
export function OutreachToolbar({ basePath, status, q, sort }: { basePath: string; status?: string; q?: string; sort: string }) {
  const router = useRouter();
  const [text, setText] = useState(q ?? "");
  const go = (o: { status?: string; q?: string; sort?: string }) => {
    const p = new URLSearchParams();
    const m = { status, q, sort: sort === "recent" ? undefined : sort, ...o };
    for (const [k, v] of Object.entries(m)) if (v) p.set(k, v);
    router.push(`${basePath}${p.size ? `${basePath.includes("?") ? "&" : "?"}${p}` : ""}`, { scroll: false });
  };
  useEffect(() => {
    if ((q ?? "") === text) return;
    const t = setTimeout(() => go({ q: text || undefined }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed text should trigger the search
  }, [text]);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <label className="relative min-w-[220px] flex-1 sm:max-w-sm">
        <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--crm-faint)]" />
        <input aria-label="Search prospects" className="crm-field pl-9" placeholder="Search name, company, email or site" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <select aria-label="Status" className="crm-field w-44" value={status ?? ""} onChange={(e) => go({ status: e.target.value || undefined })}>
        {STATUSES.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <select aria-label="Sort" className="crm-field w-48" value={sort} onChange={(e) => go({ sort: e.target.value === "recent" ? undefined : e.target.value })}>
        {SORTS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}
