CREATE TABLE "youtube_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"day" date NOT NULL,
	"subscribers" integer DEFAULT 0 NOT NULL,
	"views" bigint DEFAULT 0 NOT NULL,
	"videos" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "youtube_snapshots" ADD CONSTRAINT "youtube_snapshots_connection_id_workspace_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."workspace_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "youtube_snapshots_conn_day_idx" ON "youtube_snapshots" USING btree ("connection_id","day");