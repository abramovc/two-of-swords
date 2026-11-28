ALTER TABLE "opportunities" ADD COLUMN "closure_reason" text;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "operational_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "opportunities_org_archive_activity_idx" ON "opportunities" USING btree ("organization_id","archived_at","updated_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_operational_revision_check" CHECK ("opportunities"."operational_revision" >= 0);--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_lifecycle_check" CHECK (
      ("opportunities"."status" in ('new', 'researching', 'follow_up')
        and "opportunities"."waiting_on" in ('merchant', 'payline', 'none') and "opportunities"."closure_reason" is null)
      or ("opportunities"."status" = 'closed' and "opportunities"."waiting_on" = 'none'
        and "opportunities"."closure_reason" is not null
        and "opportunities"."closure_reason" in ('Low quality', 'Likely fraud', 'Not a fit', 'Duplicate', 'Other'))
      or ("opportunities"."status" = 'application_created' and "opportunities"."waiting_on" = 'application' and "opportunities"."closure_reason" is null)
    );