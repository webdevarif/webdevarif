CREATE TABLE "workspace_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"provider" varchar(24) NOT NULL,
	"label" text NOT NULL,
	"external_id" text,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"secret" text,
	"status" varchar(16) DEFAULT 'connected' NOT NULL,
	"last_checked_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outreach_tracker" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "connection_id" uuid;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "payload" jsonb;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "publish_status" varchar(16);--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "publish_error" text;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "type" varchar(24) DEFAULT 'general' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_connections" ADD CONSTRAINT "workspace_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_connections" ADD CONSTRAINT "workspace_connections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspace_connections_ws_idx" ON "workspace_connections" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_connections_unique_idx" ON "workspace_connections" USING btree ("workspace_id","provider","external_id");--> statement-breakpoint
ALTER TABLE "outreach_tracker" ADD CONSTRAINT "outreach_tracker_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_connection_id_workspace_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."workspace_connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outreach_tracker_workspace_idx" ON "outreach_tracker" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "work_items_publish_due_idx" ON "work_items" USING btree ("publish_status","scheduled_at");