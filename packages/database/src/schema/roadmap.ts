import { sql } from "drizzle-orm";
import { boolean, date, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

import { workItems, workspaces } from "./crm";
import { users } from "./users";

/**
 * Roadmap inside a workspace: tracks (streams of work), releases (the version
 * log), chapters (ordered units of work) with tasks, knowledge notes and the
 * log of every schedule change. Nothing is hard-deleted: chapters and tasks
 * are marked dropped with a reason.
 */

export const roadmapTracks = pgTable(
  "roadmap_tracks",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    color: varchar("color", { length: 16 }).notNull().default("orange"),
    icon: varchar("icon", { length: 32 }),
    position: integer("position").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("roadmap_tracks_ws_name_uq").on(t.workspaceId, t.name)],
);

export type ReleaseEnv = "planned" | "beta" | "production" | "rolled_back";
export type ReleaseChange = { type: "feature" | "fix" | "security" | "infra" | "docs"; text: string };
export type ReleaseLink = { label: string; url: string };

export const roadmapReleases = pgTable(
  "roadmap_releases",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    trackId: uuid("track_id").references(() => roadmapTracks.id, { onDelete: "set null" }),
    version: varchar("version", { length: 60 }).notNull(),
    title: varchar("title", { length: 200 }),
    sha: varchar("sha", { length: 80 }),
    releasedOn: date("released_on", { mode: "string" }),
    env: varchar("env", { length: 16 }).notNull().default("planned"),
    envHistory: jsonb("env_history").$type<{ env: ReleaseEnv; at: string; note?: string }[]>().notNull().default(sql`'[]'::jsonb`),
    merchantLine: text("merchant_line"),
    changes: jsonb("changes").$type<ReleaseChange[]>().notNull().default(sql`'[]'::jsonb`),
    links: jsonb("links").$type<ReleaseLink[]>().notNull().default(sql`'[]'::jsonb`),
    migrations: text("migrations"),
    rollbackTo: varchar("rollback_to", { length: 80 }),
    /** Marks facts that were not verified (e.g. a rollback image read from chat). */
    uncertain: text("uncertain"),
    source: varchar("source", { length: 12 }).notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("roadmap_releases_ws_version_uq").on(t.workspaceId, t.version), index("roadmap_releases_ws_date_idx").on(t.workspaceId, t.releasedOn)],
);

export type ChapterStatus = "planned" | "active" | "blocked" | "done" | "dropped";

export const roadmapChapters = pgTable(
  "roadmap_chapters",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    trackId: uuid("track_id").references(() => roadmapTracks.id, { onDelete: "set null" }),
    code: varchar("code", { length: 24 }),
    title: varchar("title", { length: 200 }).notNull(),
    goal: text("goal"),
    why: text("why"),
    status: varchar("status", { length: 12 }).notNull().default("planned"),
    plannedStart: date("planned_start", { mode: "string" }),
    plannedEnd: date("planned_end", { mode: "string" }),
    actualStart: date("actual_start", { mode: "string" }),
    actualEnd: date("actual_end", { mode: "string" }),
    owner: varchar("owner", { length: 60 }),
    size: varchar("size", { length: 12 }),
    decisionLevel: varchar("decision_level", { length: 4 }),
    ownerApproved: boolean("owner_approved").notNull().default(false),
    dependsOn: uuid("depends_on").array().notNull().default(sql`'{}'::uuid[]`),
    knowledge: text("knowledge"),
    position: integer("position").notNull().default(0),
    dropReason: text("drop_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("roadmap_chapters_ws_code_uq").on(t.workspaceId, t.code),
    index("roadmap_chapters_ws_pos_idx").on(t.workspaceId, t.position),
  ],
);

export const roadmapTasks = pgTable(
  "roadmap_tasks",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    chapterId: uuid("chapter_id").notNull().references(() => roadmapChapters.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 300 }).notNull(),
    status: varchar("status", { length: 12 }).notNull().default("pending"),
    assignee: varchar("assignee", { length: 60 }),
    doneOn: date("done_on", { mode: "string" }),
    workItemId: uuid("work_item_id").references(() => workItems.id, { onDelete: "set null" }),
    resultNote: text("result_note"),
    dropReason: text("drop_reason"),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("roadmap_tasks_chapter_title_uq").on(t.chapterId, t.title), index("roadmap_tasks_chapter_pos_idx").on(t.chapterId, t.position)],
);

export const roadmapNotes = pgTable(
  "roadmap_notes",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    /** "track" | "chapter" | "release" | null (whole roadmap). */
    attachType: varchar("attach_type", { length: 10 }),
    attachId: uuid("attach_id"),
    title: varchar("title", { length: 200 }).notNull(),
    body: text("body").notNull().default(""),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    sourceUrl: text("source_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("roadmap_notes_ws_idx").on(t.workspaceId, t.attachType, t.attachId)],
);

export const roadmapScheduleChanges = pgTable(
  "roadmap_schedule_changes",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    chapterId: uuid("chapter_id").references(() => roadmapChapters.id, { onDelete: "set null" }),
    field: varchar("field", { length: 24 }).notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    reason: text("reason"),
    by: varchar("by", { length: 12 }).notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("roadmap_changes_ws_idx").on(t.workspaceId, t.createdAt)],
);

export type RoadmapTrackRow = typeof roadmapTracks.$inferSelect;
export type RoadmapReleaseRow = typeof roadmapReleases.$inferSelect;
export type RoadmapChapterRow = typeof roadmapChapters.$inferSelect;
export type RoadmapTaskRow = typeof roadmapTasks.$inferSelect;
export type RoadmapNoteRow = typeof roadmapNotes.$inferSelect;
export type RoadmapChangeRow = typeof roadmapScheduleChanges.$inferSelect;
