ALTER TABLE "work_items" ADD COLUMN "template" varchar(32);--> statement-breakpoint
CREATE TABLE "work_item_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"phase" varchar(60) NOT NULL,
	"step_key" varchar(16) NOT NULL,
	"label" text NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"done_at" timestamp with time zone,
	"done_by" varchar(12),
	"note" text,
	"evidence_url" text
);
--> statement-breakpoint
ALTER TABLE "work_item_steps" ADD CONSTRAINT "work_item_steps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item_steps" ADD CONSTRAINT "work_item_steps_item_id_work_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "work_item_steps_item_key_idx" ON "work_item_steps" USING btree ("item_id","step_key");--> statement-breakpoint
CREATE INDEX "work_item_steps_item_pos_idx" ON "work_item_steps" USING btree ("item_id","position");