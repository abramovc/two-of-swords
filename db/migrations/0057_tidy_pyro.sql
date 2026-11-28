CREATE TABLE "opportunity_inference_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"status" text DEFAULT 'reserved' NOT NULL,
	"attempt_id" uuid,
	"started_at" timestamp with time zone,
	"working_revision" integer,
	"input" jsonb,
	"output" jsonb,
	"provenance" jsonb,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "opportunity_inference_revision_check" CHECK ("opportunity_inference_runs"."revision" > 0),
	CONSTRAINT "opportunity_inference_status_check" CHECK ("opportunity_inference_runs"."status" in ('reserved','running','completed','abstained','failed','uncertain','suppressed')),
	CONSTRAINT "opportunity_inference_input_check" CHECK ("opportunity_inference_runs"."input" is null or (jsonb_typeof("opportunity_inference_runs"."input") = 'object' and octet_length("opportunity_inference_runs"."input"::text) <= 131072)),
	CONSTRAINT "opportunity_inference_output_check" CHECK (("opportunity_inference_runs"."output" is null) = ("opportunity_inference_runs"."published_at" is null) and ("opportunity_inference_runs"."output" is null or (jsonb_typeof("opportunity_inference_runs"."output") = 'object' and octet_length("opportunity_inference_runs"."output"::text) <= 131072 and "opportunity_inference_runs"."status" in ('completed','abstained'))))
);
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "inference_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "opportunity_inference_runs" ADD CONSTRAINT "opportunity_inference_scope_fk" FOREIGN KEY ("opportunity_id","organization_id") REFERENCES "public"."opportunities"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "opportunity_inference_revision_idx" ON "opportunity_inference_runs" USING btree ("opportunity_id","revision");--> statement-breakpoint
-- Compare only human-established normal values, never AI proposals/history or protected fields.
CREATE FUNCTION public.opportunity_inference_human_inputs(state jsonb, intake jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb) FROM (
    SELECT key, value FROM jsonb_each(intake)
    WHERE key <> 'business_tax_id' AND NOT (state->'fields' ? key)
    UNION ALL
    SELECT key, value->'current'->'value' FROM jsonb_each(state->'fields')
    WHERE key <> 'business_tax_id' AND
      (value->'decision' <> 'null'::jsonb OR value->'current'->'origin'->>'class' IN ('internal','merchant','intake'))
      AND (value->'current'->'value' <> 'null'::jsonb OR value->'decision'->>'kind' IN ('clear','no_website')
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(value->'history', '[]'::jsonb)) h
          WHERE h->'after'->'decision'->>'kind' IN ('clear','no_website')))
  ) inputs
  WHERE jsonb_typeof(value) IN ('null','boolean','number') OR
    (jsonb_typeof(value) = 'string' AND length(value #>> '{}') <= 2000 AND btrim(value #>> '{}') <> ''
      AND (value #>> '{}') !~* '\m(date[ _-]of[ _-]birth|social[ _-]security|bank[ _-]account|routing[ _-]number|taxpayer[ _-]id|tax[ _-]id|dob|ssn)\M'
      AND (value #>> '{}') !~ '(^|[^0-9])([0-9]{2}-[0-9]{7}|[0-9]{3}-[0-9]{2}-[0-9]{4}|[0-9]{9})([^0-9]|$)')
$$;
--> statement-breakpoint
CREATE FUNCTION public.opportunity_inference_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Archival pauses producers without narrowing the existing human editor contract.
  IF NEW.archived_at IS NOT NULL AND NEW.inference_revision = OLD.inference_revision THEN RETURN NEW; END IF;
  IF public.opportunity_inference_human_inputs(NEW.working_state, NEW.intake)
      IS DISTINCT FROM public.opportunity_inference_human_inputs(OLD.working_state, OLD.intake)
    OR (NEW.website_authority IS DISTINCT FROM OLD.website_authority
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
--> statement-breakpoint
CREATE TRIGGER opportunity_inference_revision_guard_trigger BEFORE UPDATE ON opportunities
FOR EACH ROW EXECUTE FUNCTION public.opportunity_inference_revision_guard();
--> statement-breakpoint
CREATE FUNCTION public.opportunity_inference_reserve() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.inference_revision <> OLD.inference_revision THEN
    INSERT INTO opportunity_inference_runs (organization_id, opportunity_id, revision)
    VALUES (NEW.organization_id, NEW.id, NEW.inference_revision)
    ON CONFLICT (opportunity_id, revision) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER opportunity_inference_reserve_trigger AFTER UPDATE ON opportunities
FOR EACH ROW EXECUTE FUNCTION public.opportunity_inference_reserve();
--> statement-breakpoint
CREATE FUNCTION public.opportunity_inference_evidence_published() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.published_at IS NULL AND NEW.published_at IS NOT NULL THEN
    UPDATE opportunities SET inference_revision = inference_revision + 1
    WHERE id = NEW.opportunity_id AND organization_id = NEW.organization_id
      AND linked_application_id IS NULL AND archived_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER opportunity_inference_be_trigger AFTER UPDATE ON opportunity_business_enrichments
FOR EACH ROW EXECUTE FUNCTION public.opportunity_inference_evidence_published();
--> statement-breakpoint
CREATE TRIGGER opportunity_inference_website_trigger AFTER UPDATE ON opportunity_website_analyses
FOR EACH ROW EXECUTE FUNCTION public.opportunity_inference_evidence_published();
--> statement-breakpoint
CREATE FUNCTION public.opportunity_inference_run_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent opportunities;
BEGIN
  SELECT * INTO parent FROM opportunities WHERE id = NEW.opportunity_id AND organization_id = NEW.organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inference Opportunity unavailable'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF parent.linked_application_id IS NOT NULL OR parent.archived_at IS NOT NULL OR NEW.revision <> parent.inference_revision
      OR NEW.status <> 'reserved' OR NEW.input IS NOT NULL OR NEW.output IS NOT NULL OR NEW.attempt_id IS NOT NULL THEN
      RAISE EXCEPTION 'Inference must start as a current reservation';
    END IF;
  ELSE
    IF ROW(NEW.id, NEW.organization_id, NEW.opportunity_id, NEW.revision) IS DISTINCT FROM ROW(OLD.id, OLD.organization_id, OLD.opportunity_id, OLD.revision) THEN
      RAISE EXCEPTION 'Inference identity is immutable';
    END IF;
    IF (parent.linked_application_id IS NOT NULL OR parent.archived_at IS NOT NULL OR OLD.published_at IS NOT NULL)
      AND ROW(NEW.input, NEW.output, NEW.published_at, NEW.attempt_id) IS DISTINCT FROM ROW(OLD.input, OLD.output, OLD.published_at, OLD.attempt_id) THEN
      RAISE EXCEPTION 'Inference evidence is frozen';
    END IF;
    IF NEW.output IS DISTINCT FROM OLD.output AND
      (NEW.revision <> parent.inference_revision OR OLD.status <> 'running' OR NEW.attempt_id IS DISTINCT FROM OLD.attempt_id) THEN
      RAISE EXCEPTION 'Inference publication is stale';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER opportunity_inference_run_guard_trigger BEFORE INSERT OR UPDATE ON opportunity_inference_runs
FOR EACH ROW EXECUTE FUNCTION public.opportunity_inference_run_guard();
