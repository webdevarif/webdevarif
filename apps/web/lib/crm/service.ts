import "server-only";

import {
  createGoal,
  createWorkItem,
  createWorkspace,
  findGoal,
  findWorkItem,
  findWorkspace,
  deleteWorkItem,
  insertSteps,
  listSteps,
  logActivity,
  nextStepPosition,
  updateGoal,
  updateStep,
  updateStepsTx,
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
import { MILESTONE_STEPS, templateOf, type TemplateStep } from "./item-templates";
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
    moneyGoals: [...new Set(input.moneyGoals)],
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
  if (patch.moneyGoals !== undefined) next.moneyGoals = [...new Set(patch.moneyGoals)];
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

function scheduleOf(day?: string, hhmm?: string, iso?: string): Date | null {
  if (iso) return new Date(iso);
  if (!day) return null;
  return dhakaInstant(day, hhmm ?? "10:00");
}

/** The day a template step is due: the item's scheduled day (Dhaka) plus the step's offset. */
function stepDue(scheduledAt: Date | null, offset: number | undefined): string | null {
  if (!scheduledAt || offset === undefined) return null;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(scheduledAt);
  return new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
}

const stepRow = (userId: string, itemId: string, scheduledAt: Date | null, s: TemplateStep, position: number) => ({
  userId,
  itemId,
  position,
  phase: s.phase,
  stepKey: s.key,
  label: s.label,
  owner: s.owner,
  dueDate: stepDue(scheduledAt, s.dueOffsetDays),
});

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
    scheduledAt: scheduleOf(input.scheduledDay, input.scheduledTime, input.scheduledAt),
    channel: input.channel ?? tpl?.channel ?? null,
    template: tpl?.key ?? null,
    notes: input.notes ?? null,
    externalUrl: input.externalUrl ?? null,
    completedAt: done ? new Date() : null,
    source,
  });
  if (tpl) await insertSteps(tpl.steps.map((s, i) => stepRow(userId, item.id, item.scheduledAt, s, i + 1)));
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
  if (patch.publishedAt !== undefined) next.publishedAt = new Date(patch.publishedAt);
  if (patch.appendNote) {
    const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", dateStyle: "short" }).format(new Date());
    next.notes = [patch.notes ?? item.notes, `${stamp}: ${patch.appendNote}`].filter(Boolean).join("\n");
  }
  if (patch.externalId !== undefined) next.externalId = patch.externalId;
  if (patch.scheduledAt !== undefined) next.scheduledAt = new Date(patch.scheduledAt);
  else if (patch.scheduledDay !== undefined) next.scheduledAt = scheduleOf(patch.scheduledDay, patch.scheduledTime);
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
  // Rescheduled: step due days follow the new time.
  if (next.scheduledAt !== undefined && row.template) {
    const tpl = templateOf(row.template);
    if (tpl) {
      await updateStepsTx(
        userId,
        id,
        tpl.steps.filter((t) => t.dueOffsetDays !== undefined).map((t) => ({ stepKey: t.key, patch: { dueDate: stepDue(row.scheduledAt, t.dueOffsetDays) } })),
      );
    }
  }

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

export type StepBy = "manual" | "hermes" | "mcp" | "auto" | "argus" | "arif";
export const STEP_BY: StepBy[] = ["manual", "hermes", "mcp", "auto", "argus", "arif"];
/** running = an agent is working on it now (shown animated in the dashboard). */
export type StepState = "done" | "todo" | "na" | "running";

/** Add the template's steps the item does not have yet; refresh owner and due day on the ones it has. Never removes or resets progress. */
export async function applyTemplate(userId: string, itemId: string, key: string, source: Source): Promise<{ item: WorkItemRow; added: number }> {
  const tpl = templateOf(key);
  if (!tpl) throw new CrmError(`Unknown template "${key}". Use list_templates.`);
  const item = await findWorkItem(userId, itemId);
  if (!item) throw new CrmError("No item with that id.");
  const have = new Set((await listSteps(userId, itemId)).map((s) => s.stepKey));
  const start = await nextStepPosition(itemId);
  const fresh = tpl.steps.filter((s) => !have.has(s.key));
  const added = await insertSteps(fresh.map((s, i) => stepRow(userId, itemId, item.scheduledAt, s, start + i)));
  await updateStepsTx(
    userId,
    itemId,
    tpl.steps.filter((s) => have.has(s.key)).map((s) => ({ stepKey: s.key, patch: { owner: s.owner, dueDate: stepDue(item.scheduledAt, s.dueOffsetDays) } })),
  );
  const row = (await updateWorkItem(userId, itemId, { template: tpl.key })) ?? item;
  if (added) await logActivity({ userId, workspaceId: row.workspaceId, itemId, kind: "item_template", summary: `${tpl.label} checklist added to: ${row.title} (${added} steps)`, source });
  return { item: row, added };
}

export async function addStep(
  userId: string,
  itemId: string,
  input: { phase: string; label: string; key?: string; owner?: "hermes" | "argus" | "arif"; dueDate?: string },
): Promise<WorkItemStepRow> {
  const item = await findWorkItem(userId, itemId);
  if (!item) throw new CrmError("No item with that id.");
  const position = await nextStepPosition(itemId);
  const key = input.key?.trim() || `X${position}`;
  const n = await insertSteps([{ userId, itemId, position, phase: input.phase, stepKey: key, label: input.label, owner: input.owner ?? "hermes", dueDate: input.dueDate ?? null }]);
  if (!n) throw new CrmError(`The item already has a step "${key}".`);
  return (await listSteps(userId, itemId)).find((s) => s.stepKey === key)!;
}

export type StepUpdate = { step: string; state?: StepState; done?: boolean; note?: string; evidenceUrl?: string; by?: StepBy };

const sourceOfBy = (by: StepBy): "manual" | "hermes" | "mcp" | "system" => (by === "manual" || by === "arif" ? "manual" : by === "hermes" ? "hermes" : by === "auto" ? "system" : "mcp");

/**
 * Tick, un-tick or mark n/a one or many steps of an item, all in one
 * transaction. Idempotent. Rules: the first finished step moves a "to do"
 * item to "in progress"; when every step is done or n/a the item is done. A
 * published video stays "in progress" until then. n/a needs a note.
 */
export async function tickSteps(
  userId: string,
  itemId: string,
  updates: StepUpdate[],
  defaultBy: StepBy,
): Promise<{ lines: string[]; item: WorkItemRow; done: number; total: number }> {
  const item = await findWorkItem(userId, itemId);
  if (!item) throw new CrmError("No item with that id.");
  const steps = await listSteps(userId, itemId);
  const byKey = new Map(steps.map((s) => [s.stepKey, s]));
  const plan: { stepKey: string; patch: Parameters<typeof updateStep>[3]; label: string; state: StepState; by: StepBy }[] = [];
  const next = new Map(steps.map((s) => [s.stepKey, { done: s.done, na: s.na }]));

  for (const u of updates) {
    const cur = byKey.get(u.step);
    if (!cur) throw new CrmError(`This item has no step "${u.step}". Steps: ${steps.map((s) => s.stepKey).join(", ") || "none"}.`);
    const state: StepState = u.state ?? (u.done === false ? "todo" : "done");
    if (state === "na" && !(u.note ?? cur.note)?.trim()) throw new CrmError(`Step ${u.step}: marking it n/a needs a note saying why.`);
    const by = u.by ?? defaultBy;
    const patch: Parameters<typeof updateStep>[3] = {};
    const wasFinished = cur.done || cur.na;
    if (state === "running") {
      Object.assign(patch, { done: false, na: false, doneAt: null, doneBy: null, startedAt: new Date() });
    } else if (state === "todo") {
      Object.assign(patch, { done: false, na: false, doneAt: null, doneBy: null, startedAt: null });
    } else if (state !== (cur.na ? "na" : cur.done ? "done" : "todo")) {
      Object.assign(patch, { done: state === "done", na: state === "na", doneAt: new Date(), doneBy: by });
    }
    if (u.note !== undefined) patch.note = u.note || null;
    if (u.evidenceUrl !== undefined) patch.evidenceUrl = u.evidenceUrl || null;
    plan.push({ stepKey: u.step, patch, label: cur.label, state, by });
    next.set(u.step, { done: state === "done", na: state === "na" });
    void wasFinished;
  }

  await updateStepsTx(userId, itemId, plan.filter((p) => Object.keys(p.patch).length).map((p) => ({ stepKey: p.stepKey, patch: p.patch })));

  const total = steps.length;
  const finished = [...next.values()].filter((v) => v.done || v.na).length;
  let row = item;
  const anyFinished = plan.some((p) => p.state !== "todo");
  if (anyFinished && item.status === "todo") row = await editItem(userId, itemId, { status: "doing" }, sourceOfBy(defaultBy) === "manual" ? "manual" : "mcp");
  if (total > 0 && finished === total && row.status !== "done") row = await editItem(userId, itemId, { status: "done" }, sourceOfBy(defaultBy) === "manual" ? "manual" : "mcp");
  if (total > 0 && finished < total && row.status === "done" && plan.some((p) => p.state === "todo")) row = await editItem(userId, itemId, { status: "doing" }, "manual");

  for (const p of plan) {
    const was = byKey.get(p.stepKey)!;
    if (p.state === "done" && !was.done && MILESTONE_STEPS.has(p.stepKey) && item.template) {
      await logActivity({ userId, workspaceId: item.workspaceId, itemId, kind: "step_done", summary: `${p.stepKey} done: ${p.label.slice(0, 80)} (${item.title})`, source: sourceOfBy(p.by) });
    }
  }
  return {
    lines: plan.map((p) => `${p.stepKey} ${p.state === "done" ? "done" : p.state === "na" ? "n/a" : p.state === "running" ? "running" : "not done"}: ${p.label}`),
    item: row,
    done: finished,
    total,
  };
}

/**
 * MCP callers are agents: they may not act as the owner. Refuses by "arif" /
 * "manual" and any change to a step the owner holds (approvals). The owner
 * ticks those in the dashboard only.
 */
export async function assertAgentMayTick(userId: string, itemId: string, updates: { step: string; by?: string | null }[]): Promise<void> {
  if (updates.some((u) => u.by === "arif" || u.by === "manual")) throw new CrmError("Refused: agents cannot tick steps as the owner. The owner approves in the dashboard.");
  const steps = await listSteps(userId, itemId);
  const owned = updates.filter((u) => steps.find((s) => s.stepKey === u.step)?.owner === "arif").map((u) => u.step);
  if (owned.length) throw new CrmError(`Refused: ${owned.join(", ")} ${owned.length > 1 ? "are" : "is"} the owner's step. Only the owner can approve it, in the dashboard.`);
}

/** One step: the same as tickSteps with a single update. */
export async function tickStep(
  userId: string,
  itemId: string,
  stepKey: string,
  opts: { done?: boolean; state?: StepState; note?: string; evidenceUrl?: string; by?: StepBy },
  by: StepBy,
): Promise<{ step: WorkItemStepRow; item: WorkItemRow; done: number; total: number }> {
  const r = await tickSteps(userId, itemId, [{ step: stepKey, ...opts }], by);
  const step = (await listSteps(userId, itemId)).find((s) => s.stepKey === stepKey)!;
  return { step, item: r.item, done: r.done, total: r.total };
}

/** Hard delete, only for items already dropped. Steps go with it. */
export async function removeItem(userId: string, id: string, confirm: boolean): Promise<string> {
  const it = await findWorkItem(userId, id);
  if (!it) throw new CrmError("No item with that id.");
  if (it.status !== "dropped") throw new CrmError(`Only dropped items can be deleted. This one is "${it.status}": drop it first with update_item status=dropped.`);
  if (!confirm) throw new CrmError(`Refused: pass confirm: true to delete "${it.title}" for good.`);
  await deleteWorkItem(userId, id);
  await logActivity({ userId, workspaceId: it.workspaceId, kind: "item_deleted", summary: `Deleted: ${it.title}`, source: "mcp" });
  return it.title;
}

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

