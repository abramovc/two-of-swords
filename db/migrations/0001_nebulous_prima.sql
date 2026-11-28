CREATE TYPE "public"."application_status" AS ENUM('draft', 'submitted', 'in_review');--> statement-breakpoint
ALTER TABLE "applications" DROP CONSTRAINT "applications_created_by_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "created_by_user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "status" "application_status" DEFAULT 'draft' NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;