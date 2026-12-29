"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/crm/form-dialog";
import { Chip } from "@/components/crm/ui";

import { removeServiceKeyAction, saveServiceKeyAction, testServiceKeyAction } from "../_lib/actions";

export type ServiceCardData = {
  id: string;
  name: string;
  use: string;
  getUrl: string;
  steps: string[];
  fields: { name: string; label: string; placeholder: string }[];
  envFallback: boolean;
  saved: null | { hint: string; status: string; lastTestedAt: string | null; lastTestMessage: string | null };
};

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

function StatusChip({ s }: { s: ServiceCardData }) {
  if (!s.saved) return s.envFallback ? <Chip tone="sky">Using the server key</Chip> : <Chip>Not connected</Chip>;
  if (s.saved.status === "ok") return <Chip tone="green">Working</Chip>;
  if (s.saved.status === "failed") return <Chip tone="rose">Test failed</Chip>;
  return <Chip tone="amber">Not tested</Chip>;
}

function ServiceCard({ s }: { s: ServiceCardData }) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    });

  return (
    <li className="crm-card flex min-w-0 flex-col gap-3 p-4" aria-label={s.name}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[0.9375rem] font-semibold">{s.name}</h2>
          <p className="text-[0.8125rem] text-muted-foreground">{s.use}</p>
        </div>
        <StatusChip s={s} />
      </div>

      {s.saved ? (
        <div className="rounded-[var(--crm-r-well,12px)] bg-[#f7f6f3] px-3 py-2 text-[0.8125rem]">
          <p>
            Key <span className="font-medium">{s.saved.hint}</span>
            {s.saved.lastTestedAt ? <span className="text-muted-foreground"> · tested {when(s.saved.lastTestedAt)}</span> : null}
          </p>
          {s.saved.lastTestMessage ? <p className={s.saved.status === "failed" ? "text-[#b42318]" : "text-muted-foreground"}>{s.saved.lastTestMessage}</p> : null}
        </div>
      ) : (
        <ol className="list-decimal space-y-0.5 pl-5 text-[0.8125rem] text-muted-foreground">
          {s.steps.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2">
        <FormDialog
          trigger={s.saved ? "Replace key" : "Add key"}
          triggerClassName={s.saved ? "crm-btn crm-btn-secondary crm-btn-sm" : "crm-btn crm-btn-primary crm-btn-sm"}
          title={`${s.name} key`}
          description="Saved encrypted on the server and tested right away. It is never shown again."
          action={async (prev, fd) => {
            const r = await saveServiceKeyAction(prev, fd);
            if (r?.ok) toast[r.message.startsWith("Saved and tested") ? "success" : "error"](r.message);
            return r;
          }}
          submitLabel="Save and test"
        >
          <input type="hidden" name="service" value={s.id} />
          {s.fields.map((f) => (
            <label key={f.name} className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">{f.label}</span>
              <input name={f.name} type="password" autoComplete="off" spellCheck={false} placeholder={f.placeholder} aria-label={`${s.name} ${f.label}`} className="crm-field w-full" required />
            </label>
          ))}
          <p className="text-[0.75rem] text-muted-foreground">
            Get it at{" "}
            <a href={s.getUrl} target="_blank" rel="noreferrer" className="font-medium underline">
              {new URL(s.getUrl).host}
            </a>
            .
          </p>
        </FormDialog>
        {s.saved ? (
          <>
            <button type="button" disabled={pending} onClick={() => run(() => testServiceKeyAction(s.id))} className="crm-btn crm-btn-secondary crm-btn-sm">
              {pending ? "Testing…" : "Test"}
            </button>
            {confirm ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setConfirm(false);
                  run(() => removeServiceKeyAction(s.id));
                }}
                className="crm-btn crm-btn-danger crm-btn-sm"
              >
                Yes, remove
              </button>
            ) : (
              <button type="button" disabled={pending} onClick={() => setConfirm(true)} className="crm-btn crm-btn-ghost crm-btn-sm">
                Remove
              </button>
            )}
          </>
        ) : (
          <a href={s.getUrl} target="_blank" rel="noreferrer" className="crm-btn crm-btn-ghost crm-btn-sm">
            Open {new URL(s.getUrl).host}
          </a>
        )}
      </div>
    </li>
  );
}

export function ServiceKeysPanel({ services }: { services: ServiceCardData[] }) {
  return (
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {services.map((s) => (
        <ServiceCard key={s.id} s={s} />
      ))}
    </ul>
  );
}
