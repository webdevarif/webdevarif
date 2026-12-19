import "server-only";

import {
  createGoal,
  createWorkItem,
  createWorkspace,
  findGoal,
  findWorkItem,
  findWorkspace,
  insertSteps,
  listSteps,
  logActivity,
  nextStepPosition,
  updateGoal,
  updateStep,
  updateWorkItem,
  updateWorkspace,
  workspaceSlugTaken,
  type GoalRow,
  type WorkItemRow,
  type WorkItemStepRow,
  type WorkspaceRow,
} from "@kit/database";

import { dhakaInstant } from "./dates";
import { fmtNum } from "./format";
import { MILESTONE_STEPS, templateOf } from "./item-templates";
import type { GoalInput, ItemInput, WorkspaceInput } from "./schemas";
import type { goalPatch, itemPatch, workspacePatch } from "./schemas";
import type { z } from "zod";

/**
 * Every write in the CRM goes through here — dashboard forms and MCP tools
 * alike — so each change lands in the activity log the same way. Drift
 * detection reads that log, so a write path that skipped it would make a
 * busy workspace look neglected.
 */

export type Source = "manual" | "hermes" | "mcp" | "api";

export class CrmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CrmError";
  }
}

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 60) || "workspace"
  );
}

async function uniqueSlug(userId: string, base: string): Promise<string> {
  let slug = base;
  for (let i = 2; await workspaceSlugTaken(userId, slug); i++) slug = `${base}-${i}`.slice(0, 60);
  return slug;
}

// ─── Workspaces ───────────────────────────────────────────────────────

export async function addWorkspace(userId: string, input: WorkspaceInput, source: Source): Promise<WorkspaceRow> {
  const slug = await uniqueSlug(userId, input.slug ?? slugify(input.name));
  const ws = await createWorkspace({
    userId,
    slug,
    name: input.name,
    description: input.description ?? null,
    color: input.color,
    type: input.type,
    focusTarget: input.focusTarget,
  });
  await logActivity({
    userId,
    workspaceId: ws.id,
    kind: "workspace_created",
    summary: `Workspace ${ws.name} created`,
    source,
  });
  return ws;
}

export async function editWorkspace(
  userId: string,
  ref: string,
  patch: z.output<typeof workspacePatch>,
  source: Source,
): Promise<WorkspaceRow> {
  const ws = await requireWorkspace(userId, ref);
  const next: Parameters<typeof updateWorkspace>[2] = {};
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.description !== undefined) next.description = patch.description;
  if (patch.color !== undefined) next.color = patch.color;
  if (patch.type !== undefined) next.type = patch.type;
  if (patch.focusTarget !== undefined) next.focusTarget = patch.focusTarget;
  if (patch.status !== undefined) next.status = patch.status;
  if (patch.slug !== undefined && patch.slug !== ws.slug) next.slug = await uniqueSlug(userId, patch.slug);
  const row = await updateWorkspace(userId, ws.id, next);
  if (!row) throw new CrmError("Workspace not found.");
  if (patch.status && patch.status !== ws.status) {
    await logActivity({
      userId,
      workspaceId: ws.id,
      kind: "workspace_status",
      summary: `${ws.name} is now ${patch.status}`,
      source,
    });
  }
  return row;
}

/**
 * Set or clear a workspace's icon. Returns the previous key so the caller can
 * delete the old object once the row points at the new one.
 */
export async function setWorkspaceIcon(
  userId: string,
  ref: string,
  iconKey: string | null,
  source: Source,
): Promise<{ row: WorkspaceRow; previous: string | null }> {
  const ws = await requireWorkspace(userId, ref);
  const row = await updateWorkspace(userId, ws.id, { iconKey });
  if (!row) throw new CrmError("Workspace not found.");
  await logActivity({
    userId,
    workspaceId: ws.id,
    kind: "workspace_icon",
    summary: iconKey ? `New icon for ${ws.name}` : `Removed the icon of ${ws.name}`,
    source,
  });
  return { row, previous: ws.iconKey };
}

export async function requireWorkspace(userId: string, ref: string): Promise<WorkspaceRow> {
  const ws = await findWorkspace(userId, ref);
  if (!ws) throw new CrmError(`No workspace matches "${ref}". Use list_workspaces to see them.`);
  return ws;
}

// ─── Items ────────────────────────────────────────────────────────────

function scheduleOf(day?: string, hhmm?: string): Date | null {
  if (!day) return null;
  return dhakaInstant(day, hhmm ?? "10:00");
}

export async function addItem(
  userId: string,
  workspaceRef: string | null,
  input: ItemInput,
  source: Source,
): Promise<WorkItemRow> {
  const ws = workspaceRef ? await requireWorkspace(userId, workspaceRef) : null;
  const done = input.status === "done";
  const tpl = input.template ? templateOf(input.template) : null;
  if (input.template && !tpl) throw new CrmError(`Unknown template "${input.template}". Use list_templates.`);
  if (tpl && ws && !tpl.workspaceTypes.includes(ws.type)) throw new CrmError(`The ${tpl.label} template is for ${tpl.workspaceTypes.join(", ")} workspaces.`);
  const item = await createWorkItem({
    userId,
    workspaceId: ws?.id ?? null,
    title: input.title,
    kind: tpl ? tpl.kind : input.kind,
    status: input.status,
    priority: input.priority,
    dueDate: input.dueDate ?? null,
    scheduledAt: scheduleOf(input.scheduledDay, input.scheduledTime),
    channel: input.channel ?? tpl?.channel ?? null,
    template: tpl?.key ?? null,
    notes: input.notes ?? null,
    externalUrl: input.externalUrl ?? null,
    completedAt: done ? new Date() : null,
    source,
  });
  if (tpl) await insertSteps(tpl.steps.map((s, i) => ({ userId, itemId: item.id, position: i + 1, phase: s.phase, stepKey: s.key, label: s.label })));
  await logActivity({
    userId,
    workspaceId: ws?.id ?? null,
    itemId: item.id,
    kind: done ? "item_done" : "item_created",
    summary: done ? `Done: ${item.title}` : `Added ${item.kind}: ${item.title}`,
    source,
  });
  return item;
}

const STATUS_VERB: Record<string, { kind: string; verb: string }> = {
  doing: { kind: "item_started", verb: "Started" },
  done: { kind: "item_done", verb: "Done" },
  dropped: { kind: "item_dropped", verb: "Dropped" },
  todo: { kind: "item_reopened", verb: "Reopened" },
};

export async function editItem(
  userId: string,
  id: string,
  patch: z.output<typeof itemPatch>,
  source: Source,
): Promise<WorkItemRow> {
  const item = await findWorkItem(userId, id);
  if (!item) throw new CrmError("No item with that id.");

  const next: Parameters<typeof updateWorkItem>[2] = {};
  if (patch.title !== undefined) next.title = patch.title;
  if (patch.kind !== undefined) next.kind = patch.kind;
  if (patch.priority !== undefined) next.priority = patch.priority;
  if (patch.dueDate !== undefined) next.dueDate = patch.dueDate;
  if (patch.channel !== undefined) next.channel = patch.channel;
  if (patch.notes !== undefined) next.notes = patch.notes;
  if (patch.externalUrl !== undefined) next.externalUrl = patch.externalUrl;
  if (patch.publishStatus !== undefined) next.publishStatus = patch.publishStatus;
  if (patch.publishedAt !== undefined) next.publishedAt = patch.publishedAt;
  if (patch.externalId !== undefined) next.externalId = patch.externalId;
  if (patch.scheduledDay !== undefined) next.scheduledAt = scheduleOf(patch.scheduledDay, patch.scheduledTime);
  let movedTo: WorkspaceRow | null = null;
  if (patch.workspace !== undefined) {
    movedTo = await requireWorkspace(userId, patch.workspace);
    next.workspaceId = movedTo.id;
  }
  const statusChanged = patch.status !== undefined && patch.status !== item.status;
  if (statusChanged) {
    next.status = patch.status;
    next.completedAt = patch.status === "done" ? new Date() : null;
  }

  const row = await updateWorkItem(userId, id, next);
  if (!row) throw new CrmError("No item with that id.");

  if (statusChanged) {
    const v = STATUS_VERB[patch.status!]!;
    await logActivity({
      userId,
      workspaceId: row.workspaceId,
      itemId: row.id,
      kind: v.kind,
      summary: `${v.verb}: ${row.title}`,
      source,
    });
  } else if (movedTo) {
    await logActivity({
      userId,
      workspaceId: row.workspaceId,
      itemId: row.id,
      kind: "item_moved",
      summary: `Moved to ${movedTo.name}: ${row.title}`,
      source,
    });
  }
  return row;
}

// ─── Steps ────────────────────────────────────────────────────────────

export type StepBy = "manual" | "hermes" | "mcp" | "auto";
const byOf = (s: Source): StepBy => (s === "manual" ? "manual" : s === "hermes" ? "hermes" : "mcp");

/** Add the template's steps the item does not have yet. Never removes or resets anything. */
export async function applyTemplate(userId: string, itemId: string, key: string, source: Source): Promise<{ item: WorkItemRow; added: number }> {
  const tpl = templateOf(key);
  if (!tpl) throw new CrmError(`Unknown template "${key}". Use list_templates.`);
  const item = await findWorkItem(userId, itemId);
  if (!item) throw new CrmError("No item with that id.");
  const have = new Set((await listSteps(userId, itemId)).map((s) => s.stepKey));
  const start = await nextStepPosition(itemId);
  const fresh = tpl.steps.filter((s) => !have.has(s.key));
  const added = await insertSteps(fresh.map((s, i) => ({ userId, itemId, position: start + i, phase: s.phase, stepKey: s.key, label: s.label })));
  const row = (await updateWorkItem(userId, itemId, { template: tpl.key })) ?? item;
  if (added) await logActivity({ userId, workspaceId: row.workspaceId, itemId, kind: "item_template", summary: `${tpl.label} checklist added to: ${row.title} (${added} steps)`, source });
  return { item: row, added };
}

export async function addStep(
  userId: string,
  itemId: string,
  input: { phase: string; label: string; key?: string },
): Promise<WorkItemStepRow> {
  const item = await findWorkItem(userId, itemId);
  if (!item) throw new CrmError("No item with that id.");
  const position = await nextStepPosition(itemId);
  const key = input.key?.trim() || `X${position}`;
  const n = await insertSteps([{ userId, itemId, position, phase: input.phase, stepKey: key, label: input.label }]);
  if (!n) throw new CrmError(`The item already has a step "${key}".`);
  return (await listSteps(userId, itemId)).find((s) => s.stepKey === key)!;
}

/**
 * Tick (or untick) one step. Idempotent: ticking a done step only refreshes
 * the note. The first tick moves a "to do" item to "in progress"; a plain
 * task whose steps are all done is closed. A video is never closed by its
 * steps: it is done when it goes public.
 */
export async function tickStep(
  userId: string,
  itemId: string,
  stepKey: string,
  opts: { done?: boolean; note?: string; evidenceUrl?: string },
  by: StepBy,
): Promise<{ step: WorkItemStepRow; item: WorkItemRow; done: number; total: number }> {
  const item = await findWorkItem(userId, itemId);
  if (!item) throw new CrmError("No item with that id.");
  const steps = await listSteps(userId, itemId);
  const cur = steps.find((s) => s.stepKey === stepKey);
  if (!cur) throw new CrmError(`This item has no step "${stepKey}". Steps: ${steps.map((s) => s.stepKey).join(", ") || "none"}.`);
  const done = opts.done ?? true;
  const patch: Parameters<typeof updateStep>[3] = {};
  if (done !== cur.done) {
    patch.done = done;
    patch.doneAt = done ? new Date() : null;
    patch.doneBy = done ? by : null;
  }
  if (opts.note !== undefined) patch.note = opts.note || null;
  if (opts.evidenceUrl !== undefined) patch.evidenceUrl = opts.evidenceUrl || null;
  const step = Object.keys(patch).length ? ((await updateStep(userId, itemId, stepKey, patch)) ?? cur) : cur;

  const total = steps.length;
  const doneCount = steps.filter((s) => (s.stepKey === stepKey ? done : s.done)).length;
  let row = item;
  if (done && item.status === "todo") row = (await editItem(userId, itemId, { status: "doing" }, by === "manual" ? "manual" : "mcp")) ?? item;
  if (done && item.kind !== "video" && total > 0 && doneCount === total && row.status !== "done") {
    row = await editItem(userId, itemId, { status: "done" }, by === "manual" ? "manual" : "mcp");
  }
  if (done && !cur.done && MILESTONE_STEPS.has(stepKey) && item.template) {
    await logActivity({ userId, workspaceId: item.workspaceId, itemId, kind: "step_done", summary: `${stepKey} done: ${step.label.slice(0, 80)} (${item.title})`, source: by === "manual" ? "manual" : by === "hermes" ? "hermes" : by === "auto" ? "system" : "mcp" });
  }
  return { step, item: row, done: doneCount, total };
}

export { byOf as stepByOf };

// ─── Goals ────────────────────────────────────────────────────────────

export async function addGoal(
  userId: string,
  workspaceRef: string | null,
  input: GoalInput,
  source: Source,
): Promise<GoalRow> {
  const ws = workspaceRef ? await requireWorkspace(userId, workspaceRef) : null;
  const goal = await createGoal({
    userId,
    workspaceId: ws?.id ?? null,
    title: input.title,
    description: input.description ?? null,
    unit: input.unit ?? null,
    startValue: input.startValue ?? input.currentValue,
    currentValue: input.currentValue,
    targetValue: input.targetValue,
    dueDate: input.dueDate ?? null,
  });
  await logActivity({
    userId,
    workspaceId: ws?.id ?? null,
    kind: "goal_created",
    summary: `New goal: ${goal.title} → ${fmtNum(goal.targetValue, goal.unit)}`,
    source,
  });
  return goal;
}

export async function editGoal(
  userId: string,
  id: string,
  patch: z.output<typeof goalPatch>,
  source: Source,
): Promise<GoalRow> {
  const goal = await findGoal(userId, id);
  if (!goal) throw new CrmError("No goal with that id.");
  const next: Parameters<typeof updateGoal>[2] = {};
  if (patch.title !== undefined) next.title = patch.title;
  if (patch.description !== undefined) next.description = patch.description;
  if (patch.unit !== undefined) next.unit = patch.unit;
  if (patch.targetValue !== undefined) next.targetValue = patch.targetValue;
  if (patch.startValue !== undefined) next.startValue = patch.startValue;
  if (patch.currentValue !== undefined) next.currentValue = patch.currentValue;
  if (patch.dueDate !== undefined) next.dueDate = patch.dueDate;
  if (patch.status !== undefined) next.status = patch.status;
  // Reaching the target marks it achieved unless told otherwise.
  const target = patch.targetValue ?? goal.targetValue;
  const current = patch.currentValue ?? goal.currentValue;
  const goingDown = target < (patch.startValue ?? goal.startValue);
  if (patch.status === undefined && goal.status === "active" && (goingDown ? current <= target : current >= target)) {
    next.status = "achieved";
  }
  const row = await updateGoal(userId, id, next);
  if (!row) throw new CrmError("No goal with that id.");
  if (patch.currentValue !== undefined && patch.currentValue !== goal.currentValue) {
    await logActivity({
      userId,
      workspaceId: row.workspaceId,
      kind: "goal_updated",
      summary: `${row.title}: ${fmtNum(goal.currentValue, row.unit)} → ${fmtNum(row.currentValue, row.unit)}`,
      detail: { from: goal.currentValue, to: row.currentValue },
      source,
    });
  }
  return row;
}

// ─── Notes ────────────────────────────────────────────────────────────

export async function addNote(
  userId: string,
  workspaceRef: string | null,
  summary: string,
  source: Source,
  detail?: Record<string, unknown>,
) {
  const ws = workspaceRef ? await requireWorkspace(userId, workspaceRef) : null;
  return logActivity({
    userId,
    workspaceId: ws?.id ?? null,
    kind: "note",
    summary,
    detail: detail ?? null,
    source,
  });
}

