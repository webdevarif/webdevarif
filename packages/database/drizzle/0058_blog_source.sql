ALTER TABLE "blog_contents" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "blog_contents" ADD COLUMN "reviewed_sha256" varchar(64);--> statement-breakpoint
ALTER TABLE "blog_contents" ADD COLUMN "cover_image_id" uuid;