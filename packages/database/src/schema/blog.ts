import { sql } from "drizzle-orm";
import { boolean, date, index, integer, jsonb, pgTable, real, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

import { workspaces } from "./crm";
import { users } from "./users";

/**
 * Blog line of a workspace. The CRM is the cockpit: the plan, the topic list,
 * where each article stands, what was written, its pictures and its results.
 * Writing and publishing run outside (a worker on the owner's Mac) and report
 * here through MCP. Stages, results, contents and images belong to a topic and
 * are always reached through it, so the topic's user and workspace scope them.
 */

export type BlogWeekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type BlogMix = Partial<Record<"howto" | "comparison" | "trend" | "data", number>>;

export const blogPlans = pgTable("blog_plans", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  weekdays: jsonb("weekdays").$type<BlogWeekday[]>().notNull().default(sql`'[]'::jsonb`),
  time: varchar("time", { length: 5 }).notNull().default("10:00"),
  timezone: varchar("timezone", { length: 40 }).notNull().default("Asia/Dhaka"),
  perWeek: integer("per_week").notNull().default(1),
  /** "auto" publishes by itself; "approve" waits for the owner's click after review. */
  mode: varchar("mode", { length: 8 }).notNull().default("auto"),
  mix: jsonb("mix").$type<BlogMix>().notNull().default(sql`'{}'::jsonb`),
  startsOn: date("starts_on"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const blogTopics = pgTable(
  "blog_topics",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    slug: varchar("slug", { length: 120 }).notNull(),
    title: varchar("title", { length: 300 }).notNull(),
    keyword: varchar("keyword", { length: 200 }),
    volume: integer("volume"),
    difficulty: integer("difficulty"),
    /** howto | comparison | trend | data; null until the worker has read a topic the owner typed in. */
    kind: varchar("kind", { length: 16 }),
    why: text("why"),
    /** gsc | keyword | competitor | trend | owner */
    source: varchar("source", { length: 16 }).notNull(),
    evidenceUrl: text("evidence_url"),
    priority: integer("priority"),
    /** Set only by the owner's up/down on the page; wins over priority. */
    ownerPosition: integer("owner_position"),
    /** idea | next | writing | ready | live | skipped */
    status: varchar("status", { length: 12 }).notNull().default("idea"),
    note: text("note"),
    url: text("url"),
    prNumber: integer("pr_number"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedPr: integer("approved_pr"),
    liveAt: timestamp("live_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("blog_topics_ws_slug_uq").on(t.workspaceId, t.slug), index("blog_topics_user_idx").on(t.userId, t.workspaceId, t.status)],
);

export const blogStages = pgTable(
  "blog_stages",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => blogTopics.id, { onDelete: "cascade" }),
    /** topic | research | draft | factcheck | page | review | live | indexed | result14 */
    stage: varchar("stage", { length: 12 }).notNull(),
    /** running | done | failed */
    state: varchar("state", { length: 8 }).notNull(),
    note: text("note"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("blog_stages_topic_stage_uq").on(t.topicId, t.stage)],
);

export type BlogCtaClicks = Partial<Record<"side" | "top" | "mid" | "end", number>>;

export const blogResults = pgTable(
  "blog_results",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => blogTopics.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    impressions: integer("impressions"),
    clicks: integer("clicks"),
    position: real("position"),
    indexed: boolean("indexed"),
    ctaClicks: jsonb("cta_clicks").$type<BlogCtaClicks>(),
    state: varchar("state", { length: 16 }),
    loggedAt: timestamp("logged_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("blog_results_topic_day_uq").on(t.topicId, t.day)],
);

export type BlogKeyword = { keyword: string; main: boolean; used: number; volume?: number | null; difficulty?: number | null };
export type BlogCheck = { check: string; ok: boolean; detail?: string };

/** What was written for an article, as the worker last sent it (one row per topic, last write wins). */
export const blogContents = pgTable("blog_contents", {
  topicId: uuid("topic_id")
    .primaryKey()
    .references(() => blogTopics.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 300 }).notNull(),
  description: text("description"),
  markdown: text("markdown").notNull(),
  keywords: jsonb("keywords").$type<BlogKeyword[]>().notNull().default(sql`'[]'::jsonb`),
  checks: jsonb("checks").$type<BlogCheck[]>().notNull().default(sql`'[]'::jsonb`),
  internalLinks: jsonb("internal_links").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  questions: jsonb("questions").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  published: date("published"),
  /** The complete article file (front matter and body) exactly as the worker sent it; the publisher fetches it back. */
  source: text("source"),
  /** sha256 of `source` that passed review; cleared when the source or the cover changes. */
  reviewedSha256: varchar("reviewed_sha256", { length: 64 }),
  /** The article's cover: one of its own blog_images (checked by the service). */
  coverImageId: uuid("cover_image_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Pictures made for an article (paid image model). Counted per article and per workspace month. */
export const blogImages = pgTable(
  "blog_images",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => blogTopics.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** cover | inline */
    role: varchar("role", { length: 8 }).notNull(),
    scene: text("scene").notNull(),
    model: varchar("model", { length: 80 }).notNull(),
    costUsd: real("cost_usd"),
    r2Key: text("r2_key").notNull(),
    contentType: varchar("content_type", { length: 40 }).notNull(),
    width: integer("width"),
    height: integer("height"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("blog_images_topic_idx").on(t.topicId), index("blog_images_ws_month_idx").on(t.workspaceId, t.createdAt)],
);

export type BlogPlanRow = typeof blogPlans.$inferSelect;
export type BlogTopicRow = typeof blogTopics.$inferSelect;
export type NewBlogTopicRow = typeof blogTopics.$inferInsert;
export type BlogStageRow = typeof blogStages.$inferSelect;
export type BlogResultRow = typeof blogResults.$inferSelect;
export type BlogContentRow = typeof blogContents.$inferSelect;
export type BlogImageRow = typeof blogImages.$inferSelect;
