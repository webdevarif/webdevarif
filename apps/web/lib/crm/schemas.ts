import { z } from "zod";

import { WORKSPACE_COLOR_KEYS } from "./palette";
import { MONEY_GOAL_KEYS, WORKSPACE_TYPE_KEYS } from "./workspace-types";

/**
 * Input rules shared by the dashboard forms and the MCP tools, so a value
 * Hermes sends is checked exactly like one typed into the UI.
 */

export const ITEM_KINDS = ["task", "post", "video", "outreach", "milestone"] as const;
export const ITEM_STATUSES = ["todo", "doing", "done", "dropped"] as const;
export const ITEM_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const CHANNELS = [
  "facebook",
  "instagram",
  "linkedin",
  "pinterest",
  "youtube",
  "x",
  "tiktok",
  "email",
  "blog",
  "other",
] as const;
export const WORKSPACE_STATUSES = ["active", "paused", "archived"] as const;
export const GOAL_STATUSES = ["active", "achieved", "dropped"] as const;
export const SOURCES = ["manual", "hermes", "mcp", "api"] as const;

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
  .describe("Day as YYYY-MM-DD (Dhaka time).");
const hhmm = z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM (24h).").describe("Time HH:MM, 24h, Dhaka.");

const emptyToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const workspaceFields = {
  name: z.string().trim().min(2, "Name needs at least 2 characters.").max(60).describe("Workspace name, e.g. \"GoFitment\"."),
  slug: z.preprocess(
    emptyToUndef,
    z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,60}$/, "Lowercase letters, digits and dashes.").optional(),
  ).describe("URL key. Made from the name when omitted."),
  description: z.preprocess(emptyToUndef, z.string().trim().max(300).optional()).describe("One line: what this workspace is for."),
  color: z.enum(WORKSPACE_COLOR_KEYS as [string, ...string[]]).describe("Colour key."),
  type: z.enum(WORKSPACE_TYPE_KEYS as [string, ...string[]]).describe("general, shopify_app, saas, website, social (social & affiliate), youtube or outreach."),
  focusTarget: z.coerce.number().int().min(0).max(100).describe("Share of your week it should get, 0-100 %."),
  moneyGoals: z.array(z.enum(MONEY_GOAL_KEYS as [string, ...string[]])).max(8).describe("How it earns: own_product, services, gumroad, marketplace, affiliate, amazon, ads, sponsorship."),
};

export const workspaceInput = z.object({
  ...workspaceFields,
  color: workspaceFields.color.default("orange"),
  type: workspaceFields.type.default("general"),
  focusTarget: workspaceFields.focusTarget.default(0),
  moneyGoals: workspaceFields.moneyGoals.default([]),
});

/** Patches never carry defaults: an omitted field stays as it is. */
export const workspacePatch = z.object({
  name: workspaceFields.name.optional(),
  slug: workspaceFields.slug,
  description: workspaceFields.description,
  color: workspaceFields.color.optional(),
  type: workspaceFields.type.optional(),
  focusTarget: workspaceFields.focusTarget.optional(),
  moneyGoals: workspaceFields.moneyGoals.optional(),
  status: z.enum(WORKSPACE_STATUSES).optional().describe("active, paused or archived."),
});

const itemFields = {
  title: z.string().trim().min(2, "Title needs at least 2 characters.").max(300).describe("What it is, one line."),
  kind: z.enum(ITEM_KINDS).describe("task, post, video, outreach or milestone."),
  status: z.enum(ITEM_STATUSES).describe("todo, doing, done or dropped."),
  priority: z.enum(ITEM_PRIORITIES).describe("low, normal, high or urgent."),
  dueDate: z.preprocess(emptyToUndef, day.optional()),
  scheduledDay: z.preprocess(emptyToUndef, day.optional()).describe("Day it should happen/publish."),
  scheduledTime: z.preprocess(emptyToUndef, hhmm.optional()).describe("Time on scheduledDay. Default 10:00."),
  channel: z.preprocess(emptyToUndef, z.enum(CHANNELS).optional()).describe("Where it goes (posts/videos)."),
  notes: z.preprocess(emptyToUndef, z.string().trim().max(5000).optional()),
  externalUrl: z.preprocess(emptyToUndef, z.string().trim().url().max(2000).optional()).describe("Link to the result."),
  scheduledAt: z.preprocess(emptyToUndef, z.string().datetime({ offset: true }).optional()).describe("Exact time as an ISO time with offset, e.g. 2026-12-20T22:00:00+06:00. Wins over scheduledDay + scheduledTime."),
};

export const itemInput = z.object({
  ...itemFields,
  template: z.preprocess(emptyToUndef, z.string().trim().max(32).optional()).describe("Step template key (see list_templates), e.g. youtube_video. Creates its checklist."),
  kind: itemFields.kind.default("task"),
  status: itemFields.status.default("todo"),
  priority: itemFields.priority.default("normal"),
});

export const itemPatch = z.object({
  ...itemFields,
  publishStatus: z.preprocess(emptyToUndef, z.enum(["scheduled", "publishing", "published", "failed", "manual"]).optional()).describe("scheduled, published, failed or manual (posts and videos)."),
  publishedAt: z.preprocess(emptyToUndef, z.string().datetime({ offset: true }).optional()).describe("When it went public: an ISO time with offset, e.g. 2026-12-20T22:00:00+06:00."),
  appendNote: z.preprocess(emptyToUndef, z.string().trim().max(1000).optional()).describe("Adds a dated line to the notes without replacing them."),
  externalId: z.preprocess(emptyToUndef, z.string().trim().max(200).optional()).describe("The provider id, e.g. the YouTube video id."),
  title: itemFields.title.optional(),
  kind: itemFields.kind.optional(),
  status: itemFields.status.optional(),
  priority: itemFields.priority.optional(),
  workspace: z.preprocess(emptyToUndef, z.string().trim().optional()).describe("Move to another workspace (name or slug)."),
});

const goalFields = {
  title: z.string().trim().min(2, "Goal needs at least 2 characters.").max(200).describe("e.g. \"GoFitment MRR\"."),
  targetValue: z.coerce.number().describe("Where you want to get to."),
  currentValue: z.coerce.number().describe("Where you are now."),
  startValue: z.coerce.number().optional().describe("Where you started. Defaults to currentValue."),
  unit: z.preprocess(emptyToUndef, z.string().trim().max(20).optional()).describe("$, subs, installs, % …"),
  dueDate: z.preprocess(emptyToUndef, day.optional()),
  description: z.preprocess(emptyToUndef, z.string().trim().max(500).optional()),
};

export const goalInput = z.object({ ...goalFields, currentValue: goalFields.currentValue.default(0) });

export const goalPatch = z.object({
  ...goalFields,
  title: goalFields.title.optional(),
  targetValue: goalFields.targetValue.optional(),
  currentValue: goalFields.currentValue.optional(),
  status: z.enum(GOAL_STATUSES).optional(),
});

export type WorkspaceInput = z.output<typeof workspaceInput>;
export type ItemInput = z.output<typeof itemInput>;
export type GoalInput = z.output<typeof goalInput>;
