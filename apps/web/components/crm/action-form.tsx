"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";

import { cn } from "@kit/ui/lib/utils";

type FormState = { ok: boolean; message: string } | null;

/**
 * A server-action form with an inline result line. Resets on success, keeps
 * what was typed on failure. Works without JS (falls back to a full post).
 */
export function ActionForm({
  action,
  children,
  submitLabel,
  className,
  footer,
  resetOnSuccess = true,
  compact,
}: {
  action: (state: FormState, fd: FormData) => Promise<FormState>;
  children: React.ReactNode;
  submitLabel: string;
  className?: string;
  footer?: React.ReactNode;
  resetOnSuccess?: boolean;
  compact?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);

  return (
    <form ref={ref} action={formAction} className={cn("@container space-y-3", className)}>
      {children}
      <div className={cn("flex flex-wrap items-center gap-3", compact ? "pt-0" : "pt-1")}>
        <Submit label={submitLabel} />
        {footer}
        {state ? (
          <p role="status" className={cn("text-[0.8125rem]", state.ok ? "text-[#15803d]" : "text-[#e5484d]")}>
            {state.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="crm-btn crm-btn-primary disabled:opacity-70">
      {pending ? "Saving…" : label}
    </button>
  );
}
