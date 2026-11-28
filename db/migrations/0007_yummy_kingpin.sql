CREATE TABLE "public_submission_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"public_submission_session_id" uuid NOT NULL,
	"requirement_key" text NOT NULL,
	"document_type" text NOT NULL,
	"safe_display_filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"storage_provider" text DEFAULT 'vercel_blob' NOT NULL,
	"storage_key" text NOT NULL,
	"storage_version" text,
	"checksum_sha256" text,
	"status" text DEFAULT 'uploaded' NOT NULL,
	"uploaded_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD CONSTRAINT "public_submission_documents_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD CONSTRAINT "public_submission_documents_public_submission_session_id_public_submission_sessions_id_fk" FOREIGN KEY ("public_submission_session_id") REFERENCES "public"."public_submission_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "public_submission_documents_organization_id_idx" ON "public_submission_documents" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "public_submission_documents_session_id_idx" ON "public_submission_documents" USING btree ("public_submission_session_id");--> statement-breakpoint
CREATE INDEX "public_submission_documents_session_requirement_idx" ON "public_submission_documents" USING btree ("public_submission_session_id","requirement_key");--> statement-breakpoint
CREATE INDEX "public_submission_documents_session_status_idx" ON "public_submission_documents" USING btree ("public_submission_session_id","status");