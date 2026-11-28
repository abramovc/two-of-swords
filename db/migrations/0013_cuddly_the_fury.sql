CREATE TYPE "public"."organization_membership_role" AS ENUM('admin', 'standard');--> statement-breakpoint
CREATE TYPE "public"."organization_membership_status" AS ENUM('invited', 'active', 'disabled');--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "clerk_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD COLUMN "role" "organization_membership_role" DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD COLUMN "status" "organization_membership_status" DEFAULT 'invited' NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
