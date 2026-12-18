import { sql } from "drizzle-orm";
import {
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { users } from "./users";

/**
 * CRM core — the "where am I, what's next, am I drifting" layer.
 *
 *   workspaces    one per thing Arif runs: Surfacly, GoFitment, TablePilot,
 *                 Outreach, YouTube … each with a weekly focus target.
 *   goals         a measurable target (MRR, subscribers, installs) with a
 *                 current value that Hermes / integrations keep updated.
 *   work_items    anything with a date: tasks, scheduled social posts,
 *                 videos, outreach steps. The calendar is just these items.
 *   activity_log  an append-only diary of what actually happened. Drift is
 *                 computed from this (a workspace with no entries for N days
 *                 is being neglected), so every write path logs here.
 *
 * Client billing stays in `tasks` / `invoices`: priced client work is a
 * different thing from personal planning and is never mixed in here.
 */

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** URL key, unique per user: /dashboard/workspaces/<slug>. */
    slug: varchar("slug", { length: 60 }).notNull(),
    name: text("name").notNull(),
    /** One line: what this workspace is for. */
    description: text("description"),
    /** Palette key from lib/crm/palette.ts (orange, amber, sky …). */
    color: varchar("color", { length: 16 }).notNull().default("orange"),
    /** "active" | "paused" | "archived" */
    status: text("status").notNull().default("active"),
    /**
     * Share of the week this workspace should get, 0–100. The home screen
     * compares it with the real share of activity to flag drift.
     */
    focusTarget: integer("focus_target").notNull().default(0),
    /** Free-form links: site, analytics, repo, channel … { label: url }. */
    links: jsonb("links").$type<Record<string, string>>().notNull().default({}),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("workspaces_user_slug_idx").on(t.userId, t.slug),
    index("workspaces_user_status_idx").on(t.userId, t.status),
  ],
);

export const goals = pgTable(
  "goals",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Null = a life-level goal not tied to one workspace. */
    workspaceId: uuid("workspace_id").references(() => workspaces.id, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    description: text("description"),
    /** Display unit: "$", "subs", "installs", "%" … */
    unit: text("unit"),
    startValue: doublePrecision("start_value").notNull().default(0),
    currentValue: doublePrecision("current_value").notNull().default(0),
    targetValue: doublePrecision("target_value").notNull(),
    dueDate: date("due_date"),
    /** "active" | "achieved" | "dropped" */
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("goals_user_status_idx").on(t.userId, t.status),
    index("goals_workspace_idx").on(t.workspaceId),
  ],
);

export const workItems = pgTable(
  "work_items",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, {
      onDelete: "set null",
    }),
    goalId: uuid("goal_id").references(() => goals.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    notes: text("notes"),
    /** "task" | "post" | "video" | "outreach" | "milestone" */
    kind: text("kind").notNull().default("task"),
    /** "todo" | "doing" | "done" | "dropped" */
    status: text("status").notNull().default("todo"),
    /** "low" | "normal" | "high" | "urgent" */
    priority: text("priority").notNull().default("normal"),
    /** Day it is due (deadline). */
    dueDate: date("due_date"),
    /** Exact time it should happen / publish (posts, videos, calls). */
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    /** facebook | linkedin | pinterest | instagram | youtube | x | email | blog | other */
    channel: text("channel"),
    /** Where the result lives (published post, video, doc). */
    externalUrl: text("external_url"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    /** "manual" | "hermes" | "mcp" | "api" */
    source: text("source").notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("work_items_user_status_idx").on(t.userId, t.status),
    index("work_items_workspace_idx").on(t.workspaceId),
    index("work_items_user_due_idx").on(t.userId, t.dueDate),
    index("work_items_user_scheduled_idx").on(t.userId, t.scheduledAt),
  ],
);

export const activityLog = pgTable(
  "activity_log",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, {
      onDelete: "set null",
    }),
    itemId: uuid("item_id").references(() => workItems.id, { onDelete: "set null" }),
    /** item_created | item_started | item_done | item_dropped | goal_updated | note | … */
    kind: text("kind").notNull(),
    summary: text("summary").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    /** "manual" | "hermes" | "mcp" | "api" | "system" */
    source: text("source").notNull().default("manual"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("activity_user_time_idx").on(t.userId, t.occurredAt),
    index("activity_workspace_time_idx").on(t.workspaceId, t.occurredAt),
  ],
);

export type WorkspaceRow = typeof workspaces.$inferSelect;
export type NewWorkspaceRow = typeof workspaces.$inferInsert;
export type GoalRow = typeof goals.$inferSelect;
export type NewGoalRow = typeof goals.$inferInsert;
export type WorkItemRow = typeof workItems.$inferSelect;
export type NewWorkItemRow = typeof workItems.$inferInsert;
export type ActivityRow = typeof activityLog.$inferSelect;
export type NewActivityRow = typeof activityLog.$inferInsert;
