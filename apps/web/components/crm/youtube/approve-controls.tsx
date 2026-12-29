"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { approveVideoAction, requestChangesAction } from "@/app/(app)/dashboard/_crm/production-actions";

/** Your turn on a finished video: approve, or ask for changes with a comment. */
export function ApproveControls({ itemId, stepKey }: { itemId: string; stepKey: string }) {
  const [comment, setComment] = useState("");
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      (r.ok ? toast.success : toast.error)(r.message);
      if (r.ok) setComment("");
    });
  return (
    <div className="mt-2 space-y-2">
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        rows={2}
        placeholder="Comment (needed only if you want changes)"
        aria-label="Comment for the AI"
        className="crm-field w-full resize-y text-[0.8125rem]"
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} className="crm-btn crm-btn-primary crm-btn-sm" onClick={() => run(() => approveVideoAction(itemId, stepKey, comment))}>
          {pending ? "Saving…" : "Approve"}
        </button>
        <button type="button" disabled={pending || comment.trim().length < 3} className="crm-btn crm-btn-secondary crm-btn-sm" onClick={() => run(() => requestChangesAction(itemId, stepKey, comment))}>
          Ask for changes
        </button>
      </div>
    </div>
  );
}
