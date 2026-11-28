ALTER TABLE "note_mention_recipients" ADD COLUMN "read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "note_mention_recipients" ADD COLUMN "archived_at" timestamp with time zone;