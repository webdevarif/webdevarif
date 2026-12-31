import "server-only";

import {
  addOutreachEvent,
  addressAlreadyUsed,
  claimForFollowup,
  claimForSend,
  countPipelineSendsSince,
  getOutreachById,
  lastPipelineSendAt,
  lastTouches,
  listFollowupCandidates,
  listSendQueue,
  logActivity,
  outreachDayCounts,
  patchConnectionConfig,
  recentSendOutcomes,
  updateOutreach,
  type ConnectionRow,
  type OutreachTrackerRow,
} from "@kit/database";

import { logProspectEvent, setProspectStatus, who } from "@/lib/crm/outreach";
import { GOFITMENT_FACTS, PREVIEW_FACT, previewLinkIn, type Situation } from "@/lib/leads/fit";
import { ensurePreview, previewWorthy } from "@/lib/leads/preview";
import { askJson } from "@/lib/leads/qualify";

import { textOf } from "./composio";
import { MailError, allMailboxes, mailboxProblem, mailboxesOf, readMail, sendMail, sendReply, type Sender } from "./mailbox";
import { capProblem, draftManualFollowups, suppressedReason } from "./manual";
import { kindOf, winbackBlocker } from "./manual-rules";
import {
  FOLLOWUP_DAYS,
  FollowupSchema,
  GHOST_AFTER_DAYS,
  MIN_GAP_MINUTES,
  SafetySchema,
  followupProblems,
  followupState,
  followupSystem,
  guardVerdict,
  daemonHolds,
  inRecipientWindow,
  safetySystem,
  sendBlockers,
  sendableStages,
  type SendCandidate,
} from "./rules";
import { lessonsBlock, lessonsOf } from "./learning";
import { mailHostOf } from "./mx";

/**
 * Step 4: sending. The Send button, the MCP tool and the automatic sender
 * all come through sendProspect, so the same checks apply to every mail:
 * a connected mailbox, a clean rendered draft, an address never used
 * before, nobody who asked to be left alone, and the workspace's 24-hour cap.
 */

type By = "owner" | "mcp" | "auto";
type Lead = { fit?: { fit: string; score: number }; draft?: { subject: string; body: string; html: string | null; problems?: string[] }; optOut?: boolean; situation?: Situation };

const candidate = (p: OutreachTrackerRow): SendCandidate => {
  const d = (p.leadData ?? {}) as Lead;
  return {
    email: p.contactEmail,
    stage: p.leadStage,
    status: p.status,
    optOut: d.optOut === true,
    draft: d.draft ? { subject: d.draft.subject, body: d.draft.body, html: d.draft.html, problems: d.draft.problems ?? [] } : null,
    fit: d.fit ? { fit: d.fit.fit, score: Number(d.fit.score) } : null,
  };
};

export type SendResult = { ok: boolean; message: string };

export async function sendProspect(userId: string, id: string, by: By, sender?: Sender): Promise<SendResult> {
  const p = await getOutreachById(id, userId);
  if (!p) return { ok: false, message: "No prospect with that id." };
  if (!p.workspaceId) return { ok: false, message: "This prospect has no workspace, so there is no mailbox to send from." };
  const s = sender ?? (await mailboxesOf(userId, p.workspaceId)).sender;
  if (!s) return { ok: false, message: "No email is connected to this workspace. Connect one (Connect → Email outreach) first." };

  const c = candidate(p);
  const kind = kindOf(p.leadData);
  const blockers = sendBlockers(c, by, s.settings.mode);
  const wb = winbackBlocker(kind, by);
  if (wb) blockers.unshift(wb);
  if (!blockers.length) {
    const sup = await suppressedReason(userId, c.email, p.website);
    if (sup) blockers.push(sup);
  }
  // A win-back store installed the app (consent route): an earlier CRM row for the same store does not block it.
  if (!blockers.length && kind === "cold" && (await addressAlreadyUsed(userId, c.email!, p.id, p.website))) blockers.push("this store or address was already contacted from another prospect");
  // The address's domain must be able to receive mail (real MX record), checked right before the first mail.
  if (!blockers.length && c.email) {
    const host = await mailHostOf(c.email);
    if (!host.ok) {
      blockers.push(host.reason);
      if (!host.transient && !(p.leadData as { noMx?: boolean } | null)?.noMx) {
        await updateOutreach(p.id, userId, { leadData: { ...((p.leadData ?? {}) as object), noMx: true } });
        await addOutreachEvent({ userId, outreachId: p.id, kind: "note", subject: "Domain cannot receive mail", body: `${host.reason}. Find another address for this store.`, source: "pipeline", externalId: `nomx:${p.id}:${c.email.toLowerCase()}` });
      }
    }
  }
  if (!blockers.length) {
    const cap = await capProblem(userId, p.workspaceId, kind, s.settings.dailyCap);
    if (cap) blockers.push(cap);
  }
  if (blockers.length) return { ok: false, message: `Not sent: ${blockers.join("; ")}.` };

  // Nobody read an auto-mode draft: a second free-LLM pass checks it first.
  if (by === "auto" && p.leadStage === "drafted") {
    const facts = previewLinkIn(c.draft!.body) ? [...GOFITMENT_FACTS, PREVIEW_FACT] : GOFITMENT_FACTS;
    const verdict = await askJson(safetySystem(facts, lessonsBlock(lessonsOf(s.conn.config as Record<string, unknown>), 8)), `Store: ${who(p)} (${p.website ?? "no site"})\nSubject: ${c.draft!.subject}\n\nEmail:\n"""${c.draft!.body}"""`, SafetySchema, 0);
    if (!verdict.ok || !verdict.data.ok) {
      const why = verdict.ok ? verdict.data.issues.join("; ") || "no reason given" : `the check did not answer (${verdict.error})`;
      await updateOutreach(p.id, userId, { leadStage: "check" });
      await addOutreachEvent({ userId, outreachId: p.id, kind: "note", subject: "Held back from auto send", body: `The AI safety check stopped this draft: ${why}. Read it, then Send or Edit.`, source: "pipeline" });
      return { ok: false, message: `Held for you: ${why}.` };
    }
  }

  const from = p.leadStage!;
  const claimed = await claimForSend(userId, p.id, sendableStages(by, s.settings.mode));
  if (!claimed) return { ok: false, message: "It is already being sent, or it changed. Refresh." };

  try {
    const r = await sendMail(s, { to: c.email!, subject: c.draft!.subject, html: c.draft!.html!, text: c.draft!.body });
    await logProspectEvent(userId, p.id, { kind: "sent", subject: c.draft!.subject, body: c.draft!.body, externalId: `send:${r.messageId}`.slice(0, 200), nextFollowUpDays: FOLLOWUP_DAYS[0] }, by === "mcp" ? "mcp" : "pipeline");
    const fresh = await getOutreachById(p.id, userId);
    await updateOutreach(p.id, userId, {
      leadStage: "sent",
      leadData: { ...((fresh?.leadData ?? p.leadData) as object), sent: { at: new Date().toISOString(), via: s.via, from: s.email, by, messageId: r.messageId, threadId: r.threadId, verified: r.verified, subject: c.draft!.subject } },
    });
    if (!r.verified) {
      await addOutreachEvent({ userId, outreachId: p.id, kind: "note", subject: "Send not confirmed", body: `The mailbox took the mail but did not confirm it was sent${s.via === "composio" ? " (not found in Gmail Sent)" : ""}. Look in the Sent folder of ${s.email}.`, source: "pipeline" });
    }
    await patchConnectionConfig(s.conn.id, { failuresInRow: 0, ...(by === "auto" ? { holdsInRow: 0 } : {}) });
    return { ok: true, message: `Sent to ${c.email} from ${s.email}${r.verified ? "" : " (not confirmed yet)"}.` };
  } catch (err) {
    const msg = err instanceof MailError ? err.message : String((err as Error)?.message ?? err).slice(0, 300);
    await updateOutreach(p.id, userId, { leadStage: "send_failed" });
    await addOutreachEvent({ userId, outreachId: p.id, kind: "note", subject: "Sending failed", body: `${msg}\nIt was at "${from}". Check the mailbox, then press Send again.`, source: "pipeline" });
    await patchConnectionConfig(s.conn.id, { failuresInRow: Number((s.conn.config as { failuresInRow?: number }).failuresInRow ?? 0) + 1 });
    return { ok: false, message: `Sending failed: ${msg}` };
  }
}

// ─── Follow-ups ───────────────────────────────────────────────────────

type SentInfo = { threadId?: string | null; subject?: string; messageId?: string };

/**
 * Follow-up number `step` for a contacted prospect with no answer: written
 * by the free LLM, checked by rules and a second AI pass, sent as a reply in
 * the first mail's thread. Claimed with one conditional update, so it can
 * never go twice.
 */
export async function sendFollowup(p: OutreachTrackerRow, step: number, s: Sender, reader: ConnectionRow | null): Promise<SendResult> {
  const d = (p.leadData ?? {}) as Lead & { sent?: SentInfo };
  const thread = d.sent?.threadId;
  if (!p.contactEmail || !thread) return { ok: false, message: "No email or thread for this prospect." };
  const sup = await suppressedReason(p.userId, p.contactEmail, p.website);
  if (sup) {
    await updateOutreach(p.id, p.userId, { nextFollowUpAt: null, leadStage: "ended" });
    return { ok: false, message: `Not sent: ${sup}.` };
  }
  if (kindOf(p.leadData) === "winback") return { ok: false, message: "Not sent: win-back follow-ups are drafts for Arif, never automatic." };
  // Replies are synced every few hours: look in the inbox right now so a
  // follow-up never goes to someone who has just answered or bounced.
  if (!reader) return { ok: false, message: "Held: no inbox connected to check for an answer first (connect Gmail through Composio)." };
  try {
    const domain = p.contactEmail.split("@")[1] ?? "";
    const inbox = await readMail(reader, `(from:${p.contactEmail} OR from:${domain} OR from:mailer-daemon OR from:postmaster) newer_than:60d`, 10);
    const own = s.email.toLowerCase();
    const theirs = inbox.filter((m) => {
      const from = m.sender.toLowerCase();
      if (from.includes(own)) return false;
      const isBounce = /mailer-daemon|postmaster/.test(from);
      return isBounce ? daemonHolds(m.subject, textOf(m), p.contactEmail!, new Date(m.messageTimestamp)) : m.threadId === thread || from.includes(`@${domain.toLowerCase()}`);
    });
    if (theirs.length) {
      await addOutreachEvent({ userId: p.userId, outreachId: p.id, kind: "note", subject: "Follow-up stopped", body: `Follow-up ${step} was not sent: there is mail from ${p.contactEmail} (or a bounce) in the inbox. The reply check will file it.`, source: "pipeline", externalId: `fustop:${p.id}:${step}` });
      await updateOutreach(p.id, p.userId, { nextFollowUpAt: null });
      return { ok: false, message: "Held: they wrote back or the mail bounced; the reply check will file it." };
    }
  } catch (err) {
    return { ok: false, message: `Held: could not check the inbox first (${(err as Error).message?.slice(0, 120)}).` };
  }

  // Stores we had a reason to write to get their personal preview with the first follow-up.
  const firstBody = d.draft?.body ?? "";
  const inFirst = previewLinkIn(firstBody);
  const previewUrl = inFirst ?? (previewWorthy(d.situation) ? await ensurePreview(p).catch(() => null) : null);
  const preview = previewUrl ? { url: previewUrl, inFirstEmail: !!inFirst } : null;
  const facts = preview ? [...GOFITMENT_FACTS, PREVIEW_FACT] : GOFITMENT_FACTS;
  const r = await askJson(followupSystem(facts, step, preview), `Store: ${who(p)}\nFirst email subject: ${d.sent?.subject ?? d.draft?.subject ?? ""}\nFirst email:\n"""${firstBody.slice(0, 1500)}"""\nWrite follow-up ${step}.`, FollowupSchema, 0.4);
  const body = r.ok ? r.data.body.trim() : "";
  const problems = r.ok ? followupProblems(body, previewUrl, step === 1 && !!preview && !preview.inFirstEmail) : [`the AI did not answer (${r.error})`];
  if (!problems.length) {
    const v = await askJson(safetySystem(facts), `Store: ${who(p)} (${p.website ?? "no site"})\nThis is follow-up ${step}, a reply in an existing thread.\n\nEmail:\n"""${body}"""`, SafetySchema, 0);
    if (!v.ok) problems.push(`safety check did not answer (${v.error})`);
    else if (!v.data.ok) problems.push(...(v.data.issues.length ? v.data.issues : ["safety check said no"]));
  }
  if (problems.length) {
    await addOutreachEvent({ userId: p.userId, outreachId: p.id, kind: "note", subject: "Follow-up held back", body: `Follow-up ${step} was not sent: ${problems.join("; ")}. It will be written again on the next run.`, source: "pipeline", externalId: `fuhold:${step}:${new Date().toISOString().slice(0, 13)}` });
    return { ok: false, message: `Held: ${problems.join("; ")}` };
  }

  const claimed = await claimForFollowup(p.userId, p.id, step - 1);
  if (!claimed) return { ok: false, message: "It changed meanwhile." };
  try {
    const sent = await sendReply(s, { to: p.contactEmail, subject: d.sent?.subject ?? d.draft?.subject ?? "", text: `${body}\n\nArif\nFounder, GoFitment`, threadId: thread });
    await logProspectEvent(p.userId, p.id, { kind: "followup", subject: `Follow-up ${step}`, body, externalId: `send:${sent.messageId}`.slice(0, 200), nextFollowUpDays: step < FOLLOWUP_DAYS.length ? FOLLOWUP_DAYS[step]! : GHOST_AFTER_DAYS }, "pipeline");
    await updateOutreach(p.id, p.userId, { leadStage: "sent" });
    await patchConnectionConfig(s.conn.id, { failuresInRow: 0 });
    return { ok: true, message: `Follow-up ${step} sent to ${p.contactEmail}${sent.verified ? "" : " (not confirmed yet)"}.` };
  } catch (err) {
    const msg = err instanceof MailError ? err.message : String((err as Error)?.message ?? err).slice(0, 300);
    await updateOutreach(p.id, p.userId, { leadStage: "followup_failed" });
    await addOutreachEvent({ userId: p.userId, outreachId: p.id, kind: "note", subject: "Follow-up failed", body: `${msg}\nFollow-up ${step} was not sent. Check the mailbox; nothing more goes to this store until you look.`, source: "pipeline" });
    await patchConnectionConfig(s.conn.id, { failuresInRow: Number((s.conn.config as { failuresInRow?: number }).failuresInRow ?? 0) + 1 });
    return { ok: false, message: `Follow-up failed: ${msg}` };
  }
}

// ─── The automation run ───────────────────────────────────────────────

export type AutoRunResult = { workspaces: number; sent: number; followups: number; held: number; ghosted: number; paused: string[]; skipped: string[] };

type RunState = { paused?: { at: string; reason: string } | null; failuresInRow?: number; holdsInRow?: number; lastDigestDay?: string };

/**
 * One pass, every 10 minutes from /api/cron/outreach. Per workspace whose
 * mode is not "off": the safety guard first (pauses on bounces, opt-outs,
 * failures, repeated AI holds or a broken mailbox), then at most ONE mail:
 * a due follow-up before a new first mail, only to someone whose own local
 * time is a weekday 9:00 to 17:00, at least MIN_GAP_MINUTES after the
 * previous mail, under the 24-hour cap. Every decision is written to the
 * workspace's activity log, and a daily digest once a day.
 */
export async function runAutomation(now = new Date()): Promise<AutoRunResult> {
  const res: AutoRunResult = { workspaces: 0, sent: 0, followups: 0, held: 0, ghosted: 0, paused: [], skipped: [] };
  for (const { userId, workspaceId, boxes } of await allMailboxes()) {
    const s = boxes.sender;
    if (!s) continue;
    const st = s.conn.config as RunState;
    const log = (summary: string) => logActivity({ userId, workspaceId, kind: "outreach_auto", summary: summary.slice(0, 500), source: "system" });

    await dailyDigest(userId, workspaceId, s, st, now, log);
    // Manual prospects and win-backs: follow-up DRAFTS for Arif, in any mode (nothing is sent).
    const drafted = await draftManualFollowups(userId, workspaceId, now, 2).catch(() => 0);
    if (drafted) await log(`Wrote ${drafted} follow-up draft${drafted === 1 ? "" : "s"} for you to check (hand-added prospects and win-backs; nothing sent).`);
    if (s.settings.mode === "off") continue;
    res.workspaces += 1;

    if (st.paused) {
      res.skipped.push(`${s.email}: paused (${st.paused.reason})`);
      continue;
    }
    const verdict = guardVerdict({
      recent: await recentSendOutcomes(userId, workspaceId, 20),
      failuresInRow: Number(st.failuresInRow ?? 0),
      holdsInRow: Number(st.holdsInRow ?? 0),
      mailboxBroken: await mailboxProblem(s),
    });
    if (verdict.pause) {
      await patchConnectionConfig(s.conn.id, { paused: { at: now.toISOString(), reason: verdict.reason } });
      await log(`Automatic outreach paused: ${verdict.reason} Press Resume on the Outreach page after checking.`);
      res.paused.push(`${s.email}: ${verdict.reason}`);
      continue;
    }

    // Prospects whose sequence ended without an answer become "No answer".
    const cands = await listFollowupCandidates(userId, workspaceId);
    const touches = await lastTouches(userId, cands.map((c) => c.id));
    const due: { p: OutreachTrackerRow; step: number }[] = [];
    for (const p of cands) {
      const t = touches.get(p.id);
      const d = (p.leadData ?? {}) as { optOut?: boolean; bounced?: boolean; sent?: SentInfo; manual?: unknown };
      // A hand-written follow-up is waiting for Arif: it replaces the automatic one.
      if (d.manual) continue;
      const state = followupState(
        { status: p.status, stage: p.leadStage, followUps: p.followUpCount ?? 0, lastOutAt: t?.lastOutAt ?? null, replied: !!t?.replied, optOut: d.optOut === true, bounced: d.bounced === true, threaded: !!d.sent?.threadId, notBefore: p.nextFollowUpAt ?? null },
        now,
      );
      if (state.kind === "ghost") {
        await setProspectStatus(userId, p.id, "ghosted", { source: "pipeline", note: "No answer after the first mail and two follow-ups. Sequence ended." });
        await updateOutreach(p.id, userId, { leadStage: "ended", nextFollowUpAt: null });
        res.ghosted += 1;
      } else if (state.kind === "due") due.push({ p, step: state.step });
    }

    const last = await lastPipelineSendAt(userId, workspaceId);
    if (last && now.getTime() - last.getTime() < MIN_GAP_MINUTES * 60_000) {
      res.skipped.push(`${s.email}: waiting between mails`);
      continue;
    }
    const sent24 = await countPipelineSendsSince(userId, workspaceId, new Date(now.getTime() - 24 * 3600_000), "cold");
    if (sent24 >= s.settings.dailyCap) {
      res.skipped.push(`${s.email}: daily limit reached (${sent24}/${s.settings.dailyCap})`);
      continue;
    }

    let done = false;
    // 1. Follow-ups first (people who already know us), in their office hours.
    for (const { p, step } of due.filter(({ p }) => inRecipientWindow(p.country, now)).slice(0, 3)) {
      const r = await sendFollowup(p, step, s, boxes.reader);
      if (r.ok) {
        res.followups += 1;
        await log(`Auto follow-up ${step} to ${who(p)}: ${r.message}`);
        done = true;
        break;
      }
      res.held += 1;
      await log(`Follow-up ${step} to ${who(p)} not sent: ${r.message}`);
    }
    if (done) continue;

    // 2. A new first mail, best draft first, only where it is office hours now.
    const queue = (await listSendQueue(userId, workspaceId, sendableStages("auto", s.settings.mode), 40)).filter((p) => inRecipientWindow(p.country, now));
    if (!queue.length) {
      res.skipped.push(`${s.email}: nothing to send in office hours right now`);
      continue;
    }
    for (const p of queue.slice(0, 4)) {
      const r = await sendProspect(userId, p.id, "auto", s);
      if (r.ok) {
        res.sent += 1;
        await log(`Auto mail to ${who(p)}: ${r.message}`);
        break;
      }
      if (r.message.startsWith("Held")) {
        res.held += 1;
        const holds = Number(((await mailboxesOf(userId, workspaceId)).sender?.conn.config as RunState | undefined)?.holdsInRow ?? 0) + 1;
        await patchConnectionConfig(s.conn.id, { holdsInRow: holds });
        await log(`Held back ${who(p)} for you: ${r.message.replace(/^Held for you: /, "")}`);
      }
      if (r.message.includes("daily limit") || r.message.startsWith("Sending failed")) break;
    }
  }
  return res;
}

/** Once a day per workspace: yesterday's numbers in the activity log. */
async function dailyDigest(userId: string, workspaceId: string, s: Sender, st: RunState, now: Date, log: (m: string) => Promise<unknown>) {
  const today = now.toISOString().slice(0, 10);
  if (st.lastDigestDay === today || now.getUTCHours() < 2) return;
  await patchConnectionConfig(s.conn.id, { lastDigestDay: today });
  const to = new Date(`${today}T00:00:00Z`);
  const from = new Date(to.getTime() - 86400_000);
  const c = await outreachDayCounts(userId, workspaceId, from, to);
  if (!c.sent && !c.followups && !c.replies && !c.bounces && !c.holds) return;
  await log(
    `Outreach ${from.toISOString().slice(0, 10)}: ${c.sent} first mail(s), ${c.followups} follow-up(s), ${c.replies} repl${c.replies === 1 ? "y" : "ies"}, ${c.bounces} bounce(s), ${c.holds} held for you. Mode: ${s.settings.mode}, limit ${s.settings.dailyCap}/day${st.paused ? `, PAUSED: ${st.paused.reason}` : ""}.`,
  );
}

/** Resume after an automatic pause (Outreach page). */
export async function resumeAutomation(userId: string, workspaceId: string): Promise<SendResult> {
  const { sender } = await mailboxesOf(userId, workspaceId);
  if (!sender) return { ok: false, message: "No mailbox connected." };
  await patchConnectionConfig(sender.conn.id, { paused: null, failuresInRow: 0, holdsInRow: 0 });
  await logActivity({ userId, workspaceId, kind: "outreach_auto", summary: "Automatic outreach resumed by you.", source: "manual" });
  return { ok: true, message: "Resumed. The next run checks everything again before sending." };
}
