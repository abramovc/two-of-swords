CREATE TYPE "public"."application_signing_input_protected_value_key" AS ENUM('owner_0_date_of_birth', 'owner_0_ssn', 'bank_name', 'bank_account_type', 'bank_routing_number', 'bank_account_number');--> statement-breakpoint
CREATE TYPE "public"."application_signing_input_snapshot_status" AS ENUM('building', 'active', 'invalidated', 'failed');--> statement-breakpoint
CREATE TABLE "application_signing_input_snapshot_protected_values" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"value_key" "application_signing_input_protected_value_key" NOT NULL,
	"encrypted_payload" jsonb NOT NULL,
	"encryption_key_id" text NOT NULL,
	"encryption_version" integer NOT NULL,
	"source_record_id" uuid NOT NULL,
	"source_updated_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_signing_input_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"status" "application_signing_input_snapshot_status" DEFAULT 'building' NOT NULL,
	"build_token" uuid NOT NULL,
	"ordinary_values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"provenance" jsonb NOT NULL,
	"logical_fingerprint" text,
	"protected_material_fingerprint" text,
	"signable_pdf_storage_key" text,
	"signable_pdf_checksum_sha256" text,
	"signable_pdf_size_bytes" integer,
	"signable_pdf_stored_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"invalidated_at" timestamp with time zone,
	"invalidation_reason" text,
	"failure_code" text,
	"failure_message" text,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "signing_input_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "application_signing_input_snapshot_protected_values" ADD CONSTRAINT "application_signing_input_snapshot_protected_values_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_signing_input_snapshot_protected_values" ADD CONSTRAINT "application_signing_input_snapshot_protected_values_snapshot_id_application_signing_input_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."application_signing_input_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "application_signing_input_snapshots_id_application_organization_idx" ON "application_signing_input_snapshots" USING btree ("id","application_id","organization_id");--> statement-breakpoint
ALTER TABLE "application_signing_input_snapshot_protected_values" ADD CONSTRAINT "application_signing_input_snapshot_protected_values_snapshot_scope_fk" FOREIGN KEY ("snapshot_id","application_id","organization_id") REFERENCES "public"."application_signing_input_snapshots"("id","application_id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_signing_input_snapshots" ADD CONSTRAINT "application_signing_input_snapshots_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_signing_input_snapshots" ADD CONSTRAINT "application_signing_input_snapshots_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_signing_input_snapshots" ADD CONSTRAINT "application_signing_input_snapshots_application_scope_fk" FOREIGN KEY ("application_id","organization_id") REFERENCES "public"."applications"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_signing_input_snapshot_protected_values_organization_id_idx" ON "application_signing_input_snapshot_protected_values" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_signing_input_snapshot_protected_values_application_id_idx" ON "application_signing_input_snapshot_protected_values" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_signing_input_snapshot_protected_values_snapshot_id_idx" ON "application_signing_input_snapshot_protected_values" USING btree ("snapshot_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_signing_input_snapshot_protected_values_snapshot_key_idx" ON "application_signing_input_snapshot_protected_values" USING btree ("snapshot_id","value_key");--> statement-breakpoint
CREATE INDEX "application_signing_input_snapshots_organization_id_idx" ON "application_signing_input_snapshots" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_signing_input_snapshots_application_id_idx" ON "application_signing_input_snapshots" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_signing_input_snapshots_status_idx" ON "application_signing_input_snapshots" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "application_signing_input_snapshots_application_revision_idx" ON "application_signing_input_snapshots" USING btree ("application_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "application_signing_input_snapshots_active_application_idx" ON "application_signing_input_snapshots" USING btree ("application_id") WHERE "application_signing_input_snapshots"."status" = 'active';
--> statement-breakpoint
ALTER TABLE "application_signing_input_snapshots"
  ADD CONSTRAINT "application_signing_input_snapshots_active_payload_check"
  CHECK (
    status <> 'active'
    OR (
      logical_fingerprint IS NOT NULL
      AND protected_material_fingerprint IS NOT NULL
      AND signable_pdf_storage_key IS NOT NULL
      AND signable_pdf_checksum_sha256 IS NOT NULL
      AND signable_pdf_size_bytes IS NOT NULL
      AND signable_pdf_stored_at IS NOT NULL
      AND activated_at IS NOT NULL
    )
  );
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.invalidate_application_signing_input_snapshots(
  target_application_id uuid,
  target_organization_id uuid,
  reason text
) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE applications
  SET signing_input_revision = signing_input_revision + 1
  WHERE id = target_application_id
    AND organization_id = target_organization_id
    AND (
      EXISTS (
        SELECT 1
        FROM application_packet_setups setup
        WHERE setup.application_id = target_application_id
          AND setup.organization_id = target_organization_id
          AND setup.packet_package = 'fiserv'
          AND setup.signature_required IS TRUE
          AND setup.configured_owner_count = 1
      )
      OR EXISTS (
        SELECT 1
        FROM application_signing_input_snapshots snapshot
        WHERE snapshot.application_id = target_application_id
          AND snapshot.organization_id = target_organization_id
          AND snapshot.status IN ('building', 'active')
      )
    );

  UPDATE application_signing_input_snapshots
  SET status = 'invalidated',
      invalidated_at = now(),
      invalidation_reason = reason,
      updated_at = now()
  WHERE application_id = target_application_id
    AND organization_id = target_organization_id
    AND status IN ('building', 'active');
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.application_signing_input_application_changed()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.draft_data IS NOT DISTINCT FROM OLD.draft_data
    AND NEW.processor_target IS NOT DISTINCT FROM OLD.processor_target THEN
    RETURN NEW;
  END IF;

  PERFORM public.invalidate_application_signing_input_snapshots(
    NEW.id,
    NEW.organization_id,
    'application_reviewed_values_changed'
  );
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER application_signing_input_application_changed_trigger
AFTER UPDATE OF draft_data, processor_target ON applications
FOR EACH ROW EXECUTE FUNCTION public.application_signing_input_application_changed();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.application_signing_input_setup_changed()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_application_id uuid;
  target_organization_id uuid;
BEGIN
  IF TG_OP = 'UPDATE'
    AND NEW.packet_package IS NOT DISTINCT FROM OLD.packet_package
    AND NEW.signature_required IS NOT DISTINCT FROM OLD.signature_required
    AND NEW.primary_signer_recipient_id IS NOT DISTINCT FROM OLD.primary_signer_recipient_id
    AND NEW.signer_is_owner IS NOT DISTINCT FROM OLD.signer_is_owner
    AND NEW.configured_owner_count IS NOT DISTINCT FROM OLD.configured_owner_count THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    target_application_id := OLD.application_id;
    target_organization_id := OLD.organization_id;
  ELSE
    target_application_id := NEW.application_id;
    target_organization_id := NEW.organization_id;
  END IF;
  PERFORM public.invalidate_application_signing_input_snapshots(
    target_application_id,
    target_organization_id,
    'packet_setup_changed'
  );
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER application_signing_input_setup_changed_trigger
AFTER INSERT OR UPDATE OR DELETE ON application_packet_setups
FOR EACH ROW EXECUTE FUNCTION public.application_signing_input_setup_changed();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.application_signing_input_pricing_changed()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_application_id uuid;
  target_organization_id uuid;
BEGIN
  IF TG_OP = 'UPDATE'
    AND NEW.pricing_mode IS NOT DISTINCT FROM OLD.pricing_mode
    AND NEW.selected_pricing_template_key IS NOT DISTINCT FROM OLD.selected_pricing_template_key
    AND NEW.pricing_data IS NOT DISTINCT FROM OLD.pricing_data
    AND NEW.modified_from_template IS NOT DISTINCT FROM OLD.modified_from_template THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    target_application_id := OLD.application_id;
    target_organization_id := OLD.organization_id;
  ELSE
    target_application_id := NEW.application_id;
    target_organization_id := NEW.organization_id;
  END IF;
  PERFORM public.invalidate_application_signing_input_snapshots(
    target_application_id,
    target_organization_id,
    'pricing_changed'
  );
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER application_signing_input_pricing_changed_trigger
AFTER INSERT OR UPDATE OR DELETE ON application_pricing
FOR EACH ROW EXECUTE FUNCTION public.application_signing_input_pricing_changed();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.application_signing_input_public_session_changed()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.converted_application_id IS NOT DISTINCT FROM OLD.converted_application_id
    AND NEW.autosave_data -> 'business' IS NOT DISTINCT FROM OLD.autosave_data -> 'business'
    AND NEW.autosave_data -> 'owners' IS NOT DISTINCT FROM OLD.autosave_data -> 'owners'
    AND NEW.autosave_data -> 'processing' IS NOT DISTINCT FROM OLD.autosave_data -> 'processing' THEN
    RETURN NEW;
  END IF;

  IF OLD.converted_application_id IS NOT NULL THEN
    PERFORM public.invalidate_application_signing_input_snapshots(
      OLD.converted_application_id,
      OLD.organization_id,
      'public_submission_reviewed_values_changed'
    );
  END IF;
  IF NEW.converted_application_id IS NOT NULL
    AND NEW.converted_application_id IS DISTINCT FROM OLD.converted_application_id THEN
    PERFORM public.invalidate_application_signing_input_snapshots(
      NEW.converted_application_id,
      NEW.organization_id,
      'public_submission_reviewed_values_changed'
    );
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER application_signing_input_public_session_changed_trigger
AFTER UPDATE OF autosave_data, converted_application_id ON public_submission_sessions
FOR EACH ROW EXECUTE FUNCTION public.application_signing_input_public_session_changed();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.application_signing_input_protected_source_changed()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_session_id uuid;
  target_organization_id uuid;
  target_application_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_session_id := OLD.public_submission_session_id;
    target_organization_id := OLD.organization_id;
  ELSE
    target_session_id := NEW.public_submission_session_id;
    target_organization_id := NEW.organization_id;
  END IF;
  SELECT converted_application_id INTO target_application_id
  FROM public_submission_sessions
  WHERE id = target_session_id
    AND organization_id = target_organization_id;

  IF target_application_id IS NOT NULL THEN
    PERFORM public.invalidate_application_signing_input_snapshots(
      target_application_id,
      target_organization_id,
      'protected_reviewed_values_changed'
    );
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER application_signing_input_bank_changed_trigger
AFTER INSERT OR UPDATE OR DELETE ON public_submission_bank_accounts
FOR EACH ROW EXECUTE FUNCTION public.application_signing_input_protected_source_changed();
--> statement-breakpoint
CREATE TRIGGER application_signing_input_owner_identity_changed_trigger
AFTER INSERT OR UPDATE OR DELETE ON public_submission_owner_identity_records
FOR EACH ROW EXECUTE FUNCTION public.application_signing_input_protected_source_changed();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.application_signing_input_snapshot_before_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'building'
    AND (
      NEW.ordinary_values IS DISTINCT FROM OLD.ordinary_values
      OR NEW.provenance IS DISTINCT FROM OLD.provenance
      OR NEW.logical_fingerprint IS DISTINCT FROM OLD.logical_fingerprint
      OR NEW.protected_material_fingerprint IS DISTINCT FROM OLD.protected_material_fingerprint
      OR NEW.signable_pdf_storage_key IS DISTINCT FROM OLD.signable_pdf_storage_key
      OR NEW.signable_pdf_checksum_sha256 IS DISTINCT FROM OLD.signable_pdf_checksum_sha256
      OR NEW.signable_pdf_size_bytes IS DISTINCT FROM OLD.signable_pdf_size_bytes
      OR NEW.signable_pdf_stored_at IS DISTINCT FROM OLD.signable_pdf_stored_at
    ) THEN
    RAISE EXCEPTION 'Frozen signing-input snapshot content is immutable.';
  END IF;

  IF NEW.status = 'active' AND OLD.status <> 'active' THEN
    IF NOT EXISTS (
      SELECT 1 FROM applications
      WHERE id = NEW.application_id
        AND organization_id = NEW.organization_id
        AND signing_input_revision = NEW.revision
    ) THEN
      RAISE EXCEPTION 'Cannot activate a stale signing-input snapshot.';
    END IF;
    IF (SELECT count(*) FROM application_signing_input_snapshot_protected_values WHERE snapshot_id = NEW.id) <> 6 THEN
      RAISE EXCEPTION 'Cannot activate an incomplete signing-input snapshot.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER application_signing_input_snapshot_before_update_trigger
BEFORE UPDATE ON application_signing_input_snapshots
FOR EACH ROW EXECUTE FUNCTION public.application_signing_input_snapshot_before_update();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.application_signing_input_protected_value_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Frozen signing-input protected values are immutable.';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER application_signing_input_protected_value_immutable_trigger
BEFORE UPDATE OR DELETE ON application_signing_input_snapshot_protected_values
FOR EACH ROW EXECUTE FUNCTION public.application_signing_input_protected_value_immutable();
