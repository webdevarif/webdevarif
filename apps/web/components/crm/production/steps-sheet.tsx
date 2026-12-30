"use client";

import { useState } from "react";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@kit/ui/sheet";

/**
 * A row that opens the video's full step list in a side sheet. The sheet's
 * content is rendered on the server and handed in, so it stays read-only:
 * agents tick steps, the owner only approves.
 */
export function StepsSheet({ title, sub, trigger, children, className }: { title: string; sub: string; trigger: React.ReactNode; children: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-label={`Open all steps of ${title}`}>
        {trigger}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[620px]">
          <SheetHeader className="border-b border-[var(--crm-line)] px-5 pb-4 pt-5">
            <SheetTitle className="pr-8 text-[1.0625rem] font-semibold leading-snug">{title}</SheetTitle>
            <SheetDescription className="text-[0.8125rem]">{sub}</SheetDescription>
          </SheetHeader>
          <div className="px-5 pb-6 pt-1">{children}</div>
        </SheetContent>
      </Sheet>
    </>
  );
}
