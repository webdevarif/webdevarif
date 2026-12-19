"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { CheckIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { toggleRoadmapTaskAction } from "@/app/(app)/dashboard/_crm/roadmap-actions";

export function TaskCheck({ slug, chapterId, taskId, title, done, disabled }: { slug: string; chapterId: string; taskId: string; title: string; done: boolean; disabled?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending || disabled}
      aria-label={done ? `Reopen ${title}` : `Mark ${title} done`}
      onClick={() =>
        start(async () => {
          const r = await toggleRoadmapTaskAction(slug, chapterId, taskId, !done);
          (r.ok ? toast.success : toast.error)(r.message);
          router.refresh();
        })
      }
      className={cn(
        "flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors disabled:opacity-50",
        done ? "border-[#d94a0b] bg-gradient-to-b from-[#ff7c3d] to-[#f25812] text-white" : "border-[#cfcfca] bg-white hover:border-[#f25812]",
      )}
    >
      {done ? <CheckIcon className="size-3" strokeWidth={2.5} /> : null}
    </button>
  );
}
