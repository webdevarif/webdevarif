CREATE TABLE "outreach_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"outreach_id" uuid NOT NULL,
	"kind" varchar(16) NOT NULL,
	"direction" varchar(4),
	"subject" varchar(300),
	"body" text,
	"from_status" varchar(50),
	"to_status" varchar(50),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source" varchar(12) DEFAULT 'manual' NOT NULL,
	"external_id" varchar(200),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outreach_events" ADD CONSTRAINT "outreach_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_events" ADD CONSTRAINT "outreach_events_outreach_id_outreach_tracker_id_fk" FOREIGN KEY ("outreach_id") REFERENCES "public"."outreach_tracker"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outreach_events_prospect_idx" ON "outreach_events" USING btree ("outreach_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_events_external_uq" ON "outreach_events" USING btree ("outreach_id","external_id");--> statement-breakpoint
-- Backfill: every existing prospect gets its known moments as history.
INSERT INTO "outreach_events" ("user_id","outreach_id","kind","direction","subject","body","occurred_at","source")
SELECT "user_id","id",'sent','out',"subject","message_preview","sent_at",'manual' FROM "outreach_tracker" WHERE "sent_at" IS NOT NULL;--> statement-breakpoint
INSERT INTO "outreach_events" ("user_id","outreach_id","kind","direction","body","occurred_at","source")
SELECT "user_id","id",'reply','in',"response_note","replied_at",'manual' FROM "outreach_tracker" WHERE "replied_at" IS NOT NULL;--> statement-breakpoint
INSERT INTO "outreach_events" ("user_id","outreach_id","kind","direction","body","occurred_at","source")
SELECT "user_id","id",'note',NULL,"notes","created_at",'manual' FROM "outreach_tracker" WHERE "notes" IS NOT NULL AND "notes" <> '';
