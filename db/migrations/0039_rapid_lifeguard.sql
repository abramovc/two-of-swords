CREATE TABLE "application_operational_details" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"middesk_url" text,
	"hubspot_url" text,
	"processor" text,
	"gateway" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_operational_details_nonempty_check" CHECK ((
        "application_operational_details"."middesk_url" is not null
        or "application_operational_details"."hubspot_url" is not null
        or "application_operational_details"."processor" is not null
        or "application_operational_details"."gateway" is not null
      ))
);
--> statement-breakpoint
ALTER TABLE "application_operational_details" ADD CONSTRAINT "application_operational_details_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_operational_details" ADD CONSTRAINT "application_operational_details_application_scope_fk" FOREIGN KEY ("application_id","organization_id") REFERENCES "public"."applications"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_operational_details_organization_id_idx" ON "application_operational_details" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_operational_details_application_id_idx" ON "application_operational_details" USING btree ("application_id");