import "server-only";

import { addOutreachEvent, addressAlreadyUsed, claimForSend, countPipelineSendsSince, getOutreachById, lastPipelineSendAt, listSendQueue, updateOutreach, type OutreachTrackerRow } from "@kit/database";

import { logProspectEvent, who } from "@/lib/crm/outreach";
import { GOFITMENT_FACTS } from "@/lib/leads/fit";
import { askJson } from "@/lib/leads/qualify";

import { MailError, allMailboxes, mailboxesOf, sendMail, type Sender } from "./mailbox";
import { MIN_GAP_MINUTES, SafetySchema, inSendWindow, safetySystem, sendBlockers, sendableStages, type SendCandidate } from "./rules";

/**
 * Step 4: sending. The Send button, the MCP tool and the automatic sender
 * all come through sendProspect, so the same checks apply to every mail:
 * a connected mailbox, a clean rendered draft, an address never used
 * before, nobody who asked to be left alone, and the workspace's 24-hour cap.
 */

type By = "owner" | "mcp" | "auto";
type Lead = { fit?: { fit: string; score: number }; draft?: { subject: string; body: string; html: string | null; problems?: string[] }; optOut?: boolean };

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
  const blockers = sendBlockers(c, by, s.settings.mode);
  if (!blockers.length && (await addressAlreadyUsed(userId, c.email!, p.id))) blockers.push("this address was already contacted from another prospect");
  if (!blockers.length) {
    const sent = await countPipelineSendsSince(userId, p.workspaceId, new Date(Date.now() - 24 * 3600_000));
    if (sent >= s.settings.dailyCap) blockers.push(`the daily limit (${s.settings.dailyCap} in 24 hours) is reached`);
  }
  if (blockers.length) return { ok: false, message: `Not sent: ${blockers.join("; ")}.` };

  // Nobody read an auto-mode draft: a second free-LLM pass checks it first.
  if (by === "auto" && p.leadStage === "drafted") {
    const verdict = await askJson(safetySystem(GOFITMENT_FACTS), `Store: ${who(p)} (${p.website ?? "no site"})\nSubject: ${c.draft!.subject}\n\nEmail:\n"""${c.draft!.body}"""`, SafetySchema, 0);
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
    await logProspectEvent(userId, p.id, { kind: "sent", subject: c.draft!.subject, body: c.draft!.body, externalId: `send:${r.messageId}`.slice(0, 200) }, by === "mcp" ? "mcp" : "pipeline");
    const fresh = await getOutreachById(p.id, userId);
    await updateOutreach(p.id, userId, {
      leadStage: "sent",
      leadData: { ...((fresh?.leadData ?? p.leadData) as object), sent: { at: new Date().toISOString(), via: s.via, from: s.email, by, messageId: r.messageId } },
    });
    return { ok: true, message: `Sent to ${c.email} from ${s.email}.` };
  } catch (err) {
    const msg = err instanceof MailError ? err.message : String((err as Error)?.message ?? err).slice(0, 300);
    await updateOutreach(p.id, userId, { leadStage: "send_failed" });
    await addOutreachEvent({ userId, outreachId: p.id, kind: "note", subject: "Sending failed", body: `${msg}\nIt was at "${from}". Check the mailbox, then press Send again.`, source: "pipeline" });
    return { ok: false, message: `Sending failed: ${msg}` };
  }
}

export type AutoSendResult = { workspaces: number; sent: number; held: number; skipped: string[] };

/**
 * One pass of the automatic sender: at most one mail per workspace, inside
 * the weekday window, at least MIN_GAP_MINUTES after the last one, under
 * the cap. Runs from /api/cron/outreach every 10 minutes.
 */
export async function runAutoSend(now = new Date()): Promise<AutoSendResult> {
  const res: AutoSendResult = { workspaces: 0, sent: 0, held: 0, skipped: [] };
  for (const { userId, workspaceId, boxes } of await allMailboxes()) {
    const s = boxes.sender;
    if (!s || s.settings.mode === "off") continue;
    res.workspaces += 1;
    if (!inSendWindow(now)) {
      res.skipped.push(`${s.email}: outside the sending hours`);
      continue;
    }
    const last = await lastPipelineSendAt(userId, workspaceId);
    if (last && now.getTime() - last.getTime() < MIN_GAP_MINUTES * 60_000) {
      res.skipped.push(`${s.email}: waiting between mails`);
      continue;
    }
    const queue = await listSendQueue(userId, workspaceId, sendableStages("auto", s.settings.mode), 4);
    for (const p of queue) {
      const r = await sendProspect(userId, p.id, "auto", s);
      if (r.ok) {
        res.sent += 1;
        break;
      }
      if (r.message.startsWith("Held")) res.held += 1;
      if (r.message.includes("daily limit")) break;
    }
  }
  return res;
}
