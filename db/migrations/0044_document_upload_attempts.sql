CREATE TABLE "document_upload_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid,
	"public_submission_session_id" uuid,
	"actor_key" text NOT NULL,
	"request_id" uuid NOT NULL,
	"document_request_row_id" uuid,
	"supporting_row_id" uuid,
	"document_type" text NOT NULL,
	"safe_display_filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"checksum_sha256" text,
	"storage_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"committed_document_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_upload_attempts_outcome_check" CHECK ("document_upload_attempts"."status" in ('pending', 'committed', 'abandoned') and (("document_upload_attempts"."status" = 'committed') = ("document_upload_attempts"."committed_document_id" is not null))),
	CONSTRAINT "document_upload_attempts_scope_check" CHECK ("document_upload_attempts"."application_id" is not null or "document_upload_attempts"."public_submission_session_id" is not null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "document_upload_attempts_request_uidx" ON "document_upload_attempts" USING btree ("organization_id","actor_key","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "document_upload_attempts_storage_uidx" ON "document_upload_attempts" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "document_upload_attempts_supporting_group_idx" ON "document_upload_attempts" USING btree ("supporting_row_id");
--> statement-breakpoint
-- Keep the existing document writers and eligibility transactions. Their INSERT
-- is the commitment boundary, including when its response never reaches Node.
CREATE FUNCTION commit_document_upload_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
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
--> statement-breakpoint
CREATE TRIGGER commit_document_upload_attempt BEFORE INSERT ON public_submission_documents
  FOR EACH ROW EXECUTE FUNCTION commit_document_upload_attempt();
--> statement-breakpoint
CREATE FUNCTION record_document_upload_commit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE document_upload_attempts SET status = 'committed',
    committed_document_id = NEW.id, updated_at = clock_timestamp()
    WHERE storage_key = NEW.storage_key AND status = 'pending';
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER record_document_upload_commit AFTER INSERT ON public_submission_documents
  FOR EACH ROW EXECUTE FUNCTION record_document_upload_commit();
--> statement-breakpoint
CREATE FUNCTION protect_document_upload_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'status' - 'committed_document_id' - 'updated_at') IS DISTINCT FROM
     (to_jsonb(OLD) - 'status' - 'committed_document_id' - 'updated_at') OR
     (OLD.status <> 'pending' AND
       (NEW.status IS DISTINCT FROM OLD.status OR NEW.committed_document_id IS DISTINCT FROM OLD.committed_document_id))
  THEN
    RAISE EXCEPTION 'Upload attempt provenance and terminal outcome are immutable';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER protect_document_upload_attempt BEFORE UPDATE ON document_upload_attempts
  FOR EACH ROW EXECUTE FUNCTION protect_document_upload_attempt();
