"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { iconFromUrlAction } from "@/app/(app)/dashboard/_crm/channel-plan-actions";

/** Sets the workspace icon to the connected account's profile picture. */
export function UseProfilePictureButton({ workspaceId, url }: { workspaceId: string; url: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="crm-btn crm-btn-secondary crm-btn-sm"
      onClick={() =>
        start(async () => {
          const r = await iconFromUrlAction(workspaceId, url);
          (r.ok ? toast.success : toast.error)(r.message);
          router.refresh();
        })
      }
    >
      {pending ? "Saving…" : "Use as workspace icon"}
    </button>
  );
}
