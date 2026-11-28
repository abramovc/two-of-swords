-- Custom SQL migration file, put your code below! --
-- One logical product save may update Application, recipient, and session rows
-- in one transaction. Coalesce their trigger calls into one revision advance per
-- Application while retaining independent invalidation across transactions.
CREATE OR REPLACE FUNCTION public.invalidate_application_signing_input_snapshots(
  target_application_id uuid,
  target_organization_id uuid,
  reason text
) RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  invalidated_applications text;
  application_marker text := target_application_id::text;
  should_invalidate boolean;
BEGIN
  SELECT (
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
  ) INTO should_invalidate;

  IF NOT should_invalidate THEN
    RETURN;
  END IF;

  invalidated_applications := current_setting(
    'tennickels.signing_input_invalidated_applications',
    true
  );
  IF application_marker = ANY(
    string_to_array(coalesce(invalidated_applications, ''), ',')
  ) THEN
    RETURN;
  END IF;

  PERFORM set_config(
    'tennickels.signing_input_invalidated_applications',
    concat_ws(',', nullif(invalidated_applications, ''), application_marker),
    true
  );

  UPDATE applications
  SET signing_input_revision = signing_input_revision + 1
  WHERE id = target_application_id
    AND organization_id = target_organization_id;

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
CREATE OR REPLACE FUNCTION public.application_signing_input_public_session_changed()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_source_application_id uuid;
  new_source_application_id uuid;
BEGIN
  IF NEW.converted_application_id IS NOT DISTINCT FROM OLD.converted_application_id
    AND NEW.individual_packet_completion_link_id IS NOT DISTINCT FROM OLD.individual_packet_completion_link_id
    AND NEW.source_type IS NOT DISTINCT FROM OLD.source_type
    AND NEW.autosave_data -> 'business' IS NOT DISTINCT FROM OLD.autosave_data -> 'business'
    AND NEW.autosave_data -> 'owners' IS NOT DISTINCT FROM OLD.autosave_data -> 'owners'
    AND NEW.autosave_data -> 'processing' IS NOT DISTINCT FROM OLD.autosave_data -> 'processing'
    AND NEW.autosave_data -> 'review' IS NOT DISTINCT FROM OLD.autosave_data -> 'review' THEN
    RETURN NEW;
  END IF;

  IF OLD.source_type = 'individual_packet'
    AND OLD.individual_packet_completion_link_id IS NOT NULL THEN
    SELECT completion_link.application_id
      INTO old_source_application_id
      FROM individual_packet_completion_links AS completion_link
     WHERE completion_link.id = OLD.individual_packet_completion_link_id
       AND completion_link.organization_id = OLD.organization_id
       AND completion_link.application_id IS NOT NULL
       AND completion_link.setup_snapshot ->> 'sourceType' = 'individual_packet'
       AND completion_link.setup_snapshot ->> 'packetPackage' = 'fiserv'
       AND completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail'
       AND completion_link.setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet';
  END IF;

  IF NEW.source_type = 'individual_packet'
    AND NEW.individual_packet_completion_link_id IS NOT NULL THEN
    SELECT completion_link.application_id
      INTO new_source_application_id
      FROM individual_packet_completion_links AS completion_link
     WHERE completion_link.id = NEW.individual_packet_completion_link_id
       AND completion_link.organization_id = NEW.organization_id
       AND completion_link.application_id IS NOT NULL
       AND completion_link.setup_snapshot ->> 'sourceType' = 'individual_packet'
       AND completion_link.setup_snapshot ->> 'packetPackage' = 'fiserv'
       AND completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail'
       AND completion_link.setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet';
  END IF;

  IF old_source_application_id IS NOT NULL THEN
    PERFORM public.invalidate_application_signing_input_snapshots(
      old_source_application_id,
      OLD.organization_id,
      'public_submission_reviewed_values_changed'
    );
  END IF;
  IF new_source_application_id IS NOT NULL
    AND new_source_application_id IS DISTINCT FROM old_source_application_id THEN
    PERFORM public.invalidate_application_signing_input_snapshots(
      new_source_application_id,
      NEW.organization_id,
      'public_submission_reviewed_values_changed'
    );
  END IF;

  -- A trusted source relationship is authoritative even when malformed state
  -- also points at an unrelated converted Application.
  IF old_source_application_id IS NOT NULL OR new_source_application_id IS NOT NULL THEN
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
DROP TRIGGER IF EXISTS application_signing_input_public_session_changed_trigger
  ON public_submission_sessions;
--> statement-breakpoint
CREATE TRIGGER application_signing_input_public_session_changed_trigger
AFTER UPDATE OF autosave_data, converted_application_id,
  individual_packet_completion_link_id, source_type
ON public_submission_sessions
FOR EACH ROW EXECUTE FUNCTION public.application_signing_input_public_session_changed();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.application_signing_input_protected_source_changed()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_session_id uuid;
  target_organization_id uuid;
  source_application_id uuid;
  converted_application_id uuid;
  target_application_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_session_id := OLD.public_submission_session_id;
    target_organization_id := OLD.organization_id;
  ELSE
    target_session_id := NEW.public_submission_session_id;
    target_organization_id := NEW.organization_id;
  END IF;

  SELECT public_session.converted_application_id,
         CASE
           WHEN public_session.source_type = 'individual_packet'
            AND completion_link.id IS NOT NULL
            AND completion_link.application_id IS NOT NULL
            AND completion_link.organization_id = public_session.organization_id
            AND completion_link.setup_snapshot ->> 'sourceType' = 'individual_packet'
            AND completion_link.setup_snapshot ->> 'packetPackage' = 'fiserv'
            AND completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail'
            AND completion_link.setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet'
           THEN completion_link.application_id
           ELSE NULL
         END
    INTO converted_application_id, source_application_id
    FROM public_submission_sessions AS public_session
    LEFT JOIN individual_packet_completion_links AS completion_link
      ON completion_link.id = public_session.individual_packet_completion_link_id
     AND completion_link.organization_id = public_session.organization_id
   WHERE public_session.id = target_session_id
     AND public_session.organization_id = target_organization_id;

  target_application_id := coalesce(
    source_application_id,
    converted_application_id
  );
  IF target_application_id IS NOT NULL THEN
    PERFORM public.invalidate_application_signing_input_snapshots(
      target_application_id,
      target_organization_id,
      'protected_reviewed_values_changed'
    );
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.application_signing_input_primary_recipient_changed()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_recipient_id uuid;
  target_application_id uuid;
  target_organization_id uuid;
BEGIN
  IF TG_OP = 'UPDATE'
    AND NEW.first_name IS NOT DISTINCT FROM OLD.first_name
    AND NEW.last_name IS NOT DISTINCT FROM OLD.last_name
    AND NEW.email IS NOT DISTINCT FROM OLD.email
    AND NEW.signer_title IS NOT DISTINCT FROM OLD.signer_title THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    target_recipient_id := OLD.id;
    target_application_id := OLD.application_id;
    target_organization_id := OLD.organization_id;
  ELSE
    target_recipient_id := NEW.id;
    target_application_id := NEW.application_id;
    target_organization_id := NEW.organization_id;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM application_packet_setups AS setup
     WHERE setup.application_id = target_application_id
       AND setup.organization_id = target_organization_id
       AND setup.primary_signer_recipient_id = target_recipient_id
  ) THEN
    PERFORM public.invalidate_application_signing_input_snapshots(
      target_application_id,
      target_organization_id,
      'primary_signer_changed'
    );
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS application_signing_input_primary_recipient_changed_trigger
  ON application_recipients;
--> statement-breakpoint
CREATE TRIGGER application_signing_input_primary_recipient_changed_trigger
AFTER INSERT OR UPDATE OR DELETE ON application_recipients
FOR EACH ROW EXECUTE FUNCTION public.application_signing_input_primary_recipient_changed();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.application_signing_input_protected_value_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected_build_token text;
BEGIN
  expected_build_token := current_setting(
    'tennickels.signing_input_build_token',
    true
  );
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1
      FROM application_signing_input_snapshots AS snapshot
     WHERE snapshot.id = OLD.snapshot_id
       AND snapshot.application_id = OLD.application_id
       AND snapshot.organization_id = OLD.organization_id
       AND snapshot.status = 'building'
       AND snapshot.build_token::text = expected_build_token
  ) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Frozen signing-input protected values are immutable.';
END;
$$;
