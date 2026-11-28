-- Tier 3. Requires an empty pre-launch Opportunity dataset and drained old
-- readers/writers. This migration never performs the separately owned data reset.
-- Execute transactionally; Production cutover/authorization is separate.
LOCK TABLE opportunities IN ACCESS EXCLUSIVE MODE;
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM opportunities) THEN
    RAISE EXCEPTION '0063 requires the separately authorized pre-launch Opportunity reset';
  END IF;
END $$;
--> statement-breakpoint
DROP TRIGGER opportunity_website_authority_guard_trigger ON opportunities;
--> statement-breakpoint
DROP TRIGGER opportunity_inference_revision_guard_trigger ON opportunities;
--> statement-breakpoint
DROP TRIGGER opportunity_inference_reserve_trigger ON opportunities;
--> statement-breakpoint
DROP TRIGGER opportunity_inference_be_trigger ON opportunity_business_enrichments;
--> statement-breakpoint
DROP TRIGGER opportunity_research_before_be ON opportunity_business_enrichments;
--> statement-breakpoint
DROP TRIGGER opportunity_research_be ON opportunity_business_enrichments;
--> statement-breakpoint
DROP TRIGGER opportunity_website_execution_guard_trigger ON opportunity_website_analyses;
--> statement-breakpoint
DROP TRIGGER opportunity_inference_website_trigger ON opportunity_website_analyses;
--> statement-breakpoint
DROP TRIGGER opportunity_research_before_web ON opportunity_website_analyses;
--> statement-breakpoint
DROP TRIGGER opportunity_research_web ON opportunity_website_analyses;
--> statement-breakpoint
DROP TRIGGER opportunity_inference_run_guard_trigger ON opportunity_inference_runs;
--> statement-breakpoint
DROP TRIGGER opportunity_research_before_ai ON opportunity_inference_runs;
--> statement-breakpoint
DROP TRIGGER opportunity_research_ai ON opportunity_inference_runs;
--> statement-breakpoint
DROP FUNCTION public.opportunity_website_authority_guard();
--> statement-breakpoint
DROP FUNCTION public.opportunity_website_execution_guard();
--> statement-breakpoint
DROP FUNCTION public.opportunity_inference_revision_guard();
--> statement-breakpoint
DROP FUNCTION public.opportunity_inference_reserve();
--> statement-breakpoint
DROP FUNCTION public.opportunity_inference_evidence_published();
--> statement-breakpoint
DROP FUNCTION public.opportunity_inference_run_guard();
--> statement-breakpoint
DROP FUNCTION public.opportunity_inference_human_inputs(jsonb, jsonb);
--> statement-breakpoint
DROP FUNCTION public.opportunity_latch_research();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.opportunity_research_state(subject opportunities) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'enrichment', coalesce((SELECT outcome FROM opportunity_business_enrichments
      WHERE opportunity_id = subject.id AND organization_id = subject.organization_id), 'unavailable'),
    'settled', subject.research_settled_at IS NOT NULL)
$$;
--> statement-breakpoint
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
    IF NEW.working_state->'fields'->'business_legal_name' IS DISTINCT FROM OLD.working_state->'fields'->'business_legal_name'
      OR NEW.working_state->'fields'->'business_website' IS DISTINCT FROM OLD.working_state->'fields'->'business_website' THEN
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
--> statement-breakpoint
DROP TRIGGER zz_opportunity_research_identity_guard ON opportunities;
--> statement-breakpoint
CREATE TRIGGER zz_opportunity_research_identity_guard BEFORE INSERT OR UPDATE ON opportunities
FOR EACH ROW EXECUTE FUNCTION public.opportunity_research_identity_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.opportunity_middesk_acquisition_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent opportunities%ROWTYPE; execution jsonb; connection text;
BEGIN
  SELECT * INTO parent FROM opportunities WHERE id = NEW.opportunity_id AND organization_id = NEW.organization_id FOR UPDATE;
  IF NOT FOUND OR parent.linked_application_id IS NOT NULL OR parent.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Middesk acquisition parent unavailable';
  END IF;
  SELECT to_jsonb(e) INTO execution FROM opportunity_business_enrichments e WHERE e.id = NEW.enrichment_id FOR UPDATE;
  IF execution IS NULL OR execution->>'organization_id' IS DISTINCT FROM NEW.organization_id::text
     OR execution->>'opportunity_id' IS DISTINCT FROM NEW.opportunity_id::text
     OR execution->>'account' IS DISTINCT FROM NEW.account OR execution->>'environment' IS DISTINCT FROM NEW.environment
     OR execution->>'started_at' IS NULL THEN
    RAISE EXCEPTION 'Middesk execution identity mismatch';
  END IF;
  IF (execution->>'business_id' IS NOT NULL AND NEW.business_id IS NOT NULL AND execution->>'business_id' <> NEW.business_id::text)
     OR (execution->>'order_id' IS NOT NULL AND NEW.order_id IS NOT NULL AND execution->>'order_id' <> NEW.order_id::text) THEN
    RAISE EXCEPTION 'Middesk provider identity mismatch';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.business_id IS NOT NULL OR NEW.order_id IS NOT NULL OR NEW.status <> 'pending' OR NEW.rest_complete
       OR NEW.progress <> '{}'::jsonb OR execution->>'published_at' IS NOT NULL THEN
      RAISE EXCEPTION 'Middesk acquisition must begin empty';
    END IF;
  ELSE
    IF OLD.status = 'complete' OR
       ROW(NEW.id, NEW.organization_id, NEW.opportunity_id, NEW.enrichment_id, NEW.account, NEW.environment, NEW.query_version, NEW.created_at)
       IS DISTINCT FROM ROW(OLD.id, OLD.organization_id, OLD.opportunity_id, OLD.enrichment_id, OLD.account, OLD.environment, OLD.query_version, OLD.created_at)
       OR (OLD.business_id IS NOT NULL AND NEW.business_id IS DISTINCT FROM OLD.business_id)
       OR (OLD.order_id IS NOT NULL AND NEW.order_id IS DISTINCT FROM OLD.order_id)
       OR (OLD.rest_complete AND NOT NEW.rest_complete) THEN
      RAISE EXCEPTION 'Middesk acquisition identity or completion is immutable';
    END IF;
  END IF;
  IF NEW.status = 'complete' THEN
    IF (NEW.progress->>'business' = 'true') IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Middesk Business read incomplete';
    END IF;
    FOREACH connection IN ARRAY ARRAY['addresses','names','orders','people','registrations','reviewTasks'] LOOP
      IF (NEW.progress->'connections'->connection->>'complete' = 'true') IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Middesk connection incomplete';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.opportunity_middesk_response_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE acquisition opportunity_middesk_acquisitions%ROWTYPE; parent opportunities%ROWTYPE; execution jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Middesk responses are immutable'; END IF;
  SELECT * INTO acquisition FROM opportunity_middesk_acquisitions WHERE id = NEW.acquisition_id;
  SELECT * INTO parent FROM opportunities WHERE id = acquisition.opportunity_id AND organization_id = acquisition.organization_id FOR UPDATE;
  IF NOT FOUND OR parent.linked_application_id IS NOT NULL OR parent.archived_at IS NOT NULL OR acquisition.status = 'complete' THEN
    RAISE EXCEPTION 'Middesk response parent unavailable';
  END IF;
  SELECT to_jsonb(e) INTO execution FROM opportunity_business_enrichments e WHERE e.id = acquisition.id FOR UPDATE;
  IF execution IS NULL OR execution->>'check_id' IS DISTINCT FROM NEW.check_id::text
     OR (execution->>'next_check_at')::timestamptz <= clock_timestamp() THEN
    RAISE EXCEPTION 'Middesk response claim expired';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER TABLE "opportunity_middesk_acquisitions" DROP CONSTRAINT "opportunity_middesk_execution_required";--> statement-breakpoint
ALTER TABLE "opportunity_middesk_acquisitions" DROP CONSTRAINT "opportunity_middesk_execution_check";--> statement-breakpoint
ALTER TABLE "opportunity_middesk_acquisitions" DROP CONSTRAINT "opportunity_middesk_acquisitions_website_analysis_id_opportunity_website_analyses_id_fk";
--> statement-breakpoint
ALTER TABLE "opportunity_middesk_acquisitions" ALTER COLUMN "enrichment_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "opportunities" DROP COLUMN "inference_revision";--> statement-breakpoint
ALTER TABLE "opportunities" DROP COLUMN "website_authority";--> statement-breakpoint
ALTER TABLE "opportunity_middesk_acquisitions" DROP COLUMN "website_analysis_id";--> statement-breakpoint
ALTER TABLE "opportunity_middesk_acquisitions" ADD CONSTRAINT "opportunity_middesk_execution_check" CHECK ("opportunity_middesk_acquisitions"."enrichment_id" = "opportunity_middesk_acquisitions"."id");
--> statement-breakpoint
DROP TABLE opportunity_inference_runs;
--> statement-breakpoint
DROP TABLE opportunity_website_analyses;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.opportunity_be_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE frozen boolean; settled boolean;
BEGIN
  SELECT linked_application_id IS NOT NULL OR archived_at IS NOT NULL, research_settled_at IS NOT NULL INTO frozen, settled FROM opportunities
    WHERE id = NEW.opportunity_id AND organization_id = NEW.organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Enrichment Opportunity unavailable'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF frozen OR settled OR NEW.started_at IS NOT NULL OR NEW.business_id IS NOT NULL OR NEW.order_id IS NOT NULL
       OR NEW.evidence IS NOT NULL OR NEW.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'Enrichment must start as an unfrozen reservation';
    END IF;
  ELSE
    IF ROW(NEW.id, NEW.organization_id, NEW.opportunity_id, NEW.account, NEW.environment, NEW.input)
       IS DISTINCT FROM ROW(OLD.id, OLD.organization_id, OLD.opportunity_id, OLD.account, OLD.environment, OLD.input)
       OR (OLD.started_at IS NOT NULL AND NEW.started_at IS DISTINCT FROM OLD.started_at)
       OR (OLD.business_id IS NOT NULL AND NEW.business_id IS DISTINCT FROM OLD.business_id)
       OR (OLD.order_id IS NOT NULL AND NEW.order_id IS DISTINCT FROM OLD.order_id) THEN
      RAISE EXCEPTION 'Enrichment execution identity is immutable';
    END IF;
    IF settled AND NEW.outcome IS DISTINCT FROM OLD.outcome THEN
      RAISE EXCEPTION 'Settled Business outcome is immutable';
    END IF;
    IF frozen AND OLD.started_at IS NULL AND NEW.started_at IS NOT NULL THEN
      RAISE EXCEPTION 'Frozen Opportunity cannot start enrichment';
    END IF;
    IF (frozen OR settled OR OLD.published_at IS NOT NULL) AND
       ROW(NEW.evidence, NEW.published_at) IS DISTINCT FROM ROW(OLD.evidence, OLD.published_at) THEN
      RAISE EXCEPTION 'Enrichment evidence is frozen';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
