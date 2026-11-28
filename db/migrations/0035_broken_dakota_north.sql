ALTER TABLE "application_final_artifact_objects" DROP CONSTRAINT "application_final_artifact_objects_artifact_version_id_application_final_artifact_versions_id_fk";
--> statement-breakpoint
ALTER TABLE "application_final_artifact_versions" DROP CONSTRAINT "application_final_artifact_versions_signing_ceremony_id_application_signing_ceremonies_id_fk";
--> statement-breakpoint
ALTER TABLE "application_finalization_attempts" DROP CONSTRAINT "application_finalization_attempts_artifact_version_id_application_final_artifact_versions_id_fk";
--> statement-breakpoint
DROP INDEX "application_final_artifact_objects_storage_key_idx";--> statement-breakpoint
ALTER TABLE "application_finalization_attempts" ADD COLUMN "owner_token" uuid;--> statement-breakpoint
ALTER TABLE "application_finalization_attempts" ADD COLUMN "lease_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "application_finalization_attempts" ADD COLUMN "heartbeat_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "application_signing_ceremonies" ADD COLUMN "signing_input_snapshot_id" uuid;--> statement-breakpoint
ALTER TABLE "application_signing_ceremonies" ADD COLUMN "signing_input_snapshot_revision" integer;--> statement-breakpoint
CREATE UNIQUE INDEX "application_final_artifact_versions_id_application_organization_idx" ON "application_final_artifact_versions" USING btree ("id","application_id","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_signing_ceremonies_id_application_organization_idx" ON "application_signing_ceremonies" USING btree ("id","application_id","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_signing_input_snapshots_id_revision_scope_idx" ON "application_signing_input_snapshots" USING btree ("id","revision","application_id","organization_id");--> statement-breakpoint
ALTER TABLE "application_final_artifact_objects" ADD CONSTRAINT "application_final_artifact_objects_version_scope_fk" FOREIGN KEY ("artifact_version_id","application_id","organization_id") REFERENCES "public"."application_final_artifact_versions"("id","application_id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_final_artifact_versions" ADD CONSTRAINT "application_final_artifact_versions_ceremony_scope_fk" FOREIGN KEY ("signing_ceremony_id","application_id","organization_id") REFERENCES "public"."application_signing_ceremonies"("id","application_id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_finalization_attempts" ADD CONSTRAINT "application_finalization_attempts_version_scope_fk" FOREIGN KEY ("artifact_version_id","application_id","organization_id") REFERENCES "public"."application_final_artifact_versions"("id","application_id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_signing_ceremonies" ADD CONSTRAINT "application_signing_ceremonies_snapshot_scope_fk" FOREIGN KEY ("signing_input_snapshot_id","signing_input_snapshot_revision","application_id","organization_id") REFERENCES "public"."application_signing_input_snapshots"("id","revision","application_id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "application_final_artifact_versions_authoritative_application_idx" ON "application_final_artifact_versions" USING btree ("application_id") WHERE "application_final_artifact_versions"."status" = 'finalized';--> statement-breakpoint
CREATE UNIQUE INDEX "application_finalization_attempts_live_owner_idx" ON "application_finalization_attempts" USING btree ("artifact_version_id") WHERE "application_finalization_attempts"."status" = 'started';--> statement-breakpoint
CREATE UNIQUE INDEX "application_final_artifact_objects_storage_key_idx" ON "application_final_artifact_objects" USING btree ("storage_key");--> statement-breakpoint
ALTER TABLE "application_final_artifact_versions" ADD CONSTRAINT "application_final_artifact_versions_finalized_payload_check" CHECK ("application_final_artifact_versions"."status" <> 'finalized' or ("application_final_artifact_versions"."signed_pdf_checksum_sha256" is not null and "application_final_artifact_versions"."certificate_checksum_sha256" is not null and "application_final_artifact_versions"."finalized_at" is not null));--> statement-breakpoint
ALTER TABLE "application_finalization_attempts" ADD CONSTRAINT "application_finalization_attempts_live_owner_check" CHECK ("application_finalization_attempts"."status" <> 'started' or ("application_finalization_attempts"."owner_token" is not null and "application_finalization_attempts"."lease_expires_at" is not null));--> statement-breakpoint
ALTER TABLE "application_signing_ceremonies" ADD CONSTRAINT "application_signing_ceremonies_production_snapshot_lineage_check" CHECK ("application_signing_ceremonies"."is_synthetic_fixture" is true or ("application_signing_ceremonies"."signing_input_snapshot_id" is not null and "application_signing_ceremonies"."signing_input_snapshot_revision" is not null));--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.application_signing_ceremony_accepted_evidence_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.is_synthetic_fixture IS FALSE AND (
    ROW(
      NEW.organization_id,
      NEW.application_id,
      NEW.application_recipient_id,
      NEW.public_submission_session_id,
      NEW.individual_packet_completion_link_id,
      NEW.signing_input_snapshot_id,
      NEW.signing_input_snapshot_revision,
      NEW.signing_mode,
      NEW.signer_typed_legal_name,
      NEW.confirmed_initials,
      NEW.signer_email,
      NEW.signer_title,
      NEW.signer_authority,
      NEW.signer_authority_other_explanation,
      NEW.authority_affirmed_at,
      NEW.esign_consent_accepted_at,
      NEW.disclosure_version,
      NEW.ceremony_version,
      NEW.completed_at,
      NEW.timezone,
      NEW.evidence_fingerprint,
      NEW.evidence_snapshot,
      NEW.is_synthetic_fixture,
      NEW.created_by_user_id,
      NEW.created_at
    ) IS DISTINCT FROM ROW(
      OLD.organization_id,
      OLD.application_id,
      OLD.application_recipient_id,
      OLD.public_submission_session_id,
      OLD.individual_packet_completion_link_id,
      OLD.signing_input_snapshot_id,
      OLD.signing_input_snapshot_revision,
      OLD.signing_mode,
      OLD.signer_typed_legal_name,
      OLD.confirmed_initials,
      OLD.signer_email,
      OLD.signer_title,
      OLD.signer_authority,
      OLD.signer_authority_other_explanation,
      OLD.authority_affirmed_at,
      OLD.esign_consent_accepted_at,
      OLD.disclosure_version,
      OLD.ceremony_version,
      OLD.completed_at,
      OLD.timezone,
      OLD.evidence_fingerprint,
      OLD.evidence_snapshot,
      OLD.is_synthetic_fixture,
      OLD.created_by_user_id,
      OLD.created_at
    )
  ) THEN
    RAISE EXCEPTION 'Accepted signing ceremony evidence is immutable.';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE TRIGGER application_signing_ceremony_accepted_evidence_immutable_trigger
BEFORE UPDATE ON application_signing_ceremonies
FOR EACH ROW EXECUTE FUNCTION public.application_signing_ceremony_accepted_evidence_immutable();--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.application_final_artifact_version_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(
    NEW.organization_id,
    NEW.application_id,
    NEW.signing_ceremony_id,
    NEW.artifact_version,
    NEW.finalization_fingerprint,
    NEW.template_id,
    NEW.template_version,
    NEW.template_checksum_sha256,
    NEW.mapping_fingerprint,
    NEW.disclosure_version,
    NEW.ceremony_version,
    NEW.signature_renderer_version,
    NEW.signature_appearance_fingerprint,
    NEW.application_data_snapshot_fingerprint,
    NEW.signer_evidence_fingerprint,
    NEW.metadata_snapshot,
    NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.organization_id,
    OLD.application_id,
    OLD.signing_ceremony_id,
    OLD.artifact_version,
    OLD.finalization_fingerprint,
    OLD.template_id,
    OLD.template_version,
    OLD.template_checksum_sha256,
    OLD.mapping_fingerprint,
    OLD.disclosure_version,
    OLD.ceremony_version,
    OLD.signature_renderer_version,
    OLD.signature_appearance_fingerprint,
    OLD.application_data_snapshot_fingerprint,
    OLD.signer_evidence_fingerprint,
    OLD.metadata_snapshot,
    OLD.created_at
  ) THEN
    RAISE EXCEPTION 'Final artifact source identity is immutable.';
  END IF;

  IF OLD.status IN ('finalized', 'superseded', 'voided') AND ROW(
    NEW.signed_pdf_checksum_sha256,
    NEW.certificate_checksum_sha256,
    NEW.finalized_at,
    NEW.finalized_by_user_id
  ) IS DISTINCT FROM ROW(
    OLD.signed_pdf_checksum_sha256,
    OLD.certificate_checksum_sha256,
    OLD.finalized_at,
    OLD.finalized_by_user_id
  ) THEN
    RAISE EXCEPTION 'Finalized artifact bytes and completion evidence are immutable.';
  END IF;

  IF OLD.status = 'finalized' AND NEW.status NOT IN ('finalized', 'superseded', 'voided') THEN
    RAISE EXCEPTION 'Finalized artifact status cannot be reopened.';
  END IF;
  IF OLD.status IN ('superseded', 'voided') AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'Terminal artifact status is immutable.';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE TRIGGER application_final_artifact_version_immutable_trigger
BEFORE UPDATE ON application_final_artifact_versions
FOR EACH ROW EXECUTE FUNCTION public.application_final_artifact_version_immutable();--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.application_final_artifact_object_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(
    NEW.organization_id,
    NEW.application_id,
    NEW.artifact_version_id,
    NEW.kind,
    NEW.storage_provider,
    NEW.storage_key,
    NEW.storage_version,
    NEW.mime_type,
    NEW.safe_filename,
    NEW.size_bytes,
    NEW.checksum_sha256,
    NEW.stored_at,
    NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.organization_id,
    OLD.application_id,
    OLD.artifact_version_id,
    OLD.kind,
    OLD.storage_provider,
    OLD.storage_key,
    OLD.storage_version,
    OLD.mime_type,
    OLD.safe_filename,
    OLD.size_bytes,
    OLD.checksum_sha256,
    OLD.stored_at,
    OLD.created_at
  ) THEN
    RAISE EXCEPTION 'Final artifact object identity and checksum are immutable.';
  END IF;
  IF OLD.status = 'deleted' AND NEW.status <> 'deleted' THEN
    RAISE EXCEPTION 'Deleted artifact object status is immutable.';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE TRIGGER application_final_artifact_object_immutable_trigger
BEFORE UPDATE ON application_final_artifact_objects
FOR EACH ROW EXECUTE FUNCTION public.application_final_artifact_object_immutable();--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.claim_application_finalization_attempt(
  target_artifact_version_id uuid,
  target_application_id uuid,
  target_organization_id uuid,
  expected_finalization_fingerprint text,
  requested_by_user_id uuid,
  requested_owner_token uuid,
  requested_lease_milliseconds integer
)
RETURNS TABLE (
  attempt_id uuid,
  attempt_number integer,
  acquired boolean,
  lease_expires_at timestamptz
)
LANGUAGE plpgsql AS $$
DECLARE
  locked_version application_final_artifact_versions%ROWTYPE;
  live_attempt application_finalization_attempts%ROWTYPE;
  next_attempt_number integer;
  claimed_attempt application_finalization_attempts%ROWTYPE;
  claimed_at timestamptz := clock_timestamp();
BEGIN
  SELECT *
    INTO locked_version
    FROM application_final_artifact_versions
   WHERE id = target_artifact_version_id
     AND application_id = target_application_id
     AND organization_id = target_organization_id
     AND finalization_fingerprint = expected_finalization_fingerprint
   FOR UPDATE;

  IF NOT FOUND OR locked_version.status IN ('finalized', 'voided', 'superseded') THEN
    RETURN;
  END IF;

  SELECT *
    INTO live_attempt
    FROM application_finalization_attempts
   WHERE artifact_version_id = target_artifact_version_id
     AND application_id = target_application_id
     AND organization_id = target_organization_id
     AND status = 'started'
   FOR UPDATE;

  IF FOUND AND live_attempt.lease_expires_at > claimed_at THEN
    RETURN QUERY SELECT
      live_attempt.id,
      live_attempt.attempt_number,
      false,
      live_attempt.lease_expires_at;
    RETURN;
  END IF;

  IF FOUND THEN
    UPDATE application_finalization_attempts
       SET status = 'failed',
           failed_at = claimed_at,
           failure_code = 'lease_expired',
           failure_message = 'Finalization owner lease expired.',
           updated_at = claimed_at
     WHERE id = live_attempt.id
       AND status = 'started';
  END IF;

  SELECT coalesce(max(existing.attempt_number), 0) + 1
    INTO next_attempt_number
    FROM application_finalization_attempts AS existing
   WHERE existing.artifact_version_id = target_artifact_version_id;

  INSERT INTO application_finalization_attempts (
    organization_id,
    application_id,
    artifact_version_id,
    attempt_number,
    status,
    finalization_fingerprint,
    owner_token,
    lease_expires_at,
    heartbeat_at,
    started_by_user_id,
    started_at,
    created_at,
    updated_at
  ) VALUES (
    target_organization_id,
    target_application_id,
    target_artifact_version_id,
    next_attempt_number,
    'started',
    expected_finalization_fingerprint,
    requested_owner_token,
    claimed_at + make_interval(secs => requested_lease_milliseconds / 1000.0),
    claimed_at,
    requested_by_user_id,
    claimed_at,
    claimed_at,
    claimed_at
  )
  RETURNING * INTO claimed_attempt;

  UPDATE application_final_artifact_versions
     SET status = 'finalizing',
         failure_code = null,
         failure_message = null,
         updated_at = claimed_at
   WHERE id = target_artifact_version_id;

  UPDATE application_signing_ceremonies
     SET status = 'signed_pending_finalization',
         updated_at = claimed_at
   WHERE id = locked_version.signing_ceremony_id
     AND application_id = target_application_id
     AND organization_id = target_organization_id
     AND status = 'finalization_failed';

  RETURN QUERY SELECT
    claimed_attempt.id,
    claimed_attempt.attempt_number,
    true,
    claimed_attempt.lease_expires_at;
END;
$$;
