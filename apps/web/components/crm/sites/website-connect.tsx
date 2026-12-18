"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";
import { DoneIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { connectAction, listAccountsAction } from "@/app/(app)/dashboard/_crm/channel-actions";
import { addWebsiteToWorkspaceAction } from "@/app/(app)/dashboard/_crm/site-actions";
import type { Provider } from "@/lib/crm/channels";

import { ProviderLogo } from "../channels";
import { InstallSnippet } from "./install-snippet";

const PLATFORMS = [
  { id: "nextjs", label: "Next.js" },
  { id: "wordpress", label: "WordPress" },
  { id: "shopify", label: "Shopify" },
  { id: "custom", label: "Other / custom" },
];

type Option = { id: string; label: string; hint?: string };

/**
 * Connect a website inside a workspace: add a new one right here (name +
 * domain → tracker snippet), or link one you already track. There is no
 * separate site list to visit first.
 */
export function WebsiteConnect({
  workspaceId,
  provider: p,
  onBack,
  onDone,
}: {
  workspaceId: string;
  provider: Provider;
  onBack: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [options, setOptions] = useState<Option[] | null>(null);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [platform, setPlatform] = useState("nextjs");
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<{ name: string; domain: string; snippet: string | null } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let live = true;
    listAccountsAction(workspaceId, "website", {}).then((r) => {
      if (!live || !r.ok) return;
      const list = r.data ?? [];
      setOptions(list);
      setSelected(list[0]?.id ?? "");
    });
    return () => {
      live = false;
    };
  }, [workspaceId]);

  const addNew = () =>
    start(async () => {
      setError(null);
      const r = await addWebsiteToWorkspaceAction({ workspaceId, name, domain, platform });
      if (!r.ok) return setError(r.message);
      setAdded({ name: r.name, domain: r.domain, snippet: r.snippet });
      router.refresh();
    });

  const linkExisting = () =>
    start(async () => {
      setError(null);
      const r = await connectAction(workspaceId, "website", {}, selected);
      if (!r.ok) return setError(r.message);
      router.refresh();
      onDone();
    });

  const header = (
    <DialogHeader>
      <DialogTitle className="flex items-center gap-2.5 text-[1.0625rem] font-semibold">
        <ProviderLogo provider={p} size={24} /> {added ? `${added.name} is added` : "Add a website"}
      </DialogTitle>
      <DialogDescription className="text-[0.8125rem] text-muted-foreground">
        {added
          ? "One step left: put the tracker on the site. Its visitors then show up in this workspace's Analytics."
          : "Visitors, pages and sessions for a site you run. Its numbers show up in this workspace's Analytics."}
      </DialogDescription>
    </DialogHeader>
  );

  if (added) {
    return (
      <div className="space-y-4">
        {header}
        <p className="flex items-center gap-2 rounded-[7px] bg-[#e9f8ef] px-3 py-2 text-[0.8125rem] text-[#15803d]">
          <DoneIcon className="size-4" /> {added.domain} is connected to this workspace.
        </p>
        {added.snippet ? <InstallSnippet snippet={added.snippet} domain={added.domain} /> : null}
        <div className="flex justify-end border-t border-[var(--crm-line)] pt-4">
          <button type="button" onClick={onDone} className="crm-btn crm-btn-primary">
            Done
          </button>
        </div>
      </div>
    );
  }

  const hasExisting = (options?.length ?? 0) > 0;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (mode === "new") addNew();
        else linkExisting();
      }}
    >
      {header}

      {hasExisting ? (
        <div role="tablist" aria-label="New or existing website" className="flex gap-1 rounded-[9px] bg-[#f1f1ee] p-1">
          {(
            [
              ["new", "Add a new website"],
              ["existing", "Use one I already track"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={mode === k}
              onClick={() => {
                setMode(k);
                setError(null);
              }}
              className={cn("crm-btn crm-btn-sm flex-1", mode === k ? "crm-btn-secondary" : "crm-btn-ghost text-muted-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      {mode === "new" ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">
                Name <span className="text-[#dc3d43]">*</span>
              </span>
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} placeholder="e.g. GoFitment site" className="crm-field" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">
                Domain <span className="text-[#dc3d43]">*</span>
              </span>
              <input value={domain} onChange={(e) => setDomain(e.target.value)} required placeholder="gofitment.com" className="crm-field" />
            </label>
          </div>
          <label className="block">
            <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Built with</span>
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="crm-field">
              {PLATFORMS.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-[0.75rem] text-muted-foreground">Uptime checks are on too. More options (API metrics, replays) are in the website&rsquo;s Setup tab later.</p>
        </>
      ) : (
        <label className="block">
          <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Website</span>
          <select value={selected} onChange={(e) => setSelected(e.target.value)} className="crm-field">
            {options?.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
                {o.hint ? ` · ${o.hint}` : ""}
              </option>
            ))}
          </select>
        </label>
      )}

      {error ? (
        <p role="alert" className="rounded-[7px] bg-[#fdecec] px-3 py-2 text-[0.8125rem] text-[#b42318]">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--crm-line)] pt-4">
        <button type="button" onClick={onBack} className="crm-btn crm-btn-ghost mr-auto">
          Back
        </button>
        <button type="submit" disabled={pending || (mode === "existing" && !selected)} className="crm-btn crm-btn-primary">
          {pending ? "Saving…" : mode === "new" ? "Add website" : "Connect"}
        </button>
      </div>
    </form>
  );
}
