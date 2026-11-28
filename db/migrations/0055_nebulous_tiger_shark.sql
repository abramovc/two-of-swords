CREATE TABLE "opportunity_website_analyses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"submitted_url" text NOT NULL,
	"account" text DEFAULT 'payline-data' NOT NULL,
	"environment" text DEFAULT 'sandbox' NOT NULL,
	"started_at" timestamp with time zone,
	"business_id" uuid,
	"order_id" uuid,
	"check_id" uuid,
	"next_check_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"outcome" text DEFAULT 'reserved' NOT NULL,
	"diagnostic" text,
	"evidence" jsonb,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "opportunity_website_target_check" CHECK ("opportunity_website_analyses"."account" = 'payline-data' and "opportunity_website_analyses"."environment" = 'sandbox' and "opportunity_website_analyses"."revision" > 0),
	CONSTRAINT "opportunity_website_identity_check" CHECK (("opportunity_website_analyses"."order_id" is null or "opportunity_website_analyses"."business_id" is not null) and ("opportunity_website_analyses"."business_id" is null or "opportunity_website_analyses"."started_at" is not null)),
	CONSTRAINT "opportunity_website_outcome_check" CHECK ("opportunity_website_analyses"."outcome" in ('reserved','pending','uncertain','failed','unusable','partial','completed','suppressed')),
	CONSTRAINT "opportunity_website_evidence_check" CHECK (("opportunity_website_analyses"."evidence" is null) = ("opportunity_website_analyses"."published_at" is null) and ("opportunity_website_analyses"."evidence" is null or
    ("opportunity_website_analyses"."business_id" is not null and "opportunity_website_analyses"."order_id" is not null and jsonb_typeof("opportunity_website_analyses"."evidence") = 'object' and octet_length("opportunity_website_analyses"."evidence"::text) <= 131072)))
);
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "website_authority" jsonb;--> statement-breakpoint
ALTER TABLE "opportunity_website_analyses" ADD CONSTRAINT "opportunity_website_scope_fk" FOREIGN KEY ("opportunity_id","organization_id") REFERENCES "public"."opportunities"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "opportunity_website_revision_idx" ON "opportunity_website_analyses" USING btree ("opportunity_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "opportunity_website_business_idx" ON "opportunity_website_analyses" USING btree ("account","environment","business_id");--> statement-breakpoint
CREATE UNIQUE INDEX "opportunity_website_order_idx" ON "opportunity_website_analyses" USING btree ("account","environment","order_id");--> statement-breakpoint
-- All website writers must advance canonical value and revision together.
CREATE FUNCTION public.opportunity_website_authority_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
  ELSIF previous_value IS DISTINCT FROM next_value THEN
    RAISE EXCEPTION 'Website change requires a new authority revision';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER opportunity_website_authority_guard_trigger BEFORE UPDATE ON opportunities
FOR EACH ROW EXECUTE FUNCTION public.opportunity_website_authority_guard();
--> statement-breakpoint
CREATE FUNCTION public.opportunity_website_execution_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent opportunities%ROWTYPE; current_support boolean;
BEGIN
  SELECT * INTO parent FROM opportunities WHERE id = NEW.opportunity_id AND organization_id = NEW.organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Website Opportunity unavailable'; END IF;
  current_support := parent.linked_application_id IS NULL AND parent.archived_at IS NULL
    AND parent.website_authority->>'disposition' = 'usable'
    AND (parent.website_authority->>'revision')::integer = NEW.revision
    AND parent.website_authority->>'submittedUrl' = NEW.submitted_url;
  IF TG_OP = 'INSERT' THEN
    IF current_support IS DISTINCT FROM true OR NEW.started_at IS NOT NULL OR NEW.business_id IS NOT NULL
       OR NEW.order_id IS NOT NULL OR NEW.evidence IS NOT NULL OR NEW.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'Website execution must be a current reservation';
    END IF;
  ELSE
    IF ROW(NEW.id, NEW.organization_id, NEW.opportunity_id, NEW.revision, NEW.submitted_url, NEW.account, NEW.environment)
       IS DISTINCT FROM ROW(OLD.id, OLD.organization_id, OLD.opportunity_id, OLD.revision, OLD.submitted_url, OLD.account, OLD.environment)
       OR (OLD.started_at IS NOT NULL AND NEW.started_at IS DISTINCT FROM OLD.started_at)
       OR (OLD.business_id IS NOT NULL AND NEW.business_id IS DISTINCT FROM OLD.business_id)
       OR (OLD.order_id IS NOT NULL AND NEW.order_id IS DISTINCT FROM OLD.order_id) THEN
      RAISE EXCEPTION 'Website execution identity is immutable';
    END IF;
    IF current_support IS DISTINCT FROM true AND OLD.started_at IS NULL AND NEW.started_at IS NOT NULL THEN
      RAISE EXCEPTION 'Superseded website cannot start';
    END IF;
    IF (current_support IS DISTINCT FROM true OR OLD.published_at IS NOT NULL)
       AND ROW(NEW.evidence, NEW.published_at) IS DISTINCT FROM ROW(OLD.evidence, OLD.published_at) THEN
      RAISE EXCEPTION 'Website evidence is frozen';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER opportunity_website_execution_guard_trigger BEFORE INSERT OR UPDATE ON opportunity_website_analyses
FOR EACH ROW EXECUTE FUNCTION public.opportunity_website_execution_guard();
