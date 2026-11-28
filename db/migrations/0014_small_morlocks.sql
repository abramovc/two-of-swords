CREATE TYPE "public"."document_request_requirement_level" AS ENUM('requested', 'required');--> statement-breakpoint
CREATE TYPE "public"."document_request_row_source" AS ENUM('package_default', 'agent_added', 'supporting_other');--> statement-breakpoint
CREATE TYPE "public"."document_request_row_status" AS ENUM('active', 'removed');--> statement-breakpoint
CREATE TYPE "public"."document_upload_actor_type" AS ENUM('merchant', 'internal_user', 'system');--> statement-breakpoint
CREATE TABLE "document_request_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"scope_type" text NOT NULL,
	"scope_id" uuid NOT NULL,
	"online_application_form_id" uuid,
	"application_id" uuid,
	"public_submission_session_id" uuid,
	"request_key" text NOT NULL,
	"label" text NOT NULL,
	"requirement_level" "document_request_requirement_level" NOT NULL,
	"source" "document_request_row_source" NOT NULL,
	"source_package_document_key" text,
	"status" "document_request_row_status" DEFAULT 'active' NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD COLUMN "document_request_row_id" uuid;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD COLUMN "application_id" uuid;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD COLUMN "uploaded_by_type" "document_upload_actor_type" DEFAULT 'merchant' NOT NULL;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD COLUMN "uploaded_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD COLUMN "uploaded_by_public_session_id" uuid;--> statement-breakpoint
ALTER TABLE "document_request_rows" ADD CONSTRAINT "document_request_rows_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_rows" ADD CONSTRAINT "document_request_rows_online_application_form_id_online_application_forms_id_fk" FOREIGN KEY ("online_application_form_id") REFERENCES "public"."online_application_forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_rows" ADD CONSTRAINT "document_request_rows_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_rows" ADD CONSTRAINT "document_request_rows_public_submission_session_id_public_submission_sessions_id_fk" FOREIGN KEY ("public_submission_session_id") REFERENCES "public"."public_submission_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_request_rows_organization_id_idx" ON "document_request_rows" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "document_request_rows_online_form_id_idx" ON "document_request_rows" USING btree ("online_application_form_id");--> statement-breakpoint
CREATE INDEX "document_request_rows_application_id_idx" ON "document_request_rows" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "document_request_rows_session_id_idx" ON "document_request_rows" USING btree ("public_submission_session_id");--> statement-breakpoint
CREATE INDEX "document_request_rows_scope_idx" ON "document_request_rows" USING btree ("scope_type","scope_id");--> statement-breakpoint
CREATE UNIQUE INDEX "document_request_rows_scope_request_key_idx" ON "document_request_rows" USING btree ("organization_id","scope_type","scope_id","request_key");--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD CONSTRAINT "public_submission_documents_document_request_row_id_document_request_rows_id_fk" FOREIGN KEY ("document_request_row_id") REFERENCES "public"."document_request_rows"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD CONSTRAINT "public_submission_documents_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD CONSTRAINT "public_submission_documents_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD CONSTRAINT "public_submission_documents_uploaded_by_public_session_id_public_submission_sessions_id_fk" FOREIGN KEY ("uploaded_by_public_session_id") REFERENCES "public"."public_submission_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "public_submission_documents_request_row_id_idx" ON "public_submission_documents" USING btree ("document_request_row_id");--> statement-breakpoint
CREATE INDEX "public_submission_documents_application_id_idx" ON "public_submission_documents" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "public_submission_documents_uploaded_by_user_id_idx" ON "public_submission_documents" USING btree ("uploaded_by_user_id");--> statement-breakpoint
CREATE INDEX "public_submission_documents_uploaded_by_public_session_id_idx" ON "public_submission_documents" USING btree ("uploaded_by_public_session_id");