CREATE TABLE "public_submission_owner_identity_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"public_submission_session_id" uuid NOT NULL,
	"owner_index" integer NOT NULL,
	"field_key" text NOT NULL,
	"encrypted_payload" jsonb NOT NULL,
	"masked_summary" jsonb NOT NULL,
	"encryption_key_id" text NOT NULL,
	"encryption_version" integer DEFAULT 1 NOT NULL,
	"created_by_user_id" uuid,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_submission_owner_identity_records_owner_index_check" CHECK ("public_submission_owner_identity_records"."owner_index" >= 0)
);
--> statement-breakpoint
ALTER TABLE "public_submission_owner_identity_records" ADD CONSTRAINT "public_submission_owner_identity_records_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_owner_identity_records" ADD CONSTRAINT "public_submission_owner_identity_records_public_submission_session_id_public_submission_sessions_id_fk" FOREIGN KEY ("public_submission_session_id") REFERENCES "public"."public_submission_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_owner_identity_records" ADD CONSTRAINT "public_submission_owner_identity_records_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_owner_identity_records" ADD CONSTRAINT "public_submission_owner_identity_records_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "public_submission_owner_identity_records_organization_id_idx" ON "public_submission_owner_identity_records" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "public_submission_owner_identity_records_session_id_idx" ON "public_submission_owner_identity_records" USING btree ("public_submission_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "public_submission_owner_identity_session_owner_field_uidx" ON "public_submission_owner_identity_records" USING btree ("public_submission_session_id","owner_index","field_key");