ALTER TABLE "outreach_tracker" ADD COLUMN "country" varchar(80);--> statement-breakpoint
ALTER TABLE "outreach_tracker" ADD COLUMN "lead_stage" varchar(24);--> statement-breakpoint
ALTER TABLE "outreach_tracker" ADD COLUMN "lead_data" jsonb;--> statement-breakpoint
CREATE INDEX "outreach_tracker_lead_stage_idx" ON "outreach_tracker" USING btree ("user_id","lead_stage");--> statement-breakpoint
CREATE TABLE "app_store_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace_id" uuid,
	"review_id" varchar(40) NOT NULL,
	"app_handle" varchar(120) NOT NULL,
	"app_name" text,
	"store_name" text NOT NULL,
	"country" varchar(80),
	"usage" varchar(80),
	"rating" smallint,
	"reviewed_on" date,
	"body" text,
	"developer_reply" text,
	"outreach_id" uuid,
	"collected_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_store_reviews" ADD CONSTRAINT "app_store_reviews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_store_reviews" ADD CONSTRAINT "app_store_reviews_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_store_reviews" ADD CONSTRAINT "app_store_reviews_outreach_id_outreach_tracker_id_fk" FOREIGN KEY ("outreach_id") REFERENCES "public"."outreach_tracker"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_store_reviews_review_uq" ON "app_store_reviews" USING btree ("user_id","review_id");--> statement-breakpoint
CREATE INDEX "app_store_reviews_app_idx" ON "app_store_reviews" USING btree ("user_id","app_handle");--> statement-breakpoint
CREATE INDEX "app_store_reviews_outreach_idx" ON "app_store_reviews" USING btree ("outreach_id");
