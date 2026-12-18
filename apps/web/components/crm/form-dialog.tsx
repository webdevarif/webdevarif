"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";
import { cn } from "@kit/ui/lib/utils";

type FormState = { ok: boolean; message: string } | null;

/**
 * A button that opens a small dialog holding one server-action form. Closes
 * itself on success, keeps the typed values and shows the reason on failure.
 * Keeps pages short: forms live behind the button that needs them.
 */
export function FormDialog({
  trigger,
  triggerClassName,
  title,
  description,
  action,
  submitLabel,
  children,
  wide,
  open: openProp,
  onOpenChange,
}: {
  /** Button content; null when the dialog is opened from elsewhere (controlled). */
  trigger: React.ReactNode | null;
  triggerClassName?: string;
  title: string;
  description?: string;
  action: (state: FormState, fd: FormData) => Promise<FormState>;
  submitLabel: string;
  children: React.ReactNode;
  wide?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (o: boolean) => {
    setOpenState(o);
    onOpenChange?.(o);
  };
  const router = useRouter();
  // Close on success from inside the action, not from an effect.
  const [state, formAction] = useActionState(async (prev: FormState, fd: FormData) => {
    const r = await action(prev, fd);
    if (r?.ok) {
      setOpen(false);
      router.refresh();
    }
    return r;
  }, null);

  return (
    <>
      {trigger != null ? (
        <button type="button" onClick={() => setOpen(true)} className={triggerClassName ?? "crm-btn crm-btn-primary"}>
          {trigger}
        </button>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className={cn("crm-dialog max-h-[90vh] overflow-y-auto", wide ? "max-w-2xl" : "max-w-lg")}>
          <DialogHeader>
            <DialogTitle className="text-[1.0625rem] font-semibold">{title}</DialogTitle>
            {description ? <DialogDescription className="text-[0.8125rem] text-muted-foreground">{description}</DialogDescription> : null}
          </DialogHeader>
          <form action={formAction} className="@container space-y-3">
            {children}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--crm-line)] pt-4">
              {state && !state.ok ? (
                <p role="alert" className="mr-auto text-[0.8125rem] text-[#dc3d43]">
                  {state.message}
                </p>
              ) : null}
              <button type="button" onClick={() => setOpen(false)} className="crm-btn crm-btn-secondary">
                Cancel
              </button>
              <Submit label={submitLabel} />
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="crm-btn crm-btn-primary">
      {pending ? "Saving…" : label}
    </button>
  );
}
