"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { cancelPostAction } from "@/app/(app)/dashboard/_crm/channel-actions";

/** For a video that publishes itself: the only action, behind a confirm. */
export function CancelSchedule({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="crm-btn crm-btn-ghost crm-btn-sm mt-2 text-muted-foreground"
      onClick={() => {
        if (!window.confirm("Cancel this schedule? The item is dropped and the video is NOT stopped on YouTube.")) return;
        start(async () => {
          const r = await cancelPostAction(id);
          (r.ok ? toast.success : toast.error)(r.message);
          router.refresh();
        });
      }}
    >
      Cancel schedule
    </button>
  );
}
