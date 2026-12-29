CREATE TABLE "channel_ideas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"source" varchar(16) DEFAULT 'outlier' NOT NULL,
	"video_id" varchar(16) NOT NULL,
	"title" text NOT NULL,
	"channel_id" varchar(32) NOT NULL,
	"channel_title" text NOT NULL,
	"format" varchar(8) NOT NULL,
	"views" bigint DEFAULT 0 NOT NULL,
	"ratio" real,
	"published_at" timestamp with time zone NOT NULL,
	"status" varchar(12) DEFAULT 'new' NOT NULL,
	"found_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "channel_profiles" ADD COLUMN "competitors" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "youtube_videos" ADD COLUMN "avg_view_pct" real;--> statement-breakpoint
ALTER TABLE "youtube_videos" ADD COLUMN "avg_view_sec" integer;--> statement-breakpoint
ALTER TABLE "youtube_videos" ADD COLUMN "watch_minutes" integer;--> statement-breakpoint
ALTER TABLE "youtube_videos" ADD COLUMN "subs_gained" integer;--> statement-breakpoint
ALTER TABLE "youtube_videos" ADD COLUMN "analytics_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "channel_ideas" ADD CONSTRAINT "channel_ideas_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_ideas" ADD CONSTRAINT "channel_ideas_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "channel_ideas_ws_video_idx" ON "channel_ideas" USING btree ("workspace_id","video_id");--> statement-breakpoint
CREATE INDEX "channel_ideas_ws_status_idx" ON "channel_ideas" USING btree ("workspace_id","status");