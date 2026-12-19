"use client";

import { useRef, useState } from "react";

import { ImageUploadIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

/**
 * Drag a picture in (or click to choose one). It uploads to private R2 right
 * away and the composer keeps only its key; the preview comes back through
 * the signed-in route.
 */
export function ImageDrop({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch("/api/crm/post-image", { method: "POST", body: fd });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; key?: string; error?: string } | null;
      if (!res.ok || !json?.key) throw new Error(json?.error ?? "Upload failed. Try again.");
      onChange(json.key);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Picture</span>
      <div
        role="button"
        tabIndex={0}
        aria-label="Drop a picture here or click to choose one"
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void send(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          "flex min-h-[7rem] cursor-pointer items-center justify-center gap-3 rounded-[10px] border border-dashed px-4 py-4 text-center transition-colors",
          over ? "border-[#f25812] bg-[#fff1e9]" : "border-[#cfcfc8] bg-[#fafaf8] hover:bg-[#f4f4f1]",
        )}
      >
        {value ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- the user's own upload, via the signed-in route */}
            <img src={`/api/crm/post-image?key=${encodeURIComponent(value)}`} alt="Picture for this post" className="max-h-28 rounded-[7px] border border-border object-contain" />
            <span className="text-[0.8125rem] text-muted-foreground">
              Uploaded.{" "}
              <button
                type="button"
                className="font-medium text-[var(--crm-accent-ink)] hover:underline"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange("");
                }}
              >
                Remove
              </button>
            </span>
          </>
        ) : (
          <span className="flex flex-col items-center gap-1 text-[0.8125rem] text-muted-foreground">
            <ImageUploadIcon className="size-6" />
            {busy ? "Uploading…" : "Drag a picture here, or click to choose"}
            <span className="text-[0.75rem]">PNG, JPG or WebP, up to 8 MB</span>
          </span>
        )}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void send(e.target.files?.[0])} />
      {error ? <p role="alert" className="mt-1 text-[0.8125rem] text-[#dc3d43]">{error}</p> : null}
    </div>
  );
}
