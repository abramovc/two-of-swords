CREATE TYPE "public"."application_final_artifact_object_kind" AS ENUM('signed_pdf', 'esignature_certificate');--> statement-breakpoint
CREATE TYPE "public"."application_final_artifact_object_status" AS ENUM('stored', 'upload_failed', 'deleted');--> statement-breakpoint
CREATE TYPE "public"."application_final_artifact_status" AS ENUM('finalizing', 'finalized', 'finalization_failed', 'voided', 'superseded');--> statement-breakpoint
CREATE TYPE "public"."application_finalization_attempt_status" AS ENUM('started', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."application_signer_authority" AS ENUM('owner', 'authorized_officer', 'authorized_representative', 'other');--> statement-breakpoint
CREATE TYPE "public"."application_signing_ceremony_status" AS ENUM('signed_pending_finalization', 'finalized', 'finalization_failed', 'voided', 'superseded');--> statement-breakpoint
CREATE TABLE "application_final_artifact_objects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"artifact_version_id" uuid NOT NULL,
	"kind" "application_final_artifact_object_kind" NOT NULL,
	"storage_provider" text DEFAULT 'vercel_blob' NOT NULL,
	"storage_key" text NOT NULL,
	"storage_version" text,
	"mime_type" text NOT NULL,
	"safe_filename" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"checksum_sha256" text NOT NULL,
	"status" "application_final_artifact_object_status" DEFAULT 'stored' NOT NULL,
	"stored_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_final_artifact_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"signing_ceremony_id" uuid NOT NULL,
	"artifact_version" integer NOT NULL,
	"status" "application_final_artifact_status" DEFAULT 'finalizing' NOT NULL,
	"finalization_fingerprint" text NOT NULL,
	"template_id" text NOT NULL,
	"template_version" text NOT NULL,
	"template_checksum_sha256" text NOT NULL,
	"mapping_fingerprint" text NOT NULL,
	"disclosure_version" text NOT NULL,
	"ceremony_version" text NOT NULL,
	"signature_renderer_version" text NOT NULL,
	"signature_appearance_fingerprint" text NOT NULL,
	"application_data_snapshot_fingerprint" text NOT NULL,
	"signer_evidence_fingerprint" text NOT NULL,
	"signed_pdf_checksum_sha256" text,
	"certificate_checksum_sha256" text,
	"metadata_snapshot" jsonb NOT NULL,
	"finalized_at" timestamp with time zone,
	"failure_code" text,
	"failure_message" text,
	"supersedes_artifact_version_id" uuid,
	"superseded_by_artifact_version_id" uuid,
	"finalized_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_finalization_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"artifact_version_id" uuid NOT NULL,
	"attempt_number" integer NOT NULL,
	"status" "application_finalization_attempt_status" DEFAULT 'started' NOT NULL,
	"finalization_fingerprint" text NOT NULL,
	"started_by_user_id" uuid,
	"started_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"failure_code" text,
	"failure_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_signing_ceremonies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"application_recipient_id" uuid,
	"public_submission_session_id" uuid,
	"individual_packet_completion_link_id" uuid,
	"status" "application_signing_ceremony_status" DEFAULT 'signed_pending_finalization' NOT NULL,
	"signing_mode" text DEFAULT 'typed' NOT NULL,
	"signer_typed_legal_name" text NOT NULL,
	"confirmed_initials" text NOT NULL,
	"signer_email" text NOT NULL,
	"signer_title" text NOT NULL,
	"signer_authority" "application_signer_authority" NOT NULL,
	"signer_authority_other_explanation" text,
	"authority_affirmed_at" timestamp with time zone NOT NULL,
	"esign_consent_accepted_at" timestamp with time zone NOT NULL,
	"disclosure_version" text NOT NULL,
	"ceremony_version" text NOT NULL,
	"completed_at" timestamp with time zone NOT NULL,
	"timezone" text NOT NULL,
	"evidence_fingerprint" text NOT NULL,
	"evidence_snapshot" jsonb NOT NULL,
	"is_synthetic_fixture" boolean DEFAULT false NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_signing_ceremonies_signing_mode_check" CHECK ("application_signing_ceremonies"."signing_mode" = 'typed'),
	CONSTRAINT "application_signing_ceremonies_other_authority_check" CHECK ("application_signing_ceremonies"."signer_authority" <> 'other' or length(trim(coalesce("application_signing_ceremonies"."signer_authority_other_explanation", ''))) > 0)
);
--> statement-breakpoint
ALTER TABLE "application_final_artifact_objects" ADD CONSTRAINT "application_final_artifact_objects_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_final_artifact_objects" ADD CONSTRAINT "application_final_artifact_objects_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_final_artifact_objects" ADD CONSTRAINT "application_final_artifact_objects_artifact_version_id_application_final_artifact_versions_id_fk" FOREIGN KEY ("artifact_version_id") REFERENCES "public"."application_final_artifact_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_final_artifact_versions" ADD CONSTRAINT "application_final_artifact_versions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_final_artifact_versions" ADD CONSTRAINT "application_final_artifact_versions_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_final_artifact_versions" ADD CONSTRAINT "application_final_artifact_versions_signing_ceremony_id_application_signing_ceremonies_id_fk" FOREIGN KEY ("signing_ceremony_id") REFERENCES "public"."application_signing_ceremonies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_final_artifact_versions" ADD CONSTRAINT "application_final_artifact_versions_supersedes_artifact_version_id_application_final_artifact_versions_id_fk" FOREIGN KEY ("supersedes_artifact_version_id") REFERENCES "public"."application_final_artifact_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_final_artifact_versions" ADD CONSTRAINT "application_final_artifact_versions_superseded_by_artifact_version_id_application_final_artifact_versions_id_fk" FOREIGN KEY ("superseded_by_artifact_version_id") REFERENCES "public"."application_final_artifact_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_final_artifact_versions" ADD CONSTRAINT "application_final_artifact_versions_finalized_by_user_id_users_id_fk" FOREIGN KEY ("finalized_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_finalization_attempts" ADD CONSTRAINT "application_finalization_attempts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_finalization_attempts" ADD CONSTRAINT "application_finalization_attempts_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_finalization_attempts" ADD CONSTRAINT "application_finalization_attempts_artifact_version_id_application_final_artifact_versions_id_fk" FOREIGN KEY ("artifact_version_id") REFERENCES "public"."application_final_artifact_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_finalization_attempts" ADD CONSTRAINT "application_finalization_attempts_started_by_user_id_users_id_fk" FOREIGN KEY ("started_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_signing_ceremonies" ADD CONSTRAINT "application_signing_ceremonies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_signing_ceremonies" ADD CONSTRAINT "application_signing_ceremonies_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_signing_ceremonies" ADD CONSTRAINT "application_signing_ceremonies_application_recipient_id_application_recipients_id_fk" FOREIGN KEY ("application_recipient_id") REFERENCES "public"."application_recipients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_signing_ceremonies" ADD CONSTRAINT "application_signing_ceremonies_public_submission_session_id_public_submission_sessions_id_fk" FOREIGN KEY ("public_submission_session_id") REFERENCES "public"."public_submission_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_signing_ceremonies" ADD CONSTRAINT "application_signing_ceremonies_individual_packet_completion_link_id_individual_packet_completion_links_id_fk" FOREIGN KEY ("individual_packet_completion_link_id") REFERENCES "public"."individual_packet_completion_links"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_signing_ceremonies" ADD CONSTRAINT "application_signing_ceremonies_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_final_artifact_objects_organization_id_idx" ON "application_final_artifact_objects" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_final_artifact_objects_application_id_idx" ON "application_final_artifact_objects" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_final_artifact_objects_version_id_idx" ON "application_final_artifact_objects" USING btree ("artifact_version_id");--> statement-breakpoint
CREATE INDEX "application_final_artifact_objects_storage_key_idx" ON "application_final_artifact_objects" USING btree ("storage_key");--> statement-breakpoint
CREATE UNIQUE INDEX "application_final_artifact_objects_version_kind_idx" ON "application_final_artifact_objects" USING btree ("artifact_version_id","kind");--> statement-breakpoint
CREATE INDEX "application_final_artifact_versions_organization_id_idx" ON "application_final_artifact_versions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_final_artifact_versions_application_id_idx" ON "application_final_artifact_versions" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_final_artifact_versions_signing_ceremony_id_idx" ON "application_final_artifact_versions" USING btree ("signing_ceremony_id");--> statement-breakpoint
CREATE INDEX "application_final_artifact_versions_status_idx" ON "application_final_artifact_versions" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "application_final_artifact_versions_application_version_idx" ON "application_final_artifact_versions" USING btree ("application_id","artifact_version");--> statement-breakpoint
CREATE UNIQUE INDEX "application_final_artifact_versions_fingerprint_idx" ON "application_final_artifact_versions" USING btree ("finalization_fingerprint");--> statement-breakpoint
CREATE INDEX "application_finalization_attempts_organization_id_idx" ON "application_finalization_attempts" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_finalization_attempts_application_id_idx" ON "application_finalization_attempts" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_finalization_attempts_artifact_version_id_idx" ON "application_finalization_attempts" USING btree ("artifact_version_id");--> statement-breakpoint
CREATE INDEX "application_finalization_attempts_status_idx" ON "application_finalization_attempts" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "application_finalization_attempts_version_number_idx" ON "application_finalization_attempts" USING btree ("artifact_version_id","attempt_number");--> statement-breakpoint
CREATE INDEX "application_signing_ceremonies_organization_id_idx" ON "application_signing_ceremonies" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_signing_ceremonies_application_id_idx" ON "application_signing_ceremonies" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_signing_ceremonies_public_session_id_idx" ON "application_signing_ceremonies" USING btree ("public_submission_session_id");--> statement-breakpoint
CREATE INDEX "application_signing_ceremonies_completion_link_id_idx" ON "application_signing_ceremonies" USING btree ("individual_packet_completion_link_id");--> statement-breakpoint
CREATE INDEX "application_signing_ceremonies_status_idx" ON "application_signing_ceremonies" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "application_signing_ceremonies_evidence_fingerprint_idx" ON "application_signing_ceremonies" USING btree ("evidence_fingerprint");