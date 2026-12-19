"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import { goalInput, goalPatch, itemInput, itemPatch, ITEM_STATUSES, workspaceInput, workspacePatch } from "@/lib/crm/schemas";
import { CrmError, addGoal, addItem, addNote, addWorkspace, editGoal, editItem, editWorkspace } from "@/lib/crm/service";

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
    const ws = await editWorkspace(user.id, id ?? "", workspacePatch.parse(rest), "manual");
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
    const it = await addItem(user.id, workspace || null, itemInput.parse(rest), "manual");
    refresh(workspace);
    return { ok: true, message: `Added “${it.title}”.` };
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
