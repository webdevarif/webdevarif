"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { cn } from "@kit/ui/lib/utils";

import { cancelPostAction, markPostedAction, publishNowAction } from "@/app/(app)/dashboard/_crm/channel-actions";

/** The buttons on one post in the day panel. */
export function PostActions({ id, status, api }: { id: string; status: string; api: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      setMsg({ ok: r.ok, text: r.message });
      router.refresh();
    });

  if (status === "published") return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {api ? (
        <button type="button" disabled={pending} onClick={() => run(() => publishNowAction(id))} className="crm-btn crm-btn-secondary crm-btn-sm">
          {status === "failed" ? "Try again" : "Post now"}
        </button>
      ) : (
        <button type="button" disabled={pending} onClick={() => run(() => markPostedAction(id))} className="crm-btn crm-btn-secondary crm-btn-sm">
          I posted it
        </button>
      )}
      <button type="button" disabled={pending} onClick={() => run(() => cancelPostAction(id))} className="crm-btn crm-btn-ghost crm-btn-sm text-muted-foreground">
        Cancel
      </button>
      {msg ? <span role="status" className={cn("w-full text-[0.75rem]", msg.ok ? "text-[#15803d]" : "text-[#b42318]")}>{msg.text}</span> : null}
    </div>
  );
}
