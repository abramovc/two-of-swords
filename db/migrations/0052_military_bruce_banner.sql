CREATE TABLE "opportunity_intake_callers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"clerk_organization_id" text NOT NULL,
	"source" text DEFAULT 'payline_website' NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "opportunity_intake_callers_source_check" CHECK ("opportunity_intake_callers"."source" = 'payline_website'),
	CONSTRAINT "opportunity_intake_callers_subject_check" CHECK ("opportunity_intake_callers"."clerk_organization_id" ~ '^org_[a-zA-Z0-9]+$')
);
--> statement-breakpoint
ALTER TABLE "opportunities" ALTER COLUMN "created_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "created_by_intake_caller_id" uuid;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "upstream_autocomplete" jsonb;--> statement-breakpoint
ALTER TABLE "opportunity_intake_callers" ADD CONSTRAINT "opportunity_intake_callers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "opportunity_intake_callers_scope_idx" ON "opportunity_intake_callers" USING btree ("organization_id","id");--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_intake_caller_scope_fk" FOREIGN KEY ("organization_id","created_by_intake_caller_id") REFERENCES "public"."opportunity_intake_callers"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "opportunities_machine_intent_idx" ON "opportunities" USING btree ("organization_id","created_by_intake_caller_id","start_operation_id");--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_creation_actor_check" CHECK (
      ("opportunities"."created_by_user_id" is not null and "opportunities"."created_by_intake_caller_id" is null and "opportunities"."source" = 'internal_manual' and "opportunities"."upstream_autocomplete" is null)
      or ("opportunities"."created_by_user_id" is null and "opportunities"."created_by_intake_caller_id" is not null and "opportunities"."source" = 'payline_website'
        and "opportunities"."upstream_autocomplete" is not null and jsonb_typeof("opportunities"."upstream_autocomplete") in ('object', 'null'))
    );