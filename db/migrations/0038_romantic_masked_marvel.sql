CREATE TYPE "public"."application_sensitive_data_access_result" AS ENUM('revealed', 'partially_revealed', 'unavailable');--> statement-breakpoint
CREATE TABLE "application_sensitive_data_access_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"owner_identity_released" boolean NOT NULL,
	"bank_released" boolean NOT NULL,
	"auth_assurance" text NOT NULL,
	"auth_policy" text NOT NULL,
	"result" "application_sensitive_data_access_result" NOT NULL,
	CONSTRAINT "application_sensitive_data_access_events_auth_assurance_check" CHECK ("application_sensitive_data_access_events"."auth_assurance" = 'clerk_recent_first_factor'),
	CONSTRAINT "application_sensitive_data_access_events_auth_policy_check" CHECK ("application_sensitive_data_access_events"."auth_policy" = 'clerk_recent_first_factor_lt_10m:v1'),
	CONSTRAINT "application_sensitive_data_access_events_result_release_check" CHECK ((
        ("application_sensitive_data_access_events"."result" = 'unavailable'
          and "application_sensitive_data_access_events"."owner_identity_released" is false
          and "application_sensitive_data_access_events"."bank_released" is false)
        or
        ("application_sensitive_data_access_events"."result" in ('revealed', 'partially_revealed')
          and ("application_sensitive_data_access_events"."owner_identity_released" is true or "application_sensitive_data_access_events"."bank_released" is true))
      ))
);
--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD COLUMN "can_reveal_sensitive_data" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "application_sensitive_data_access_events" ADD CONSTRAINT "application_sensitive_data_access_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_sensitive_data_access_events" ADD CONSTRAINT "application_sensitive_data_access_events_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_sensitive_data_access_events" ADD CONSTRAINT "application_sensitive_data_access_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_sensitive_data_access_events" ADD CONSTRAINT "application_sensitive_data_access_events_application_scope_fk" FOREIGN KEY ("application_id","organization_id") REFERENCES "public"."applications"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_sensitive_data_access_events" ADD CONSTRAINT "application_sensitive_data_access_events_actor_membership_scope_fk" FOREIGN KEY ("organization_id","actor_user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_sensitive_data_access_events_application_occurred_at_idx" ON "application_sensitive_data_access_events" USING btree ("application_id","occurred_at");--> statement-breakpoint
CREATE INDEX "application_sensitive_data_access_events_actor_occurred_at_idx" ON "application_sensitive_data_access_events" USING btree ("organization_id","actor_user_id","occurred_at");