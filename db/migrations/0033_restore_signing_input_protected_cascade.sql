-- Protected values remain immutable to direct callers. PostgreSQL invokes this
-- row trigger at nested depth when an authorized parent FK lifecycle operation
-- cascades into the protected-value table, so preserve that established path.
-- A reclaimed builder may also reset only the rows owned by its current token.
CREATE OR REPLACE FUNCTION public.application_signing_input_protected_value_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected_build_token text;
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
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
