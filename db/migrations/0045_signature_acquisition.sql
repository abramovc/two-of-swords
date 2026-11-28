ALTER TABLE "application_packet_setups" ADD COLUMN "signature_added_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD COLUMN "signature_added_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD CONSTRAINT "application_packet_setups_signature_added_by_user_id_users_id_fk" FOREIGN KEY ("signature_added_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD CONSTRAINT "application_packet_setups_signature_acquisition_check" CHECK (("application_packet_setups"."signature_added_at" is null and "application_packet_setups"."signature_added_by_user_id" is null) or ("application_packet_setups"."signature_added_at" is not null and "application_packet_setups"."signature_added_by_user_id" is not null and "application_packet_setups"."signature_required" is true));
--> statement-breakpoint
CREATE FUNCTION public.application_signature_acquisition_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.signature_added_at IS NOT NULL AND (
    NEW.signature_added_at IS DISTINCT FROM OLD.signature_added_at OR
    NEW.signature_added_by_user_id IS DISTINCT FROM OLD.signature_added_by_user_id OR
    NEW.signature_required IS DISTINCT FROM TRUE
  ) THEN RAISE EXCEPTION 'Signature acquisition is immutable.'; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER application_signature_acquisition_immutable_trigger
BEFORE UPDATE ON application_packet_setups
FOR EACH ROW EXECUTE FUNCTION public.application_signature_acquisition_immutable();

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
    AND NEW.autosave_data -> 'review' IS NOT DISTINCT FROM OLD.autosave_data -> 'review'
    AND NEW.autosave_data -> 'signedReview' IS NOT DISTINCT FROM OLD.autosave_data -> 'signedReview' THEN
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
       AND (completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail' OR (completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'online_form' AND completion_link.setup_snapshot -> 'applicationAccessContractVersion' = '1'::jsonb AND completion_link.setup_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb))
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
       AND (completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail' OR (completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'online_form' AND completion_link.setup_snapshot -> 'applicationAccessContractVersion' = '1'::jsonb AND completion_link.setup_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb))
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
            AND (completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail' OR (completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'online_form' AND completion_link.setup_snapshot -> 'applicationAccessContractVersion' = '1'::jsonb AND completion_link.setup_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb))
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
