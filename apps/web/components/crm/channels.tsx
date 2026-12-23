"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";
import {
  AlertIcon,
  ExternalLinkIcon,
  PlusIcon,
  ReloadIcon,
  UnlinkIcon,
  VerifiedIcon,
  MailIcon, WebIcon,
} from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import {
  composioGmailLinkAction,
  connectAction,
  disconnectAction,
  listAccountsAction,
  testConnectionAction,
} from "@/app/(app)/dashboard/_crm/channel-actions";
import { GoogleConnect } from "./google-connect";
import { OAuthConnect } from "./oauth-connect";
import { PinterestConnect } from "./pinterest-connect";
import { WebsiteConnect } from "./sites/website-connect";
import { PROVIDERS, type Provider, type ProviderId, type PublicConnection } from "@/lib/crm/channels";

/**
 * The accounts a workspace is connected to, as a row of logo buttons
 * ("Facebook · Connected"), plus the "Connect" flow:
 *   1. pick a network,
 *   2. paste its token (or pick a tracked site / Shopify app),
 *   3. for Pages and boards, pick which one from the list the token can see,
 *   4. we check it against the network and save it.
 */

export function ProviderLogo({ provider, size = 18, className }: { provider: Provider; size?: number; className?: string }) {
  if (!provider.logo) {
    return (
      <span
        className={cn("flex shrink-0 items-center justify-center rounded-[5px] text-white", className)}
        style={{ width: size, height: size, background: provider.color }}
      >
        {provider.group === "email" ? <MailIcon className="size-[70%]" /> : <WebIcon className="size-[70%]" />}
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- static brand SVGs
  return <img src={provider.logo} alt="" width={size} height={size} className={cn("shrink-0 object-contain", className)} />;
}

export function ChannelBar({
  workspaceId,
  connections,
  suggest = [],
}: {
  workspaceId: string;
  connections: PublicConnection[];
  suggest?: ProviderId[];
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {connections.map((c) => (
        <ConnectionButton key={c.id} conn={c} />
      ))}
      <ConnectDialog workspaceId={workspaceId} connections={connections} suggest={suggest} />
    </div>
  );
}

function ConnectionButton({ conn }: { conn: PublicConnection }) {
  const p = PROVIDERS[conn.provider];
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const broken = conn.status !== "connected";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="crm-btn crm-btn-secondary gap-2 pl-2.5 pr-3"
        title={`${p.name}: ${conn.label}`}
      >
        <ProviderLogo provider={p} size={18} />
        <span className="max-w-[10rem] truncate">{p.name}</span>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[0.6875rem] font-semibold",
            broken ? "bg-[#fdecec] text-[#b42318]" : "bg-[#e9f8ef] text-[#15803d]",
          )}
        >
          {broken ? <AlertIcon className="size-3" /> : <VerifiedIcon className="size-3" />}
          {broken ? "Check" : "Connected"}
        </span>
      </button>

      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setMsg(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2.5 text-[1.0625rem] font-semibold">
              <ProviderLogo provider={p} size={22} /> {p.name}
            </DialogTitle>
            <DialogDescription className="text-[0.8125rem] text-muted-foreground">{p.blurb}</DialogDescription>
          </DialogHeader>
          <dl className="divide-y divide-[var(--crm-line)] rounded-[10px] border border-border text-[0.875rem]">
            <Row label="Account">{conn.label}</Row>
            <Row label="Status">
              <span className={broken ? "font-medium text-[#b42318]" : "font-medium text-[#15803d]"}>{broken ? "Needs attention" : "Connected"}</span>
            </Row>
            {p.group === "social" ? (
              <Row label="Posting">{p.publish === "api" ? "Goes out by itself at the scheduled time" : "Reminder; you post it yourself"}</Row>
            ) : null}
            {typeof conn.config.subscribers === "number" ? <Row label="Subscribers">{conn.config.subscribers.toLocaleString("en-US")}</Row> : null}
            {typeof conn.config.followers === "number" ? <Row label="Followers">{conn.config.followers.toLocaleString("en-US")}</Row> : null}
          </dl>
          {conn.lastError ? <p className="rounded-[7px] bg-[#fdecec] px-3 py-2 text-[0.8125rem] text-[#b42318]">{conn.lastError}</p> : null}
          {msg ? <p role="status" className={cn("text-[0.8125rem]", msg.ok ? "text-[#15803d]" : "text-[#b42318]")}>{msg.text}</p> : null}
          <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--crm-line)] pt-4">
            <button
              type="button"
              disabled={pending}
              className="crm-btn crm-btn-danger mr-auto"
              onClick={() =>
                start(async () => {
                  const r = await disconnectAction(conn.id);
                  if (r.ok) {
                    setOpen(false);
                    router.refresh();
                  } else setMsg({ ok: false, text: r.message });
                })
              }
            >
              <UnlinkIcon /> Disconnect
            </button>
            {p.group === "social" || p.group === "email" ? (
              <button
                type="button"
                disabled={pending}
                className="crm-btn crm-btn-secondary"
                onClick={() =>
                  start(async () => {
                    const r = await testConnectionAction(conn.id);
                    setMsg({ ok: r.ok, text: r.message });
                    router.refresh();
                  })
                }
              >
                <ReloadIcon /> {pending ? "Checking…" : "Test connection"}
              </button>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-3.5 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right text-foreground">{children}</dd>
    </div>
  );
}

type Step = { kind: "pick" } | { kind: "form"; provider: ProviderId; manual?: boolean };

export function ConnectDialog({
  workspaceId,
  connections,
  suggest = [],
  label = "Connect",
}: {
  workspaceId: string;
  connections: PublicConnection[];
  suggest?: ProviderId[];
  label?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // Pinterest sends the user back here (?connect=pinterest) once they have pressed Allow.
  // Only the header button reopens the dialog (the empty-state button would open a second one).
  const target = label === "Connect" ? params.get("connect") : null;
  const resume = target === "pinterest" || target === "google" || target === "facebook" || target === "instagram" || target === "linkedin" || target === "x";
  const [open, setOpen] = useState(resume);
  const [step, setStep] = useState<Step>(resume ? { kind: "form", provider: target as ProviderId } : { kind: "pick" });
  const close = () => {
    setOpen(false);
    if (params.get("connect")) router.replace(pathname);
  };
  const all = Object.values(PROVIDERS);
  const ordered = [...all].sort((a, b) => Number(suggest.includes(b.id)) - Number(suggest.includes(a.id)));
  const connectedCount = (id: ProviderId) => connections.filter((c) => c.provider === id).length;

  return (
    <>
      <button type="button" onClick={() => { setStep({ kind: "pick" }); setOpen(true); }} className="crm-btn crm-btn-ghost border border-dashed border-[#cfcfc8] text-muted-foreground hover:text-foreground">
        <PlusIcon /> {label}
      </button>
      <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          {step.kind === "pick" ? (
            <>
              <DialogHeader>
                <DialogTitle className="text-[1.0625rem] font-semibold">Connect an account</DialogTitle>
                <DialogDescription className="text-[0.8125rem] text-muted-foreground">
                  Social accounts become places to post from the calendar. Websites and Shopify apps bring their numbers into this workspace. Email sends outreach and reads replies.
                </DialogDescription>
              </DialogHeader>
              {(["social", "data", "email"] as const).map((group) => (
                <section key={group}>
                  <h3 className="mb-2 text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-[var(--crm-faint)]">
                    {group === "social" ? "Post to" : group === "data" ? "Analytics" : "Email outreach"}
                  </h3>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {ordered
                      .filter((p) => p.group === group)
                      .map((p) => {
                        const n = connectedCount(p.id);
                        return (
                          <li key={p.id}>
                            <button
                              type="button"
                              onClick={() => setStep({ kind: "form", provider: p.id })}
                              className="crm-card flex w-full items-center gap-3 px-3 py-2.5 text-left transition-[transform,box-shadow] hover:-translate-y-px hover:shadow-[var(--crm-shadow-lift)]"
                            >
                              <ProviderLogo provider={p} size={26} />
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-1.5 text-[0.875rem] font-semibold">
                                  {p.name}
                                  {suggest.includes(p.id) && !n ? <span className="rounded-[5px] bg-[#fff1e9] px-1.5 text-[0.625rem] font-semibold text-[#b93f08]">Suggested</span> : null}
                                </span>
                                <span className="block truncate text-[0.75rem] text-muted-foreground">{n ? `${n} connected` : p.blurb}</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                  </ul>
                </section>
              ))}
            </>
          ) : step.provider === "pinterest" && !step.manual ? (
            <PinterestConnect
              workspaceId={workspaceId}
              provider={PROVIDERS.pinterest}
              resume={resume}
              error={params.get("pinterest_error")}
              onBack={() => setStep({ kind: "pick" })}
              onDone={close}
              onManual={() => setStep({ kind: "form", provider: "pinterest", manual: true })}
            />
          ) : (step.provider === "facebook" || step.provider === "instagram" || step.provider === "linkedin" || step.provider === "x") && !step.manual ? (
            <OAuthConnect
              key={step.provider}
              workspaceId={workspaceId}
              provider={PROVIDERS[step.provider]}
              resume={resume && target === step.provider}
              error={target === step.provider ? params.get("oauth_error") : null}
              onBack={() => setStep({ kind: "pick" })}
              onDone={close}
              onManual={() => setStep({ kind: "form", provider: step.provider, manual: true })}
            />
          ) : step.provider === "google" ? (
            <GoogleConnect
              workspaceId={workspaceId}
              provider={PROVIDERS.google}
              resume={resume}
              error={params.get("google_error")}
              onBack={() => setStep({ kind: "pick" })}
              onDone={close}
            />
          ) : step.provider === "website" ? (
            <WebsiteConnect
              workspaceId={workspaceId}
              provider={PROVIDERS.website}
              onBack={() => setStep({ kind: "pick" })}
              onDone={close}
            />
          ) : (
            <ConnectForm
              workspaceId={workspaceId}
              provider={PROVIDERS[step.provider]}
              onBack={() => setStep({ kind: "pick" })}
              onDone={close}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ConnectForm({
  workspaceId,
  provider: p,
  onBack,
  onDone,
}: {
  workspaceId: string;
  provider: Provider;
  onBack: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<{ id: string; label: string; hint?: string }[] | null>(null);
  const [selected, setSelected] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const picks = p.connect === "meta" || p.id === "pinterest" || p.connect === "internal" || p.id === "composio";
  const needLoad = picks && !options;

  const loadOptions = () =>
    start(async () => {
      setMsg(null);
      const r = await listAccountsAction(workspaceId, p.id, fields);
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      const list = r.data ?? [];
      setOptions(list);
      setSelected(list[0]?.id ?? "");
    });

  // Gmail through Composio: Google sign-in in a popup, then reload the list
  // and pick the account that was just added.
  const [waiting, setWaiting] = useState(false);
  const stopWait = useRef(false);
  const connectGmail = () =>
    start(async () => {
      setMsg(null);
      const before = new Set((options ?? []).map((o) => o.id));
      const link = await composioGmailLinkAction(workspaceId);
      if (!link.ok || !link.data) return setMsg({ ok: false, text: link.ok ? "No sign-in link." : link.message });
      const w = window.open(link.data.url, "composio-gmail", "width=520,height=700");
      if (!w) return setMsg({ ok: false, text: "The browser blocked the sign-in window. Allow pop-ups for this site and try again." });
      stopWait.current = false;
      setWaiting(true);
      // Google's pages cut the link to the popup (window.closed is not
      // readable), so watch for the new account on the server instead.
      const started = Date.now();
      let list: { id: string; label: string; hint?: string }[] = options ?? [];
      let added: (typeof list)[number] | undefined;
      while (!added && !stopWait.current && Date.now() - started < 4 * 60_000) {
        await new Promise((res) => setTimeout(res, 3000));
        const r = await listAccountsAction(workspaceId, p.id, fields);
        if (!r.ok) continue;
        list = r.data ?? [];
        added = list.find((o) => !before.has(o.id));
      }
      setWaiting(false);
      setOptions(list);
      setSelected(added?.id ?? list[0]?.id ?? "");
      setMsg(added ? { ok: true, text: `${added.label} is ready. Press Connect.` } : stopWait.current ? null : { ok: false, text: "No new Gmail account came back. If you finished signing in, pick it from the list." });
    });

  const save = () =>
    start(async () => {
      setMsg(null);
      const r = await connectAction(workspaceId, p.id, fields, picks ? selected : null);
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      setMsg({ ok: true, text: r.message });
      router.refresh();
      setTimeout(onDone, 700);
    });

  // Internal sources need no token: load the list straight away, once.
  const autoLoaded = useRef(false);
  useEffect(() => {
    if ((p.connect === "internal" || p.id === "composio") && !autoLoaded.current) {
      autoLoaded.current = true;
      loadOptions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on open
  }, []);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (needLoad) loadOptions();
        else save();
      }}
      className="space-y-4"
    >
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2.5 text-[1.0625rem] font-semibold">
          <ProviderLogo provider={p} size={24} /> Connect {p.name}
        </DialogTitle>
        <DialogDescription className="text-[0.8125rem] text-muted-foreground">
          {p.blurb}.{" "}
          {p.group === "social"
            ? p.publish === "api"
              ? "Scheduled posts go out by themselves."
              : "Posts stay as reminders; you post them yourself and tick them off."
            : p.group === "email"
              ? p.id === "smtp"
                ? "We log in once to check it, then store the app password encrypted. Nothing is sent until you press Send or turn on auto send."
                : "Pick the Gmail you send outreach from, or sign in with Google to add one. Nothing is sent until you press Send or turn on auto send."
              : "Its numbers show up under this workspace's Analytics tab."}
        </DialogDescription>
      </DialogHeader>

      {p.connectFields.map((f) => (
        <label key={f.name} className="block">
          <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">
            {f.label}
            {f.required ? <span className="text-[#dc3d43]"> *</span> : null}
          </span>
          <input
            name={f.name}
            type={f.type === "password" ? "password" : f.type === "url" ? "url" : f.type === "email" ? "email" : f.type === "number" ? "number" : "text"}
            autoComplete="off"
            required={f.required}
            placeholder={f.placeholder}
            value={fields[f.name] ?? ""}
            onChange={(e) => {
              setFields((s) => ({ ...s, [f.name]: e.target.value }));
              setOptions(null);
            }}
            className="crm-field"
          />
          {f.hint ? <span className="mt-1 block text-[0.75rem] text-muted-foreground">{f.hint}</span> : null}
        </label>
      ))}

      {p.help ? (
        <a href={p.help.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-[var(--crm-accent-ink)] hover:underline">
          {p.help.text} <ExternalLinkIcon className="size-3.5" />
        </a>
      ) : null}

      {options ? (
        <label className="block">
          <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">
            {p.id === "facebook" ? "Page" : p.id === "instagram" ? "Instagram account" : p.id === "pinterest" ? "Board" : p.id === "website" ? "Website" : p.id === "composio" ? "Gmail account" : "App"}
          </span>
          <select value={selected} onChange={(e) => setSelected(e.target.value)} className="crm-field">
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
                {o.hint ? ` · ${o.hint}` : ""}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {p.id === "composio" ? (
        <div className="flex flex-wrap items-center gap-2">
          {options && !options.length ? <span className="text-[0.8125rem] text-muted-foreground">No Gmail connected yet.</span> : null}
          <button type="button" disabled={pending} onClick={connectGmail} className="crm-btn crm-btn-secondary">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/google.svg" alt="" className="size-4" />
            {waiting ? "Waiting for Google…" : options && options.length ? "Add another Gmail" : "Sign in with Google"}
          </button>
          {waiting ? (
            <button type="button" onClick={() => (stopWait.current = true)} className="crm-btn crm-btn-ghost">
              Stop waiting
            </button>
          ) : null}
        </div>
      ) : null}

      {p.id === "shopify_app" ? (
        <p className="text-[0.75rem] text-muted-foreground">
          Not in the list?{" "}
          <a className="font-medium text-[var(--crm-accent-ink)] hover:underline" href="/dashboard/shopify">
            Add a Shopify app
          </a>
          , then come back.
        </p>
      ) : null}

      {msg ? (
        <p role="status" className={cn("rounded-[7px] px-3 py-2 text-[0.8125rem]", msg.ok ? "bg-[#e9f8ef] text-[#15803d]" : "bg-[#fdecec] text-[#b42318]")}>
          {msg.text}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--crm-line)] pt-4">
        <button type="button" onClick={onBack} className="crm-btn crm-btn-ghost mr-auto">
          Back
        </button>
        <button type="submit" disabled={pending || (!!options && !selected)} className="crm-btn crm-btn-primary">
          {pending ? "Checking…" : needLoad ? (p.connect === "meta" ? "Find my pages" : p.id === "pinterest" ? "Find my boards" : p.id === "composio" ? "Find my Gmail accounts" : "Load") : picks ? "Connect" : "Test & connect"}
        </button>
      </div>
    </form>
  );
}
