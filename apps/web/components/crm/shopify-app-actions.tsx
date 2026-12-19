"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";

import { syncAppAction, updateAppTokenAction } from "@/app/(app)/dashboard/(ecommerce)/shopify/_lib/actions";

/** Sync now, and swap in a new Partner token when the old one was revoked. */
export function ShopifyAppActions({ appGid, name }: { appGid: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");

  const report = (r: { ok: boolean; data?: { eventsFetched: number; shopsTracked: number }; error?: { message: string } }) => {
    setMsg(r.ok ? { ok: true, text: `Synced ${r.data?.eventsFetched ?? 0} events, ${r.data?.shopsTracked ?? 0} stores.` } : { ok: false, text: r.error?.message ?? "Failed." });
    if (r.ok) router.refresh();
  };

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex gap-2">
        <button type="button" disabled={pending} onClick={() => start(async () => report(await syncAppAction(appGid)))} className="crm-btn crm-btn-secondary crm-btn-sm">
          {pending ? "Working…" : "Sync now"}
        </button>
        <button type="button" onClick={() => setOpen(true)} className="crm-btn crm-btn-secondary crm-btn-sm">
          Update token
        </button>
      </div>
      {msg ? (
        <p role="status" className={`max-w-xs text-right text-[0.75rem] ${msg.ok ? "text-[#15803d]" : "text-[#b42318]"}`}>
          {msg.text}
        </p>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New Partner token for {name}</DialogTitle>
            <DialogDescription>
              Use this when sync says the token was rejected or revoked. Create one in Partner Dashboard, Settings, Partner API clients, with Manage apps. Your data stays.
            </DialogDescription>
          </DialogHeader>
          <label className="block">
            <span className="mb-1.5 block text-[0.8125rem] font-medium">Access token</span>
            <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} className="crm-field" />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="crm-btn crm-btn-ghost">Cancel</button>
            <button
              type="button"
              disabled={pending || token.trim().length < 20}
              className="crm-btn crm-btn-primary"
              onClick={() =>
                start(async () => {
                  const r = await updateAppTokenAction(appGid, token);
                  report(r as never);
                  if (r.ok) {
                    setToken("");
                    setOpen(false);
                  }
                })
              }
            >
              {pending ? "Checking…" : "Save and sync"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
