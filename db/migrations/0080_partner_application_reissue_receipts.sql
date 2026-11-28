CREATE TABLE "partner_application_reissue_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"environment" "partner_environment" NOT NULL,
	"organization_id" uuid NOT NULL,
	"caller_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"operation" text NOT NULL,
	"request_id" uuid NOT NULL,
	"predecessor_link_id" uuid NOT NULL,
	"replacement_link_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"credential_operation_id" uuid NOT NULL,
	"provider_key_id" text NOT NULL,
	"encrypted_payload" jsonb NOT NULL,
	"encryption_key_id" text NOT NULL,
	"encryption_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_reissue_encryption_check" CHECK ("partner_application_reissue_receipts"."encryption_version" = 1 and "partner_application_reissue_receipts"."encryption_key_id" = 'public_form_sensitive_data_key_v1' and jsonb_typeof("partner_application_reissue_receipts"."encrypted_payload") = 'object' and "partner_application_reissue_receipts"."encrypted_payload" ->> 'algorithm' = 'aes-256-gcm'),
	CONSTRAINT "partner_reissue_operation_check" CHECK ("partner_application_reissue_receipts"."operation" = 'handoff_reissue' and "partner_application_reissue_receipts"."predecessor_link_id" <> "partner_application_reissue_receipts"."replacement_link_id")
);
--> statement-breakpoint
ALTER TABLE "partner_api_rate_counters" DROP CONSTRAINT "partner_api_rate_operation_check";--> statement-breakpoint
ALTER TABLE "partner_application_reissue_receipts" ADD CONSTRAINT "partner_application_reissue_receipts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_reissue_receipts" ADD CONSTRAINT "partner_application_reissue_receipts_caller_id_partner_callers_id_fk" FOREIGN KEY ("caller_id") REFERENCES "public"."partner_callers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_reissue_receipts" ADD CONSTRAINT "partner_application_reissue_receipts_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_reissue_receipts" ADD CONSTRAINT "partner_application_reissue_receipts_predecessor_link_id_individual_packet_completion_links_id_fk" FOREIGN KEY ("predecessor_link_id") REFERENCES "public"."individual_packet_completion_links"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_reissue_receipts" ADD CONSTRAINT "partner_application_reissue_receipts_replacement_link_id_individual_packet_completion_links_id_fk" FOREIGN KEY ("replacement_link_id") REFERENCES "public"."individual_packet_completion_links"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_reissue_receipts" ADD CONSTRAINT "partner_application_reissue_receipts_session_id_public_submission_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."public_submission_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_reissue_receipts" ADD CONSTRAINT "partner_application_reissue_receipts_credential_operation_id_partner_credential_operations_id_fk" FOREIGN KEY ("credential_operation_id") REFERENCES "public"."partner_credential_operations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "partner_reissue_identity_idx" ON "partner_application_reissue_receipts" USING btree ("environment","organization_id","caller_id","application_id","operation","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_reissue_predecessor_idx" ON "partner_application_reissue_receipts" USING btree ("predecessor_link_id");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_reissue_replacement_idx" ON "partner_application_reissue_receipts" USING btree ("replacement_link_id");--> statement-breakpoint
ALTER TABLE "partner_api_rate_counters" ADD CONSTRAINT "partner_api_rate_operation_check" CHECK ("partner_api_rate_counters"."operation" in ('create', 'read', 'reissue'));
--> statement-breakpoint
-- Receipt identity and history are permanent; no token or merchant values here.
CREATE FUNCTION guard_partner_application_reissue_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Partner reissue receipt is immutable' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM applications a
    JOIN partner_callers c ON c.id = a.created_by_caller_id
    JOIN partner_bindings b ON b.id = c.binding_id AND b.organization_id = a.organization_id
    JOIN partner_credential_operations k ON k.id = NEW.credential_operation_id AND k.caller_id = c.id
    JOIN individual_packet_completion_links old_link ON old_link.id = NEW.predecessor_link_id
      AND old_link.application_id = a.id AND old_link.organization_id = a.organization_id
    JOIN individual_packet_completion_links new_link ON new_link.id = NEW.replacement_link_id
      AND new_link.application_id = a.id AND new_link.organization_id = a.organization_id
    JOIN public_submission_sessions s ON s.id = NEW.session_id
      AND s.individual_packet_completion_link_id = old_link.id AND s.organization_id = a.organization_id
    WHERE a.id = NEW.application_id AND a.organization_id = NEW.organization_id
      AND c.id = NEW.caller_id AND b.environment = NEW.environment
      AND c.enabled AND b.enabled AND 'applications:handoff:reissue' = ANY(c.capabilities)
      AND (b.environment = 'sandbox' OR b.production_approved_at IS NOT NULL)
      AND k.provider_key_id = NEW.provider_key_id AND k.environment = b.environment
      AND k.clerk_issuer = b.clerk_issuer AND k.state IN ('issued','delivered')
      AND 'applications:handoff:reissue' = ANY(k.scopes)
      AND a.created_by_user_id IS NULL AND a.status IN ('draft','in_progress')
      AND a.archived_at IS NULL AND a.merchant_id IS NULL
      AND old_link.created_by_caller_id = c.id AND new_link.created_by_caller_id = c.id
      AND old_link.status = 'revoked' AND old_link.revoked_at IS NOT NULL
      AND new_link.status = 'active' AND new_link.revoked_at IS NULL
      AND new_link.token_hash <> old_link.token_hash AND new_link.public_path <> old_link.public_path
      AND new_link.setup_snapshot = old_link.setup_snapshot
      AND new_link.created_at = NEW.created_at
      AND new_link.token_expires_at = new_link.created_at + interval '720 hours'
      AND new_link.last_opened_at IS NULL
      AND s.initialized_by_caller_id = c.id AND s.source_type = 'individual_packet'
      AND s.online_application_form_id IS NULL
      AND s.status IN ('initialized','opened','email_captured','in_progress')
      AND s.submitted_at IS NULL AND s.converted_at IS NULL
      AND s.converted_application_id IS NULL AND s.converted_merchant_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM application_signing_ceremonies WHERE application_id = a.id)
      AND NOT EXISTS (SELECT 1 FROM application_signing_input_snapshots WHERE application_id = a.id AND status IN ('building','active'));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Partner reissue authority unavailable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER partner_reissue_receipt_guard BEFORE INSERT OR UPDATE OR DELETE
ON partner_application_reissue_receipts FOR EACH ROW EXECUTE FUNCTION guard_partner_application_reissue_receipt();
--> statement-breakpoint
CREATE TRIGGER partner_reissue_receipt_no_truncate BEFORE TRUNCATE
ON partner_application_reissue_receipts FOR EACH STATEMENT EXECUTE FUNCTION guard_partner_application_reissue_receipt();
--> statement-breakpoint
CREATE FUNCTION verify_partner_reissue_committed_graph() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public_submission_sessions s
      JOIN individual_packet_completion_links l ON l.id = s.individual_packet_completion_link_id
    WHERE s.id = NEW.session_id AND s.organization_id = NEW.organization_id
      AND l.id = NEW.replacement_link_id AND l.application_id = NEW.application_id
      AND l.organization_id = NEW.organization_id AND l.status = 'active' AND l.revoked_at IS NULL
      AND s.revoked_at IS NULL AND s.token_expires_at = l.token_expires_at
      AND (SELECT count(*) FROM individual_packet_completion_links candidate
        WHERE candidate.application_id = NEW.application_id AND candidate.status = 'active' AND candidate.revoked_at IS NULL) = 1
      AND (SELECT count(*) FROM public_submission_sessions candidate
        LEFT JOIN individual_packet_completion_links source ON source.id = candidate.individual_packet_completion_link_id
        WHERE source.application_id = NEW.application_id OR candidate.converted_application_id = NEW.application_id) = 1
  ) THEN
    RAISE EXCEPTION 'Partner reissue graph incomplete' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER partner_reissue_committed_graph AFTER INSERT
ON partner_application_reissue_receipts DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION verify_partner_reissue_committed_graph();

--> statement-breakpoint
-- Preserve historical initializer attribution; permit only the bounded receipt-backed rebind.
CREATE OR REPLACE FUNCTION guard_public_session_initializer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.initialized_by_caller_id IS DISTINCT FROM OLD.initialized_by_caller_id
      OR (OLD.initialized_by_caller_id IS NOT NULL
        AND NEW.organization_id IS DISTINCT FROM OLD.organization_id) THEN
      RAISE EXCEPTION 'Session initializer provenance is immutable.' USING ERRCODE = '23514';
    END IF;
    IF OLD.initialized_by_caller_id IS NOT NULL
      AND NEW.individual_packet_completion_link_id IS DISTINCT FROM OLD.individual_packet_completion_link_id THEN
      IF (to_jsonb(NEW) - ARRAY['individual_packet_completion_link_id','session_token_hash','token_expires_at','revoked_at','updated_at'])
          IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['individual_packet_completion_link_id','session_token_hash','token_expires_at','revoked_at','updated_at'])
        OR NEW.session_token_hash = OLD.session_token_hash OR NEW.revoked_at IS NOT NULL
        OR NOT EXISTS (
          SELECT 1 FROM partner_application_reissue_receipts r
            JOIN individual_packet_completion_links old_link ON old_link.id = r.predecessor_link_id
            JOIN individual_packet_completion_links new_link ON new_link.id = r.replacement_link_id
          WHERE r.session_id = NEW.id AND r.organization_id = NEW.organization_id
            AND r.caller_id = NEW.initialized_by_caller_id
            AND r.predecessor_link_id = OLD.individual_packet_completion_link_id
            AND r.replacement_link_id = NEW.individual_packet_completion_link_id
            AND old_link.application_id = r.application_id AND new_link.application_id = r.application_id
            AND old_link.status = 'revoked' AND old_link.revoked_at IS NOT NULL
            AND new_link.status = 'active' AND new_link.revoked_at IS NULL
            AND NEW.token_expires_at = new_link.token_expires_at
        ) THEN
        RAISE EXCEPTION 'Session rebind requires exact reissue receipt' USING ERRCODE = '23514';
      END IF;
    END IF;
    IF NEW.status::text = 'initialized' AND OLD.status::text <> 'initialized' THEN
      RAISE EXCEPTION 'A started session cannot become pre-open.' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.initialized_by_caller_id IS NOT NULL THEN
    IF TG_OP = 'INSERT' AND NEW.status::text <> 'initialized' THEN
      RAISE EXCEPTION 'Machine initialization must begin pre-open.' USING ERRCODE = '23514';
    END IF;
    IF NEW.source_type::text <> 'individual_packet' OR NEW.online_application_form_id IS NOT NULL THEN
      RAISE EXCEPTION 'Session initializer scope is invalid.' USING ERRCODE = '23514';
    END IF;
    PERFORM 1 FROM individual_packet_completion_links l
      JOIN applications a ON a.id = l.application_id AND a.organization_id = l.organization_id
      WHERE l.id = NEW.individual_packet_completion_link_id AND l.organization_id = NEW.organization_id
        AND l.created_by_caller_id = NEW.initialized_by_caller_id
        AND a.created_by_caller_id = NEW.initialized_by_caller_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Session initializer scope is invalid.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
