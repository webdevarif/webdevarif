"use client";

import { useEffect, useRef, useState } from "react";

import { ChevronLeftIcon, ChevronRightIcon, TimeIcon } from "@kit/ui/icons";

/** A row of follow-up cards that scrolls sideways, with arrow buttons and snap. */
export function FollowUpSlider({ count, late, children }: { count: number; late: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const update = () => {
    const el = ref.current;
    if (!el) return;
    setEdge({ start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  };
  useEffect(update, [count]);
  const go = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: "smooth" });
  return (
    <section className="mt-3 rounded-[var(--crm-r-well)] border border-[#ffd9c4] bg-gradient-to-b from-[#fff8f3] to-[#fff3ea] p-3 shadow-[var(--crm-shadow)]">
      <header className="mb-2.5 flex items-center gap-2">
        <span className="flex size-7 items-center justify-center rounded-full bg-[#ffe4d4] text-[#b93f08]">
          <TimeIcon className="size-4" />
        </span>
        <h2 className="text-[0.9375rem] font-semibold text-[#8a3207]">Follow up</h2>
        <span className="num rounded-[5px] bg-white px-1.5 text-[0.75rem] font-semibold text-[#b93f08] shadow-[0_1px_1px_rgb(16_24_40/0.06)]">{count}</span>
        {late ? <span className="text-[0.75rem] font-semibold text-[#dc3d43]">{late} overdue</span> : null}
        <span className="ml-auto flex gap-1">
          <button type="button" aria-label="Previous" disabled={edge.start} onClick={() => go(-1)} className="crm-btn crm-btn-secondary crm-btn-sm crm-btn-icon">
            <ChevronLeftIcon />
          </button>
          <button type="button" aria-label="Next" disabled={edge.end} onClick={() => go(1)} className="crm-btn crm-btn-secondary crm-btn-sm crm-btn-icon">
            <ChevronRightIcon />
          </button>
        </span>
      </header>
      <div ref={ref} onScroll={update} className="-mx-1 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {children}
      </div>
    </section>
  );
}
