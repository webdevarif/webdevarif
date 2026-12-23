"use client";

import { Popover } from "@base-ui/react/popover";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { CheckIcon, SearchIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

export type FilterOption = { value: string; label: string; count: number };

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

/** Search box plus Source, Lead stage, Status and Sort filters; all live in the URL. */
export function OutreachToolbar({
  basePath,
  status,
  q,
  sort,
  source,
  stage,
  sources,
  stages,
}: {
  basePath: string;
  status?: string;
  q?: string;
  sort: string;
  source?: string;
  stage?: string;
  sources: FilterOption[];
  stages: FilterOption[];
}) {
  const router = useRouter();
  const [text, setText] = useState(q ?? "");
  const go = (o: { status?: string; q?: string; sort?: string; source?: string; stage?: string }) => {
    const p = new URLSearchParams();
    const m = { status, q, source, stage, sort: sort === "recent" ? undefined : sort, ...o };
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
      {sources.length > 1 ? <SourcePicker value={source} options={sources} onPick={(v) => go({ source: v || undefined })} /> : null}
      {stages.length ? (
        <select aria-label="Lead stage" className="crm-field w-48" value={stage ?? ""} onChange={(e) => go({ stage: e.target.value || undefined })}>
          <option value="">Any lead stage</option>
          {stages.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label} ({o.count})
            </option>
          ))}
        </select>
      ) : null}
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

/** Source filter with a search box: "Review of EasySearch YMM (177)". */
function SourcePicker({ value, options, onPick }: { value?: string; options: FilterOption[]; onPick: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const current = options.find((o) => o.value === value);
  const total = options.reduce((n, o) => n + o.count, 0);
  const shown = useMemo(() => {
    const f = find.trim().toLowerCase();
    return f ? options.filter((o) => o.label.toLowerCase().includes(f)) : options;
  }, [find, options]);
  const pick = (v: string) => {
    onPick(v);
    setOpen(false);
    setFind("");
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger aria-label="Source" className="crm-field flex w-64 items-center justify-between gap-2 text-left">
        <span className={cn("truncate", !current && "text-muted-foreground")}>{current ? current.label : "Any source"}</span>
        <span className="num shrink-0 text-[0.75rem] text-[var(--crm-faint)]">{current ? current.count : total}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="z-[60] pointer-events-auto">
          <Popover.Popup className="w-[320px] rounded-[10px] border border-[var(--crm-line)] bg-white p-2 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.25)]">
            <label className="relative block">
              <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--crm-faint)]" />
              <input autoFocus aria-label="Find a source" className="crm-field crm-field-sm pl-8" placeholder="Find a source" value={find} onChange={(e) => setFind(e.target.value)} />
            </label>
            <ul className="mt-1.5 max-h-72 overflow-y-auto text-[0.8125rem]">
              <li>
                <button type="button" onClick={() => pick("")} className="flex w-full items-center gap-2 rounded-[7px] px-2 py-1.5 text-left hover:bg-[#fff1e9]">
                  <CheckIcon className={cn("size-3.5 shrink-0 text-[#f25812]", value ? "opacity-0" : "")} />
                  <span className="flex-1">Any source</span>
                  <span className="num text-[var(--crm-faint)]">{total}</span>
                </button>
              </li>
              {shown.map((o) => (
                <li key={o.value}>
                  <button type="button" onClick={() => pick(o.value)} className="flex w-full items-center gap-2 rounded-[7px] px-2 py-1.5 text-left hover:bg-[#fff1e9]">
                    <CheckIcon className={cn("size-3.5 shrink-0 text-[#f25812]", value === o.value ? "" : "opacity-0")} />
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    <span className="num text-[var(--crm-faint)]">{o.count}</span>
                  </button>
                </li>
              ))}
              {!shown.length ? <li className="px-2 py-2 text-muted-foreground">No source matches.</li> : null}
            </ul>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
