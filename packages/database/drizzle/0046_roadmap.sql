CREATE TABLE "roadmap_chapters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"track_id" uuid,
	"code" varchar(24),
	"title" varchar(200) NOT NULL,
	"goal" text,
	"why" text,
	"status" varchar(12) DEFAULT 'planned' NOT NULL,
	"planned_start" date,
	"planned_end" date,
	"actual_start" date,
	"actual_end" date,
	"owner" varchar(60),
	"size" varchar(12),
	"decision_level" varchar(4),
	"owner_approved" boolean DEFAULT false NOT NULL,
	"depends_on" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"knowledge" text,
	"position" integer DEFAULT 0 NOT NULL,
	"drop_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roadmap_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"attach_type" varchar(10),
	"attach_id" uuid,
	"title" varchar(200) NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"source_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roadmap_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"track_id" uuid,
	"version" varchar(60) NOT NULL,
	"title" varchar(200),
	"sha" varchar(80),
	"released_on" date,
	"env" varchar(16) DEFAULT 'planned' NOT NULL,
	"env_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"merchant_line" text,
	"changes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"migrations" text,
	"rollback_to" varchar(80),
	"uncertain" text,
	"source" varchar(12) DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roadmap_schedule_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"chapter_id" uuid,
	"field" varchar(24) NOT NULL,
	"old_value" text,
	"new_value" text,
	"reason" text,
	"by" varchar(12) DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roadmap_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"chapter_id" uuid NOT NULL,
	"title" varchar(300) NOT NULL,
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"assignee" varchar(60),
	"done_on" date,
	"work_item_id" uuid,
	"result_note" text,
	"drop_reason" text,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roadmap_tracks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"color" varchar(16) DEFAULT 'orange' NOT NULL,
	"icon" varchar(32),
	"position" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "roadmap_chapters" ADD CONSTRAINT "roadmap_chapters_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_chapters" ADD CONSTRAINT "roadmap_chapters_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_chapters" ADD CONSTRAINT "roadmap_chapters_track_id_roadmap_tracks_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."roadmap_tracks"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_notes" ADD CONSTRAINT "roadmap_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_notes" ADD CONSTRAINT "roadmap_notes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_releases" ADD CONSTRAINT "roadmap_releases_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_releases" ADD CONSTRAINT "roadmap_releases_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_releases" ADD CONSTRAINT "roadmap_releases_track_id_roadmap_tracks_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."roadmap_tracks"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_schedule_changes" ADD CONSTRAINT "roadmap_schedule_changes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_schedule_changes" ADD CONSTRAINT "roadmap_schedule_changes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_schedule_changes" ADD CONSTRAINT "roadmap_schedule_changes_chapter_id_roadmap_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."roadmap_chapters"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_tasks" ADD CONSTRAINT "roadmap_tasks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_tasks" ADD CONSTRAINT "roadmap_tasks_chapter_id_roadmap_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."roadmap_chapters"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_tasks" ADD CONSTRAINT "roadmap_tasks_work_item_id_work_items_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_items"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_tracks" ADD CONSTRAINT "roadmap_tracks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "roadmap_tracks" ADD CONSTRAINT "roadmap_tracks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "roadmap_chapters_ws_code_uq" ON "roadmap_chapters" USING btree ("workspace_id","code");
--> statement-breakpoint
CREATE INDEX "roadmap_chapters_ws_pos_idx" ON "roadmap_chapters" USING btree ("workspace_id","position");
--> statement-breakpoint
CREATE INDEX "roadmap_notes_ws_idx" ON "roadmap_notes" USING btree ("workspace_id","attach_type","attach_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "roadmap_releases_ws_version_uq" ON "roadmap_releases" USING btree ("workspace_id","version");
--> statement-breakpoint
CREATE INDEX "roadmap_releases_ws_date_idx" ON "roadmap_releases" USING btree ("workspace_id","released_on");
--> statement-breakpoint
CREATE INDEX "roadmap_changes_ws_idx" ON "roadmap_schedule_changes" USING btree ("workspace_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "roadmap_tasks_chapter_title_uq" ON "roadmap_tasks" USING btree ("chapter_id","title");
--> statement-breakpoint
CREATE INDEX "roadmap_tasks_chapter_pos_idx" ON "roadmap_tasks" USING btree ("chapter_id","position");
--> statement-breakpoint
CREATE UNIQUE INDEX "roadmap_tracks_ws_name_uq" ON "roadmap_tracks" USING btree ("workspace_id","name");
