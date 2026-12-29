import { sql } from "drizzle-orm";
import { jsonb, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

import { users } from "./users";

/**
 * Keys for outside services the CRM calls on the owner's behalf (Claude,
 * Gemini, vidIQ, OpenRouter, Modal). One row per user and service.
 *
 * Security: `secretEncrypted` is AES-256-GCM (SHOPIFY_ENCRYPTION_KEY), the
 * same envelope as Partner tokens. The plaintext never leaves the server;
 * the dashboard only sees `hint` (last 4 characters) and the test result.
 * A service with two parts (Modal token id + secret) stores them as JSON
 * inside the one encrypted envelope.
 */
export const serviceKeys = pgTable(
  "service_keys",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** anthropic | gemini | vidiq | openrouter | modal */
    service: varchar("service", { length: 24 }).notNull(),
    secretEncrypted: text("secret_encrypted").notNull(),
    /** Last characters of the key, for recognising it. */
    hint: varchar("hint", { length: 24 }).notNull().default(""),
    /** Non-secret extras (e.g. Modal workspace name from the test). */
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    /** untested | ok | failed */
    status: varchar("status", { length: 16 }).notNull().default("untested"),
    lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
    lastTestMessage: text("last_test_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => sql`now()`),
  },
  (t) => [uniqueIndex("service_keys_user_service_idx").on(t.userId, t.service)],
);

export type ServiceKeyRow = typeof serviceKeys.$inferSelect;
export type NewServiceKeyRow = typeof serviceKeys.$inferInsert;
