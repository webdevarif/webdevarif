ALTER TABLE "short_links" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "short_links" ADD COLUMN "source" varchar(24);--> statement-breakpoint
ALTER TABLE "link_clicks" ADD COLUMN "is_bot" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "short_links" ADD CONSTRAINT "short_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "short_links_workspace_idx" ON "short_links" USING btree ("workspace_id");