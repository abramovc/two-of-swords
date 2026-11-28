CREATE OR REPLACE FUNCTION public.opportunity_research_identity_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.research_settled_at IS NOT NULL THEN RAISE EXCEPTION 'Opportunity must begin unsettled'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.research_settled_at IS NOT NULL THEN
    IF NEW.research_settled_at IS DISTINCT FROM OLD.research_settled_at THEN
      RAISE EXCEPTION 'Initial Opportunity research settlement is immutable';
    END IF;
    IF NEW.working_state->'fields'->'business_legal_name' IS DISTINCT FROM OLD.working_state->'fields'->'business_legal_name' THEN
      RAISE EXCEPTION 'Settled Opportunity identity is immutable';
    END IF;
  ELSIF NEW.research_settled_at IS NOT NULL THEN
    IF OLD.archived_at IS NOT NULL OR OLD.linked_application_id IS NOT NULL
      OR NEW.archived_at IS NOT NULL OR NEW.linked_application_id IS NOT NULL
      OR NOT EXISTS (SELECT 1 FROM opportunity_business_enrichments be
        WHERE be.opportunity_id = OLD.id AND be.organization_id = OLD.organization_id
          AND (be.outcome = 'failed' OR (be.published_at IS NOT NULL AND be.outcome IN ('completed','partial','no_result')))) THEN
      RAISE EXCEPTION 'Opportunity Business publication is not eligible to settle';
    END IF;
    -- The native publisher commits the evaluated values and receipt in this
    -- same UPDATE; a no-change evaluation must not manufacture a value revision.
    IF NEW.working_revision <> OLD.working_revision + (CASE WHEN NEW.working_state IS DISTINCT FROM OLD.working_state THEN 1 ELSE 0 END) THEN
      RAISE EXCEPTION 'Invalid Business publication revision';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
