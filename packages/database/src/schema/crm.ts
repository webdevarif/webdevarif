import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  real,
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
 *   workspace_connections  the accounts a workspace publishes to or reads
 *                 from: a Facebook Page, a LinkedIn profile, a YouTube
 *                 channel, a tracked website, a Shopify app …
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
    /**
     * What kind of thing this is: "general" | "shopify_app" | "saas" | "website" |
     * "social" | "outreach" | "youtube". Decides the tabs and which
     * connections are suggested (lib/crm/workspace-types.ts).
     */
    type: varchar("type", { length: 24 }).notNull().default("general"),
    /** Palette key from lib/crm/palette.ts (orange, amber, sky …). */
    color: varchar("color", { length: 16 }).notNull().default("orange"),
    /**
     * R2 object key of the workspace's icon (its logo), or null for the
     * coloured initial. Served through /api/workspaces/<id>/icon, never as a
     * public bucket URL.
     */
    iconKey: text("icon_key"),
    /** "active" | "paused" | "archived" */
    status: text("status").notNull().default("active"),
    /**
     * Share of the week this workspace should get, 0–100. The home screen
     * compares it with the real share of activity to flag drift.
     */
    focusTarget: integer("focus_target").notNull().default(0),
    /** Free-form links: site, analytics, repo, channel … { label: url }. */
    links: jsonb("links").$type<Record<string, string>>().notNull().default({}),
    /** How it is meant to earn (lib/crm/workspace-types.ts MONEY_GOALS): own_product, gumroad, affiliate, amazon … */
    moneyGoals: jsonb("money_goals").$type<string[]>().notNull().default([]),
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

/**
 * An account connected to a workspace. Social accounts are publish targets
 * for scheduled posts; "website" and "shopify_app" link a workspace to the
 * tracker / Shopify data so its analytics show up inside the workspace.
 *
 * `secret` holds the access token, AES-256-GCM encrypted (lib/shopify/crypto
 * envelope). It never leaves the server.
 */
export const workspaceConnections = pgTable(
  "workspace_connections",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** facebook | instagram | linkedin | youtube | pinterest | x | tiktok | website | shopify_app */
    provider: varchar("provider", { length: 24 }).notNull(),
    /** What the user sees: page name, channel title, @handle, site name. */
    label: text("label").notNull(),
    /** Provider-side id: page id, channel id, board id, project id, app gid. */
    externalId: text("external_id"),
    /** Non-secret settings: author urn, board name, profile url … */
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    secret: text("secret"),
    /** "connected" | "error" */
    status: varchar("status", { length: 16 }).notNull().default("connected"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("workspace_connections_ws_idx").on(t.workspaceId),
    uniqueIndex("workspace_connections_unique_idx").on(t.workspaceId, t.provider, t.externalId),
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
    /** The account a post goes out through (null = a reminder only). */
    connectionId: uuid("connection_id").references(() => workspaceConnections.id, {
      onDelete: "set null",
    }),
    /** Channel-specific content: message, link, image, hashtags, title … */
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    /**
     * Posts only. "scheduled" (waiting for its time) | "publishing" |
     * "published" | "failed" | "manual" (no API: you post it yourself).
     */
    publishStatus: varchar("publish_status", { length: 16 }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    publishError: text("publish_error"),
    /** Provider-side id of the published post. */
    externalId: text("external_id"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    /** "manual" | "hermes" | "mcp" | "api" */
    source: text("source").notNull().default("manual"),
    /** Key of the step template this item was made from (lib/crm/item-templates.ts), e.g. "youtube_video". */
    template: varchar("template", { length: 32 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("work_items_user_status_idx").on(t.userId, t.status),
    index("work_items_workspace_idx").on(t.workspaceId),
    index("work_items_user_due_idx").on(t.userId, t.dueDate),
    index("work_items_user_scheduled_idx").on(t.userId, t.scheduledAt),
    index("work_items_publish_due_idx").on(t.publishStatus, t.scheduledAt),
  ],
);

/** One checklist step of a work item (a template's steps, or custom ones). */
export const workItemSteps = pgTable(
  "work_item_steps",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => workItems.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    phase: varchar("phase", { length: 60 }).notNull(),
    stepKey: varchar("step_key", { length: 16 }).notNull(),
    label: text("label").notNull(),
    done: boolean("done").notNull().default(false),
    doneAt: timestamp("done_at", { withTimezone: true }),
    /** When an agent started this step; set while it is running, kept after it is done (duration). */
    startedAt: timestamp("started_at", { withTimezone: true }),
    /** "manual" | "hermes" | "mcp" | "auto" */
    doneBy: varchar("done_by", { length: 12 }),
    note: text("note"),
    evidenceUrl: text("evidence_url"),
    /** Not applicable (e.g. a Short has no end screen). Counts as finished; needs a note. */
    na: boolean("na").notNull().default(false),
    /** Who should do it: "hermes" | "argus" | "arif". */
    owner: varchar("owner", { length: 8 }).notNull().default("hermes"),
    /** Day it is due (item's scheduled day + the template's offset). */
    dueDate: date("due_date", { mode: "string" }),
  },
  (t) => [
    uniqueIndex("work_item_steps_item_key_idx").on(t.itemId, t.stepKey),
    index("work_item_steps_item_pos_idx").on(t.itemId, t.position),
    index("work_item_steps_due_idx").on(t.userId, t.dueDate),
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
export type WorkItemStepRow = typeof workItemSteps.$inferSelect;
export type NewWorkItemStepRow = typeof workItemSteps.$inferInsert;
export type NewWorkItemRow = typeof workItems.$inferInsert;
export type ActivityRow = typeof activityLog.$inferSelect;
export type ConnectionRow = typeof workspaceConnections.$inferSelect;
export type NewConnectionRow = typeof workspaceConnections.$inferInsert;
export type NewActivityRow = typeof activityLog.$inferInsert;

/**
 * One row per YouTube connection per day: the channel's public totals at that
 * time. The Data API only returns "now", so growth (subscribers this week,
 * views this month) is built by keeping a daily snapshot.
 */
export const youtubeSnapshots = pgTable(
  "youtube_snapshots",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => workspaceConnections.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    subscribers: integer("subscribers").notNull().default(0),
    views: bigint("views", { mode: "number" }).notNull().default(0),
    videos: integer("videos").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("youtube_snapshots_conn_day_idx").on(t.connectionId, t.day)],
);

export type YoutubeSnapshotRow = typeof youtubeSnapshots.$inferSelect;

/**
 * How a YouTube channel workspace is run: its role (a core channel, a
 * "lab" for testing a new audience, or paused), who it is for, its format
 * promise, the micro-niches it rotates through, and which phone number
 * verified it (YouTube links one number to at most 2 channels a year, so
 * the CRM keeps the ledger). One row per workspace.
 */
export const channelProfiles = pgTable("channel_profiles", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  /** "core" | "lab" | "paused" */
  role: varchar("role", { length: 12 }).notNull().default("core"),
  /** Who watches, e.g. "US/Canada adults curious about prices". */
  audience: text("audience"),
  /** Main language code, e.g. "en", "bn". */
  language: varchar("language", { length: 16 }),
  /** The one-line format promise every video keeps. */
  promise: text("promise"),
  /** The topics it rotates through: [{ key, label }]. */
  microNiches: jsonb("micro_niches").$type<{ key: string; label: string }[]>().notNull().default([]),
  /** A label for the number only (operator + last digits), never the full number. */
  phoneLabel: varchar("phone_label", { length: 60 }),
  phoneVerifiedOn: date("phone_verified_on", { mode: "string" }),
  /** Channels watched for outliers: [{ id (UC…), title }]. */
  competitors: jsonb("competitors").$type<{ id: string; title: string }[]>().notNull().default([]),
  /** How often it posts: reels and long videos a week and their Dhaka times. Missing fields use the defaults in lib/crm/cadence. */
  cadence: jsonb("cadence").$type<{ reelsPerWeek?: number; longPerWeek?: number; reelTime?: string; longTime?: string }>().notNull().default({}),
  notes: text("notes"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ChannelProfileRow = typeof channelProfiles.$inferSelect;

/** Every public video seen on a connected channel, with the micro-niche it belongs to. */
export const youtubeVideos = pgTable(
  "youtube_videos",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => workspaceConnections.id, { onDelete: "cascade" }),
    videoId: varchar("video_id", { length: 16 }).notNull(),
    title: text("title").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    durationSec: integer("duration_sec").notNull().default(0),
    /** Taller than wide (YouTube player aspect). Null until the next channel load reads it. */
    vertical: boolean("vertical"),
    /** Key from the channel profile's microNiches, or null when not tagged yet. */
    microNiche: varchar("micro_niche", { length: 40 }),
    /** Who set the tag: "owner" | "mcp" | "ai". The AI never overwrites the others. */
    nicheSource: varchar("niche_source", { length: 8 }),
    /** From the YouTube Analytics API (owner's OAuth), lifetime to the latest day it has. */
    avgViewPct: real("avg_view_pct"),
    avgViewSec: integer("avg_view_sec"),
    watchMinutes: integer("watch_minutes"),
    subsGained: integer("subs_gained"),
    analyticsAt: timestamp("analytics_at", { withTimezone: true }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("youtube_videos_conn_video_idx").on(t.connectionId, t.videoId)],
);

export type YoutubeVideoRow = typeof youtubeVideos.$inferSelect;

/** One point per video per day (the API only gives "now"), so 48-hour and 7-day views can be read later. */
export const youtubeVideoStats = pgTable(
  "youtube_video_stats",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => workspaceConnections.id, { onDelete: "cascade" }),
    videoId: varchar("video_id", { length: 16 }).notNull(),
    day: date("day", { mode: "string" }).notNull(),
    views: bigint("views", { mode: "number" }).notNull().default(0),
    likes: integer("likes").notNull().default(0),
    comments: integer("comments").notNull().default(0),
  },
  (t) => [uniqueIndex("youtube_video_stats_conn_video_day_idx").on(t.connectionId, t.videoId, t.day)],
);

export type YoutubeVideoStatRow = typeof youtubeVideoStats.$inferSelect;

/**
 * Topic ideas for a channel: competitor videos that did far better than
 * that competitor's usual (outliers). The owner saves, uses or dismisses them.
 */
export const channelIdeas = pgTable(
  "channel_ideas",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** "outlier" */
    source: varchar("source", { length: 16 }).notNull().default("outlier"),
    videoId: varchar("video_id", { length: 16 }).notNull(),
    title: text("title").notNull(),
    channelId: varchar("channel_id", { length: 32 }).notNull(),
    channelTitle: text("channel_title").notNull(),
    format: varchar("format", { length: 8 }).notNull(),
    views: bigint("views", { mode: "number" }).notNull().default(0),
    ratio: real("ratio"),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    /** "new" | "saved" | "used" | "dismissed" */
    status: varchar("status", { length: 12 }).notNull().default("new"),
    foundAt: timestamp("found_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("channel_ideas_ws_video_idx").on(t.workspaceId, t.videoId), index("channel_ideas_ws_status_idx").on(t.workspaceId, t.status)],
);

export type ChannelIdeaRow = typeof channelIdeas.$inferSelect;
