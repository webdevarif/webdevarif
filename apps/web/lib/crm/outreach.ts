import "server-only";

import {
  addOutreachEvent,
  getOutreachById,
  logActivity,
  markFollowUp,
  updateOutreach,
  type OutreachEventRow,
  type OutreachTrackerRow,
} from "@kit/database";

import { addDays, dhakaInstant, today } from "./dates";
import { CrmError } from "./service";

/**
 * Prospect pipeline rules, shared by the dashboard and the MCP tools.
 * Every change leaves a line in the prospect's history (outreach_events).
 */

export const PROSPECT_STATUSES = ["draft", "sent", "replied", "interested", "won", "lost", "ghosted"] as const;
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];
export const STATUS_LABEL: Record<string, string> = {
  draft: "To contact",
  sent: "Contacted",
  opened: "Contacted",
  replied: "Replied",
  interested: "Interested",
  won: "Won",
  lost: "Lost",
  ghosted: "No answer",
};
export const EVENT_KINDS = ["sent", "reply", "followup", "note", "call", "meeting"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
type Source = "manual" | "hermes" | "mcp" | "email" | "extension";

const RANK: Record<string, number> = { draft: 0, sent: 1, opened: 1, ghosted: 1, replied: 2, interested: 3, won: 4, lost: 4 };
const FOLLOW: Partial<Record<ProspectStatus, number>> = { sent: 3, interested: 2, ghosted: 7 };
/** "review:spec-compare" → "Review of spec-compare"; other sources as typed. */
export function sourceLabel(source: string | null | undefined): string | null {
  if (!source) return null;
  return source.startsWith("review:") ? `Review of ${source.slice(7)}` : source;
}
/** Second line for a prospect with no contact yet: where it came from and its country. */
export const originLine = (r: Pick<OutreachTrackerRow, "source" | "country">) =>
  [sourceLabel(r.source), r.country].filter(Boolean).join(" · ");
export const who = (r: OutreachTrackerRow) => r.companyName ?? r.contactName ?? r.contactEmail ?? "Prospect";
const followAt = (days: number) => dhakaInstant(addDays(today(), days), "10:00");
const actSource = (s: Source) => (s === "email" ? "system" : s);

async function need(userId: string, id: string) {
  const r = await getOutreachById(id, userId);
  if (!r) throw new CrmError("No prospect with that id.");
  return r;
}

export async function setProspectStatus(
  userId: string,
  id: string,
  status: ProspectStatus,
  opts: { note?: string; source: Source; at?: Date; value?: number },
): Promise<OutreachTrackerRow> {
  const r = await need(userId, id);
  if (r.status === status && !opts.note) return r;
  const at = opts.at ?? new Date();
  const patch: Parameters<typeof updateOutreach>[2] = { status };
  if (status === "sent" && !r.sentAt) patch.sentAt = at;
  if (status === "replied" && !r.repliedAt) patch.repliedAt = at;
  if (status === "won") patch.actualValue = opts.value ?? r.actualValue ?? r.estimatedValue ?? null;
  const f = FOLLOW[status];
  patch.nextFollowUpAt = f != null ? followAt(f) : status === "won" || status === "lost" || status === "draft" ? null : r.nextFollowUpAt;
  await updateOutreach(id, userId, patch);
  await addOutreachEvent({ userId, outreachId: id, kind: "status", fromStatus: r.status, toStatus: status, body: opts.note ?? null, occurredAt: at, source: opts.source });
  await logActivity({ userId, workspaceId: r.workspaceId, kind: "outreach_step", summary: `${STATUS_LABEL[status]}: ${who(r)}${opts.note ? ` (${opts.note.slice(0, 80)})` : ""}`, source: actSource(opts.source) });
  return (await need(userId, id));
}

/**
 * Log something that happened. A message we sent moves "To contact" to
 * "Contacted"; a reply from them moves an earlier stage to "Replied"; a
 * follow-up counts and sets the next one. A repeat with the same externalId
 * (email sync) is ignored.
 */
export async function logProspectEvent(
  userId: string,
  id: string,
  e: { kind: EventKind; subject?: string; body?: string; at?: Date; nextFollowUpDays?: number; externalId?: string; direction?: "in" | "out" },
  source: Source,
): Promise<{ event: OutreachEventRow | null; prospect: OutreachTrackerRow }> {
  const r = await need(userId, id);
  const at = e.at ?? new Date();
  const direction = e.direction ?? (e.kind === "reply" ? "in" : e.kind === "sent" || e.kind === "followup" ? "out" : null);
  const event = await addOutreachEvent({ userId, outreachId: id, kind: e.kind, direction, subject: e.subject ?? null, body: e.body ?? null, occurredAt: at, source, externalId: e.externalId ?? null });
  if (!event) return { event: null, prospect: r };

  const patch: Parameters<typeof updateOutreach>[2] = {};
  if (e.kind === "followup") await markFollowUp(id, userId);
  if ((e.kind === "sent" || e.kind === "followup") && (RANK[r.status] ?? 0) < 1) {
    patch.status = "sent";
    patch.sentAt = r.sentAt ?? at;
  }
  if (e.kind === "reply" && (RANK[r.status] ?? 0) < 2) {
    patch.status = "replied";
    patch.repliedAt = at;
  }
  if (e.nextFollowUpDays != null) patch.nextFollowUpAt = followAt(e.nextFollowUpDays);
  else if (e.kind === "sent" || e.kind === "followup") patch.nextFollowUpAt = followAt(e.kind === "sent" ? 3 : 4);
  else if (e.kind === "reply") patch.nextFollowUpAt = followAt(1);
  if (Object.keys(patch).length) await updateOutreach(id, userId, patch);
  if (patch.status && patch.status !== r.status) {
    await addOutreachEvent({ userId, outreachId: id, kind: "status", fromStatus: r.status, toStatus: patch.status, occurredAt: at, source });
  }
  const label = { sent: "Sent to", reply: "Reply from", followup: "Followed up", note: "Note on", call: "Call with", meeting: "Meeting with" }[e.kind];
  await logActivity({ userId, workspaceId: r.workspaceId, kind: "outreach_event", summary: `${label} ${who(r)}${e.subject ? `: ${e.subject.slice(0, 80)}` : ""}`, source: actSource(source) });
  return { event, prospect: await need(userId, id) };
}
