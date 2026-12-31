CREATE TABLE "blog_contents" (
	"topic_id" uuid PRIMARY KEY NOT NULL,
	"title" varchar(300) NOT NULL,
	"description" text,
	"markdown" text NOT NULL,
	"keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"internal_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"published" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"topic_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"role" varchar(8) NOT NULL,
	"scene" text NOT NULL,
	"model" varchar(80) NOT NULL,
	"cost_usd" real,
	"r2_key" text NOT NULL,
	"content_type" varchar(40) NOT NULL,
	"width" integer,
	"height" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_plans" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"weekdays" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"time" varchar(5) DEFAULT '10:00' NOT NULL,
	"timezone" varchar(40) DEFAULT 'Asia/Dhaka' NOT NULL,
	"per_week" integer DEFAULT 1 NOT NULL,
	"mode" varchar(8) DEFAULT 'auto' NOT NULL,
	"mix" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"starts_on" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"topic_id" uuid NOT NULL,
	"day" date NOT NULL,
	"impressions" integer,
	"clicks" integer,
	"position" real,
	"indexed" boolean,
	"cta_clicks" jsonb,
	"state" varchar(16),
	"logged_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"topic_id" uuid NOT NULL,
	"stage" varchar(12) NOT NULL,
	"state" varchar(8) NOT NULL,
	"note" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"slug" varchar(120) NOT NULL,
	"title" varchar(300) NOT NULL,
	"keyword" varchar(200),
	"volume" integer,
	"difficulty" integer,
	"kind" varchar(16),
	"why" text,
	"source" varchar(16) NOT NULL,
	"evidence_url" text,
	"priority" integer,
	"owner_position" integer,
	"status" varchar(12) DEFAULT 'idea' NOT NULL,
	"note" text,
	"url" text,
	"pr_number" integer,
	"approved_at" timestamp with time zone,
	"approved_pr" integer,
	"live_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "blog_contents" ADD CONSTRAINT "blog_contents_topic_id_blog_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."blog_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_images" ADD CONSTRAINT "blog_images_topic_id_blog_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."blog_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_images" ADD CONSTRAINT "blog_images_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_plans" ADD CONSTRAINT "blog_plans_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_plans" ADD CONSTRAINT "blog_plans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_results" ADD CONSTRAINT "blog_results_topic_id_blog_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."blog_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_stages" ADD CONSTRAINT "blog_stages_topic_id_blog_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."blog_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_topics" ADD CONSTRAINT "blog_topics_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_topics" ADD CONSTRAINT "blog_topics_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "blog_images_topic_idx" ON "blog_images" USING btree ("topic_id");--> statement-breakpoint
CREATE INDEX "blog_images_ws_month_idx" ON "blog_images" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "blog_results_topic_day_uq" ON "blog_results" USING btree ("topic_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "blog_stages_topic_stage_uq" ON "blog_stages" USING btree ("topic_id","stage");--> statement-breakpoint
CREATE UNIQUE INDEX "blog_topics_ws_slug_uq" ON "blog_topics" USING btree ("workspace_id","slug");--> statement-breakpoint
CREATE INDEX "blog_topics_user_idx" ON "blog_topics" USING btree ("user_id","workspace_id","status");
