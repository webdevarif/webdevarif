"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { addOutreachEvent, createOutreach, deleteOutreach, findWorkspace, getOutreachById, logActivity, updateOutreach } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { addDays, dhakaInstant, today } from "@/lib/crm/dates";
import { EVENT_KINDS, PROSPECT_STATUSES, logProspectEvent, setProspectStatus, type EventKind, type ProspectStatus } from "@/lib/crm/outreach";
import { CrmError } from "@/lib/crm/service";
import { reviseDraft } from "@/lib/leads/qualify";
import { mailboxesOf, saveSendSettings } from "@/lib/outreach/mailbox";
import { discardManualDraft, optOut, sendManualFollowup, setManualDraft, setProspectKind } from "@/lib/outreach/manual";
import { LANGUAGE_RE, PROSPECT_KINDS, type ProspectKind } from "@/lib/outreach/manual-rules";
import { syncRepliesFor } from "@/lib/outreach/replies";
import { MAX_DAILY_CAP, SEND_MODES, type SendMode } from "@/lib/outreach/rules";
import { mailHostOf } from "@/lib/outreach/mx";
import { resumeAutomation, sendProspect } from "@/lib/outreach/send";
import { pasteLinksFor, requalifyFor, runLeadFinderFor } from "@/lib/leads/run";

/**
 * Outreach (prospects you contact). One set of actions for the global
 * Outreach page and every workspace's Outreach tab; a prospect belongs to a
 * workspace or, with none, to your personal outreach.
 */

type FormState = { ok: boolean; message: string } | null;

const empty = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const prospectInput = z.object({
  companyName: z.preprocess(empty, z.string().trim().max(200).optional()),
  contactName: z.preprocess(empty, z.string().trim().max(150).optional()),
  contactEmail: z.preprocess(empty, z.string().trim().email("That email does not look right.").max(255).optional()),
  website: z.preprocess(empty, z.string().trim().max(500).optional()),
  linkedinUrl: z.preprocess(empty, z.string().trim().url("LinkedIn must be a full link.").max(500).optional()),
  channel: z.enum(["email", "linkedin", "facebook", "call", "other"]).default("email"),
  priority: z.enum(["low", "medium", "high", "hot"]).default("medium"),
  estimatedValue: z.preprocess(empty, z.coerce.number().int().min(0).max(10_000_000).optional()),
  source: z.preprocess(empty, z.string().trim().max(100).optional()),
  notes: z.preprocess(empty, z.string().trim().max(3000).optional()),
  status: z.enum(["draft", "sent"]).default("draft"),
  followUpDays: z.preprocess(empty, z.coerce.number().int().min(0).max(60).optional()),
  workspace: z.preprocess(empty, z.string().trim().optional()),
});

function refresh() {
  revalidatePath("/dashboard/outreach");
  revalidatePath("/dashboard/workspaces", "layout");
  revalidatePath("/dashboard");
}

export async function createProspectAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const raw = Object.fromEntries([...fd.entries()].filter(([k, v]) => typeof v === "string" && !k.startsWith("$")));
    const v = prospectInput.parse(raw);
    if (!v.companyName && !v.contactName && !v.contactEmail) {
      return { ok: false, message: "Give at least a company, a name or an email." };
    }
    const ws = v.workspace ? await findWorkspace(user.id, v.workspace) : null;
    if (v.workspace && !ws) return { ok: false, message: "Workspace not found." };
    if (v.contactEmail && v.channel === "email" && v.status !== "sent") {
      const host = await mailHostOf(v.contactEmail);
      if (!host.ok) return { ok: false, message: `Not added: ${host.reason}.` };
    }
    const sent = v.status === "sent";
    const followDays = v.followUpDays ?? (sent ? 3 : undefined);
    const row = await createOutreach({
      userId: user.id,
      workspaceId: ws?.id ?? null,
      companyName: v.companyName ?? null,
      contactName: v.contactName ?? null,
      contactEmail: v.contactEmail ?? null,
      website: v.website ?? null,
      linkedinUrl: v.linkedinUrl ?? null,
      channel: v.channel,
      priority: v.priority,
      estimatedValue: v.estimatedValue ?? null,
      source: v.source ?? null,
      notes: v.notes ?? null,
      status: v.status,
      sentAt: sent ? new Date() : null,
      nextFollowUpAt: followDays != null ? dhakaInstant(addDays(today(), followDays), "10:00") : null,
    });
    if (row.notes) await addOutreachEvent({ userId: user.id, outreachId: row.id, kind: "note", body: row.notes, source: "manual" });
    if (sent) await addOutreachEvent({ userId: user.id, outreachId: row.id, kind: "sent", direction: "out", occurredAt: row.sentAt ?? new Date(), source: "manual" });
    const who = row.companyName ?? row.contactName ?? row.contactEmail ?? "prospect";
    await logActivity({
      userId: user.id,
      workspaceId: ws?.id ?? null,
      kind: "outreach_added",
      summary: sent ? `Contacted ${who}` : `New prospect: ${who}`,
      source: "manual",
    });
    refresh();
    return { ok: true, message: `Added ${who}.` };
  } catch (err) {
    if (err instanceof z.ZodError) return { ok: false, message: err.issues.map((i) => i.message).join(" · ") };
    console.error("[outreach]", err);
    return { ok: false, message: "Could not save. Try again." };
  }
}

/** Follow-up "Done" from the due strip (and old one-click steps). */
export async function moveProspectAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  const step = String(fd.get("step") ?? "");
  if (!id || !step) return;
  if (step === "followup") await logProspectEvent(user.id, id, { kind: "followup" }, "manual");
  else if ((PROSPECT_STATUSES as readonly string[]).includes(step)) await setProspectStatus(user.id, id, step as ProspectStatus, { source: "manual", value: Number(fd.get("value") ?? 0) || undefined });
  refresh();
}

type Res = { ok: boolean; message: string };
const failRes = (err: unknown): Res => ({ ok: false, message: err instanceof CrmError ? err.message : "Could not save. Try again." });

export async function setProspectStatusAction(id: string, status: string, note?: string): Promise<Res> {
  const user = await requireUser();
  try {
    if (!(PROSPECT_STATUSES as readonly string[]).includes(status)) return { ok: false, message: "Unknown status." };
    await setProspectStatus(user.id, id, status as ProspectStatus, { note: note?.trim() || undefined, source: "manual" });
    refresh();
    return { ok: true, message: "Status updated." };
  } catch (err) {
    return failRes(err);
  }
}

/** Add a line to the history: a message we sent, their reply, a call, a note. */
export async function logProspectEventAction(
  id: string,
  v: { kind: string; subject?: string; body?: string; day?: string; time?: string; nextFollowUpDays?: number },
): Promise<Res> {
  const user = await requireUser();
  try {
    if (!(EVENT_KINDS as readonly string[]).includes(v.kind)) return { ok: false, message: "Unknown entry." };
    if (!v.body?.trim() && !v.subject?.trim() && v.kind !== "followup") return { ok: false, message: "Write what happened first." };
    const at = v.day ? dhakaInstant(v.day, v.time || "10:00") : undefined;
    if (at && at.getTime() > Date.now() + 60_000) return { ok: false, message: "That time is in the future." };
    await logProspectEvent(user.id, id, { kind: v.kind as EventKind, subject: v.subject?.trim() || undefined, body: v.body?.trim() || undefined, at, nextFollowUpDays: v.nextFollowUpDays }, "manual");
    refresh();
    return { ok: true, message: "Added to the history." };
  } catch (err) {
    return failRes(err);
  }
}

/** Set (or clear) the next follow-up day. */
export async function setFollowUpAction(id: string, day: string): Promise<Res> {
  const user = await requireUser();
  try {
    await updateOutreach(id, user.id, { nextFollowUpAt: day ? dhakaInstant(day, "10:00") : null });
    refresh();
    return { ok: true, message: day ? "Follow-up set." : "Follow-up cleared." };
  } catch (err) {
    return failRes(err);
  }
}

export async function deleteProspectAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (id) await deleteOutreach(id, user.id);
  refresh();
}

/** Runs the lead finder now for one prospect (Find store now). */
export async function findStoreNowAction(id: string): Promise<Res> {
  const user = await requireUser();
  try {
    const r = await runLeadFinderFor(user.id, id);
    if (r.ok) refresh();
    return r;
  } catch (err) {
    return failRes(err);
  }
}

/** Fresh fit check and draft (Write again). */
export async function rewriteDraftAction(id: string): Promise<Res> {
  const user = await requireUser();
  try {
    const r = await requalifyFor(user.id, id);
    if (r.ok) refresh();
    return r;
  } catch (err) {
    return failRes(err);
  }
}

/** The owner edits the draft's subject or body. */
export async function saveDraftAction(id: string, subject: string, body: string): Promise<Res> {
  const user = await requireUser();
  try {
    const p = await getOutreachById(id, user.id);
    if (!p) return { ok: false, message: "No prospect with that id." };
    const r = await reviseDraft(p, { subject, body });
    if (r.ok) refresh();
    return r;
  } catch (err) {
    return failRes(err);
  }
}

/** Approve, reject or reopen a draft. Approving sends nothing: sending is a separate, capped step. */
export async function decideDraftAction(id: string, decision: "approve" | "reject" | "reopen"): Promise<Res> {
  const user = await requireUser();
  try {
    const p = await getOutreachById(id, user.id);
    if (!p) return { ok: false, message: "No prospect with that id." };
    const from = p.leadStage ?? "";
    const allowed = decision === "reopen" ? ["approved", "rejected"] : ["drafted", "check", "send_failed"];
    if (!allowed.includes(from)) return { ok: false, message: "This draft is not waiting for that." };
    const to = decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "drafted";
    await updateOutreach(id, user.id, { leadStage: to });
    await addOutreachEvent({ userId: user.id, outreachId: id, kind: "note", subject: decision === "approve" ? "Draft approved" : decision === "reject" ? "Draft rejected" : "Draft reopened", body: null, source: "manual" });
    refresh();
    return { ok: true, message: decision === "approve" ? "Approved. It goes out by itself if this workspace's sending mode allows; otherwise press Send." : decision === "reject" ? "Rejected." : "Back to draft." };
  } catch (err) {
    return failRes(err);
  }
}

/** Send now: mails this prospect's draft from the workspace's mailbox. */
export async function sendProspectNowAction(id: string): Promise<Res> {
  const user = await requireUser();
  try {
    const r = await sendProspect(user.id, id, "owner");
    refresh();
    return r;
  } catch (err) {
    return failRes(err);
  }
}

/** Sending mode and daily cap for one workspace's mailbox. */
export async function saveSendSettingsAction(workspaceId: string, mode: string, dailyCap: number): Promise<Res> {
  const user = await requireUser();
  try {
    if (!SEND_MODES.includes(mode as SendMode)) return { ok: false, message: "Unknown sending mode." };
    const cap = Math.round(Number(dailyCap));
    if (!Number.isFinite(cap) || cap < 1 || cap > MAX_DAILY_CAP) return { ok: false, message: `The daily limit must be 1 to ${MAX_DAILY_CAP}.` };
    const { sender } = await mailboxesOf(user.id, workspaceId);
    if (!sender) return { ok: false, message: "Connect an email to this workspace first." };
    await saveSendSettings(sender.conn, { mode: mode as SendMode, dailyCap: cap });
    refresh();
    return { ok: true, message: mode === "off" ? "Saved. Only the Send button sends." : mode === "approved" ? `Saved. Approved mails go out by themselves, up to ${cap} a day.` : `Saved. Good fits go out after the AI safety check, up to ${cap} a day.` };
  } catch (err) {
    return failRes(err);
  }
}

/** Check replies now (Composio Gmail). */
export async function checkRepliesNowAction(workspaceId: string): Promise<Res> {
  const user = await requireUser();
  try {
    const r = await syncRepliesFor(user.id, workspaceId);
    refresh();
    return r;
  } catch (err) {
    return failRes(err);
  }
}

/** Add the store's links by hand (website, socials, emails in any text). */
export async function pasteLinksAction(id: string, text: string): Promise<Res> {
  const user = await requireUser();
  try {
    const r = await pasteLinksFor(user.id, id, text);
    refresh();
    return r;
  } catch (err) {
    return failRes(err);
  }
}

/** Resume automatic outreach after the safety guard paused it. */
export async function resumeAutomationAction(workspaceId: string): Promise<Res> {
  const user = await requireUser();
  try {
    const r = await resumeAutomation(user.id, workspaceId);
    refresh();
    return r;
  } catch (err) {
    return failRes(err);
  }
}

/** Write a first mail or a follow-up by hand: checked like an AI draft, never sent here. */
export async function saveManualDraftAction(id: string, v: { kind?: "first" | "followup"; subject?: string; body: string; language?: string }): Promise<Res> {
  const user = await requireUser();
  try {
    const language = (v.language ?? "en").trim();
    if (!LANGUAGE_RE.test(language)) return { ok: false, message: "Pick the mail's language." };
    if (v.body.trim().length < 20) return { ok: false, message: "Write the mail first." };
    const r = await setManualDraft(user.id, id, { kind: v.kind, subject: v.subject ?? null, body: v.body.slice(0, 4000), language }, "owner");
    refresh();
    return { ok: !r.problems.length, message: r.message };
  } catch (err) {
    return failRes(err);
  }
}

export async function discardManualDraftAction(id: string): Promise<Res> {
  const user = await requireUser();
  try {
    const r = await discardManualDraft(user.id, id, "owner");
    refresh();
    return r;
  } catch (err) {
    return failRes(err);
  }
}

/** Send the waiting hand-written follow-up now (Arif's click: the only way a win-back goes). */
export async function sendManualNowAction(id: string): Promise<Res> {
  const user = await requireUser();
  try {
    const r = await sendManualFollowup(user.id, id, "owner");
    refresh();
    return r;
  } catch (err) {
    return failRes(err);
  }
}

/** Do not contact: no mail to this address (and its company domain) again. */
export async function optOutAction(id: string, reason: string): Promise<Res> {
  const user = await requireUser();
  try {
    if (reason.trim().length < 3) return { ok: false, message: "Write why (their words), so it is on record." };
    const r = await optOut(user.id, { id, reason: reason.trim().slice(0, 500) }, "owner");
    refresh();
    return { ok: r.ok, message: r.message };
  } catch (err) {
    return failRes(err);
  }
}

export async function setProspectKindAction(id: string, kind: string): Promise<Res> {
  const user = await requireUser();
  try {
    if (!(PROSPECT_KINDS as readonly string[]).includes(kind)) return { ok: false, message: "Unknown type." };
    const r = await setProspectKind(user.id, id, kind as ProspectKind, undefined, "owner");
    refresh();
    return r;
  } catch (err) {
    return failRes(err);
  }
}
