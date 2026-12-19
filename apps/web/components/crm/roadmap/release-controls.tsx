"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";
import { CopyIcon, ImportIcon } from "@kit/ui/icons";

import { importChangelogAction, setReleaseEnvAction } from "@/app/(app)/dashboard/_crm/roadmap-actions";

export function CopyLine({ text }: { text: string }) {
  return (
    <button
      type="button"
      className="crm-btn crm-btn-ghost crm-btn-sm crm-btn-icon text-muted-foreground"
      aria-label="Copy what merchants see"
      title="Copy what merchants see"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => toast.success("Copied."));
      }}
    >
      <CopyIcon className="size-4" />
    </button>
  );
}

const ENV_LABEL: Record<string, string> = { planned: "Planned", beta: "Beta", production: "Production", rolled_back: "Rolled back" };

export function EnvSelect({ slug, id, env }: { slug: string; id: string; env: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Release status"
      className="crm-field h-8 w-auto py-0 text-[0.8125rem]"
      value={env}
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value;
        start(async () => {
          const r = await setReleaseEnvAction(slug, id, next);
          (r.ok ? toast.success : toast.error)(r.message);
          router.refresh();
        });
      }}
    >
      {Object.entries(ENV_LABEL).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  );
}

/** Paste CHANGELOG.md, preview what is new, then import. Existing versions are skipped, never changed. */
export function ImportChangelog({ slug, tracks }: { slug: string; tracks: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [track, setTrack] = useState(tracks.find((t) => t.name === "Shopify app")?.id ?? "");
  const [preview, setPreview] = useState<{ created: string[]; skipped: string[] } | null>(null);
  const [pending, start] = useTransition();

  const run = (dryRun: boolean) =>
    start(async () => {
      const r = await importChangelogAction(slug, text, dryRun, track);
      if (!r.ok) {
        toast.error(r.message);
        return;
      }
      if (dryRun) {
        setPreview({ created: r.created ?? [], skipped: r.skipped ?? [] });
        return;
      }
      toast.success(r.message);
      setOpen(false);
      setText("");
      setPreview(null);
      router.refresh();
    });

  return (
    <>
      <button type="button" className="crm-btn crm-btn-secondary" onClick={() => setOpen(true)}>
        <ImportIcon className="size-4" />
        Import CHANGELOG.md
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-[1.0625rem] font-semibold">Import CHANGELOG.md</DialogTitle>
            <DialogDescription className="text-[0.8125rem] text-muted-foreground">
              Paste the whole file. Versions already in the log are skipped and never changed.
            </DialogDescription>
          </DialogHeader>
          <label className="block text-[0.8125rem] font-medium">
            Track for new releases
            <select className="crm-field mt-1" value={track} onChange={(e) => setTrack(e.target.value)}>
              <option value="">No track</option>
              {tracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <textarea
            aria-label="CHANGELOG.md text"
            className="crm-field h-56 py-2 font-mono text-[0.75rem]"
            placeholder={"## v2026.12.13 (190e1c40)\nCards: ...\nMerchants see: ..."}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPreview(null);
            }}
          />
          {preview ? (
            <p className="rounded-[8px] bg-[#fff6f0] px-3 py-2 text-[0.8125rem] text-[#8a3207]">
              {preview.created.length ? `New: ${preview.created.join(", ")}.` : "Nothing new."}
              {preview.skipped.length ? ` Already there: ${preview.skipped.length}.` : ""}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="crm-btn crm-btn-secondary" disabled={pending} onClick={() => run(true)}>
              Preview
            </button>
            <button type="button" className="crm-btn crm-btn-primary" disabled={pending || !preview || !preview.created.length} onClick={() => run(false)}>
              Import {preview?.created.length ? preview.created.length : ""}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
