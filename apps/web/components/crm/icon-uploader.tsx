"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { ImageUploadIcon, RemoveIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { WorkspaceAvatar, type AvatarWorkspace } from "./workspace-avatar";

const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"];
const MAX = 2 * 1024 * 1024;

/**
 * Workspace icon: pick or drop an image, it goes to Cloudflare R2 through
 * /api/workspaces/<id>/icon and shows up in the sidebar switcher right away.
 */
export function IconUploader({ ws }: { ws: AvatarWorkspace & { iconKey: string | null } }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [drag, setDrag] = useState(false);
  const [pending, start] = useTransition();

  const upload = (file: File) => {
    setMsg(null);
    if (!TYPES.includes(file.type)) return setMsg({ ok: false, text: "Use a PNG, JPG, WebP, GIF or AVIF image." });
    if (file.size > MAX) return setMsg({ ok: false, text: `That image is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 2 MB.` });
    const local = URL.createObjectURL(file);
    setPreview(local);
    start(async () => {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch(`/api/workspaces/${ws.id}/icon`, { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !body.ok) {
        setPreview(null);
        URL.revokeObjectURL(local);
        return setMsg({ ok: false, text: body.error ?? "Upload failed. Try again." });
      }
      setMsg({ ok: true, text: "Icon saved." });
      router.refresh();
    });
  };

  const remove = () =>
    start(async () => {
      setMsg(null);
      const res = await fetch(`/api/workspaces/${ws.id}/icon`, { method: "DELETE" });
      if (!res.ok) return setMsg({ ok: false, text: "Could not remove the icon." });
      setPreview(null);
      setMsg({ ok: true, text: "Icon removed." });
      router.refresh();
    });

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f) upload(f);
        }}
        className={cn(
          "flex items-center gap-4 rounded-[10px] border border-dashed p-3 transition-colors",
          drag ? "border-[#f25812] bg-[#fff6f0]" : "border-[#d6d6d0] bg-[#fafaf8]",
        )}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen file
          <img src={preview} alt="" className={cn("size-16 shrink-0 rounded-[14px] border border-black/[0.06] bg-white object-cover", pending && "opacity-60")} />
        ) : (
          <WorkspaceAvatar ws={ws} size={64} />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[0.875rem] font-medium">{ws.iconKey || preview ? "Workspace icon" : "No icon yet"}</p>
          <p className="text-[0.75rem] text-muted-foreground">Square PNG, JPG or WebP, up to 2 MB. Drop it here or choose a file.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => input.current?.click()} className="crm-btn crm-btn-secondary">
              <ImageUploadIcon /> {pending ? "Uploading…" : ws.iconKey ? "Replace" : "Upload icon"}
            </button>
            {ws.iconKey ? (
              <button type="button" disabled={pending} onClick={remove} className="crm-btn crm-btn-ghost text-muted-foreground">
                <RemoveIcon /> Remove
              </button>
            ) : null}
          </div>
        </div>
        <input
          ref={input}
          type="file"
          accept={TYPES.join(",")}
          className="sr-only"
          aria-label="Workspace icon file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
            e.target.value = "";
          }}
        />
      </div>
      {msg ? (
        <p role="status" className={cn("mt-2 text-[0.8125rem]", msg.ok ? "text-[#15803d]" : "text-[#b42318]")}>
          {msg.text}
        </p>
      ) : null}
    </div>
  );
}
