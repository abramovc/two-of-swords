ALTER TABLE "document_upload_attempts" DROP CONSTRAINT "document_upload_attempts_scope_check";--> statement-breakpoint
ALTER TABLE "public_submission_documents" DROP CONSTRAINT "public_submission_documents_parent_scope_check";--> statement-breakpoint
ALTER TABLE "document_upload_attempts" ADD COLUMN "merchant_id" uuid;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD COLUMN "merchant_id" uuid;--> statement-breakpoint
ALTER TABLE "document_upload_attempts" ADD CONSTRAINT "document_upload_attempts_merchant_scope_fk" FOREIGN KEY ("merchant_id","organization_id") REFERENCES "public"."merchants"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD CONSTRAINT "public_submission_documents_merchant_scope_fk" FOREIGN KEY ("merchant_id","organization_id") REFERENCES "public"."merchants"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_upload_attempts_merchant_idx" ON "document_upload_attempts" USING btree ("merchant_id");--> statement-breakpoint
CREATE INDEX "public_submission_documents_merchant_uploaded_idx" ON "public_submission_documents" USING btree ("merchant_id","uploaded_at","id");--> statement-breakpoint
ALTER TABLE "document_upload_attempts" ADD CONSTRAINT "document_upload_attempts_scope_check" CHECK (("document_upload_attempts"."merchant_id" is null and ("document_upload_attempts"."application_id" is not null or "document_upload_attempts"."public_submission_session_id" is not null)) or ("document_upload_attempts"."merchant_id" is not null and "document_upload_attempts"."application_id" is null and "document_upload_attempts"."public_submission_session_id" is null and "document_upload_attempts"."document_request_row_id" is null and "document_upload_attempts"."supporting_row_id" is null and "document_upload_attempts"."actor_key" like 'internal_user:%'));--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD CONSTRAINT "public_submission_documents_parent_scope_check" CHECK (("public_submission_documents"."merchant_id" is null and ("public_submission_documents"."public_submission_session_id" is not null or "public_submission_documents"."application_id" is not null)) or ("public_submission_documents"."merchant_id" is not null and "public_submission_documents"."application_id" is null and "public_submission_documents"."public_submission_session_id" is null and "public_submission_documents"."document_request_row_id" is null and "public_submission_documents"."document_request_round_id" is null and "public_submission_documents"."document_request_round_item_id" is null and "public_submission_documents"."uploaded_by_type" = 'internal_user' and "public_submission_documents"."uploaded_by_public_session_id" is null));
--> statement-breakpoint
-- Extend the existing receipt boundary; preserve historical writer compatibility.
CREATE OR REPLACE FUNCTION commit_document_upload_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE attempt document_upload_attempts%ROWTYPE;
BEGIN
  SELECT * INTO attempt FROM document_upload_attempts
    WHERE storage_key = NEW.storage_key FOR UPDATE;
  IF NOT FOUND THEN
    IF NEW.storage_key LIKE 'document-upload-attempts/%' THEN
      RAISE EXCEPTION 'Upload attempt is unavailable';
    END IF;
    -- Older writers/records have no attempt. Cleanup cannot authorize their keys.
    RETURN NEW;
  END IF;
  IF attempt.status = 'abandoned' OR
     NEW.organization_id IS DISTINCT FROM attempt.organization_id OR
     NEW.application_id IS DISTINCT FROM attempt.application_id OR
     NEW.merchant_id IS DISTINCT FROM attempt.merchant_id OR
     NEW.public_submission_session_id IS DISTINCT FROM attempt.public_submission_session_id OR
     NEW.document_request_row_id IS DISTINCT FROM coalesce(attempt.supporting_row_id, attempt.document_request_row_id) OR
     NEW.document_type IS DISTINCT FROM attempt.document_type OR
     NEW.safe_display_filename IS DISTINCT FROM attempt.safe_display_filename OR
     NEW.mime_type IS DISTINCT FROM attempt.mime_type OR
     NEW.size_bytes IS DISTINCT FROM attempt.size_bytes OR
     NEW.storage_provider <> 'vercel_blob' OR NEW.status <> 'uploaded' OR
     (attempt.checksum_sha256 IS NOT NULL AND NEW.checksum_sha256 IS DISTINCT FROM attempt.checksum_sha256) OR
     (attempt.actor_key LIKE 'internal_user:%' AND
       (NEW.uploaded_by_type <> 'internal_user' OR
        NEW.uploaded_by_user_id::text IS DISTINCT FROM substring(attempt.actor_key FROM 15))) OR
     (attempt.actor_key LIKE 'public_session:%' AND
       (NEW.uploaded_by_type <> 'merchant' OR
        NEW.uploaded_by_public_session_id::text IS DISTINCT FROM substring(attempt.actor_key FROM 16))) OR
     (attempt.actor_key LIKE 'public_link:%' AND NEW.uploaded_by_type <> 'merchant')
     OR (attempt.actor_key NOT LIKE 'internal_user:%' AND
       (NEW.uploaded_by_user_id IS NOT NULL OR
        NEW.uploaded_by_public_session_id IS DISTINCT FROM attempt.public_submission_session_id))
  THEN
    RAISE EXCEPTION 'Upload attempt cannot be committed';
  END IF;
  IF attempt.status = 'committed' THEN
    RETURN NULL; -- Same logical upload: retain its existing receipt and Activity.
  END IF;
  NEW.id := attempt.id;
  RETURN NEW;
END;
$$;
