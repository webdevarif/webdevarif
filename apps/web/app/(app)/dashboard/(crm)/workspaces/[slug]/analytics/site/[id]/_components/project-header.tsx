"use client";

import { useTransition } from "react";
import Link from "next/link";
import type { TrackedProjectRow } from "@kit/database";

import { Button } from "@kit/ui/button";
import { cn } from "@kit/ui/lib/utils";

import { syncProjectAction } from "@/app/(app)/dashboard/_crm/site-actions";

const STATUS_COLORS: Record<string, string> = {
  active: "bg-[#e9f8ef] text-[#15803d] ring-[#15803d]/15",
  paused: "bg-[#fff4e2] text-[#a15c07] ring-[#a15c07]/15",
  error: "bg-[#fdecec] text-[#b42318] ring-[#b42318]/15",
};

export function ProjectHeader({
  project,
  backHref,
}: {
  project: TrackedProjectRow;
  /** The workspace Analytics tab this site belongs to. */
  backHref: string;
}) {
  const [isPending, startTransition] = useTransition();
  const canSync = project.apiMetricsEnabled && !!project.apiEndpoint;

  return (
    <>
      <Link href={backHref} className="text-[0.8125rem] text-muted-foreground hover:text-foreground">
        &larr; Back to analytics
      </Link>

      <header className="mt-4 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.01em]">{project.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {project.domain ?? project.projectUrl}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <span className="rounded-[5px] bg-[#f1f1ee] px-1.5 py-0.5 text-[0.75rem] font-medium capitalize text-[var(--crm-ink-2)] ring-1 ring-inset ring-black/[0.06]">
              {project.platform}
            </span>
            <span
              className={cn(
                "rounded-[5px] px-1.5 py-0.5 text-[0.75rem] font-medium capitalize ring-1 ring-inset",
                STATUS_COLORS[project.status] ?? STATUS_COLORS.active,
              )}
            >
              {project.status}
            </span>
          </div>
        </div>
        {canSync ? (
          <Button
            onClick={() =>
              startTransition(async () => {
                await syncProjectAction(project.id);
              })
            }
            disabled={isPending}
          >
            {isPending ? "Syncing…" : "Sync now"}
          </Button>
        ) : null}
      </header>

      {project.lastSyncError && (
        <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 p-4">
          <p className="text-sm text-destructive">{project.lastSyncError}</p>
        </div>
      )}
    </>
  );
}
