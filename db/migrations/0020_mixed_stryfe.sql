CREATE TYPE "public"."public_document_upload_link_status" AS ENUM('active', 'submitted', 'revoked');--> statement-breakpoint
CREATE TABLE "public_document_upload_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"public_submission_session_id" uuid,
	"request_scope_type" text NOT NULL,
	"request_scope_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"status" "public_document_upload_link_status" DEFAULT 'active' NOT NULL,
	"token_expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by_user_id" uuid,
	"submitted_at" timestamp with time zone,
	"last_opened_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_document_upload_links_request_scope_type_check" CHECK ("public_document_upload_links"."request_scope_type" in ('application', 'public_submission_session')),
	CONSTRAINT "public_document_upload_links_public_session_scope_check" CHECK (("public_document_upload_links"."request_scope_type" <> 'public_submission_session' and "public_document_upload_links"."public_submission_session_id" is null) or ("public_document_upload_links"."request_scope_type" = 'public_submission_session' and "public_document_upload_links"."public_submission_session_id" is not null and "public_document_upload_links"."request_scope_id" = "public_document_upload_links"."public_submission_session_id"))
);
--> statement-breakpoint
ALTER TABLE "public_document_upload_links" ADD CONSTRAINT "public_document_upload_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_document_upload_links" ADD CONSTRAINT "public_document_upload_links_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_document_upload_links" ADD CONSTRAINT "public_document_upload_links_public_submission_session_id_public_submission_sessions_id_fk" FOREIGN KEY ("public_submission_session_id") REFERENCES "public"."public_submission_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_document_upload_links" ADD CONSTRAINT "public_document_upload_links_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_document_upload_links" ADD CONSTRAINT "public_document_upload_links_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "public_document_upload_links_organization_id_idx" ON "public_document_upload_links" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "public_document_upload_links_application_id_idx" ON "public_document_upload_links" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "public_document_upload_links_session_id_idx" ON "public_document_upload_links" USING btree ("public_submission_session_id");--> statement-breakpoint
CREATE INDEX "public_document_upload_links_request_scope_idx" ON "public_document_upload_links" USING btree ("request_scope_type","request_scope_id");--> statement-breakpoint
CREATE INDEX "public_document_upload_links_created_by_user_id_idx" ON "public_document_upload_links" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE INDEX "public_document_upload_links_status_idx" ON "public_document_upload_links" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "public_document_upload_links_token_hash_idx" ON "public_document_upload_links" USING btree ("token_hash");