CREATE TYPE "public"."online_form_status" AS ENUM('draft', 'published', 'archived');--> statement-breakpoint
CREATE TYPE "public"."public_submission_session_status" AS ENUM('opened', 'email_captured', 'in_progress', 'submitted', 'converted', 'abandoned', 'archived');--> statement-breakpoint
CREATE TABLE "online_application_forms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"assigned_agent_user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"public_title" text,
	"internal_description" text,
	"product_type" text DEFAULT 'payment_processing' NOT NULL,
	"packet_package" text DEFAULT 'pre_application' NOT NULL,
	"processor_target" text,
	"signature_required" boolean,
	"pricing_mode" text,
	"selected_pricing_template_key" text,
	"pricing_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"modified_from_template" boolean DEFAULT false NOT NULL,
	"default_utm_params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "online_form_status" DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"published_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "public_submission_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"online_application_form_id" uuid,
	"source_type" text DEFAULT 'evergreen_online_form' NOT NULL,
	"status" "public_submission_session_status" DEFAULT 'opened' NOT NULL,
	"session_token_hash" text NOT NULL,
	"token_expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"email" text,
	"first_name" text,
	"last_name" text,
	"utm_params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"referrer" text,
	"landing_page_url" text,
	"embed_origin" text,
	"form_version_snapshot" integer,
	"form_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"autosave_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"converted_merchant_id" uuid,
	"converted_application_id" uuid,
	"submitted_at" timestamp with time zone,
	"converted_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "online_application_forms" ADD CONSTRAINT "online_application_forms_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_application_forms" ADD CONSTRAINT "online_application_forms_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_application_forms" ADD CONSTRAINT "online_application_forms_assigned_agent_user_id_users_id_fk" FOREIGN KEY ("assigned_agent_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_sessions" ADD CONSTRAINT "public_submission_sessions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_sessions" ADD CONSTRAINT "public_submission_sessions_online_application_form_id_online_application_forms_id_fk" FOREIGN KEY ("online_application_form_id") REFERENCES "public"."online_application_forms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_sessions" ADD CONSTRAINT "public_submission_sessions_converted_merchant_id_merchants_id_fk" FOREIGN KEY ("converted_merchant_id") REFERENCES "public"."merchants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_sessions" ADD CONSTRAINT "public_submission_sessions_converted_application_id_applications_id_fk" FOREIGN KEY ("converted_application_id") REFERENCES "public"."applications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "online_application_forms_organization_id_idx" ON "online_application_forms" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "online_application_forms_assigned_agent_user_id_idx" ON "online_application_forms" USING btree ("assigned_agent_user_id");--> statement-breakpoint
CREATE INDEX "online_application_forms_status_idx" ON "online_application_forms" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "online_application_forms_slug_idx" ON "online_application_forms" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "public_submission_sessions_organization_id_idx" ON "public_submission_sessions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "public_submission_sessions_online_application_form_id_idx" ON "public_submission_sessions" USING btree ("online_application_form_id");--> statement-breakpoint
CREATE INDEX "public_submission_sessions_status_idx" ON "public_submission_sessions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "public_submission_sessions_email_idx" ON "public_submission_sessions" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "public_submission_sessions_session_token_hash_idx" ON "public_submission_sessions" USING btree ("session_token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "public_submission_sessions_converted_application_id_idx" ON "public_submission_sessions" USING btree ("converted_application_id");--> statement-breakpoint
CREATE INDEX "public_submission_sessions_converted_merchant_id_idx" ON "public_submission_sessions" USING btree ("converted_merchant_id");