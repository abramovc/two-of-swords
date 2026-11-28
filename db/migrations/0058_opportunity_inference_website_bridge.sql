-- Forward correction for applied 0057. initializeWebsite may normalize a legacy
-- intake/working URL on page entry, without making a human decision or adding
-- evidence. Exclude that bridge's website-only representation change; retain
-- every other evidence-change, monotonic-revision and freeze check.
CREATE OR REPLACE FUNCTION public.opportunity_inference_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous_inputs jsonb; next_inputs jsonb; previous_website jsonb; website_bridge boolean;
BEGIN
  -- Archival pauses producers without narrowing the existing human editor contract.
  IF NEW.archived_at IS NOT NULL AND NEW.inference_revision = OLD.inference_revision THEN RETURN NEW; END IF;
  previous_inputs := public.opportunity_inference_human_inputs(OLD.working_state, OLD.intake);
  next_inputs := public.opportunity_inference_human_inputs(NEW.working_state, NEW.intake);
  previous_website := CASE WHEN OLD.working_state->'fields' ? 'business_website'
    THEN OLD.working_state->'fields'->'business_website'->'current'->'value' ELSE OLD.intake->'business_website' END;
  website_bridge := coalesce(
    OLD.website_authority IS NULL AND NEW.website_authority IS NOT NULL
    AND NEW.website_authority->>'revision' = '1'
    AND jsonb_typeof(previous_website) = 'string' AND btrim(previous_website #>> '{}') <> ''
    AND NEW.website_authority->>'entered' = btrim(previous_website #>> '{}')
    AND coalesce(NEW.working_state->'fields'->'business_website'->'decision', 'null'::jsonb)
      = coalesce(OLD.working_state->'fields'->'business_website'->'decision', 'null'::jsonb)
    -- Parsing old snapshots can add empty evidence arrays. Compare human
    -- operation identity/count, not incidental history serialization.
    AND jsonb_array_length(coalesce(NEW.working_state->'fields'->'business_website'->'history', '[]'::jsonb))
      = jsonb_array_length(coalesce(OLD.working_state->'fields'->'business_website'->'history', '[]'::jsonb))
    AND (NEW.working_state->'fields'->'business_website'->'history'->-1->'request'->>'operationId')
      IS NOT DISTINCT FROM (OLD.working_state->'fields'->'business_website'->'history'->-1->'request'->>'operationId'), false);
  IF website_bridge THEN
    previous_inputs := previous_inputs - 'business_website';
    next_inputs := next_inputs - 'business_website';
  END IF;
  IF next_inputs IS DISTINCT FROM previous_inputs
    OR (NOT website_bridge AND NEW.website_authority IS DISTINCT FROM OLD.website_authority
      AND NEW.working_state->'fields'->'business_website'->'decision' <> 'null'::jsonb) THEN
    NEW.inference_revision := OLD.inference_revision + 1;
  END IF;
  IF NEW.inference_revision IS DISTINCT FROM OLD.inference_revision THEN
    IF OLD.linked_application_id IS NOT NULL OR NEW.linked_application_id IS NOT NULL
       OR NEW.archived_at IS NOT NULL OR NEW.inference_revision <> OLD.inference_revision + 1 THEN
      RAISE EXCEPTION 'Invalid Opportunity inference revision';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
