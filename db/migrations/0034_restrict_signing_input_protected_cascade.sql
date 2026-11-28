-- Migration 0033 restored legitimate parent-cascade cleanup by permitting
-- every nested trigger invocation. That trigger-depth exemption is broader
-- than the ownership contract: an unrelated nested trigger can also run at a
-- depth greater than one. Restrict the exemption to rows whose exact snapshot
-- parent or organization parent has already been deleted by a real FK cascade.
--
-- Direct builder cleanup remains token-owned and UPDATE remains forbidden.
CREATE OR REPLACE FUNCTION public.application_signing_input_protected_value_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected_build_token text;
BEGIN
  IF TG_OP = 'DELETE' AND (
    NOT EXISTS (
      SELECT 1
        FROM application_signing_input_snapshots AS snapshot
       WHERE snapshot.id = OLD.snapshot_id
         AND snapshot.application_id = OLD.application_id
         AND snapshot.organization_id = OLD.organization_id
    )
    OR NOT EXISTS (
      SELECT 1
        FROM organizations AS organization
       WHERE organization.id = OLD.organization_id
    )
  ) THEN
    RETURN OLD;
  END IF;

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
