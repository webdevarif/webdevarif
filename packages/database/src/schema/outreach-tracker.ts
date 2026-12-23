import { sql } from "drizzle-orm";
import {
  index,
  uniqueIndex,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { workspaces } from "./crm";
import { users } from "./users";

/**
 * Outreach Tracker — CRM-lite for client hunting.
 * Tracks every outbound message: who, when, channel, status, notes.
 */
export const outreachTracker = pgTable(
  "outreach_tracker",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Null = personal outreach, not tied to a workspace. */
    workspaceId: uuid("workspace_id").references(() => workspaces.id, {
      onDelete: "set null",
    }),

    // Prospect info
    contactName: varchar("contact_name", { length: 150 }),
    contactEmail: varchar("contact_email", { length: 255 }),
    companyName: varchar("company_name", { length: 200 }),
    website: text("website"),
    linkedinUrl: text("linkedin_url"),

    // Outreach details
    channel: varchar("channel", { length: 50 }).notNull().default("email"), // email, linkedin, twitter, cold_call
    subject: varchar("subject", { length: 300 }),
    messagePreview: text("message_preview"), // first 200 chars

    // Status pipeline
    status: varchar("status", { length: 50 }).notNull().default("draft"),
    // draft → sent → opened → replied → interested → won → lost → ghosted
    priority: varchar("priority", { length: 20 }).notNull().default("medium"), // low, medium, high, hot

    // Follow-up tracking
    sentAt: timestamp("sent_at", { withTimezone: true }),
    lastFollowUpAt: timestamp("last_follow_up_at", { withTimezone: true }),
    nextFollowUpAt: timestamp("next_follow_up_at", { withTimezone: true }),
    followUpCount: integer("follow_up_count").notNull().default(0),

    // Response tracking
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    responseNote: text("response_note"),

    // Deal value (if won)
    estimatedValue: integer("estimated_value"), // USD
    actualValue: integer("actual_value"), // USD

    // Source
    source: varchar("source", { length: 100 }), // e.g. "shopify_agency_list", "linkedin_search", "referral"

    notes: text("notes"),
    tags: text("tags"), // comma-separated for simplicity

    /** Country as the prospect shows it (App Store review, site footer). */
    country: varchar("country", { length: 80 }),
    /**
     * Where an automatically found lead stands in the hands-free pipeline:
     * collected → enriched | no_site | not_shopify → qualified | not_fit →
     * drafted → approved. Null for prospects added by hand.
     */
    leadStage: varchar("lead_stage", { length: 24 }),
    /** What the pipeline found: domains, socials, emails, evidence. */
    leadData: jsonb("lead_data").$type<Record<string, unknown>>(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("outreach_tracker_user_id_idx").on(table.userId),
    index("outreach_tracker_workspace_idx").on(table.workspaceId),
    index("outreach_tracker_status_idx").on(table.status),
    index("outreach_tracker_next_follow_up_idx").on(table.nextFollowUpAt),
    index("outreach_tracker_priority_idx").on(table.priority),
    index("outreach_tracker_created_at_idx").on(table.createdAt),
    index("outreach_tracker_lead_stage_idx").on(table.userId, table.leadStage),
  ]
);

export type OutreachTrackerRow = typeof outreachTracker.$inferSelect;
export type NewOutreachTrackerRow = typeof outreachTracker.$inferInsert;

/**
 * One line in a prospect's history: what we sent, what they replied, a call,
 * a note, a status change. Email sync (later) writes here too, keyed by
 * external_id so a message is stored once.
 */
export const outreachEvents = pgTable(
  "outreach_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    outreachId: uuid("outreach_id")
      .notNull()
      .references(() => outreachTracker.id, { onDelete: "cascade" }),
    /** sent | reply | followup | note | call | meeting | status */
    kind: varchar("kind", { length: 16 }).notNull(),
    /** "out" = we wrote, "in" = they wrote, null = internal. */
    direction: varchar("direction", { length: 4 }),
    subject: varchar("subject", { length: 300 }),
    body: text("body"),
    fromStatus: varchar("from_status", { length: 50 }),
    toStatus: varchar("to_status", { length: 50 }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    /** manual | hermes | mcp | email | extension */
    source: varchar("source", { length: 12 }).notNull().default("manual"),
    externalId: varchar("external_id", { length: 200 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("outreach_events_prospect_idx").on(t.outreachId, t.occurredAt),
    uniqueIndex("outreach_events_external_uq").on(t.outreachId, t.externalId),
  ],
);

export type OutreachEventRow = typeof outreachEvents.$inferSelect;
