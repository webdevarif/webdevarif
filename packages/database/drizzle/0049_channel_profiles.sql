CREATE TABLE "channel_profiles" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"role" varchar(12) DEFAULT 'core' NOT NULL,
	"audience" text,
	"language" varchar(16),
	"promise" text,
	"micro_niches" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"phone_label" varchar(60),
	"phone_verified_on" date,
	"notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "youtube_video_stats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"video_id" varchar(16) NOT NULL,
	"day" date NOT NULL,
	"views" bigint DEFAULT 0 NOT NULL,
	"likes" integer DEFAULT 0 NOT NULL,
	"comments" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "youtube_videos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"video_id" varchar(16) NOT NULL,
	"title" text NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"duration_sec" integer DEFAULT 0 NOT NULL,
	"micro_niche" varchar(40),
	"niche_source" varchar(8),
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "channel_profiles" ADD CONSTRAINT "channel_profiles_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "channel_profiles" ADD CONSTRAINT "channel_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "youtube_video_stats" ADD CONSTRAINT "youtube_video_stats_connection_id_workspace_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."workspace_connections"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "youtube_videos" ADD CONSTRAINT "youtube_videos_connection_id_workspace_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."workspace_connections"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "youtube_video_stats_conn_video_day_idx" ON "youtube_video_stats" USING btree ("connection_id","video_id","day");
--> statement-breakpoint
CREATE UNIQUE INDEX "youtube_videos_conn_video_idx" ON "youtube_videos" USING btree ("connection_id","video_id");
