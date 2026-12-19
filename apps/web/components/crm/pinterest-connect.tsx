"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";

import { connectAction, listAccountsAction } from "@/app/(app)/dashboard/_crm/channel-actions";
import type { Provider } from "@/lib/crm/channels";

import { ProviderLogo } from "./channels";

type Board = { id: string; label: string; hint?: string };

/**
 * Connect Pinterest the proper way: sign in on Pinterest, press Allow, come
 * back and pick a board. The tokens stay on the server (an encrypted cookie,
 * then the database); this component only ever sees the board names.
 */
export function PinterestConnect({
  workspaceId,
  provider: p,
  resume,
  error,
  onBack,
  onDone,
  onManual,
}: {
  workspaceId: string;
  provider: Provider;
  /** Pinterest just sent the user back: load the boards. */
  resume: boolean;
  error: string | null;
  onBack: () => void;
  onDone: () => void;
  onManual: () => void;
}) {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [selected, setSelected] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(error ? { ok: false, text: error } : null);
  const [pending, start] = useTransition();

  const load = () =>
    start(async () => {
      const r = await listAccountsAction(workspaceId, "pinterest", { oauth: "pending" });
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      const list = r.data ?? [];
      setBoards(list);
      setSelected(list[0]?.id ?? "");
    });

  const loaded = useRef(false);
  useEffect(() => {
    if (resume && !error && !loaded.current) {
      loaded.current = true;
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once when Pinterest sends the user back
  }, []);

  const save = () =>
    start(async () => {
      setMsg(null);
      const r = await connectAction(workspaceId, "pinterest", { oauth: "pending" }, selected);
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      setMsg({ ok: true, text: r.message });
      setTimeout(onDone, 900);
    });

  const signIn = () => {
    window.location.href = `/api/connect/pinterest/start?workspace=${encodeURIComponent(workspaceId)}`;
  };

  return (
    <div className="space-y-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2.5 text-[1.0625rem] font-semibold">
          <ProviderLogo provider={p} size={24} /> Connect Pinterest
        </DialogTitle>
        <DialogDescription className="text-[0.8125rem] text-muted-foreground">
          Pin to one of your boards. Scheduled pins go out by themselves.
        </DialogDescription>
      </DialogHeader>

      {boards ? (
        <label className="block">
          <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Board to pin to</span>
          <select value={selected} onChange={(e) => setSelected(e.target.value)} className="crm-field">
            {boards.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
                {b.hint ? ` · ${b.hint}` : ""}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <>
          <p className="text-[0.8125rem] text-muted-foreground">
            You sign in on Pinterest and press Allow. There is no token to copy. Each workspace can use a different Pinterest account:
            sign in as the account that workspace should pin from.
          </p>
          {resume && !error && pending ? <p className="text-[0.8125rem] text-muted-foreground">Loading your boards…</p> : null}
        </>
      )}

      {msg ? (
        <p role="status" className={`rounded-[7px] px-3 py-2 text-[0.8125rem] ${msg.ok ? "bg-[#e9f8ef] text-[#15803d]" : "bg-[#fdecec] text-[#b42318]"}`}>
          {msg.text}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--crm-line)] pt-4">
        <button type="button" onClick={onBack} className="crm-btn crm-btn-ghost mr-auto">
          Back
        </button>
        {boards ? (
          <>
            <button type="button" onClick={signIn} className="crm-btn crm-btn-secondary">
              Use another account
            </button>
            <button type="button" onClick={save} disabled={pending || !selected} className="crm-btn crm-btn-primary">
              {pending ? "Connecting…" : "Connect this board"}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onManual} className="crm-btn crm-btn-ghost">
              Paste a token instead
            </button>
            <button type="button" onClick={signIn} className="crm-btn crm-btn-primary">
              Continue with Pinterest
            </button>
          </>
        )}
      </div>
    </div>
  );
}
