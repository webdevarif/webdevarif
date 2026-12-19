ALTER TABLE "work_item_steps" ADD COLUMN "na" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "work_item_steps" ADD COLUMN "owner" varchar(8) DEFAULT 'hermes' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_item_steps" ADD COLUMN "due_date" date;--> statement-breakpoint
CREATE INDEX "work_item_steps_due_idx" ON "work_item_steps" USING btree ("user_id","due_date");