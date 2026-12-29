"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import { goalInput, goalPatch, itemInput, itemPatch, ITEM_STATUSES, workspaceInput, workspacePatch } from "@/lib/crm/schemas";
import { findWorkItem, listSteps, type WorkItemStepRow } from "@kit/database";
import { templateOf } from "@/lib/crm/item-templates";
import { CrmError, addGoal, addItem, addNote, addWorkspace, editGoal, editItem, editWorkspace, tickStep } from "@/lib/crm/service";

/**
 * Dashboard form actions. Plain <form action> posts — they work before any
 * JS loads — and every one goes through lib/crm/service so the activity log
 * sees dashboard edits exactly like Hermes edits.
 */

export type FormState = { ok: boolean; message: string } | null;

function fields(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$")) out[k] = v;
  return out;
}

function errorText(err: unknown): string {
  if (err instanceof z.ZodError) return err.issues.map((i) => i.message).join(" · ");
  if (err instanceof CrmError) return err.message;
  console.error("[crm action]", err);
  return "Something went wrong. Try again.";
}

function refresh(slug?: string | null) {
  revalidatePath("/dashboard", "layout");
  if (slug) revalidatePath(`/dashboard/workspaces/${slug}`);
}

export async function createWorkspaceAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let slug: string;
  try {
    const ws = await addWorkspace(user.id, workspaceInput.parse(fields(fd)), "manual");
    slug = ws.slug;
  } catch (err) {
    return { ok: false, message: errorText(err) };
  }
  refresh();
  redirect(`/dashboard/workspaces/${slug}`);
}

export async function updateWorkspaceAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const { id, ...rest } = fields(fd);
    // Checkboxes: every ticked money goal (the form always sends the marker, so none ticked clears them).
    const money = fd.has("$moneyGoals") ? { moneyGoals: fd.getAll("moneyGoals").map(String) } : {};
    delete (rest as Record<string, unknown>).moneyGoals;
    const ws = await editWorkspace(user.id, id ?? "", workspacePatch.parse({ ...rest, ...money }), "manual");
    refresh(ws.slug);
    return { ok: true, message: "Saved." };
  } catch (err) {
    return { ok: false, message: errorText(err) };
  }
}

export async function createItemAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const { workspace, ...rest } = fields(fd);
    // A template shows up in the Type menu by its key: it fixes the kind and brings its steps.
    const tpl = templateOf(rest.kind);
    if (tpl) {
      rest.template = tpl.key;
      rest.kind = tpl.kind;
    }
    const it = await addItem(user.id, workspace || null, itemInput.parse(rest), "manual");
    refresh(workspace);
    return { ok: true, message: `Added “${it.title}”.` };
  } catch (err) {
    return { ok: false, message: errorText(err) };
  }
}

export type StepView = Pick<WorkItemStepRow, "stepKey" | "phase" | "label" | "done" | "na" | "owner" | "dueDate" | "doneBy" | "note" | "evidenceUrl"> & { doneAt: string | null };
export type ItemDetail = { id: string; title: string; status: string; notes: string | null; externalUrl: string | null; scheduledAt: string | null; template: string | null; steps: StepView[] };

/** One item with its checklist, for the detail drawer. */
export async function getItemDetailAction(id: string): Promise<ItemDetail | null> {
  const user = await requireUser();
  const it = await findWorkItem(user.id, id);
  if (!it) return null;
  const steps = await listSteps(user.id, id);
  return {
    id: it.id,
    title: it.title,
    status: it.status,
    notes: it.notes,
    externalUrl: it.externalUrl,
    scheduledAt: it.scheduledAt ? it.scheduledAt.toISOString() : null,
    template: it.template,
    steps: steps.map((s) => ({ stepKey: s.stepKey, phase: s.phase, label: s.label, done: s.done, na: s.na, owner: s.owner, dueDate: s.dueDate, doneBy: s.doneBy, note: s.note, evidenceUrl: s.evidenceUrl, doneAt: s.doneAt ? s.doneAt.toISOString() : null })),
  };
}

/** Tick a step from the dashboard: the same code path as the MCP tool, marked as manual. */
export async function tickStepAction(id: string, stepKey: string, done: boolean, note?: string): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();
  try {
    const r = await tickStep(user.id, id, stepKey, { done, note }, "manual");
    refresh(null);
    return { ok: true, message: `${r.done} of ${r.total} steps done.` };
  } catch (err) {
    return { ok: false, message: errorText(err) };
  }
}

/** One-click status change from an item card (no client state needed). */
export async function setItemStatusAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  const status = z.enum(ITEM_STATUSES).parse(fd.get("status"));
  await editItem(user.id, id, { status }, "manual");
  refresh(String(fd.get("slug") ?? "") || null);
}

/** Move an item to another board column (drag and drop). */
export async function moveItemAction(id: string, status: string, slug: string): Promise<{ ok: boolean }> {
  const user = await requireUser();
  const parsed = z.enum(ITEM_STATUSES).safeParse(status);
  if (!parsed.success) return { ok: false };
  await editItem(user.id, id, { status: parsed.data }, "manual");
  refresh(slug || null);
  return { ok: true };
}

export async function updateItemAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const { id, slug, ...rest } = fields(fd);
    await editItem(user.id, id ?? "", itemPatch.parse(rest), "manual");
    refresh(slug);
    return { ok: true, message: "Saved." };
  } catch (err) {
    return { ok: false, message: errorText(err) };
  }
}

export async function createGoalAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const { workspace, ...rest } = fields(fd);
    const g = await addGoal(user.id, workspace || null, goalInput.parse(rest), "manual");
    refresh(workspace);
    return { ok: true, message: `Goal “${g.title}” added.` };
  } catch (err) {
    return { ok: false, message: errorText(err) };
  }
}

export async function updateGoalValueAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const { id, slug, ...rest } = fields(fd);
    await editGoal(user.id, id ?? "", goalPatch.parse(rest), "manual");
    refresh(slug);
    return { ok: true, message: "Updated." };
  } catch (err) {
    return { ok: false, message: errorText(err) };
  }
}

export async function logNoteAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const { workspace, summary } = fields(fd);
    const text = z.string().trim().min(3, "Write at least a few words.").max(500).parse(summary);
    await addNote(user.id, workspace || null, text, "manual");
    refresh(workspace);
    return { ok: true, message: "Logged." };
  } catch (err) {
    return { ok: false, message: errorText(err) };
  }
}
