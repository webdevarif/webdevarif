"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createOutreach, deleteOutreach, findWorkspace, logActivity, markFollowUp, updateOutreach } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { addDays, dhakaInstant, today } from "@/lib/crm/dates";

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

const NEXT: Record<string, { status?: string; label: string; followUpDays?: number }> = {
  sent: { status: "sent", label: "Contacted", followUpDays: 3 },
  followup: { label: "Followed up", followUpDays: 4 },
  replied: { status: "replied", label: "Got a reply" },
  interested: { status: "interested", label: "Interested", followUpDays: 2 },
  won: { status: "won", label: "Won" },
  lost: { status: "lost", label: "Lost" },
  draft: { status: "draft", label: "Reopened" },
};

/** One click on a prospect card: move it along the pipeline. */
export async function moveProspectAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  const step = String(fd.get("step") ?? "");
  const who = String(fd.get("who") ?? "prospect");
  const wsId = String(fd.get("workspaceId") ?? "") || null;
  const n = NEXT[step];
  if (!id || !n) return;
  if (step === "followup") await markFollowUp(id, user.id);
  const patch: Parameters<typeof updateOutreach>[2] = {};
  if (n.status) patch.status = n.status;
  if (step === "sent") patch.sentAt = new Date();
  if (step === "replied") patch.repliedAt = new Date();
  if (step === "won") patch.actualValue = Number(fd.get("value") ?? 0) || null;
  patch.nextFollowUpAt = n.followUpDays != null ? dhakaInstant(addDays(today(), n.followUpDays), "10:00") : step === "won" || step === "lost" ? null : undefined;
  if (Object.keys(patch).some((k) => patch[k as keyof typeof patch] !== undefined)) await updateOutreach(id, user.id, patch);
  await logActivity({
    userId: user.id,
    workspaceId: wsId,
    kind: "outreach_step",
    summary: `${n.label}: ${who}`,
    source: "manual",
  });
  refresh();
}

export async function deleteProspectAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (id) await deleteOutreach(id, user.id);
  refresh();
}
