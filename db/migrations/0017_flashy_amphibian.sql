ALTER TYPE "public"."application_status" RENAME TO "application_status_old";--> statement-breakpoint
CREATE TYPE "public"."application_status" AS ENUM('draft', 'in_progress', 'submitted', 'in_review', 'needs_information', 'pending', 'approved', 'declined', 'boarded', 'live', 'dormant', 'closed');--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "status" TYPE "public"."application_status" USING "status"::text::"public"."application_status";--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "status" SET DEFAULT 'draft';--> statement-breakpoint
DROP TYPE "public"."application_status_old";--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "status_changed_at" timestamp with time zone DEFAULT now() NOT NULL;
