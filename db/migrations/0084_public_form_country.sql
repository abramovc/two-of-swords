CREATE TABLE "application_country_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"public_submission_session_id" uuid NOT NULL,
	"source_key" text NOT NULL,
	"action" text NOT NULL,
	"country" varchar(2),
	"occurred_at" timestamp with time zone NOT NULL,
	"interval_end" timestamp with time zone,
	"provenance" text NOT NULL,
	"evidence_id" text,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_country_observations_action_check" CHECK ("application_country_observations"."action" in ('start', 'save', 'upload', 'submission')),
	CONSTRAINT "application_country_observations_country_check" CHECK ("application_country_observations"."country" is null or "application_country_observations"."country" ~ '^[A-Z]{2}$'),
	CONSTRAINT "application_country_observations_provenance_check" CHECK ("application_country_observations"."provenance" in ('live', 'vercel_history')),
	CONSTRAINT "application_country_observations_time_check" CHECK ("application_country_observations"."interval_end" is null or "application_country_observations"."interval_end" > "application_country_observations"."occurred_at")
);
--> statement-breakpoint
ALTER TABLE "application_country_observations" ADD CONSTRAINT "application_country_observations_public_submission_session_id_public_submission_sessions_id_fk" FOREIGN KEY ("public_submission_session_id") REFERENCES "public"."public_submission_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_country_observations" ADD CONSTRAINT "application_country_observations_application_fk" FOREIGN KEY ("application_id","organization_id") REFERENCES "public"."applications"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "application_country_observations_source_uidx" ON "application_country_observations" USING btree ("organization_id","source_key");--> statement-breakpoint
CREATE INDEX "application_country_observations_application_idx" ON "application_country_observations" USING btree ("organization_id","application_id","occurred_at");