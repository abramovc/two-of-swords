-- Forward correction for already-applied 0055; do not rewrite that artifact.
-- On an unmigrated target, 0055 and 0056 must become visible atomically (or
-- writes must be quiesced under an explicitly approved rollout plan).
CREATE OR REPLACE FUNCTION public.opportunity_website_authority_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous_value jsonb; next_value jsonb; a jsonb;
BEGIN
  previous_value := CASE WHEN OLD.working_state->'fields' ? 'business_website' THEN OLD.working_state->'fields'->'business_website'->'current'->'value' ELSE OLD.intake->'business_website' END;
  next_value := CASE WHEN NEW.working_state->'fields' ? 'business_website' THEN NEW.working_state->'fields'->'business_website'->'current'->'value' ELSE NEW.intake->'business_website' END;
  IF OLD.website_authority IS DISTINCT FROM NEW.website_authority THEN
    a := NEW.website_authority;
    IF OLD.linked_application_id IS NOT NULL OR OLD.archived_at IS NOT NULL OR a IS NULL
       OR jsonb_typeof(a) IS DISTINCT FROM 'object'
       OR (a ?& array['revision','disposition','entered','submittedUrl']) IS DISTINCT FROM true
       OR (a - array['revision','disposition','entered','submittedUrl']) <> '{}'::jsonb
       OR jsonb_typeof(a->'revision') IS DISTINCT FROM 'number'
       OR jsonb_typeof(a->'disposition') IS DISTINCT FROM 'string'
       OR (a->>'revision')::integer <> coalesce((OLD.website_authority->>'revision')::integer, 0) + 1
       OR NEW.working_revision <> OLD.working_revision + 1
       OR a->>'disposition' NOT IN ('unresolved','none','usable','unusable')
       OR jsonb_typeof(a->'entered') NOT IN ('string','null') OR length(a->>'entered') > 2000
       OR jsonb_typeof(a->'submittedUrl') NOT IN ('string','null')
       OR ((a->>'disposition' = 'usable') IS DISTINCT FROM (jsonb_typeof(a->'submittedUrl') = 'string'))
       OR (a->>'disposition' = 'usable' AND (a->>'submittedUrl' <> 'https://' || (next_value #>> '{}') OR next_value IS NULL OR next_value = 'null'::jsonb))
       OR (a->>'disposition' IN ('none','unresolved') AND coalesce(next_value, 'null'::jsonb) <> 'null'::jsonb) THEN
      RAISE EXCEPTION 'Invalid website authority transition';
    END IF;
  -- SQL NULL is the pre-769, uninitialized state. Legacy writers may still
  -- edit these unfrozen records during rollout. Once authority is established,
  -- the transition validation above forbids returning to NULL.
  ELSIF previous_value IS DISTINCT FROM next_value
    AND (OLD.website_authority IS NOT NULL
      OR OLD.linked_application_id IS NOT NULL OR OLD.archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Website change requires a new authority revision';
  END IF;
  RETURN NEW;
END;
$$;
