"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { MailIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { checkRepliesNowAction, resumeAutomationAction, saveSendSettingsAction } from "@/app/(app)/dashboard/_crm/outreach-actions";

export type MailboxInfo = {
  workspaceId: string;
  sender: {
    email: string;
    via: "smtp" | "composio";
    mode: string;
    cap: number;
    sent24h: number;
    paused: { at: string; reason: string } | null;
    drafts: number;
    inSequence: number;
    log: { at: string; text: string }[];
  } | null;
  reader: { email: string; lastSync: string | null; lastError: string | null } | null;
};

const MODES = [
  { value: "off", label: "Only when I press Send" },
  { value: "approved", label: "Send what I approve" },
  { value: "auto", label: "Auto: good fits after AI check" },
];

function ago(iso: string) {
  const h = Math.round((Date.now() - new Date(iso).getTime()) / 3600_000);
  return h < 1 ? "less than an hour ago" : h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

/** The workspace's outreach mailbox: who sends, how much, and the reply check. */
export function MailboxBar({ info }: { info: MailboxInfo }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState(info.sender?.mode ?? "off");
  const [cap, setCap] = useState(info.sender?.cap ?? 5);
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      (r.ok ? toast.success : toast.error)(r.message);
      if (r.ok) router.refresh();
    });
  const save = (m: string, c: number) => {
    if (m === "auto" && mode !== "auto" && !window.confirm("Auto mode sends good-fit drafts without you reading them first (after a second AI safety check), up to the daily limit, on weekdays in US office hours. Turn it on?")) {
      setMode(mode);
      return;
    }
    setMode(m);
    setCap(c);
    run(() => saveSendSettingsAction(info.workspaceId, m, c));
  };
  const s = info.sender;
  const r = info.reader;
  const differs = s && r && r.email && s.email !== r.email.toLowerCase();

  return (
    <section className="crm-card my-4 px-4 py-3 text-[0.8125rem]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex min-w-0 items-center gap-2">
          <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-[7px]", s ? "bg-[#fff1e9] text-[#f25812]" : "bg-[#f0f0ec] text-[#8a8a82]")}>
            <MailIcon className="size-4" />
          </span>
          {s ? (
            <span className="min-w-0">
              <span className="block truncate font-medium">Sending from {s.email}</span>
              <span className="block text-muted-foreground">
                {s.via === "smtp" ? "SMTP app password" : "Composio Gmail"} · <span className="num">{s.sent24h}</span> of <span className="num">{s.cap}</span> sent in the last 24 hours
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">No email connected. Use Connect at the top of this workspace → Email outreach (app password or Composio Gmail).</span>
          )}
        </span>
        {s ? (
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <select aria-label="Sending mode" disabled={pending} className="crm-field crm-field-sm w-60" value={mode} onChange={(e) => save(e.target.value, cap)}>
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            <select aria-label="Daily limit" disabled={pending} className="crm-field crm-field-sm w-32" value={cap} onChange={(e) => save(mode, Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20].map((n) => (
                <option key={n} value={n}>
                  {n} a day
                </option>
              ))}
            </select>
          </span>
        ) : null}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[var(--crm-line)] pt-2">
        {r ? (
          <>
            <span className="text-muted-foreground">
              Replies read from <span className="text-foreground">{r.email}</span> (Composio) every 6 hours, and checked again right before each follow-up
              {r.lastSync ? ` · last check ${ago(r.lastSync)}` : " · not checked yet"}
            </span>
            <button type="button" disabled={pending} className="crm-btn crm-btn-secondary crm-btn-sm ml-auto" onClick={() => run(() => checkRepliesNowAction(info.workspaceId))}>
              {pending ? "Working…" : "Check replies now"}
            </button>
          </>
        ) : (
          <span className="text-muted-foreground">Replies are not read yet. Connect Composio Gmail (same mailbox you send from) to log replies here automatically.</span>
        )}
      </div>
      {differs ? <p className="mt-2 text-[#a16207]">You send from {s!.email} but read replies from {r!.email}: replies to your mails will not be found. Connect the same mailbox in both.</p> : null}
      {r?.lastError ? <p className="mt-2 text-[#b42318]">Last reply check failed: {r.lastError}</p> : null}
      {s && s.paused ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-[7px] bg-[#fdecec] px-3 py-2 text-[#b42318]">
          <span className="font-semibold">Automation paused.</span>
          <span className="min-w-0 flex-1">{s.paused.reason}</span>
          <button type="button" disabled={pending} className="crm-btn crm-btn-secondary crm-btn-sm" onClick={() => run(() => resumeAutomationAction(info.workspaceId))}>
            Resume
          </button>
        </div>
      ) : null}
      {s && mode !== "off" && !s.paused ? (
        <p className="mt-2 text-muted-foreground">
          Automation is on: <span className="num">{s.drafts}</span> draft{s.drafts === 1 ? "" : "s"} waiting, <span className="num">{s.inSequence}</span> store{s.inSequence === 1 ? "" : "s"} in the follow-up sequence. One mail at a time, at least 25 minutes apart, only on weekdays 9:00 to 17:00 in each store&apos;s own country; follow-ups after 4 and 7 more days, then it stops.
        </p>
      ) : null}
      {s && s.log.length ? (
        <details className="mt-2 border-t border-[var(--crm-line)] pt-2">
          <summary className="cursor-pointer text-muted-foreground">Automation log</summary>
          <ul className="mt-1.5 grid gap-1">
            {s.log.map((l) => (
              <li key={l.at + l.text} className="flex gap-2">
                <span className="num shrink-0 text-[var(--crm-faint)]">{ago(l.at)}</span>
                <span>{l.text}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
