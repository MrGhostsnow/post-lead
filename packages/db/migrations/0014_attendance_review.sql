ALTER TABLE "messages" ADD COLUMN "media_id" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "transcript" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "transcript_error" text;--> statement-breakpoint
ALTER TABLE "operations" ADD COLUMN "review_settings" jsonb;