import "server-only";

import {
  addOutreachEvent,
  claimManualSend,
  countPipelineSendsSince,
  createOutreach,
  findWorkspace,
  getOutreachById,
  lastTouches,
  listManualFollowupCandidates,
  listOptOuts,
  listOutreachEvents,
  listOutreachPage,
  logActivity,
  updateOutreach,
  type ConnectionRow,
  type OutreachTrackerRow,
} from "@kit/database";

import { logProspectEvent, setProspectStatus, who } from "@/lib/crm/outreach";
import { CrmError } from "@/lib/crm/service";
import { GOFITMENT_FACTS, PREVIEW_FACT, TEMPLATES } from "@/lib/leads/fit";
import { askJson, renderDraft, type StoredDraft } from "@/lib/leads/qualify";

import { textOf } from "./composio";
import { MailError, mailboxesOf, readMail, sendMail, sendReply, type Sender } from "./mailbox";
import {
  KIND_LABEL,
  ManualFollowupSchema,
  SIGNATURE,
  WINBACK_DAILY_CAP,
  isEnglish,
  isManualFlow,
  kindOf,
  manualDraftProblems,
  manualFactsSystem,
  manualFollowupDue,
  manualFollowupSystem,
  optOutScopeFor,
  suppressionHit,
  textToHtml,
  winbackBlocker,
  without,
  hostOf,
  type ManualKind,
  type OptOutScope,
  type ProspectKind,
} from "./manual-rules";
import { SafetySchema, bouncedAddresses } from "./rules";

/**
 * Hand-written mails (Hermes over MCP, or Arif in the prospect sheet),
 * win-back prospects and "do not contact". Rules in manual-rules.ts.
 * Nothing here sends by itself: a hand-written draft waits for Arif (or an
 * outreach:send key for cold leads), win-backs go only on Arif's click.
 */

type By = "owner" | "mcp" | "pipeline";
type SentInfo = { at?: string; threadId?: string | null; subject?: string; messageId?: string };

export type ManualDraft = {
  kind: ManualKind;
  subject: string | null;
  body: string;
  language: string;
  problems: string[];
  facts: { ok: boolean; issues: string[]; model?: string } | null;
  at: string;
  by: By;
  threaded: boolean;
  failed?: string;
};

type Data = Record<string, unknown> & {
  kind?: string;
  optOut?: boolean;
  bounced?: boolean;
  draft?: StoredDraft & { manual?: boolean };
  manual?: ManualDraft;
  manualSending?: string;
  manualDraftedFor?: string;
  manualDraftTriedAt?: string;
  sent?: SentInfo;
  preview?: { url?: string | null };
};

const dataOf = (p: OutreachTrackerRow) => (p.leadData ?? {}) as Data;
const SOURCE_OF: Record<By, "manual" | "mcp" | "pipeline"> = { owner: "manual", mcp: "mcp", pipeline: "pipeline" };
const WHO_WROTE: Record<By, string> = { owner: "you", mcp: "Hermes", pipeline: "the CRM (AI)" };

async function need(userId: string, id: string): Promise<OutreachTrackerRow> {
  const p = await getOutreachById(id, userId);
  if (!p) throw new CrmError("No prospect with that id.");
  return p;
}

/** Why this address or store must not be mailed (any "do not contact"), or null. */
export async function suppressedReason(userId: string, email: string | null, website: string | null): Promise<string | null> {
  return suppressionHit({ email, website }, await listOptOuts(userId));
}

// ─── Hand-written drafts ─────────────────────────────────────────────

export type DraftSetInput = { kind?: ManualKind; subject?: string | null; body: string; language?: string };
export type DraftSetResult = { ok: boolean; message: string; kind: ManualKind; problems: string[] };

/**
 * Saves a hand-written first mail or follow-up on a prospect, after the
 * same rules as AI drafts (and a facts check by the free LLM for any
 * language other than English). A first mail lands at "Check by hand" in
 * the normal draft flow; a follow-up waits in the sheet. Never sends.
 */
export async function setManualDraft(userId: string, id: string, input: DraftSetInput, by: By): Promise<DraftSetResult> {
  const p = await need(userId, id);
  const d = dataOf(p);
  if (!p.workspaceId) throw new CrmError("This prospect has no workspace, so there is no mailbox to send from. Move it into a workspace first.");
  if (d.optOut) throw new CrmError("This store asked not to be contacted. No draft is kept.");
  const sup = await suppressedReason(userId, p.contactEmail, p.website);
  if (sup) throw new CrmError(`Not saved: ${sup}.`);
  const kind: ManualKind = input.kind ?? (p.status === "draft" ? "first" : "followup");
  if (kind === "first" && p.status !== "draft") throw new CrmError("This store was already contacted: write a follow-up (kind followup) instead.");
  if (kind === "first" && ["sending", "sent"].includes(p.leadStage ?? "")) throw new CrmError("The first mail is being sent or was sent already.");
  if (p.status === "lost") throw new CrmError("This prospect is Lost (they said no, bounced or asked to stop): no more mail. Change its status first if that was a mistake.");
  if (kind === "followup" && p.status === "draft") throw new CrmError("Nothing was sent to this store yet: write the first mail (kind first).");
  if (kind === "followup" && d.manualSending) throw new CrmError("A follow-up is being sent right now. Look in the history before writing another.");

  const body = input.body.replace(/\r\n/g, "\n").trim();
  const subject = input.subject?.trim() || null;
  const language = (input.language ?? "en").trim();
  const winback = kindOf(d) === "winback";
  const previewUrl = d.preview?.url ?? null;
  const threaded = kind === "followup" && !!d.sent?.threadId;
  const problems = manualDraftProblems({ kind, subject, body, language, winback, previewUrl, threaded });

  // The word rules read English only: a facts check by the free LLM for every
  // other language (and for drafts the AI wrote), and when possible for English.
  let facts: ManualDraft["facts"] = null;
  const mustCheck = !isEnglish(language) || by === "pipeline";
  if (!problems.length) {
    const factList = previewUrl && body.includes(previewUrl) ? [...GOFITMENT_FACTS, PREVIEW_FACT] : [...GOFITMENT_FACTS];
    const v = await askJson(manualFactsSystem(factList, { language, kind, winback }), `Store: ${who(p)} (${p.website ?? "no site"})\nSubject: ${subject ?? "(a reply in the earlier thread)"}\n\nEmail:\n"""${body}"""`, SafetySchema, 0);
    if (v.ok) {
      facts = { ok: v.data.ok, issues: v.data.issues, model: v.model };
      if (!v.data.ok) problems.push(...(v.data.issues.length ? v.data.issues.map((i) => `facts check: ${i}`) : ["facts check said no"]));
    } else if (mustCheck) problems.push(`the facts check did not answer (${v.error}); save it again to retry`);
  }

  const at = new Date().toISOString();
  const fresh = await need(userId, id);
  const base = dataOf(fresh);
  if (kind === "first") {
    const rendered = await renderDraft({ subject: subject ?? "", body, heading: null }, "letter");
    const draft: StoredDraft & Record<string, unknown> = {
      subject: subject ?? "",
      body,
      heading: null,
      template: "letter",
      templateName: TEMPLATES.letter.name,
      html: rendered.html,
      renderError: rendered.error,
      problems,
      at,
      model: by === "pipeline" ? "ai" : "hand-written",
      editedByOwner: true,
      previewUrl: previewUrl && body.includes(previewUrl) ? previewUrl : null,
      manual: true,
      language,
      facts,
      by,
    };
    await updateOutreach(id, userId, { leadStage: "check", leadData: { ...base, draft, language } });
  } else {
    const manual: ManualDraft = { kind, subject, body, language, problems, facts, at, by, threaded };
    await updateOutreach(id, userId, { leadData: { ...base, manual, language } });
  }
  await addOutreachEvent({
    userId,
    outreachId: id,
    kind: "note",
    subject: `${kind === "first" ? "First mail" : "Follow-up"} drafted by ${WHO_WROTE[by]}${isEnglish(language) ? "" : ` (${language})`}`,
    body: problems.length ? `Needs a fix before it can go: ${problems.join("; ")}.` : `Waiting for Arif${winback ? " (win-back: only his Send click sends it)" : ""}. Nothing was sent.`,
    source: SOURCE_OF[by],
  });
  const where = kind === "first" ? "the draft (Check by hand)" : "the follow-up draft in the prospect sheet";
  return {
    ok: true,
    kind,
    problems,
    message: problems.length ? `Saved as ${where}, but it needs a fix before it can be sent: ${problems.join("; ")}.` : `Saved as ${where}. Nothing was sent${winback ? "; a win-back goes only when Arif presses Send" : ""}.`,
  };
}

/** Drops the waiting hand-written follow-up (the first-mail draft is rejected in the draft section instead). */
export async function discardManualDraft(userId: string, id: string, by: By): Promise<{ ok: boolean; message: string }> {
  const p = await need(userId, id);
  const d = dataOf(p);
  if (!d.manual) return { ok: false, message: "No hand-written follow-up waiting." };
  if (d.manualSending) return { ok: false, message: "It is being sent right now." };
  await updateOutreach(id, userId, { leadData: { ...without(d, "manual"), manualDraftedFor: p.nextFollowUpAt?.toISOString() ?? d.manualDraftedFor } });
  await addOutreachEvent({ userId, outreachId: id, kind: "note", subject: "Follow-up draft discarded", body: null, source: SOURCE_OF[by] });
  return { ok: true, message: "Follow-up draft discarded." };
}

/** Did they (or a bounce) write since? Checked in the inbox right before a follow-up goes. */
export async function inboxHasAnswer(p: OutreachTrackerRow, s: Sender, reader: ConnectionRow, threadId: string | null): Promise<boolean> {
  const domain = p.contactEmail!.split("@")[1] ?? "";
  const inbox = await readMail(reader, `(from:${p.contactEmail} OR from:${domain} OR from:mailer-daemon OR from:postmaster) newer_than:60d`, 10);
  const own = s.email.toLowerCase();
  return inbox.some((m) => {
    const from = m.sender.toLowerCase();
    if (from.includes(own)) return false;
    if (/mailer-daemon|postmaster/.test(from)) return bouncedAddresses(`${m.subject}\n${textOf(m)}`, [p.contactEmail!]).length > 0;
    return (!!threadId && m.threadId === threadId) || from.includes(`@${domain.toLowerCase()}`);
  });
}

/** Is there room under this prospect's cap (cold: the workspace's daily cap; win-back: 3 a day)? */
export async function capProblem(userId: string, workspaceId: string, kind: ProspectKind, coldCap: number): Promise<string | null> {
  const since = new Date(Date.now() - 24 * 3600_000);
  const cap = kind === "winback" ? WINBACK_DAILY_CAP : coldCap;
  const sent = await countPipelineSendsSince(userId, workspaceId, since, kind);
  return sent >= cap ? `the ${kind === "winback" ? "win-back" : "daily"} limit (${cap} in 24 hours) is reached` : null;
}

/**
 * Sends the waiting hand-written follow-up: in the first mail's thread when
 * the CRM knows it, else as a new mail with its own subject (the CRM then
 * keeps that thread for the next one and for reply sync).
 */
export async function sendManualFollowup(userId: string, id: string, by: "owner" | "mcp"): Promise<{ ok: boolean; message: string }> {
  const p = await need(userId, id);
  const d = dataOf(p);
  const m = d.manual;
  if (!m) return { ok: false, message: "No hand-written follow-up waiting for this prospect." };
  const kind = kindOf(d);
  const blockers: string[] = [];
  const wb = winbackBlocker(kind, by);
  if (wb) blockers.push(wb);
  if (!p.contactEmail) blockers.push("no email address");
  if (d.optOut) blockers.push("asked not to be contacted");
  if (m.problems.length) blockers.push(`draft needs a fix (${m.problems.join("; ")})`);
  if (d.manualSending) blockers.push("it is being sent already");
  if (!p.workspaceId) blockers.push("no workspace, so no mailbox");
  if (blockers.length) return { ok: false, message: `Not sent: ${blockers.join("; ")}.` };
  const sup = await suppressedReason(userId, p.contactEmail, p.website);
  if (sup) return { ok: false, message: `Not sent: ${sup}.` };
  const boxes = await mailboxesOf(userId, p.workspaceId!);
  const s = boxes.sender;
  if (!s) return { ok: false, message: "No email is connected to this workspace. Connect one (Connect → Email outreach) first." };
  const cap = await capProblem(userId, p.workspaceId!, kind, s.settings.dailyCap);
  if (cap) return { ok: false, message: `Not sent: ${cap}.` };
  const thread = d.sent?.threadId ?? null;
  if (boxes.reader) {
    try {
      if (await inboxHasAnswer(p, s, boxes.reader, thread)) return { ok: false, message: "Held: there is mail from this store (or a bounce) in the inbox. Read it first; the reply check will file it." };
    } catch (err) {
      return { ok: false, message: `Held: could not check the inbox first (${(err as Error).message?.slice(0, 120)}).` };
    }
  }
  const claimed = await claimManualSend(userId, id, m.at);
  if (!claimed) return { ok: false, message: "It changed meanwhile, or it is being sent. Refresh." };

  const text = `${m.body}\n\n${SIGNATURE}`;
  try {
    const r = thread
      ? await sendReply(s, { to: p.contactEmail!, subject: d.sent?.subject ?? m.subject ?? "", text, threadId: thread })
      : await sendMail(s, { to: p.contactEmail!, subject: m.subject!, html: textToHtml(text), text });
    await logProspectEvent(userId, id, { kind: "followup", subject: thread ? `Follow-up (reply to "${d.sent?.subject ?? m.subject ?? ""}")` : m.subject!, body: m.body, externalId: `send:${r.messageId}`.slice(0, 200), nextFollowUpDays: 7 }, by === "mcp" ? "mcp" : "manual");
    const fresh = dataOf(await need(userId, id));
    await updateOutreach(id, userId, {
      leadData: { ...without(fresh, "manual", "manualSending"), sent: d.sent?.threadId ? d.sent : { at: new Date().toISOString(), via: s.via, from: s.email, by, messageId: r.messageId, threadId: r.threadId, verified: r.verified, subject: m.subject } },
    });
    if (!r.verified) await addOutreachEvent({ userId, outreachId: id, kind: "note", subject: "Send not confirmed", body: `The mailbox took the mail but did not confirm it was sent. Look in the Sent folder of ${s.email}.`, source: "pipeline" });
    await logActivity({ userId, workspaceId: p.workspaceId, kind: "outreach_event", summary: `${kind === "winback" ? "Win-back" : "Hand-written"} follow-up to ${who(p)}`, source: by === "mcp" ? "mcp" : "manual" });
    return { ok: true, message: `Sent to ${p.contactEmail} from ${s.email}${thread ? " in the first mail's thread" : " as a new mail"}${r.verified ? "" : " (not confirmed yet)"}.` };
  } catch (err) {
    const msg = err instanceof MailError ? err.message : String((err as Error)?.message ?? err).slice(0, 300);
    const fresh = dataOf(await need(userId, id));
    await updateOutreach(id, userId, { leadData: { ...without(fresh, "manualSending"), manual: { ...m, failed: msg } } });
    await addOutreachEvent({ userId, outreachId: id, kind: "note", subject: "Follow-up failed", body: `${msg}\nNothing was sent. Check the mailbox, then press Send again.`, source: "pipeline" });
    return { ok: false, message: `Sending failed: ${msg}` };
  }
}

// ─── Follow-up drafts for manual prospects (P3) ──────────────────────

/**
 * Contacted manual prospects (added by hand or over MCP, and win-backs)
 * whose follow-up day has come get a follow-up DRAFT for Arif, in the
 * language of the earlier mail, checked like any hand-written draft. A
 * note in the history is the reminder. Nothing is sent. A few per run.
 */
export async function draftManualFollowups(userId: string, workspaceId: string, now = new Date(), limit = 2): Promise<number> {
  const rows = await listManualFollowupCandidates(userId, workspaceId, 20);
  if (!rows.length) return 0;
  const touches = await lastTouches(userId, rows.map((r) => r.id));
  let written = 0;
  for (const p of rows) {
    if (written >= limit) break;
    const d = dataOf(p);
    const due = manualFollowupDue(
      {
        status: p.status,
        manualFlow: isManualFlow(d),
        hasEmail: !!p.contactEmail,
        nextFollowUpAt: p.nextFollowUpAt,
        followUps: p.followUpCount ?? 0,
        replied: !!touches.get(p.id)?.replied,
        optOut: d.optOut === true,
        bounced: d.bounced === true,
        pendingDraft: !!d.manual,
        draftedFor: d.manualDraftedFor ?? null,
        triedAt: d.manualDraftTriedAt ? new Date(d.manualDraftTriedAt) : null,
      },
      now,
    );
    if (!due || (await suppressedReason(userId, p.contactEmail, p.website))) continue;
    const dueIso = p.nextFollowUpAt!.toISOString();
    const earlier = (await listOutreachEvents(userId, p.id)).filter((e) => e.direction === "out" && (e.kind === "sent" || e.kind === "followup") && e.body?.trim()).sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];
    if (!earlier) {
      await updateOutreach(p.id, userId, { leadData: { ...d, manualDraftedFor: dueIso } });
      await addOutreachEvent({ userId, outreachId: p.id, kind: "note", subject: "Follow-up due", body: "The follow-up day has come, but the earlier mail's text is not in the history, so no draft was written. Write it by hand.", source: "pipeline", externalId: `manual-due:${dueIso}` });
      continue;
    }
    written += 1;
    const winback = kindOf(d) === "winback";
    const threaded = !!d.sent?.threadId;
    const step = (p.followUpCount ?? 0) + 1;
    const r = await askJson(
      manualFollowupSystem(GOFITMENT_FACTS, step, { winback, threaded }),
      `Store: ${who(p)} (${p.website ?? "no site"})\nEarlier email${earlier.subject ? ` (subject: ${earlier.subject})` : ""}:\n"""${earlier.body!.slice(0, 1800)}"""\nWrite follow-up ${step}.`,
      ManualFollowupSchema,
      0.4,
    );
    if (!r.ok) {
      await updateOutreach(p.id, userId, { leadData: { ...d, manualDraftTriedAt: now.toISOString() } });
      continue;
    }
    const res = await setManualDraft(userId, p.id, { kind: "followup", subject: r.data.subject ?? (threaded ? null : earlier.subject ? `Re: ${earlier.subject}`.slice(0, 90) : null), body: r.data.body, language: r.data.language }, "pipeline").catch(() => null);
    const fresh = dataOf(await need(userId, p.id));
    await updateOutreach(p.id, userId, { leadData: { ...fresh, manualDraftedFor: dueIso, manualDraftTriedAt: now.toISOString() } });
    if (res) {
      await addOutreachEvent({
        userId,
        outreachId: p.id,
        kind: "note",
        subject: `Follow-up ${step} draft ready for you`,
        body: `${res.problems.length ? `It needs a fix first: ${res.problems.join("; ")}. ` : ""}Open the prospect to read, edit and send it${winback ? " (win-back: only your Send click sends it)" : ""}. Nothing was sent.`,
        source: "pipeline",
        externalId: `manual-ready:${dueIso}`,
      });
    }
  }
  return written;
}

// ─── Do not contact, prospect type ───────────────────────────────────

export type OptOutInput = { id?: string; email?: string; workspace?: string; scope?: OptOutScope; reason: string };

/**
 * "Do not contact": stops every future mail to this address, and to the
 * whole company domain and store (unless it is a free mailbox). Works on a
 * prospect, or on an address with no prospect yet (a record is made so the
 * block holds). Marks the prospect Lost and drops any waiting draft.
 */
export async function optOut(userId: string, input: OptOutInput, by: By): Promise<{ ok: boolean; message: string; id: string }> {
  let p: OutreachTrackerRow | null = null;
  if (input.id) p = await need(userId, input.id);
  else if (input.email) {
    const email = input.email.trim().toLowerCase();
    const ws = input.workspace ? await findWorkspace(userId, input.workspace) : null;
    if (input.workspace && !ws) throw new CrmError(`No workspace "${input.workspace}".`);
    const same = await listOutreachPage(userId, { scope: ws?.id ?? null, q: email, limit: 5 });
    p = same.rows.find((r) => r.contactEmail?.toLowerCase() === email) ?? null;
    if (!p) {
      p = await createOutreach({ userId, workspaceId: ws?.id ?? null, contactEmail: email, companyName: email.split("@")[1] ?? email, status: "lost", source: "do-not-contact", channel: "email", priority: "low" });
      await logActivity({ userId, workspaceId: ws?.id ?? null, kind: "outreach_added", summary: `Do not contact: ${email}`, source: by === "mcp" ? "mcp" : "manual" });
    }
  } else throw new CrmError("Give a prospect id, or an email (with its workspace).");

  const scope = optOutScopeFor(p.contactEmail, p.website, input.scope ?? "domain");
  if (p.status !== "lost") await setProspectStatus(userId, p.id, "lost", { source: SOURCE_OF[by], note: `Do not contact: ${input.reason}` });
  const fresh = await need(userId, p.id);
  const rest = without(dataOf(fresh), "manual", "manualSending");
  const stage = ["drafted", "approved", "check", "send_failed", "sent", "hold", "away", "fit_no_email"].includes(fresh.leadStage ?? "") ? "ended" : fresh.leadStage;
  await updateOutreach(p.id, userId, { leadStage: stage, nextFollowUpAt: null, leadData: { ...rest, optOut: true, optOutScope: scope, optOutAt: new Date().toISOString(), optOutReason: input.reason, ended: "unsubscribe" } });
  const places = [...new Set([p.contactEmail?.split("@")[1], hostOf(p.website)].filter(Boolean))];
  const what = scope === "domain" ? `${p.contactEmail ?? "this store"} and everyone at ${places.join(" / ")}` : (p.contactEmail ?? "this prospect");
  await addOutreachEvent({ userId, outreachId: p.id, kind: "note", subject: "Do not contact", body: `${input.reason}\nNo mail goes to ${what} again, from any prospect.`, source: SOURCE_OF[by] });
  return { ok: true, id: p.id, message: `Done: no mail goes to ${what} again.` };
}

/** Cold lead or win-back (installed the app before). */
export async function setProspectKind(userId: string, id: string, kind: ProspectKind, note: string | undefined, by: By): Promise<{ ok: boolean; message: string }> {
  const p = await need(userId, id);
  const d = dataOf(p);
  if (kindOf(d) === kind) return { ok: true, message: `Already ${KIND_LABEL[kind]}.` };
  const rest = without(d, "kind");
  await updateOutreach(id, userId, { leadData: kind === "winback" ? { ...rest, kind } : rest });
  await addOutreachEvent({
    userId,
    outreachId: id,
    kind: "note",
    subject: `Marked as ${KIND_LABEL[kind]}`,
    body: [note, kind === "winback" ? `Win-back: mailed only when Arif presses Send, up to ${WINBACK_DAILY_CAP} a day (not counted in the cold limit). Its follow-ups are drafts for him.` : null].filter(Boolean).join("\n") || null,
    source: SOURCE_OF[by],
  });
  return { ok: true, message: `Marked as ${KIND_LABEL[kind]}.` };
}
