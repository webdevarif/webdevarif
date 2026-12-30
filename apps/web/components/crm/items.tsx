import Link from "next/link";

import type { WorkItemRow, WorkspaceRow } from "@kit/database";
import { CheckIcon, GripIcon, PlayGlyphIcon, TrashIcon, UndoIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { setItemStatusAction } from "@/app/(app)/dashboard/_crm/actions";
import { dayOf, fmtDay, fmtTime, relDay, today } from "@/lib/crm/dates";
import { templatesFor } from "@/lib/crm/item-templates";
import { colorOf } from "@/lib/crm/palette";
import { STAGES, videoStage } from "@/lib/crm/production";
import { CHANNELS, ITEM_KINDS, ITEM_PRIORITIES } from "@/lib/crm/schemas";

import { DragZone } from "./board-dnd";
import { ItemIcons } from "./item-icons";
import { ItemDrawer } from "./item-drawer";
import { Chip, Field, type ChipTone } from "./ui";
import { DatePicker, TimePicker } from "@/components/crm/pickers";

const KIND_LABEL: Record<string, string> = {
  task: "Task",
  post: "Post",
  video: "Video",
  outreach: "Outreach",
  milestone: "Milestone",
};

const PRIORITY_TONE: Record<string, ChipTone> = {
  low: "neutral",
  normal: "sky",
  high: "orange",
  urgent: "rose",
};

export const CHANNEL_LABEL: Record<string, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  pinterest: "Pinterest",
  youtube: "YouTube",
  x: "X",
  tiktok: "TikTok",
  email: "Email",
  blog: "Blog",
  other: "Other",
};

/** The day an item lives on (scheduled day, else due day). */
export function itemDay(it: WorkItemRow): string | null {
  return it.scheduledAt ? dayOf(it.scheduledAt) : it.dueDate;
}

function whenText(it: WorkItemRow): { text: string; late: boolean } {
  const d = itemDay(it);
  if (!d) return { text: "No date", late: false };
  const open = it.status === "todo" || it.status === "doing";
  const late = open && d < today();
  const rel = relDay(d);
  const time = it.scheduledAt ? ` · ${fmtTime(it.scheduledAt)}` : "";
  return { text: `${fmtDay(d)}${time} (${rel})`, late };
}

/** Pipeline-style card for the workspace board. */
export function ItemCard({ item, slug, progress }: { item: WorkItemRow; slug: string; progress?: { done: number; total: number } }) {
  const w = whenText(item);
  // Videos carry the same status as the Production tab; a scheduled one is not "done" yet.
  const stage = item.kind === "video" && item.status === "done" ? videoStage(item, [], new Date()) : null;
  const done = item.status === "done" && stage !== "scheduled";
  return (
    <article
      className={cn(
        "rounded-[var(--crm-r-card)] border border-border bg-gradient-to-b from-white to-[#fdfdfc] p-3.5 shadow-[var(--crm-shadow)] transition-[box-shadow,transform,opacity] hover:-translate-y-px hover:shadow-[var(--crm-shadow-lift)]",
        done && "bg-none bg-[#f3f3f0] opacity-55 shadow-none grayscale hover:translate-y-0 hover:opacity-80",
      )}
    >
      <DragZone id={item.id} status={item.status}>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[0.75rem] text-muted-foreground">
            <GripIcon className="-ml-1 size-4 text-[#b5b5ae]" aria-hidden />
            {KIND_LABEL[item.kind] ?? item.kind}
            {item.channel ? ` · ${CHANNEL_LABEL[item.channel] ?? item.channel}` : ""}
          </span>
          <span className="flex items-center gap-1.5">
            <ItemIcons item={item} size={22} />
            {stage ? <Chip tone={STAGES[stage].tone}>{STAGES[stage].label}</Chip> : null}
            {item.priority !== "normal" ? <Chip tone={PRIORITY_TONE[item.priority] ?? "neutral"}>{cap(item.priority)}</Chip> : null}
          </span>
        </div>
        <h3 className={cn("mt-2 text-[0.9375rem] font-medium leading-snug text-foreground", done && "text-muted-foreground line-through decoration-[#c8c8c3]")}>
          {item.title}
        </h3>
      </DragZone>
      {progress ? (
        <ItemDrawer itemId={item.id} className="mt-2.5 flex w-full items-center gap-2 rounded-[7px] text-left text-[0.75rem] text-muted-foreground hover:text-foreground">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#eceae6]" aria-hidden>
            <span className="block h-full rounded-full bg-[#f25812]" style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} />
          </span>
          <span className="num shrink-0 font-medium">{progress.done}/{progress.total} steps</span>
        </ItemDrawer>
      ) : null}
      {item.notes ? <p className="mt-1 line-clamp-2 text-[0.8125rem] text-muted-foreground">{item.notes}</p> : null}
      <dl className="mt-3 space-y-1 text-[0.8125rem]">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{item.scheduledAt ? "Scheduled" : "Due"}</dt>
          <dd className={cn("text-right", w.late ? "font-medium text-[#e5484d]" : "text-foreground")}>{w.text}</dd>
        </div>
        {item.source !== "manual" ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Added by</dt>
            <dd className="text-foreground">{item.source === "mcp" ? "Hermes / MCP" : cap(item.source)}</dd>
          </div>
        ) : null}
        {item.externalUrl ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Result</dt>
            <dd className="truncate">
              <a href={item.externalUrl} target="_blank" rel="noreferrer" className="text-[var(--crm-accent-ink)] underline-offset-2 hover:underline">
                Open link
              </a>
            </dd>
          </div>
        ) : null}
      </dl>
      <StatusButtons item={item} slug={slug} />
    </article>
  );
}

function StatusButtons({ item, slug }: { item: WorkItemRow; slug: string }) {
  type Act = { status: string; label: string; icon: React.ReactNode; tone: string };
  const play: Act = { status: "doing", label: "Start", icon: <PlayGlyphIcon className="size-4" />, tone: "bg-[#e6f6ec] text-[#15803d] hover:bg-[#d3efdd]" };
  const check: Act = { status: "done", label: "Mark done", icon: <CheckIcon className="size-4" strokeWidth={2.25} />, tone: "bg-[#fff1e9] text-[#c2410c] hover:bg-[#ffe3d3]" };
  const back: Act = { status: "todo", label: item.status === "done" ? "Reopen" : "Back to to do", icon: <UndoIcon className="size-4" />, tone: "bg-[#f0f0ec] text-[#57574f] hover:bg-[#e6e6e1]" };
  const acts = item.status === "todo" ? [play, check] : item.status === "doing" ? [back, check] : [back];
  const btn = "inline-flex size-8 items-center justify-center rounded-[8px] transition-colors";
  const hidden = (status: string) => (
    <>
      <input type="hidden" name="id" value={item.id} />
      <input type="hidden" name="status" value={status} />
      <input type="hidden" name="slug" value={slug} />
    </>
  );
  return (
    <div className="mt-3 flex items-center gap-1.5 border-t border-[var(--crm-line)] pt-2.5">
      {acts.map((n) => (
        <form key={n.status + n.label} action={setItemStatusAction}>
          {hidden(n.status)}
          <button type="submit" title={n.label} aria-label={n.label} className={cn(btn, n.tone)}>
            {n.icon}
          </button>
        </form>
      ))}
      {item.status !== "done" && item.status !== "dropped" ? (
        <form action={setItemStatusAction} className="ml-auto">
          {hidden("dropped")}
          <button type="submit" title="Drop this item" aria-label="Drop this item" className={cn(btn, "bg-[#fdecec] text-[#b42318] hover:bg-[#fadada]")}>
            <TrashIcon className="size-4" />
          </button>
        </form>
      ) : null}
    </div>
  );
}

/** Compact row for lists on the home screen. */
export function ItemRow({ item, workspace }: { item: WorkItemRow; workspace?: WorkspaceRow }) {
  const w = whenText(item);
  const c = workspace ? colorOf(workspace.color) : null;
  const done = item.status === "done";
  return (
    <li className="group flex items-center gap-3 rounded-[var(--crm-r-control)] px-2.5 py-2 transition-colors hover:bg-[#f6f6f3]">
      <form action={setItemStatusAction}>
        <input type="hidden" name="id" value={item.id} />
        <input type="hidden" name="status" value={done ? "todo" : "done"} />
        <input type="hidden" name="slug" value={workspace?.slug ?? ""} />
        <button
          type="submit"
          aria-label={done ? `Reopen ${item.title}` : `Mark ${item.title} done`}
          className={cn(
            "flex size-[18px] items-center justify-center rounded-[5px] border shadow-[inset_0_1px_1px_rgb(16_24_40/0.06)] transition-colors",
            done ? "border-[#d94a0b] bg-gradient-to-b from-[#ff7c3d] to-[#f25812] text-white" : "border-[#cfcfca] bg-white hover:border-[#f25812]",
          )}
        >
          {done ? <CheckIcon className="size-3" strokeWidth={2.5} /> : null}
        </button>
      </form>
      <ItemIcons item={item} size={22} />
      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-[0.875rem] text-foreground", done && "text-muted-foreground line-through decoration-[#c8c8c3]")}>{item.title}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[0.75rem] text-muted-foreground">
          {workspace && c ? (
            <Link href={`/dashboard/workspaces/${workspace.slug}`} className="inline-flex items-center gap-1 hover:text-foreground">
              <span className="size-2 rounded-[2px]" style={{ background: c.solid }} />
              {workspace.name}
            </Link>
          ) : null}
          {workspace ? <span aria-hidden>·</span> : null}
          <span>{KIND_LABEL[item.kind] ?? item.kind}{item.channel ? ` · ${CHANNEL_LABEL[item.channel] ?? item.channel}` : ""}</span>
        </p>
      </div>
      <span className={cn("shrink-0 text-[0.75rem]", w.late ? "font-medium text-[#e5484d]" : "text-muted-foreground")}>
        {item.scheduledAt ? fmtTime(item.scheduledAt) : itemDay(item) ? relDay(itemDay(item)!) : ""}
      </span>
    </li>
  );
}

/** Inputs for a new item. `workspaces` adds a picker; `slug` pins it. */
export function NewItemFields({ workspaces, slug, defaultDay, workspaceType }: { workspaces?: WorkspaceRow[]; slug?: string; defaultDay?: string; workspaceType?: string }) {
  const templates = templatesFor(workspaceType);
  return (
    <>
      {slug ? <input type="hidden" name="workspace" value={slug} /> : null}
      <Field label="Title">
        <input name="title" required minLength={2} maxLength={300} className="crm-field" placeholder="e.g. Facebook post: new feature demo" />
      </Field>
      <div className="grid gap-3 @lg:grid-cols-3">
        <Field label="Type">
          <select name="kind" className="crm-field" defaultValue="task">
            {templates.map((t) => (
              <option key={t.key} value={t.key}>{t.label} ({t.steps.length} steps)</option>
            ))}
            {ITEM_KINDS.map((k) => (
              <option key={k} value={k}>{KIND_LABEL[k]}</option>
            ))}
          </select>
        </Field>
        <Field label="Priority">
          <select name="priority" className="crm-field" defaultValue="normal">
            {ITEM_PRIORITIES.map((p) => (
              <option key={p} value={p}>{cap(p)}</option>
            ))}
          </select>
        </Field>
        {workspaces ? (
          <Field label="Workspace">
            <select name="workspace" className="crm-field" defaultValue="">
              <option value="">None</option>
              {workspaces.map((w) => (
                <option key={w.id} value={w.slug}>{w.name}</option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="Channel">
            <select name="channel" className="crm-field" defaultValue="">
              <option value="">—</option>
              {CHANNELS.map((c) => (
                <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <div className="grid gap-3 @lg:grid-cols-3">
        <Field label="Due date">
          <DatePicker name="dueDate" aria-label="Due" />
        </Field>
        <Field label="Scheduled day" hint="For posts and videos">
          <DatePicker name="scheduledDay" defaultValue={defaultDay} aria-label="Day" />
        </Field>
        <Field label="Time">
          <TimePicker name="scheduledTime" aria-label="Time" />
        </Field>
      </div>
      {workspaces ? (
        <Field label="Channel">
          <select name="channel" className="crm-field" defaultValue="">
            <option value="">—</option>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>
            ))}
          </select>
        </Field>
      ) : null}
      <Field label="Notes">
        <textarea name="notes" rows={2} maxLength={5000} className="crm-field" placeholder="Optional" />
      </Field>
    </>
  );
}

export function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
