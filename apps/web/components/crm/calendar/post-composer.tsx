"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";
import { cn } from "@kit/ui/lib/utils";

import { schedulePostAction } from "@/app/(app)/dashboard/_crm/channel-actions";
import { composeText, PROVIDERS, type PublicConnection } from "@/lib/crm/channels";

import { ProviderLogo } from "../channels";
import { ImageDrop } from "./image-drop";
import { DatePicker, TimePicker } from "@/components/crm/pickers";

const longDay = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** Next whole hour in Dhaka when planning for today, else 10:00. */
export function defaultTime(day: string, today: string): string {
  if (day !== today) return "10:00";
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return `${String(Math.min(23, h + 1)).padStart(2, "0")}:00`;
}

/**
 * The form for one post on one account. Fields come from the network's
 * definition (lib/crm/channels.ts): Facebook asks for text, link, image and
 * hashtags; YouTube for a title, description and tags; and so on.
 */
export function PostComposer({
  open,
  onOpenChange,
  connection,
  day,
  today,
  workspaceName,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  connection: PublicConnection;
  day: string;
  today: string;
  workspaceName?: string;
}) {
  const p = PROVIDERS[connection.provider];
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({});
  const [date, setDate] = useState(day);
  const [time, setTime] = useState(() => defaultTime(day, today));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const preview = useMemo(() => composeText(values), [values]);
  // Pinterest through Composio: boards are categories; the pin goes to the one picked.
  const via = (connection.config as { composio?: { boardId?: string | null; boards?: { id: string; name: string }[] } }).composio;
  const boards = p.id === "pinterest" ? (via?.boards ?? []) : [];
  const minDate = today;

  /** "In 2 minutes": today, now + n, in Dhaka time. */
  const soon = (min: number) => {
    const t = new Date(Date.now() + min * 60_000);
    const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", hourCycle: "h23", ...o }).format(t);
    setDate(f({ year: "numeric", month: "2-digit", day: "2-digit" }));
    setTime(f({ hour: "2-digit", minute: "2-digit" }));
  };

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await schedulePostAction({ connectionId: connection.id, day: date, time, payload: values });
      if (!r.ok) return setError(r.message);
      setValues({});
      onOpenChange(false);
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 text-[1.0625rem] font-semibold">
            <ProviderLogo provider={p} size={24} />
            {p.itemKind === "video" ? "Plan a video" : "New post"} on {p.name}
          </DialogTitle>
          <DialogDescription className="text-[0.8125rem] text-muted-foreground">
            {connection.label}
            {workspaceName ? ` · ${workspaceName}` : ""} · {longDay.format(new Date(`${date}T00:00:00Z`))}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {(p.postFields.some((f) => f.name === "imageUrl") && p.id !== "instagram") || p.id === "linkedin" ? (
            <ImageDrop value={values.imageKey ?? ""} onChange={(k) => setValues((s) => ({ ...s, imageKey: k }))} />
          ) : null}
          {boards.length ? (
            <label className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Board (category)</span>
              <select value={values.boardId || via?.boardId || boards[0]!.id} onChange={(e) => setValues((s) => ({ ...s, boardId: e.target.value }))} className="crm-field">
                {boards.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {p.postFields.map((f) => {
            const v = values[f.name] ?? "";
            const set = (val: string) => setValues((s) => ({ ...s, [f.name]: val }));
            return (
              <label key={f.name} className="block">
                <span className="mb-1.5 flex items-baseline justify-between text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">
                  <span>
                    {f.label}
                    {f.required ? <span className="text-[#dc3d43]"> *</span> : null}
                  </span>
                  {f.max && (f.type === "textarea" || f.type === "text") ? (
                    <span className={cn("num text-[0.75rem] font-normal", v.length > f.max ? "text-[#dc3d43]" : "text-[var(--crm-faint)]")}>
                      {v.length}/{f.max}
                    </span>
                  ) : null}
                </span>
                {f.type === "textarea" ? (
                  <textarea value={v} onChange={(e) => set(e.target.value)} rows={5} required={f.required} placeholder={f.placeholder} className="crm-field" />
                ) : f.type === "select" ? (
                  <select value={v || f.options?.[0]?.value} onChange={(e) => set(e.target.value)} className="crm-field">
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={f.type === "url" ? "url" : "text"}
                    value={v}
                    onChange={(e) => set(e.target.value)}
                    required={f.required}
                    placeholder={f.placeholder}
                    className="crm-field"
                  />
                )}
                {f.hint ? <span className="mt-1 block text-[0.75rem] text-muted-foreground">{f.hint}</span> : null}
                {f.name === "imageUrl" && /^https?:\/\/\S+\.\S+/.test(v) ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a preview of the user's own link
                  <img src={v} alt="" className="mt-2 h-24 rounded-[7px] border border-border object-cover" />
                ) : null}
              </label>
            );
          })}

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Day</span>
              <DatePicker value={date} min={minDate} onChange={(v) => v && setDate(v)} required aria-label="Day" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Time (Dhaka)</span>
              <TimePicker value={time} onChange={setTime} required aria-label="Time" />
            </label>
          </div>
          <div className="-mt-1 flex flex-wrap items-center gap-2 text-[0.75rem] text-muted-foreground">
            <span>Quick:</span>
            {[2, 5, 30].map((m) => (
              <button key={m} type="button" onClick={() => soon(m)} className="crm-btn crm-btn-secondary crm-btn-sm">
                In {m} min
              </button>
            ))}
          </div>

          {preview ? (
            <div className="rounded-[10px] border border-[var(--crm-line)] bg-[#f8f8f6] p-3">
              <p className="mb-1 text-[0.75rem] font-medium text-muted-foreground">How it will read</p>
              <p className="whitespace-pre-wrap text-[0.8125rem] leading-relaxed text-foreground">{preview}</p>
            </div>
          ) : null}

          <p className="text-[0.75rem] text-muted-foreground">
            {p.publish === "api"
              ? `Goes out on ${p.name} by itself at ${time}. You can post it early or cancel it from the day panel.`
              : `${p.name} has no posting API here, so this stays a reminder. Post it yourself, then tick it off.`}
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--crm-line)] pt-4">
            {error ? <p role="alert" className="mr-auto text-[0.8125rem] text-[#dc3d43]">{error}</p> : null}
            <button type="button" onClick={() => onOpenChange(false)} className="crm-btn crm-btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={pending} className="crm-btn crm-btn-primary">
              {pending ? "Saving…" : p.publish === "api" ? "Schedule post" : "Add reminder"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
