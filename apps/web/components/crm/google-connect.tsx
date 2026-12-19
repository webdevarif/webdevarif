"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";

import { connectAction, listAccountsAction } from "@/app/(app)/dashboard/_crm/channel-actions";
import type { Provider } from "@/lib/crm/channels";

import { ProviderLogo } from "./channels";

type Option = { id: string; label: string; hint?: string };

/** Sign in with Google, then pick a GA4 property and/or a Search Console site. Tokens stay on the server. */
export function GoogleConnect({
  workspaceId,
  provider: p,
  resume,
  error,
  onBack,
  onDone,
}: {
  workspaceId: string;
  provider: Provider;
  resume: boolean;
  error: string | null;
  onBack: () => void;
  onDone: () => void;
}) {
  const [options, setOptions] = useState<Option[] | null>(null);
  const [ga4, setGa4] = useState("");
  const [gsc, setGsc] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(error ? { ok: false, text: error } : null);
  const [pending, start] = useTransition();

  const load = () =>
    start(async () => {
      const r = await listAccountsAction(workspaceId, "google", {});
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      const list = r.data ?? [];
      setOptions(list);
      setGa4(list.find((o) => o.id.startsWith("ga4:"))?.id ?? "");
      setGsc(list.find((o) => o.id.startsWith("gsc:"))?.id ?? "");
    });

  const loaded = useRef(false);
  useEffect(() => {
    if (resume && !error && !loaded.current) {
      loaded.current = true;
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when Google sends the user back
  }, []);

  const save = () =>
    start(async () => {
      setMsg(null);
      const r = await connectAction(workspaceId, "google", {}, [ga4, gsc].filter(Boolean).join("|"));
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      setMsg({ ok: true, text: r.message });
      setTimeout(onDone, 900);
    });

  const signIn = () => {
    window.location.href = `/api/connect/google/start?workspace=${encodeURIComponent(workspaceId)}`;
  };
  const sel = (value: string, set: (v: string) => void, prefix: string, label: string) => {
    const list = (options ?? []).filter((o) => o.id.startsWith(prefix));
    return (
      <label className="block">
        <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">{label}</span>
        <select value={value} onChange={(e) => set(e.target.value)} className="crm-field" disabled={!list.length}>
          <option value="">{list.length ? "None" : "Nothing found on this account"}</option>
          {list.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
              {o.hint ? ` · ${o.hint.replace(/^(GA4|Search Console) · /, "")}` : ""}
            </option>
          ))}
        </select>
      </label>
    );
  };

  return (
    <div className="space-y-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2.5 text-[1.0625rem] font-semibold">
          <ProviderLogo provider={p} size={24} /> Connect Google Analytics and Search Console
        </DialogTitle>
        <DialogDescription className="text-[0.8125rem] text-muted-foreground">
          Read only. Visitors, top pages and sources from GA4, and clicks, searches and positions from Search Console, under this workspace&rsquo;s Analytics tab.
        </DialogDescription>
      </DialogHeader>

      {options ? (
        <>
          {sel(ga4, setGa4, "ga4:", "Google Analytics 4 property")}
          {sel(gsc, setGsc, "gsc:", "Search Console site")}
        </>
      ) : (
        <p className="text-[0.8125rem] text-muted-foreground">
          Sign in with the Google account that owns the property and press Allow for the two read-only permissions. Each workspace can use a different Google account.
          {resume && !error && pending ? " Loading your properties…" : ""}
        </p>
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
              Use another account
            </button>
            <button type="button" onClick={save} disabled={pending || (!ga4 && !gsc)} className="crm-btn crm-btn-primary">
              {pending ? "Connecting…" : "Connect"}
            </button>
          </>
        ) : (
          <button type="button" onClick={signIn} className="crm-btn crm-btn-primary">
            Continue with Google
          </button>
        )}
      </div>
    </div>
  );
}
