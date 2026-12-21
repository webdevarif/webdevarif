"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";

import { connectAction, listAccountsAction } from "@/app/(app)/dashboard/_crm/channel-actions";
import type { Provider } from "@/lib/crm/channels";

import { ProviderLogo } from "./channels";

type Option = { id: string; label: string; hint?: string };

const COPY: Record<string, { net: "meta" | "linkedin"; button: string; what: string; pick: string; intro: string }> = {
  facebook: {
    net: "meta",
    button: "Continue with Facebook",
    what: "Page",
    pick: "Page to post to",
    intro: "Facebook opens, you choose which Pages this CRM may post to, and press Save. There is no token to copy. Scheduled posts then go out by themselves.",
  },
  instagram: {
    net: "meta",
    button: "Continue with Facebook",
    what: "Instagram account",
    pick: "Instagram account",
    intro: "Instagram business accounts connect through the Facebook Page they are linked to. Choose that Page in the Facebook window.",
  },
  linkedin: {
    net: "linkedin",
    button: "Continue with LinkedIn",
    what: "account",
    pick: "Post as",
    intro: "LinkedIn opens, you press Allow, and come back to pick who posts: a Company Page you admin, or your own profile.",
  },
};

/**
 * One-click connect for Facebook, Instagram and LinkedIn: the network's own
 * sign-in window, then pick the Page or account here. Tokens stay on the
 * server (an encrypted cookie, then the database); this only sees names.
 */
export function OAuthConnect({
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
  /** The network just sent the user back: load what they can post to. */
  resume: boolean;
  error: string | null;
  onBack: () => void;
  onDone: () => void;
  onManual: () => void;
}) {
  const c = COPY[p.id]!;
  const [options, setOptions] = useState<Option[] | null>(null);
  const [selected, setSelected] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(error ? { ok: false, text: error } : null);
  const [pending, start] = useTransition();

  const load = () =>
    start(async () => {
      const r = await listAccountsAction(workspaceId, p.id, { oauth: "pending" });
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      const list = r.data ?? [];
      if (!list.length) return setMsg({ ok: false, text: `No ${c.what} came back. Sign in again and tick at least one.` });
      setOptions(list);
      setSelected(list[0]?.id ?? "");
    });

  const loaded = useRef(false);
  useEffect(() => {
    if (resume && !error && !loaded.current) {
      loaded.current = true;
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once when the network sends the user back
  }, []);

  const save = () =>
    start(async () => {
      setMsg(null);
      const r = await connectAction(workspaceId, p.id, { oauth: "pending" }, selected);
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      setMsg({ ok: true, text: r.message });
      setTimeout(onDone, 900);
    });

  const signIn = () => {
    window.location.href = `/api/connect/oauth/${c.net}/start?provider=${p.id}&workspace=${encodeURIComponent(workspaceId)}`;
  };

  return (
    <div className="space-y-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2.5 text-[1.0625rem] font-semibold">
          <ProviderLogo provider={p} size={24} /> Connect {p.name}
        </DialogTitle>
        <DialogDescription className="text-[0.8125rem] text-muted-foreground">{p.blurb}. Scheduled posts go out by themselves.</DialogDescription>
      </DialogHeader>

      {options ? (
        <label className="block">
          <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">{c.pick}</span>
          <select value={selected} onChange={(e) => setSelected(e.target.value)} className="crm-field">
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
                {o.hint ? ` · ${o.hint}` : ""}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <>
          <p className="text-[0.8125rem] text-muted-foreground">{c.intro}</p>
          {resume && !error && pending ? <p className="text-[0.8125rem] text-muted-foreground">Loading…</p> : null}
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
        {options ? (
          <>
            <button type="button" onClick={signIn} className="crm-btn crm-btn-secondary">
              Choose again
            </button>
            <button type="button" onClick={save} disabled={pending || !selected} className="crm-btn crm-btn-primary">
              {pending ? "Connecting…" : "Connect"}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onManual} className="crm-btn crm-btn-ghost">
              Paste a token instead
            </button>
            <button type="button" onClick={signIn} className="crm-btn crm-btn-primary">
              {c.button}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
