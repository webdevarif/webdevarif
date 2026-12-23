import { sql } from "drizzle-orm";
import { date, index, pgTable, smallint, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

import { workspaces } from "./crm";
import { outreachTracker } from "./outreach-tracker";
import { users } from "./users";

/**
 * Public Shopify App Store reviews of other apps, collected by the owner's
 * browser extension one app at a time (he presses Collect). Each review's
 * store becomes (or joins) an outreach prospect. Shopify's review id keeps
 * a review stored once, however often the app is collected again.
 */
export const appStoreReviews = pgTable(
  "app_store_reviews",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    /** Shopify's review id (data-review-content-id). */
    reviewId: varchar("review_id", { length: 40 }).notNull(),
    appHandle: varchar("app_handle", { length: 120 }).notNull(),
    appName: text("app_name"),
    storeName: text("store_name").notNull(),
    country: varchar("country", { length: 80 }),
    /** "2 days using the app" as shown. */
    usage: varchar("usage", { length: 80 }),
    rating: smallint("rating"),
    reviewedOn: date("reviewed_on"),
    body: text("body"),
    developerReply: text("developer_reply"),
    outreachId: uuid("outreach_id").references(() => outreachTracker.id, { onDelete: "set null" }),
    collectedAt: timestamp("collected_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("app_store_reviews_review_uq").on(t.userId, t.reviewId),
    index("app_store_reviews_app_idx").on(t.userId, t.appHandle),
    index("app_store_reviews_outreach_idx").on(t.outreachId),
  ],
);

export type AppStoreReviewRow = typeof appStoreReviews.$inferSelect;
export type NewAppStoreReviewRow = typeof appStoreReviews.$inferInsert;
