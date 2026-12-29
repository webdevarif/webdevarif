"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { saveChannelPlanAction, tagVideoAction } from "@/app/(app)/dashboard/_crm/channel-plan-actions";

import { FormDialog } from "../form-dialog";
import { Field } from "../ui";

export type PlanFormValues = {
  workspaceId: string;
  role: string;
  audience: string;
  language: string;
  promise: string;
  microNiches: string;
  phoneLabel: string;
  phoneVerifiedOn: string;
  notes: string;
};

/** The "Edit plan" dialog: role, audience, promise, micro-niches, phone ledger. */
export function PlanDialog({ v, label }: { v: PlanFormValues; label: string }) {
  return (
    <FormDialog
      trigger={label}
      triggerClassName="crm-btn crm-btn-secondary crm-btn-sm"
      title="Channel plan"
      description="What this channel promises, who it is for and which micro-niches it rotates through. The phone line keeps YouTube's 2-channels-a-year rule in view."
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
      <Field label="Audience" hint="Who watches. Every micro-niche must suit the same people.">
        <input name="audience" defaultValue={v.audience} maxLength={300} className="crm-field" placeholder="US and Canada adults curious about prices" />
      </Field>
      <Field label="Format promise" hint="The one line every video keeps, whatever the topic.">
        <input name="promise" defaultValue={v.promise} maxLength={300} className="crm-field" placeholder="The story behind the price of everyday things" />
      </Field>
      <Field label="Micro-niches" hint="One per line or separated by commas. Up to 20.">
        <textarea name="microNiches" defaultValue={v.microNiches} rows={4} className="crm-field" placeholder={"Food and groceries\nHousing\nTech and subscriptions"} />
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
