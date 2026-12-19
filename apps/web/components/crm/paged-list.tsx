"use client";

import { useState } from "react";

import { ChevronLeftIcon, ChevronRightIcon } from "@kit/ui/icons";

const PER_PAGE = 10;

/** Shows ten cards at a time with Previous / Next, so a long column never turns into a long scroll. */
export function PagedList({ children }: { children: React.ReactNode[] }) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(children.length / PER_PAGE));
  const at = Math.min(page, pages - 1);
  return (
    <>
      {children.slice(at * PER_PAGE, (at + 1) * PER_PAGE)}
      {pages > 1 ? (
        <nav className="mt-1 flex items-center justify-between gap-2 px-1 pt-1 text-[0.75rem] text-muted-foreground" aria-label="Pages">
          <button type="button" disabled={at === 0} onClick={() => setPage(at - 1)} className="crm-btn crm-btn-secondary crm-btn-sm">
            <ChevronLeftIcon className="size-3.5" /> Previous
          </button>
          <span className="num">
            {at + 1} / {pages}
          </span>
          <button type="button" disabled={at >= pages - 1} onClick={() => setPage(at + 1)} className="crm-btn crm-btn-secondary crm-btn-sm">
            Next <ChevronRightIcon className="size-3.5" />
          </button>
        </nav>
      ) : null}
    </>
  );
}
