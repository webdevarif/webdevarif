"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";
import { cn } from "@kit/ui/lib/utils";

import {
  disconnectAnalyticsAction,
  ideaStatusAction,
  saveChannelPlanAction,
  scanNowAction,
  syncAnalyticsAction,
  tagVideoAction,
  translateApplyAction,
  translateDraftAction,
  type DraftRes,
} from "@/app/(app)/dashboard/_crm/channel-plan-actions";

import { FormDialog } from "../form-dialog";
import { TimePicker } from "../pickers";
import { Field } from "../ui";

export type PlanFormValues = {
  workspaceId: string;
  role: string;
  audience: string;
  language: string;
  promise: string;
  microNiches: string;
  competitors: string;
  phoneLabel: string;
  phoneVerifiedOn: string;
  notes: string;
  reelsPerWeek: number;
  longPerWeek: number;
  reelTime: string;
  longTime: string;
};

/** The "Edit plan" dialog: role, audience, promise, micro-niches, phone ledger. */
export function PlanDialog({ v, label }: { v: PlanFormValues; label: string }) {
  return (
    <FormDialog
      trigger={label}
      triggerClassName="crm-btn crm-btn-secondary crm-btn-sm"
      title="Channel plan"
      description="How often it posts, what it promises, who it is for and which micro-niches it rotates through. The posting plan sets the weekly targets and the publish times."
      action={saveChannelPlanAction}
      submitLabel="Save plan"
      wide
    >
      <input type="hidden" name="workspaceId" value={v.workspaceId} />
      <div className="grid gap-3 @md:grid-cols-2">
        <Field label="Role">
          <select name="role" defaultValue={v.role || "core"} className="crm-field">
            <option value="core">Core channel</option>
            <option value="lab">Lab (testing an audience)</option>
            <option value="paused">Paused</option>
          </select>
        </Field>
        <Field label="Language" hint="A code like en or bn.">
          <input name="language" defaultValue={v.language} maxLength={16} className="crm-field" placeholder="en" />
        </Field>
      </div>
      <div className="grid gap-3 @md:grid-cols-4">
        <Field label="Reels a week" hint="0 to 21">
          <input type="number" name="reelsPerWeek" min={0} max={21} defaultValue={v.reelsPerWeek} className="crm-field" required />
        </Field>
        <Field label="Reel time" hint="Dhaka">
          <TimePicker name="reelTime" defaultValue={v.reelTime} />
        </Field>
        <Field label="Long videos a week" hint="0 to 7">
          <input type="number" name="longPerWeek" min={0} max={7} defaultValue={v.longPerWeek} className="crm-field" required />
        </Field>
        <Field label="Long video time" hint="Dhaka">
          <TimePicker name="longTime" defaultValue={v.longTime} />
        </Field>
      </div>
      <Field label="Audience" hint="Who watches. Every micro-niche must suit the same people.">
        <input name="audience" defaultValue={v.audience} maxLength={300} className="crm-field" placeholder="US and Canada adults curious about prices" />
      </Field>
      <Field label="Format promise" hint="The one line every video keeps, whatever the topic.">
        <input name="promise" defaultValue={v.promise} maxLength={300} className="crm-field" placeholder="The story behind the price of everyday things" />
      </Field>
      <Field label="Micro-niches" hint="One per line or separated by commas. Up to 20.">
        <textarea name="microNiches" defaultValue={v.microNiches} rows={4} className="crm-field" placeholder={"Food and groceries\nHousing\nTech and subscriptions"} />
      </Field>
      <Field label="Competitor channels" hint="@handles or links, one per line, up to 15. Their breakout videos become topic ideas every day.">
        <textarea name="competitors" defaultValue={v.competitors} rows={3} className="crm-field" placeholder={"@SomeChannel\nhttps://www.youtube.com/@Another"} />
      </Field>
      <div className="grid gap-3 @md:grid-cols-2">
        <Field label="Verified with phone" hint="Operator or name and last digits only, e.g. GP …4521.">
          <input name="phoneLabel" defaultValue={v.phoneLabel} maxLength={60} className="crm-field" placeholder="GP …4521" autoComplete="off" />
        </Field>
        <Field label="Verified on">
          <input type="date" name="phoneVerifiedOn" defaultValue={v.phoneVerifiedOn} className="crm-field" />
        </Field>
      </div>
      <Field label="Notes">
        <textarea name="notes" defaultValue={v.notes} rows={2} maxLength={2000} className="crm-field" />
      </Field>
    </FormDialog>
  );
}

/** The micro-niche select on one video row. */
export function NicheSelect({ workspaceId, videoId, value, niches, source }: { workspaceId: string; videoId: string; value: string | null; niches: { key: string; label: string }[]; source: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Micro-niche"
      className="crm-field crm-field-sm w-full max-w-[11rem]"
      value={value ?? ""}
      disabled={pending}
      title={source === "ai" ? "Guessed by AI from the title; pick to confirm or change" : undefined}
      onChange={(e) =>
        start(async () => {
          const r = await tagVideoAction(workspaceId, videoId, e.target.value);
          (r.ok ? toast.success : toast.error)(r.message);
          router.refresh();
        })
      }
    >
      <option value="">Untagged</option>
      {niches.map((n) => (
        <option key={n.key} value={n.key}>
          {n.label}
          {source === "ai" && value === n.key ? " (AI)" : ""}
        </option>
      ))}
    </select>
  );
}

/** A small button that runs one action, toasts the result and refreshes. */
export function ActionButton({
  run,
  label,
  pendingLabel,
  className,
}: {
  run: () => Promise<{ ok: boolean; message: string }>;
  label: string;
  pendingLabel?: string;
  className?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className={className ?? "crm-btn crm-btn-secondary crm-btn-sm"}
      onClick={() =>
        start(async () => {
          const r = await run();
          (r.ok ? toast.success : toast.error)(r.message);
          router.refresh();
        })
      }
    >
      {pending ? (pendingLabel ?? "Working…") : label}
    </button>
  );
}

export function SyncButton({ workspaceId }: { workspaceId: string }) {
  return <ActionButton run={() => syncAnalyticsAction(workspaceId)} label="Update now" pendingLabel="Updating…" />;
}
export function DisconnectButton({ workspaceId }: { workspaceId: string }) {
  return <ActionButton run={() => disconnectAnalyticsAction(workspaceId)} label="Disconnect" className="crm-btn crm-btn-ghost crm-btn-sm" />;
}
export function ScanButton({ workspaceId }: { workspaceId: string }) {
  return <ActionButton run={() => scanNowAction(workspaceId)} label="Scan now" pendingLabel="Scanning…" />;
}
export function IdeaButtons({ workspaceId, id, status }: { workspaceId: string; id: string; status: string }) {
  return (
    <div className="flex shrink-0 gap-1.5">
      {status !== "saved" ? <ActionButton run={() => ideaStatusAction(workspaceId, id, "saved")} label="Save" /> : <ActionButton run={() => ideaStatusAction(workspaceId, id, "used")} label="Made it" />}
      <ActionButton run={() => ideaStatusAction(workspaceId, id, "dismissed")} label="Dismiss" className="crm-btn crm-btn-ghost crm-btn-sm" />
    </div>
  );
}

const LANGS: { code: string; label: string }[] = [
  { code: "es", label: "Spanish" },
  { code: "pt", label: "Portuguese" },
  { code: "hi", label: "Hindi" },
  { code: "ar", label: "Arabic" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "id", label: "Indonesian" },
  { code: "ur", label: "Urdu" },
  { code: "bn", label: "Bangla" },
  { code: "en", label: "English" },
];

/** Translate a video's title and description: pick languages, check the drafts, then write them to YouTube. */
export function TranslateDialog({ workspaceId, videoId, title }: { workspaceId: string; videoId: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [langs, setLangs] = useState<string[]>(["es", "pt", "hi"]);
  const [draft, setDraft] = useState<DraftRes | null>(null);
  const [edits, setEdits] = useState<Record<string, { title: string; description: string }>>({});
  const [pending, start] = useTransition();
  const preview = () =>
    start(async () => {
      const r = await translateDraftAction(workspaceId, videoId, langs);
      if (!r.ok) {
        toast.error(r.message);
        return;
      }
      setDraft(r);
      setEdits(Object.fromEntries(Object.entries(r.drafts ?? {}).filter(([, d]) => d.title).map(([k, d]) => [k, { title: d.title, description: d.description }])));
    });
  const apply = () =>
    start(async () => {
      const r = await translateApplyAction(workspaceId, videoId, edits);
      (r.ok ? toast.success : toast.error)(r.message);
      if (r.ok) setOpen(false);
    });
  return (
    <>
      <button type="button" className="crm-btn crm-btn-ghost crm-btn-sm" onClick={() => setOpen(true)} aria-label={`Translate the title of ${title}`}>
        Translate
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="crm-dialog max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[1.0625rem] font-semibold">Translate title and description</DialogTitle>
            <DialogDescription className="text-[0.8125rem] text-muted-foreground">
              Viewers in these languages see the translated title in search and suggestions. The free AI drafts them; nothing changes on YouTube until you press Write.
            </DialogDescription>
          </DialogHeader>
          <p className="truncate text-[0.8125rem] font-medium">{title}</p>
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1.5 text-[0.75rem] text-muted-foreground">Languages (up to 8)</legend>
            {LANGS.map((l) => (
              <label key={l.code} className={cn("flex cursor-pointer items-center gap-1.5 rounded-[6px] border border-[var(--crm-line)] px-2.5 py-1 text-[0.8125rem]", langs.includes(l.code) && "border-[var(--crm-ink-2)]")}>
                <input
                  type="checkbox"
                  checked={langs.includes(l.code)}
                  onChange={(e) => setLangs((cur) => (e.target.checked ? [...cur, l.code].slice(0, 8) : cur.filter((x) => x !== l.code)))}
                />
                {l.label}
              </label>
            ))}
          </fieldset>
          {draft?.drafts ? (
            <div className="space-y-3">
              {draft.existing?.length ? <p className="text-[0.75rem] text-muted-foreground">Already on the video: {draft.existing.join(", ")} (writing replaces those languages only).</p> : null}
              {Object.entries(draft.drafts).map(([lang, d]) => (
                <div key={lang} className="rounded-[8px] border border-[var(--crm-line)] p-3">
                  <p className="mb-1.5 text-[0.75rem] font-semibold">{LANGS.find((l) => l.code === lang)?.label ?? lang}</p>
                  {d.warning ? <p className="mb-1.5 text-[0.75rem] text-[#b42318]">{d.warning}</p> : null}
                  {edits[lang] ? (
                    <>
                      <input
                        aria-label={`${lang} title`}
                        className="crm-field mb-2"
                        maxLength={100}
                        value={edits[lang]!.title}
                        onChange={(e) => setEdits((cur) => ({ ...cur, [lang]: { ...cur[lang]!, title: e.target.value } }))}
                      />
                      <textarea
                        aria-label={`${lang} description`}
                        className="crm-field"
                        rows={3}
                        value={edits[lang]!.description}
                        onChange={(e) => setEdits((cur) => ({ ...cur, [lang]: { ...cur[lang]!, description: e.target.value } }))}
                      />
                    </>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--crm-line)] pt-4">
            <button type="button" onClick={() => setOpen(false)} className="crm-btn crm-btn-secondary">
              Cancel
            </button>
            <button type="button" disabled={pending || !langs.length} onClick={preview} className={draft ? "crm-btn crm-btn-secondary" : "crm-btn crm-btn-primary"}>
              {pending && !draft ? "Drafting…" : draft ? "Draft again" : "Draft translations"}
            </button>
            {draft ? (
              <button type="button" disabled={pending || !Object.keys(edits).length} onClick={apply} className="crm-btn crm-btn-primary">
                {pending ? "Working…" : "Write to YouTube"}
              </button>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
