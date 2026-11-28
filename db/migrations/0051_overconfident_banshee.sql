ALTER TABLE "application_notes" ALTER COLUMN "application_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "application_notes" ADD COLUMN "opportunity_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "opportunities_id_organization_idx" ON "opportunities" USING btree ("id","organization_id");--> statement-breakpoint
ALTER TABLE "application_notes" ADD CONSTRAINT "application_notes_opportunity_scope_fk" FOREIGN KEY ("opportunity_id","organization_id") REFERENCES "public"."opportunities"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_notes_opportunity_created_idx" ON "application_notes" USING btree ("opportunity_id","created_at","id");--> statement-breakpoint
ALTER TABLE "application_notes" ADD CONSTRAINT "application_notes_one_source_check" CHECK (("application_notes"."application_id" is not null) <> ("application_notes"."opportunity_id" is not null));
