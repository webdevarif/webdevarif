import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { workspaces } from "./crm";
import { users } from "./users";

export const shortLinks = pgTable(
  "short_links",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    slug: varchar("slug", { length: 100 }).notNull(),
    originalUrl: text("original_url").notNull(),
    title: varchar("title", { length: 200 }),
    /** The workspace this link earns for (Pinterest account, channel, app…), for per-source results. */
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    /** Where the link is posted: pinterest, youtube, facebook, instagram, email, other. Adds utm_source on redirect. */
    source: varchar("source", { length: 24 }),
    isActive: boolean("is_active").notNull().default(true),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    clickCount: integer("click_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("short_links_slug_idx").on(table.slug),
    index("short_links_user_id_idx").on(table.userId),
    index("short_links_workspace_idx").on(table.workspaceId),
  ],
);

export type ShortLinkRow = typeof shortLinks.$inferSelect;
export type NewShortLinkRow = typeof shortLinks.$inferInsert;
