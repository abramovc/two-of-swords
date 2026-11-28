CREATE TABLE "opportunity_business_enrichments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"account" text NOT NULL,
	"environment" text NOT NULL,
	"input" jsonb NOT NULL,
	"started_at" timestamp with time zone,
	"business_id" uuid,
	"order_id" uuid,
	"provider_status" text,
	"outcome" text DEFAULT 'reserved' NOT NULL,
	"diagnostic" text,
	"check_id" uuid,
	"next_check_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"evidence" jsonb,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "opportunity_be_target_check" CHECK ("opportunity_business_enrichments"."account" = 'payline-data' and "opportunity_business_enrichments"."environment" = 'sandbox'),
	CONSTRAINT "opportunity_be_input_check" CHECK (jsonb_typeof("opportunity_business_enrichments"."input") = 'object' and
    ("opportunity_business_enrichments"."input" ?& array['candidateReference', 'name', 'address']) and
    ("opportunity_business_enrichments"."input" - array['candidateReference', 'name', 'address']) = '{}'::jsonb and
    jsonb_typeof("opportunity_business_enrichments"."input"->'candidateReference') = 'string' and
    jsonb_typeof("opportunity_business_enrichments"."input"->'name') = 'string' and jsonb_typeof("opportunity_business_enrichments"."input"->'address') = 'string'),
	CONSTRAINT "opportunity_be_outcome_check" CHECK ("opportunity_business_enrichments"."outcome" in ('reserved','uncertain','pending','completed','partial','no_result','failed','suppressed')),
	CONSTRAINT "opportunity_be_identity_check" CHECK (("opportunity_business_enrichments"."order_id" is null or "opportunity_business_enrichments"."business_id" is not null) and
    ("opportunity_business_enrichments"."business_id" is null or "opportunity_business_enrichments"."started_at" is not null)),
	CONSTRAINT "opportunity_be_publication_check" CHECK (("opportunity_business_enrichments"."evidence" is null) = ("opportunity_business_enrichments"."published_at" is null) and
    ("opportunity_business_enrichments"."published_at" is null or ("opportunity_business_enrichments"."business_id" is not null and "opportunity_business_enrichments"."order_id" is not null and
      "opportunity_business_enrichments"."provider_status" is not distinct from 'completed' and "opportunity_business_enrichments"."outcome" in ('completed','partial','no_result') and
      jsonb_typeof("opportunity_business_enrichments"."evidence") = 'object' and octet_length("opportunity_business_enrichments"."evidence"::text) <= 262144)))
);
--> statement-breakpoint
ALTER TABLE "opportunity_business_enrichments" ADD CONSTRAINT "opportunity_be_scope_fk" FOREIGN KEY ("opportunity_id","organization_id") REFERENCES "public"."opportunities"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "opportunity_be_opportunity_idx" ON "opportunity_business_enrichments" USING btree ("opportunity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "opportunity_be_business_idx" ON "opportunity_business_enrichments" USING btree ("account","environment","business_id");--> statement-breakpoint
CREATE UNIQUE INDEX "opportunity_be_order_idx" ON "opportunity_business_enrichments" USING btree ("account","environment","order_id");--> statement-breakpoint
-- Evidence publication and materialization serialize on the same parent row.
-- Operational reconciliation may continue after freeze without adding evidence.
CREATE FUNCTION public.opportunity_be_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE frozen boolean;
BEGIN
  SELECT linked_application_id IS NOT NULL OR archived_at IS NOT NULL INTO frozen FROM opportunities
    WHERE id = NEW.opportunity_id AND organization_id = NEW.organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Enrichment Opportunity unavailable'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF frozen OR NEW.started_at IS NOT NULL OR NEW.business_id IS NOT NULL OR NEW.order_id IS NOT NULL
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
    IF frozen AND OLD.started_at IS NULL AND NEW.started_at IS NOT NULL THEN
      RAISE EXCEPTION 'Frozen Opportunity cannot start enrichment';
    END IF;
    IF (frozen OR OLD.published_at IS NOT NULL) AND
       ROW(NEW.evidence, NEW.published_at) IS DISTINCT FROM ROW(OLD.evidence, OLD.published_at) THEN
      RAISE EXCEPTION 'Enrichment evidence is frozen';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER opportunity_be_guard_trigger BEFORE INSERT OR UPDATE ON opportunity_business_enrichments
FOR EACH ROW EXECUTE FUNCTION public.opportunity_be_guard();
