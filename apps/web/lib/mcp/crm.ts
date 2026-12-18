import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { listActivity, listGoals, listWorkItems, listWorkspaces, type ApiKeyRow, type WorkItemRow } from "@kit/database";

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
import { CrmError, addGoal, addItem, addNote, addWorkspace, editGoal, editItem, editWorkspace, requireWorkspace } from "@/lib/crm/service";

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

function itemLine(it: WorkItemRow, wsName?: string): string {
  const when = it.scheduledAt
    ? `${fmtDay(dayKey(it))} ${fmtTime(it.scheduledAt)}`
    : it.dueDate
      ? `due ${fmtDay(it.dueDate)} (${relDay(it.dueDate)})`
      : "no date";
  const bits = [
    `[${it.status}]`,
    it.title,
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
        return text(rows.length ? `${rows.length} item(s):\n${rows.map((r) => itemLine(r, names.get(r.workspaceId ?? ""))).join("\n")}` : "No items match.");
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
        return text(`Added ${it.kind}: ${it.title} [${it.status}]\nid: ${it.id}`);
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
};
