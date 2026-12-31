import "server-only";

import { addOutreachEvent, getOutreachById, listAwaitingReplies, listOutreachEvents, storeHost, updateOutreach, type ConnectionRow, type OutreachTrackerRow } from "@kit/database";

import { logProspectEvent, setProspectStatus } from "@/lib/crm/outreach";
import { askJson } from "@/lib/leads/qualify";

import { addressOf, textOf, type GmailMessage } from "./composio";
import { MailError, allMailboxes, mailboxesOf, noteReaderRun, readMail } from "./mailbox";
import { optOutScopeFor, without } from "./manual-rules";
import { addWorkspaceLesson } from "./learn";
import { lessonFromReply } from "./learning";
import { REPLY_SYSTEM, ReplySchema, bounceKind, bouncedAddresses, followupAfterAway, matchSender, matchThread, replyQueries, returnDateOf } from "./rules";

/**
 * Step 4: replies. Once a day (or on "Check replies now") the workspace's
 * Composio Gmail is searched for mail from the stores we wrote to. Each
 * message is stored once in the prospect's history, sorted by the free LLM,
 * and moves the prospect: interested, not now (follow up in a month), no or
 * unsubscribe (stop for good). Bounces end the sequence too.
 */

export type ReplySyncResult = { checked: number; replies: number; interested: number; stopped: number; bounced: number; delayed: number; error?: string };

const DAY = 24 * 3600_000;

export async function syncReplies(userId: string, workspaceId: string, reader: ConnectionRow, now = new Date()): Promise<ReplySyncResult> {
  const res: ReplySyncResult = { checked: 0, replies: 0, interested: 0, stopped: 0, bounced: 0, delayed: 0 };
  const cfg = reader.config as { lastReplySyncAt?: string };
  const since = cfg.lastReplySyncAt ? new Date(cfg.lastReplySyncAt) : new Date(now.getTime() - 14 * DAY);
  const days = Math.ceil((now.getTime() - since.getTime()) / DAY) + 1;
  const prospects = await listAwaitingReplies(userId, workspaceId, new Date(now.getTime() - 60 * DAY));
  res.checked = prospects.length;
  try {
    if (prospects.length) {
      for (const q of replyQueries(prospects.map((p) => p.contactEmail!), days)) {
        for (const m of await readMail(reader, q, 50)) {
          const p = matchSender(addressOf(m.sender), prospects) ?? matchThread(m.threadId, prospects);
          if (p) await storeReply(p, m, res);
        }
      }
      // Answers from another address in our thread (helpdesks, out-of-office tools): match by thread.
      for (const m of await readMail(reader, `in:inbox newer_than:${Math.max(1, Math.min(30, days))}d -in:sent -from:(mailer-daemon OR postmaster)`, 50)) {
        const p = matchThread(m.threadId, prospects);
        if (p) await storeReply(p, m, res);
      }
      const emails = prospects.map((p) => p.contactEmail!);
      for (const m of await readMail(reader, `from:(mailer-daemon OR postmaster) newer_than:${Math.min(30, days)}d`, 30)) {
        for (const addr of bouncedAddresses(`${m.subject}\n${textOf(m)}`, emails)) {
          const p = prospects.find((x) => x.contactEmail?.toLowerCase() === addr.toLowerCase());
          if (!p) continue;
          // Only a permanent failure is a bounce; a "Delay" notice is shown on the prospect but changes nothing.
          if (bounceKind(m.subject, textOf(m)) === "delayed") await storeDelay(p, m, res);
          else await storeBounce(p, m.messageId, res);
        }
      }
    }
    await noteReaderRun(reader, { lastReplySyncAt: now.toISOString(), lastReplyResult: res, lastReplyError: null });
  } catch (err) {
    res.error = err instanceof MailError ? err.message : String((err as Error)?.message ?? err).slice(0, 300);
    await noteReaderRun(reader, { lastReplyError: res.error, lastReplyErrorAt: now.toISOString() });
  }
  return res;
}

async function seen(p: OutreachTrackerRow, externalId: string): Promise<boolean> {
  return (await listOutreachEvents(p.userId, p.id)).some((e) => e.externalId === externalId);
}

async function storeReply(p: OutreachTrackerRow, m: GmailMessage, res: ReplySyncResult) {
  const ext = `gmail:${m.messageId}`;
  if (await seen(p, ext)) return;
  const body = textOf(m).slice(0, 6000);
  const at = new Date(m.messageTimestamp);
  const when = Number.isNaN(at.getTime()) ? new Date() : at;
  const sorted = await askJson(REPLY_SYSTEM, `Reply from ${p.companyName ?? p.contactEmail}:\n"""${body.slice(0, 3000)}"""`, ReplySchema, 0);
  const intent = sorted.ok ? sorted.data.intent : "other";
  const summary = sorted.ok ? sorted.data.summary : "The AI could not sort this reply; read it.";

  if (intent === "auto_reply") {
    await addOutreachEvent({ userId: p.userId, outreachId: p.id, kind: "note", direction: "in", subject: `Auto-reply: ${m.subject}`.slice(0, 300), body, occurredAt: when, source: "email", externalId: ext });
    // "Closed until 4 Jan": no follow-up before two days after they are back.
    const said = sorted.ok && sorted.data.backOn ? new Date(`${sorted.data.backOn}T00:00:00Z`) : null;
    const back = said && !Number.isNaN(said.getTime()) && said > when ? said : returnDateOf(body, when);
    if (back && p.status === "sent") {
      const fresh = await getOutreachById(p.id, p.userId);
      const after = followupAfterAway(back);
      if (fresh && (!fresh.nextFollowUpAt || fresh.nextFollowUpAt < after)) {
        await updateOutreach(p.id, p.userId, { nextFollowUpAt: after, leadData: { ...((fresh.leadData ?? {}) as object), awayUntil: back.toISOString().slice(0, 10) } });
        await addOutreachEvent({ userId: p.userId, outreachId: p.id, kind: "note", subject: `Away until ${back.toISOString().slice(0, 10)}`, body: `Their auto-reply says they are back on ${back.toISOString().slice(0, 10)}. The next follow-up waits until ${after.toISOString().slice(0, 10)}.`, source: "pipeline", externalId: `away:${m.messageId}`.slice(0, 200) });
      }
    }
    return;
  }
  res.replies += 1;
  await logProspectEvent(p.userId, p.id, { kind: "reply", subject: m.subject, body, at: when, externalId: ext, ...(intent === "not_now" ? { nextFollowUpDays: 30 } : {}) }, "email");
  await addOutreachEvent({ userId: p.userId, outreachId: p.id, kind: "note", subject: `Reply sorted by AI: ${intent.replace("_", " ")}`, body: summary, source: "pipeline", externalId: `sorted:${m.messageId}`.slice(0, 200) });
  // What this reply teaches the next drafts (and the check before an automatic send).
  const lesson = p.workspaceId && sorted.ok ? lessonFromReply(intent, summary, storeHost(p.website), new Date()) : null;
  if (lesson && p.workspaceId) await addWorkspaceLesson(p.userId, p.workspaceId, lesson).catch(() => false);
  if (intent === "interested") {
    res.interested += 1;
    await setProspectStatus(p.userId, p.id, "interested", { source: "email", note: summary });
  }
  if (intent === "no" || intent === "unsubscribe") {
    res.stopped += 1;
    await setProspectStatus(p.userId, p.id, "lost", { source: "email", note: intent === "unsubscribe" ? "Asked not to be emailed again." : summary });
    const fresh = await getOutreachById(p.id, p.userId);
    const rest = without((fresh?.leadData ?? {}) as Record<string, unknown>, "manual");
    const stop = intent === "unsubscribe" ? { optOut: true, optOutScope: optOutScopeFor(p.contactEmail, p.website), optOutAt: new Date().toISOString(), optOutReason: `Asked to stop (reply: ${summary.slice(0, 160)})` } : {};
    await updateOutreach(p.id, p.userId, { nextFollowUpAt: null, leadData: { ...rest, ...stop, ended: intent } });
  }
}

async function storeDelay(p: OutreachTrackerRow, m: GmailMessage, res: ReplySyncResult) {
  const ext = `delay:${m.messageId}`;
  if (await seen(p, ext)) return;
  res.delayed += 1;
  const at = new Date(m.messageTimestamp);
  const when = Number.isNaN(at.getTime()) ? new Date() : at;
  await addOutreachEvent({ userId: p.userId, outreachId: p.id, kind: "note", direction: "in", subject: "Delivery delayed", body: `The mail server is still trying to deliver to ${p.contactEmail} (temporary problem). Nothing changes unless a real bounce follows.\n\n${textOf(m).slice(0, 600)}`, occurredAt: when, source: "email", externalId: ext });
  const fresh = await getOutreachById(p.id, p.userId);
  await updateOutreach(p.id, p.userId, { leadData: { ...((fresh?.leadData ?? {}) as object), delivery: { state: "delayed", at: when.toISOString() } } });
}

async function storeBounce(p: OutreachTrackerRow, messageId: string, res: ReplySyncResult) {
  const ext = `bounce:${messageId}`;
  if (await seen(p, ext)) return;
  res.bounced += 1;
  await addOutreachEvent({ userId: p.userId, outreachId: p.id, kind: "note", direction: "in", subject: "Email bounced", body: `The mail to ${p.contactEmail} came back undelivered. The address is not used again.`, source: "email", externalId: ext });
  await setProspectStatus(p.userId, p.id, "lost", { source: "email", note: "Email bounced." });
  const fresh = await getOutreachById(p.id, p.userId);
  await updateOutreach(p.id, p.userId, { nextFollowUpAt: null, leadData: { ...((fresh?.leadData ?? {}) as object), bounced: true, ended: "bounced" } });
}

/** Scheduled: each workspace with a Composio reader, every 6 hours (or now when forced), so bounces stop the sequence the same day. */
export async function runReplySync(opts: { force?: boolean; now?: Date } = {}): Promise<{ workspaces: number; results: ReplySyncResult[] }> {
  const now = opts.now ?? new Date();
  const results: ReplySyncResult[] = [];
  for (const { userId, workspaceId, boxes } of await allMailboxes()) {
    const r = boxes.reader;
    if (!r) continue;
    const last = (r.config as { lastReplySyncAt?: string }).lastReplySyncAt;
    if (!opts.force && last && now.getTime() - new Date(last).getTime() < 6 * 3600_000) continue;
    results.push(await syncReplies(userId, workspaceId, r, now));
  }
  return { workspaces: results.length, results };
}

/** "Check replies now" for one workspace. */
export async function syncRepliesFor(userId: string, workspaceId: string): Promise<{ ok: boolean; message: string }> {
  const { reader } = await mailboxesOf(userId, workspaceId);
  if (!reader) return { ok: false, message: "Connect Composio Gmail to this workspace to read replies." };
  const r = await syncReplies(userId, workspaceId, reader);
  if (r.error) return { ok: false, message: `Reply check failed: ${r.error}` };
  return { ok: true, message: `Checked ${r.checked} contacted store(s): ${r.replies} new repl${r.replies === 1 ? "y" : "ies"}, ${r.interested} interested, ${r.stopped} stopped, ${r.bounced} bounced.` };
}
