import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { findWorkItem, listActiveTemplatedItems, listActivity, listGoals, listOpenSteps, listSteps, listWorkItems, listWorkspaces, stepCounts, type ApiKeyRow, type WorkItemRow } from "@kit/database";

import { fmtDay, fmtTime, relDay } from "@/lib/crm/dates";
import { fmtNum, goalProgress } from "@/lib/crm/format";
import { buildOverview } from "@/lib/crm/insights";
import {
  ITEM_KINDS,
  ITEM_STATUSES,
  goalInput,
  goalPatch,
  itemInput,
  itemPatch,
  workspaceInput,
  workspacePatch,
} from "@/lib/crm/schemas";
import { ITEM_TEMPLATES, TEMPLATE_KEYS } from "@/lib/crm/item-templates";
import { BLOG_TOOL_SCOPES, registerBlogTools } from "./blog";
import { CHANNEL_TOOL_SCOPES, registerChannelTools } from "./channels";
import { OUTREACH_TOOL_SCOPES, registerOutreachTools } from "./outreach";
import { POST_TOOL_SCOPES, registerPostTools } from "./posts";
import { assertAgentMayTick, CrmError, STEP_BY, addGoal, addItem, addNote, addStep, addWorkspace, applyTemplate, editGoal, editItem, editWorkspace, removeItem, requireWorkspace, tickSteps } from "@/lib/crm/service";

/**
 * The CRM over MCP: Hermes (or any agent) reads where things stand and
 * writes what happened — new tasks, scheduled posts, finished work, goal
 * numbers, a note of what was done today. Every write is logged to the
 * activity diary with source "mcp", the same as a dashboard edit.
 */

function text(body: string, isError = false) {
  return { content: [{ type: "text" as const, text: body }], ...(isError ? { isError: true } : {}) };
}

function guard(key: ApiKeyRow, scope: "crm:read" | "crm:write") {
  return key.scopes.includes(scope)
    ? null
    : text(`Refused: this API key is missing the '${scope}' scope. Add it under Projects → API Keys.`, true);
}

async function run(fn: () => Promise<ReturnType<typeof text>>) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CrmError) return text(err.message, true);
    if (err instanceof z.ZodError) return text(err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), true);
    throw err;
  }
}

function itemLine(it: WorkItemRow, wsName?: string, prog?: { done: number; total: number }): string {
  const when = it.scheduledAt
    ? `${fmtDay(dayKey(it))} ${fmtTime(it.scheduledAt)}`
    : it.dueDate
      ? `due ${fmtDay(it.dueDate)} (${relDay(it.dueDate)})`
      : "no date";
  const bits = [
    `[${it.status}]`,
    it.title,
    prog ? `[${prog.done}/${prog.total}]` : "",
    `· ${it.kind}${it.channel ? `/${it.channel}` : ""}`,
    `· ${when}`,
    it.priority !== "normal" ? `· ${it.priority}` : "",
    wsName ? `· ${wsName}` : "",
  ].filter(Boolean);
  return `- ${bits.join(" ")}\n  id: ${it.id}`;
}

function dayKey(it: WorkItemRow): string {
  return it.scheduledAt ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(it.scheduledAt) : (it.dueDate ?? "");
}

export function registerCrmTools(server: Pick<McpServer, "registerTool">, key: ApiKeyRow): void {
  const userId = key.userId;
  const source = "mcp" as const;

  server.registerTool(
    "crm_overview",
    {
      title: "Where do I stand?",
      description:
        "Today's items, overdue work, the next 7 days, every active workspace's health (on-track / drifting / neglected, with the reason), and goal progress. Start here.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () =>
      guard(key, "crm:read") ??
      run(async () => {
        const o = await buildOverview(userId);
        const wsName = new Map(o.workspaces.map((w) => [w.ws.id, w.ws.name]));
        const L: string[] = [`Today is ${o.today}.`, ""];
        L.push(`Workspaces (${o.workspaces.length}):`);
        for (const w of o.workspaces) {
          L.push(
            `- ${w.ws.name} [${w.health}] — ${w.reason} Open ${w.open}, overdue ${w.overdue}, done this week ${w.doneWeek}.`,
          );
        }
        L.push("", `Today (${o.todayItems.length}):`, ...(o.todayItems.length ? o.todayItems.map((i) => itemLine(i, wsName.get(i.workspaceId ?? ""))) : ["- nothing planned"]));
        const vids = await listActiveTemplatedItems(userId);
        if (vids.length) {
          const prog = await stepCounts(userId, vids.map((v) => v.id));
          L.push("", `Videos in production (${vids.length}):`);
          for (const v of vids) {
            const p = prog.get(v.id);
            const nx = (await listSteps(userId, v.id)).find((x) => !x.done && !x.na);
            const at = v.scheduledAt ? ` · goes out ${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" }).format(v.scheduledAt)} Dhaka${v.publishStatus === "published" ? " (public)" : ""}` : "";
            L.push(`- ${v.title.replace(/^YT\s*·\s*/i, "")} [${p?.done ?? 0}/${p?.total ?? 0}]${at}${nx ? ` · next ${nx.stepKey} ${nx.label} (${nx.owner})` : ""}`);
          }
        }
        L.push("", `Overdue (${o.overdue.length}):`, ...(o.overdue.length ? o.overdue.map((i) => itemLine(i, wsName.get(i.workspaceId ?? ""))) : ["- none"]));
        L.push("", `Next 7 days (${o.upcoming.length}):`, ...(o.upcoming.length ? o.upcoming.map((i) => itemLine(i, wsName.get(i.workspaceId ?? ""))) : ["- nothing scheduled"]));
        L.push("", `Goals (${o.goals.length}):`);
        for (const g of o.goals) {
          L.push(`- ${g.title}: ${fmtNum(g.currentValue, g.unit)} of ${fmtNum(g.targetValue, g.unit)} (${g.progress}%)${g.dueDate ? `, due ${fmtDay(g.dueDate)}` : ""}\n  id: ${g.id}`);
        }
        return text(L.join("\n"));
      }),
  );

  server.registerTool(
    "list_workspaces",
    {
      title: "List workspaces",
      description: "Every workspace with its slug, colour, focus target and status.",
      inputSchema: z.object({ includeArchived: z.boolean().default(false) }),
      annotations: { readOnlyHint: true },
    },
    async ({ includeArchived }: { includeArchived: boolean }) =>
      guard(key, "crm:read") ??
      run(async () => {
        const rows = await listWorkspaces(userId, { includeArchived });
        if (!rows.length) return text("No workspaces yet. Use create_workspace.");
        return text(
          rows
            .map((w) => `- ${w.name} (slug: ${w.slug}) [${w.status}] focus target ${w.focusTarget}%${w.description ? ` — ${w.description}` : ""}\n  id: ${w.id}`)
            .join("\n"),
        );
      }),
  );

  server.registerTool(
    "create_workspace",
    {
      title: "Create workspace",
      description: "Add a workspace for a project or area (e.g. Surfacly, GoFitment, Outreach, YouTube).",
      inputSchema: workspaceInput,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const ws = await addWorkspace(userId, workspaceInput.parse(args), source);
        return text(`Created ${ws.name} (slug: ${ws.slug}).\nid: ${ws.id}`);
      }),
  );

  const updateWsSchema = workspacePatch.extend({ workspace: z.string().describe("Workspace name, slug or id.") });
  server.registerTool(
    "update_workspace",
    {
      title: "Update workspace",
      description: "Rename, recolour, change the focus target, or pause/archive a workspace.",
      inputSchema: updateWsSchema,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const { workspace, ...patch } = updateWsSchema.parse(args);
        const ws = await editWorkspace(userId, workspace, patch, source);
        return text(`Updated ${ws.name} [${ws.status}], focus target ${ws.focusTarget}%.`);
      }),
  );

  const listItemsSchema = z.object({
    workspace: z.string().optional().describe("Workspace name, slug or id. Omit for all."),
    status: z.enum(ITEM_STATUSES).optional(),
    kind: z.enum(ITEM_KINDS).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("From day YYYY-MM-DD."),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("To day YYYY-MM-DD."),
    limit: z.number().int().min(1).max(200).default(50),
  });
  server.registerTool(
    "list_items",
    {
      title: "List items",
      description: "Tasks, posts, videos and outreach steps, filtered by workspace, status, kind or date range. Open items only when status is omitted.",
      inputSchema: listItemsSchema,
      annotations: { readOnlyHint: true },
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = listItemsSchema.parse(args);
        const ws = f.workspace ? await requireWorkspace(userId, f.workspace) : null;
        const rows = await listWorkItems(userId, {
          workspaceId: ws?.id,
          statuses: f.status ? [f.status] : ["todo", "doing"],
          kind: f.kind,
          from: f.from,
          to: f.to,
          limit: f.limit,
        });
        const names = new Map((await listWorkspaces(userId, { includeArchived: true })).map((w) => [w.id, w.name]));
        const prog = await stepCounts(userId, rows.map((r) => r.id));
        return text(rows.length ? `${rows.length} item(s):\n${rows.map((r) => itemLine(r, names.get(r.workspaceId ?? ""), prog.get(r.id))).join("\n")}` : "No items match.");
      }),
  );

  const addItemSchema = itemInput.extend({ workspace: z.string().optional().describe("Workspace name, slug or id.") });
  server.registerTool(
    "add_item",
    {
      title: "Add item",
      description:
        "Add a task, a social post, a video, an outreach step or a milestone. Give scheduledDay (+ scheduledTime) for things that happen at a time (it shows on the calendar), dueDate for deadlines.",
      inputSchema: addItemSchema,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const { workspace, ...input } = addItemSchema.parse(args);
        const it = await addItem(userId, workspace ?? null, input, source);
        const n = it.template ? (await listSteps(userId, it.id)).length : 0;
        return text(`Added ${it.kind}: ${it.title} [${it.status}]${n ? `\n${n} steps created (${it.template})` : ""}\nid: ${it.id}`);
      }),
  );

  const updItemSchema = itemPatch.extend({ id: z.string().uuid().describe("Item id from list_items / add_item.") });
  server.registerTool(
    "update_item",
    {
      title: "Update item",
      description: "Change an item: mark it doing / done / dropped, reschedule, move to another workspace, add the published URL.",
      inputSchema: updItemSchema,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const { id, ...patch } = updItemSchema.parse(args);
        const it = await editItem(userId, id, patch, source);
        return text(`Updated: ${it.title} [${it.status}]`);
      }),
  );

  const logSchema = z.object({
    summary: z.string().trim().min(3).max(500).describe("What happened, one line, e.g. \"Sent 5 prospect emails\"."),
    workspace: z.string().optional().describe("Workspace name, slug or id."),
    detail: z.record(z.string(), z.unknown()).optional().describe("Any structured data worth keeping (counts, links)."),
  });
  server.registerTool(
    "log_activity",
    {
      title: "Log activity",
      description:
        "Write what was done into the diary. This is what keeps a workspace from looking neglected — call it after finishing work that has no item.",
      inputSchema: logSchema,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = logSchema.parse(args);
        await addNote(userId, f.workspace ?? null, f.summary, source, f.detail);
        return text(`Logged: ${f.summary}`);
      }),
  );

  server.registerTool(
    "recent_activity",
    {
      title: "Recent activity",
      description: "The latest diary entries, optionally for one workspace.",
      inputSchema: z.object({ workspace: z.string().optional(), limit: z.number().int().min(1).max(100).default(20) }),
      annotations: { readOnlyHint: true },
    },
    async ({ workspace, limit }: { workspace?: string; limit: number }) =>
      guard(key, "crm:read") ??
      run(async () => {
        const ws = workspace ? await requireWorkspace(userId, workspace) : null;
        const rows = await listActivity(userId, { workspaceId: ws?.id, limit });
        return text(rows.length ? rows.map((a) => `- ${a.occurredAt.toISOString().slice(0, 16).replace("T", " ")} UTC · ${a.summary} (${a.source})`).join("\n") : "No activity yet.");
      }),
  );

  server.registerTool(
    "list_goals",
    {
      title: "List goals",
      description: "Active goals with current value, target and progress.",
      inputSchema: z.object({ workspace: z.string().optional() }),
      annotations: { readOnlyHint: true },
    },
    async ({ workspace }: { workspace?: string }) =>
      guard(key, "crm:read") ??
      run(async () => {
        const ws = workspace ? await requireWorkspace(userId, workspace) : null;
        const rows = await listGoals(userId, { workspaceId: ws?.id, status: "active" });
        return text(
          rows.length
            ? rows.map((g) => `- ${g.title}: ${fmtNum(g.currentValue, g.unit)} / ${fmtNum(g.targetValue, g.unit)} (${goalProgress(g)}%)${g.dueDate ? ` due ${g.dueDate}` : ""}\n  id: ${g.id}`).join("\n")
            : "No active goals.",
        );
      }),
  );

  const setGoalSchema = goalInput.extend({ workspace: z.string().optional().describe("Workspace name, slug or id.") });
  server.registerTool(
    "set_goal",
    {
      title: "Create goal",
      description: "Add a measurable goal (MRR, installs, subscribers, posts per week …) to a workspace.",
      inputSchema: setGoalSchema,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const { workspace, ...input } = setGoalSchema.parse(args);
        const g = await addGoal(userId, workspace ?? null, input, source);
        return text(`Goal set: ${g.title} → ${fmtNum(g.targetValue, g.unit)}\nid: ${g.id}`);
      }),
  );

  const updGoalSchema = goalPatch.extend({ id: z.string().uuid() });
  server.registerTool(
    "update_goal",
    {
      title: "Update goal",
      description: "Record a goal's new current value (e.g. today's subscriber count) or change its target, due date or status.",
      inputSchema: updGoalSchema,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const { id, ...patch } = updGoalSchema.parse(args);
        const g = await editGoal(userId, id, patch, source);
        return text(`${g.title}: ${fmtNum(g.currentValue, g.unit)} / ${fmtNum(g.targetValue, g.unit)} (${goalProgress(g)}%) [${g.status}]`);
      }),
  );

  const stepBy = z.enum(STEP_BY as [string, ...string[]]).optional().describe("Who did it: hermes, argus, arif, auto, manual. Defaults to mcp.");
  const stepState = z.enum(["done", "todo", "na", "running"]).optional().describe("done, todo (un-tick), na (not applicable, needs a note) or running (you are starting it now; the dashboard animates it until you mark it done). Overrides done.");
  const tick = z.object({
    item: z.string().uuid().describe("Item id."),
    step: z.string().trim().min(1).max(16).describe("Step key, e.g. C5 (see get_item)."),
    done: z.boolean().default(true),
    state: stepState,
    by: stepBy,
    note: z.string().trim().max(500).optional().describe("What was done or the result, one line."),
    evidenceUrl: z.string().trim().url().max(2000).optional(),
  });
  server.registerTool(
    "tick_step",
    {
      title: "Tick a step",
      description: "Mark one checklist step running (call this when you START a step), done, not done, or n/a with an optional note and evidence link. Safe to repeat. The first tick moves a to-do item to in progress; when every step is done or n/a the item is done.",
      inputSchema: tick,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = tick.parse(args);
        await assertAgentMayTick(userId, f.item, [{ step: f.step, by: f.by }]);
        const r = await tickSteps(userId, f.item, [{ step: f.step, done: f.done, state: f.state, note: f.note, evidenceUrl: f.evidenceUrl, by: f.by as never }], "mcp");
        return text(`${r.lines.join("\n")}\n${r.item.title} [${r.item.status}] ${r.done}/${r.total}\nid: ${r.item.id}`);
      }),
  );

  const ticks = z.object({
    item: z.string().uuid().describe("Item id."),
    steps: z
      .array(
        z.object({
          step: z.string().trim().min(1).max(16),
          done: z.boolean().default(true),
          state: stepState,
          by: stepBy,
          note: z.string().trim().max(500).optional(),
          evidenceUrl: z.string().trim().url().max(2000).optional(),
        }),
      )
      .min(1)
      .max(60),
    by: stepBy,
  });
  server.registerTool(
    "tick_steps",
    {
      title: "Tick many steps",
      description: "Several steps of one item in one call and one transaction (all or nothing). Each: step, state done|todo|na (or done boolean), optional note, evidenceUrl, by. Returns one line per step and the new done/total.",
      inputSchema: ticks,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = ticks.parse(args);
        await assertAgentMayTick(userId, f.item, f.steps.map((x) => ({ step: x.step, by: x.by ?? f.by })));
        const r = await tickSteps(userId, f.item, f.steps.map((x) => ({ ...x, by: (x.by ?? f.by) as never })), "mcp");
        return text(`${r.lines.join("\n")}\n${r.item.title} [${r.item.status}] ${r.done}/${r.total}\nid: ${r.item.id}`);
      }),
  );

  const openSchema = z.object({
    workspace: z.string().trim().optional().describe("Workspace name, slug or id."),
    owner: z.enum(["hermes", "argus", "arif"]).optional(),
    dueBefore: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("YYYY-MM-DD: only steps due on or before this day."),
  });
  server.registerTool(
    "list_open_steps",
    { title: "Open steps", description: "Checklist steps still to do on live items. Filter by workspace, owner (who is waited on) and dueBefore. This answers \"what is waiting for Arif?\".", inputSchema: openSchema, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = openSchema.parse(args);
        const ws = f.workspace ? await requireWorkspace(userId, f.workspace) : null;
        const rows = await listOpenSteps(userId, { workspaceId: ws?.id, owner: f.owner, dueBefore: f.dueBefore });
        return text(rows.length ? `${rows.length} open step(s):\n${rows.map((r) => `- ${r.title.replace(/^YT\s*·\s*/i, "")} · ${r.stepKey} ${r.label} · owner ${r.owner}${r.dueDate ? ` · due ${r.dueDate}` : ""}\n  item: ${r.itemId}`).join("\n")}` : "No open steps match.");
      }),
  );

  const delSchema = z.object({ id: z.string().uuid(), confirm: z.boolean().default(false).describe("Must be true.") });
  server.registerTool(
    "delete_item",
    { title: "Delete item", description: "Permanently delete an item that is already dropped (and its steps). Needs confirm: true.", inputSchema: delSchema, annotations: { destructiveHint: true } },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = delSchema.parse(args);
        return text(`Deleted: ${await removeItem(userId, f.id, f.confirm)}`);
      }),
  );

  const addStepSchema = z.object({
    item: z.string().uuid(),
    phase: z.string().trim().min(1).max(60).describe("Group the step belongs to, e.g. \"B. Voice and timing\"."),
    label: z.string().trim().min(2).max(500),
    key: z.string().trim().min(1).max(16).optional().describe("Optional short id; generated when omitted."),
    owner: z.enum(["hermes", "argus", "arif"]).optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  });
  server.registerTool(
    "add_step",
    { title: "Add a step", description: "Add one custom step to an item's checklist.", inputSchema: addStepSchema },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = addStepSchema.parse(args);
        const s = await addStep(userId, f.item, { phase: f.phase, label: f.label, key: f.key, owner: f.owner, dueDate: f.dueDate });
        return text(`Added step ${s.stepKey}: ${s.label}`);
      }),
  );

  server.registerTool(
    "list_templates",
    { title: "List templates", description: "The step templates an item can be created from (add_item template=...).", inputSchema: z.object({}), annotations: { readOnlyHint: true } },
    async () =>
      guard(key, "crm:read") ??
      run(async () =>
        text(
          Object.values(ITEM_TEMPLATES)
            .map((t) => `- ${t.key}: ${t.label} (${t.kind}${t.channel ? `/${t.channel}` : ""}, ${t.steps.length} steps, for ${t.workspaceTypes.join(", ")} workspaces)`)
            .join("\n"),
        ),
      ),
  );

  const applySchema = z.object({ item: z.string().uuid(), template: z.enum(TEMPLATE_KEYS as [string, ...string[]]) });
  server.registerTool(
    "apply_template",
    { title: "Apply a template", description: "Add a template's steps to an existing item. Only missing steps are added; nothing is removed or reset.", inputSchema: applySchema },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = applySchema.parse(args);
        const r = await applyTemplate(userId, f.item, f.template, source);
        return text(`${r.added} step(s) added to: ${r.item.title}\nid: ${r.item.id}`);
      }),
  );

  const getSchema = z.object({ id: z.string().uuid().describe("Item id."), compact: z.boolean().default(false).describe("Only a progress line per phase and the open steps.") });
  server.registerTool(
    "get_item",
    { title: "Get item", description: "One item in full: notes, publish state and its checklist steps with who ticked them and when.", inputSchema: getSchema, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const { id, compact } = getSchema.parse(args);
        const it = await findWorkItem(userId, id);
        if (!it) throw new CrmError("No item with that id.");
        const steps = await listSteps(userId, id);
        const done = steps.filter((s) => s.done || s.na).length;
        const L = [itemLine(it, undefined, steps.length ? { done, total: steps.length } : undefined)];
        if (it.publishStatus) L.push(`publish: ${it.publishStatus}${it.publishedAt ? ` at ${it.publishedAt.toISOString()}` : ""}`);
        if (it.externalId) L.push(`external id: ${it.externalId}`);
        if (it.externalUrl) L.push(`link: ${it.externalUrl}`);
        if (it.template) L.push(`template: ${it.template}`);
        if (it.notes) L.push(`notes: ${it.notes}`);
        if (compact) {
          for (const ph of [...new Set(steps.map((s) => s.phase))]) {
            const l = steps.filter((s) => s.phase === ph);
            L.push(`${ph}: ${l.filter((s) => s.done || s.na).length}/${l.length}`);
          }
          const open = steps.filter((s) => !s.done && !s.na);
          L.push(open.length ? `Open (${open.length}):` : "No open steps.");
          for (const s of open) L.push(`  ${s.stepKey} ${s.label} · ${s.owner}${s.dueDate ? ` · due ${s.dueDate}` : ""}`);
          return text(L.join("\n"));
        }
        let phase = "";
        for (const s of steps) {
          if (s.phase !== phase) {
            phase = s.phase;
            L.push(`\n${phase}`);
          }
          const by = s.doneBy ? ` (${s.doneBy}${s.doneAt ? ` ${s.doneAt.toISOString().slice(0, 16)}` : ""})` : "";
          L.push(`  [${s.na ? "n/a" : s.done ? "x" : " "}] ${s.stepKey} ${s.label} · ${s.owner}${s.dueDate ? ` · due ${s.dueDate}` : ""}${by}${s.note ? ` — ${s.note}` : ""}${s.evidenceUrl ? ` <${s.evidenceUrl}>` : ""}`);
        }
        return text(L.join("\n"));
      }),
  );
  registerOutreachTools(server, key);
  registerPostTools(server, key);
  registerChannelTools(server, key);
  registerBlogTools(server, key);
}

export const CRM_TOOL_SCOPES: Record<string, string> = {
  crm_overview: "crm:read",
  list_workspaces: "crm:read",
  create_workspace: "crm:write",
  update_workspace: "crm:write",
  list_items: "crm:read",
  add_item: "crm:write",
  update_item: "crm:write",
  log_activity: "crm:write",
  recent_activity: "crm:read",
  list_goals: "crm:read",
  set_goal: "crm:write",
  update_goal: "crm:write",
  tick_step: "crm:write",
  tick_steps: "crm:write",
  list_open_steps: "crm:read",
  delete_item: "crm:write",
  add_step: "crm:write",
  apply_template: "crm:write",
  list_templates: "crm:read",
  get_item: "crm:read",
  ...OUTREACH_TOOL_SCOPES,
  ...POST_TOOL_SCOPES,
  ...CHANNEL_TOOL_SCOPES,
  ...BLOG_TOOL_SCOPES,
};
