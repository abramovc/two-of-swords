ALTER TABLE "organization_memberships" ADD COLUMN "invitation_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD COLUMN "invitation_confirmed_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD COLUMN "invitation_provider_id" text;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD COLUMN "first_joined_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "organization_memberships_invitation_provider_idx" ON "organization_memberships" USING btree ("invitation_provider_id");--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_invitation_receipt_check" CHECK (
      ("organization_memberships"."invitation_confirmed_at" is null and "organization_memberships"."invitation_confirmed_by_user_id" is null and "organization_memberships"."invitation_provider_id" is null)
      or ("organization_memberships"."invitation_confirmed_at" is not null and "organization_memberships"."invitation_confirmed_by_user_id" is not null
        and "organization_memberships"."invitation_provider_id" is not null and length(btrim("organization_memberships"."invitation_provider_id")) > 0)
    );