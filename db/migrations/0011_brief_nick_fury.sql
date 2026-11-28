ALTER TABLE "applications" ADD COLUMN "draft_data" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "individual_packet_completion_links" ADD COLUMN "public_path" text;