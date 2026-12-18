"use client";

import { createWorkspaceAction } from "@/app/(app)/dashboard/_crm/actions";
import { PROVIDERS } from "@/lib/crm/channels";
import { WORKSPACE_COLORS, WORKSPACE_COLOR_KEYS } from "@/lib/crm/palette";
import { WORKSPACE_TYPES, WORKSPACE_TYPE_KEYS } from "@/lib/crm/workspace-types";

import { ProviderLogo } from "./channels";
import { FormDialog } from "./form-dialog";
import { Field } from "./ui";

/**
 * "New workspace" dialog. With `trigger` it renders its own button; without
 * one it is controlled by `open` (the sidebar switcher's "Add workspace").
 * On success the action redirects into the new workspace.
 */
export function NewWorkspaceDialog({
  trigger,
  triggerClassName,
  open,
  onOpenChange,
}: {
  trigger?: React.ReactNode;
  triggerClassName?: string;
  open?: boolean;
  onOpenChange?: (o: boolean) => void;
}) {
  return (
    <FormDialog
      trigger={trigger ?? null}
      triggerClassName={triggerClassName}
      open={open}
      onOpenChange={onOpenChange}
      title="New workspace"
      description="One per project. The type suggests what to connect; you can connect anything later, and add its logo in Settings."
      action={createWorkspaceAction}
      submitLabel="Create workspace"
      wide
    >
      <fieldset>
        <legend className="mb-1.5 text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Type</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {WORKSPACE_TYPE_KEYS.map((k, i) => {
            const t = WORKSPACE_TYPES[k];
            const logo = t.suggest[0] ? PROVIDERS[t.suggest[0]] : null;
            return (
              <label key={k} className="cursor-pointer">
                <input type="radio" name="type" value={k} defaultChecked={i === 0} className="peer sr-only" />
                <span className="flex h-full flex-col gap-1 rounded-[8px] border border-border bg-white p-2.5 shadow-[inset_0_1px_0_#fff,0_1px_2px_rgb(16_24_40/0.05)] transition-[border-color,box-shadow] peer-checked:border-[#f25812] peer-checked:shadow-[0_0_0_3px_rgb(242_88_18/0.14)] peer-focus-visible:border-[#f25812]">
                  <span className="flex items-center gap-1.5 text-[0.8125rem] font-semibold">
                    {logo ? <ProviderLogo provider={logo} size={14} /> : null}
                    {t.label}
                  </span>
                  <span className="text-[0.6875rem] leading-snug text-muted-foreground">{t.blurb}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input name="name" required minLength={2} maxLength={60} className="crm-field" placeholder="e.g. GoFitment" />
        </Field>
        <Field label="Focus target (% of week)">
          <input name="focusTarget" type="number" min={0} max={100} defaultValue={20} className="crm-field" />
        </Field>
      </div>
      <Field label="What it is for">
        <input name="description" maxLength={300} className="crm-field" placeholder="One line" />
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">Colour</legend>
        <div className="flex flex-wrap gap-2">
          {WORKSPACE_COLOR_KEYS.map((k, i) => (
            <label key={k} className="cursor-pointer">
              <input type="radio" name="color" value={k} defaultChecked={i === 0} className="peer sr-only" />
              <span
                className="flex size-7 items-center justify-center rounded-[6px] shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_1px_2px_rgb(16_24_40/0.15)] ring-2 ring-transparent ring-offset-2 transition-shadow peer-checked:ring-[#17181a]/70 peer-focus-visible:ring-[#f25812]"
                style={{ background: WORKSPACE_COLORS[k].solid }}
                title={k}
              />
            </label>
          ))}
        </div>
      </fieldset>
    </FormDialog>
  );
}
