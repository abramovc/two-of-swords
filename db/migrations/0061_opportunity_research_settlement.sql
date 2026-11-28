ALTER TABLE "opportunities" ADD COLUMN "research_settled_at" timestamp with time zone;--> statement-breakpoint
-- One snapshot-based readiness contract, shared by reads and settlement guards.
-- No timer, provider execution, historical backfill or reviewed-session storage.
CREATE FUNCTION public.opportunity_research_state(subject opportunities) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  be opportunity_business_enrichments; web opportunity_website_analyses; ai opportunity_inference_runs;
  enrichment text; website text; inference text; expected_be boolean; settled boolean;
BEGIN
  SELECT * INTO be FROM opportunity_business_enrichments
    WHERE opportunity_id = subject.id AND organization_id = subject.organization_id;
  expected_be := be.id IS NOT NULL OR coalesce(length(btrim(coalesce(
    subject.upstream_autocomplete->'selectedCandidate'->>'address',
    subject.internal_autocomplete->'selectedCandidate'->>'address'))) > 0, false);
  enrichment := CASE
    WHEN NOT expected_be THEN 'not_expected'
    WHEN be.id IS NULL THEN 'unavailable'
    WHEN be.published_at IS NOT NULL AND be.outcome IN ('completed','partial','no_result') THEN be.outcome
    WHEN be.outcome = 'failed' THEN 'failed'
    WHEN be.outcome IN ('completed','partial','no_result') THEN 'unavailable'
    ELSE coalesce(be.outcome, 'unavailable') END;
  website := CASE subject.website_authority->>'disposition'
    WHEN 'none' THEN 'not_expected' WHEN 'unusable' THEN 'unusable'
    WHEN 'usable' THEN 'unavailable' ELSE 'awaiting_input' END;
  IF subject.website_authority->>'disposition' = 'usable' THEN
    SELECT * INTO web FROM opportunity_website_analyses
      WHERE opportunity_id = subject.id AND organization_id = subject.organization_id
        AND revision = (subject.website_authority->>'revision')::integer
        AND submitted_url = subject.website_authority->>'submittedUrl';
    website := CASE
      WHEN web.id IS NULL THEN 'unavailable'
      WHEN web.published_at IS NOT NULL AND web.outcome IN ('completed','partial','unusable') THEN web.outcome
      WHEN web.outcome = 'failed' THEN 'failed'
      WHEN web.outcome IN ('completed','partial','unusable') THEN 'unavailable'
      ELSE coalesce(web.outcome, 'unavailable') END;
  END IF;
  SELECT * INTO ai FROM opportunity_inference_runs
    WHERE opportunity_id = subject.id AND organization_id = subject.organization_id AND revision = subject.inference_revision;
  inference := CASE
    WHEN ai.id IS NULL THEN 'unavailable'
    WHEN ai.status IN ('completed','abstained') AND ai.published_at IS NOT NULL THEN ai.status
    WHEN ai.status = 'failed' AND ai.input IS NOT NULL THEN 'failed'
    WHEN ai.status = 'running' AND ai.started_at < now() - interval '4 minutes' THEN 'uncertain'
    WHEN ai.status IN ('completed','abstained','failed') THEN 'unavailable'
    ELSE ai.status END;
  settled := enrichment IN ('not_expected','completed','partial','no_result','failed')
    AND website IN ('not_expected','completed','partial','unusable','failed')
    AND inference IN ('completed','abstained','failed');
  RETURN jsonb_build_object('enrichment', enrichment, 'website', website, 'inference', inference,
    'settled', settled, 'identityLocked', subject.research_settled_at IS NOT NULL OR settled,
    'initialSettled', subject.research_settled_at IS NOT NULL,
    'inferenceRevision', subject.inference_revision, 'websiteRevision', coalesce((subject.website_authority->>'revision')::integer,0));
END;
$$;
--> statement-breakpoint
-- Native producers already lock the parent before their execution rows. Latch
-- after publication/failure; later ordinary edits/retries cannot undo settlement.
CREATE FUNCTION public.opportunity_latch_research() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE opportunities o SET research_settled_at = clock_timestamp()
    WHERE o.id = NEW.opportunity_id AND o.organization_id = NEW.organization_id
      AND o.research_settled_at IS NULL AND o.linked_application_id IS NULL AND o.archived_at IS NULL
      AND (public.opportunity_research_state(o)->>'settled')::boolean;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER opportunity_research_be AFTER UPDATE ON opportunity_business_enrichments
FOR EACH ROW EXECUTE FUNCTION public.opportunity_latch_research();
--> statement-breakpoint
CREATE TRIGGER opportunity_research_web AFTER UPDATE ON opportunity_website_analyses
FOR EACH ROW EXECUTE FUNCTION public.opportunity_latch_research();
--> statement-breakpoint
CREATE TRIGGER opportunity_research_ai AFTER UPDATE ON opportunity_inference_runs
FOR EACH ROW EXECUTE FUNCTION public.opportunity_latch_research();
--> statement-breakpoint
CREATE FUNCTION public.opportunity_research_identity_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE locked boolean;
BEGIN
  locked := OLD.research_settled_at IS NOT NULL OR (public.opportunity_research_state(OLD)->>'settled')::boolean;
  IF OLD.research_settled_at IS NOT NULL AND NEW.research_settled_at IS DISTINCT FROM OLD.research_settled_at THEN
    RAISE EXCEPTION 'Initial Opportunity research settlement is immutable';
  END IF;
  IF locked THEN
    IF NEW.working_state->'fields'->'business_legal_name' IS DISTINCT FROM OLD.working_state->'fields'->'business_legal_name'
      OR NEW.working_state->'fields'->'business_website' IS DISTINCT FROM OLD.working_state->'fields'->'business_website'
      OR NEW.website_authority IS DISTINCT FROM OLD.website_authority THEN
      RAISE EXCEPTION 'Settled Opportunity identity is immutable';
    END IF;
    NEW.research_settled_at := coalesce(OLD.research_settled_at, NEW.research_settled_at, clock_timestamp());
  ELSIF NEW.research_settled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Opportunity research has not settled';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER zz_opportunity_research_identity_guard BEFORE UPDATE ON opportunities
FOR EACH ROW EXECUTE FUNCTION public.opportunity_research_identity_guard();

--> statement-breakpoint
-- Capture an already settled legacy/current pass before a retry changes status.
CREATE TRIGGER opportunity_research_before_be BEFORE UPDATE ON opportunity_business_enrichments
FOR EACH ROW EXECUTE FUNCTION public.opportunity_latch_research();
--> statement-breakpoint
CREATE TRIGGER opportunity_research_before_web BEFORE UPDATE ON opportunity_website_analyses
FOR EACH ROW EXECUTE FUNCTION public.opportunity_latch_research();
--> statement-breakpoint
CREATE TRIGGER opportunity_research_before_ai BEFORE UPDATE ON opportunity_inference_runs
FOR EACH ROW EXECUTE FUNCTION public.opportunity_latch_research();
