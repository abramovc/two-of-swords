CREATE TABLE "opportunity_middesk_acquisitions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"enrichment_id" uuid,
	"website_analysis_id" uuid,
	"account" text NOT NULL,
	"environment" text NOT NULL,
	"business_id" uuid,
	"order_id" uuid,
	"query_version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"rest_complete" boolean DEFAULT false NOT NULL,
	"progress" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"diagnostic" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "opportunity_middesk_execution_check" CHECK (("opportunity_middesk_acquisitions"."enrichment_id" = "opportunity_middesk_acquisitions"."id" and "opportunity_middesk_acquisitions"."website_analysis_id" is null) or ("opportunity_middesk_acquisitions"."website_analysis_id" = "opportunity_middesk_acquisitions"."id" and "opportunity_middesk_acquisitions"."enrichment_id" is null)),
	CONSTRAINT "opportunity_middesk_execution_required" CHECK (num_nonnulls("opportunity_middesk_acquisitions"."enrichment_id", "opportunity_middesk_acquisitions"."website_analysis_id") = 1),
	CONSTRAINT "opportunity_middesk_target_check" CHECK ("opportunity_middesk_acquisitions"."account" = 'payline-data' and "opportunity_middesk_acquisitions"."environment" in ('sandbox', 'live')),
	CONSTRAINT "opportunity_middesk_state_check" CHECK ("opportunity_middesk_acquisitions"."query_version" = 1 and "opportunity_middesk_acquisitions"."status" in ('pending', 'partial', 'complete') and jsonb_typeof("opportunity_middesk_acquisitions"."progress") = 'object' and ("opportunity_middesk_acquisitions"."completed_at" is not null) = ("opportunity_middesk_acquisitions"."status" = 'complete') and ("opportunity_middesk_acquisitions"."order_id" is null or "opportunity_middesk_acquisitions"."business_id" is not null) and ("opportunity_middesk_acquisitions"."status" <> 'complete' or ("opportunity_middesk_acquisitions"."rest_complete" and "opportunity_middesk_acquisitions"."business_id" is not null and "opportunity_middesk_acquisitions"."order_id" is not null)))
);
--> statement-breakpoint
CREATE TABLE "opportunity_middesk_responses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"acquisition_id" uuid NOT NULL,
	"check_id" uuid NOT NULL,
	"surface" text NOT NULL,
	"path" text NOT NULL,
	"method" text NOT NULL,
	"request" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"body" jsonb,
	"http_status" integer,
	"diagnostic" text,
	"started_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"byte_length" integer NOT NULL,
	CONSTRAINT "opportunity_middesk_response_check" CHECK ("opportunity_middesk_responses"."surface" in ('rest','graphql') and "opportunity_middesk_responses"."method" in ('GET','POST') and "opportunity_middesk_responses"."byte_length" >= 0 and ("opportunity_middesk_responses"."body" is not null or "opportunity_middesk_responses"."diagnostic" is not null))
);
--> statement-breakpoint
ALTER TABLE "opportunity_middesk_acquisitions" ADD CONSTRAINT "opportunity_middesk_acquisitions_enrichment_id_opportunity_business_enrichments_id_fk" FOREIGN KEY ("enrichment_id") REFERENCES "public"."opportunity_business_enrichments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_middesk_acquisitions" ADD CONSTRAINT "opportunity_middesk_acquisitions_website_analysis_id_opportunity_website_analyses_id_fk" FOREIGN KEY ("website_analysis_id") REFERENCES "public"."opportunity_website_analyses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_middesk_acquisitions" ADD CONSTRAINT "opportunity_middesk_scope_fk" FOREIGN KEY ("opportunity_id","organization_id") REFERENCES "public"."opportunities"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_middesk_responses" ADD CONSTRAINT "opportunity_middesk_responses_acquisition_id_opportunity_middesk_acquisitions_id_fk" FOREIGN KEY ("acquisition_id") REFERENCES "public"."opportunity_middesk_acquisitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "opportunity_middesk_recovery_idx" ON "opportunity_middesk_acquisitions" USING btree ("status","opportunity_id");--> statement-breakpoint
CREATE INDEX "opportunity_middesk_response_acquisition_idx" ON "opportunity_middesk_responses" USING btree ("acquisition_id","received_at");
--> statement-breakpoint
-- Additive guards only: no existing execution/evidence rows or triggers change.
CREATE FUNCTION public.opportunity_middesk_acquisition_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent opportunities%ROWTYPE; execution jsonb; connection text;
BEGIN
  SELECT * INTO parent FROM opportunities WHERE id = NEW.opportunity_id AND organization_id = NEW.organization_id FOR UPDATE;
  IF NOT FOUND OR parent.linked_application_id IS NOT NULL OR parent.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Middesk acquisition parent unavailable';
  END IF;
  IF NEW.enrichment_id IS NOT NULL THEN
    SELECT to_jsonb(e) INTO execution FROM opportunity_business_enrichments e WHERE e.id = NEW.enrichment_id FOR UPDATE;
  ELSE
    SELECT to_jsonb(e) INTO execution FROM opportunity_website_analyses e WHERE e.id = NEW.website_analysis_id FOR UPDATE;
    IF parent.website_authority->>'disposition' IS DISTINCT FROM 'usable'
       OR parent.website_authority->>'revision' IS DISTINCT FROM execution->>'revision'
       OR parent.website_authority->>'submittedUrl' IS DISTINCT FROM execution->>'submitted_url' THEN
      RAISE EXCEPTION 'Middesk website acquisition is superseded';
    END IF;
  END IF;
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
       ROW(NEW.id, NEW.organization_id, NEW.opportunity_id, NEW.enrichment_id, NEW.website_analysis_id, NEW.account, NEW.environment, NEW.query_version, NEW.created_at)
       IS DISTINCT FROM ROW(OLD.id, OLD.organization_id, OLD.opportunity_id, OLD.enrichment_id, OLD.website_analysis_id, OLD.account, OLD.environment, OLD.query_version, OLD.created_at)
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
CREATE TRIGGER opportunity_middesk_acquisition_guard_trigger BEFORE INSERT OR UPDATE ON opportunity_middesk_acquisitions
FOR EACH ROW EXECUTE FUNCTION public.opportunity_middesk_acquisition_guard();
--> statement-breakpoint
CREATE FUNCTION public.opportunity_middesk_response_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE acquisition opportunity_middesk_acquisitions%ROWTYPE; parent opportunities%ROWTYPE; execution jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Middesk responses are immutable'; END IF;
  SELECT * INTO acquisition FROM opportunity_middesk_acquisitions WHERE id = NEW.acquisition_id;
  SELECT * INTO parent FROM opportunities WHERE id = acquisition.opportunity_id AND organization_id = acquisition.organization_id FOR UPDATE;
  IF NOT FOUND OR parent.linked_application_id IS NOT NULL OR parent.archived_at IS NOT NULL OR acquisition.status = 'complete' THEN
    RAISE EXCEPTION 'Middesk response parent unavailable';
  END IF;
  IF acquisition.enrichment_id IS NOT NULL THEN
    SELECT to_jsonb(e) INTO execution FROM opportunity_business_enrichments e WHERE e.id = acquisition.id FOR UPDATE;
  ELSE
    SELECT to_jsonb(e) INTO execution FROM opportunity_website_analyses e WHERE e.id = acquisition.id FOR UPDATE;
    IF parent.website_authority->>'disposition' IS DISTINCT FROM 'usable'
       OR parent.website_authority->>'revision' IS DISTINCT FROM execution->>'revision'
       OR parent.website_authority->>'submittedUrl' IS DISTINCT FROM execution->>'submitted_url' THEN
      RAISE EXCEPTION 'Middesk response website is superseded';
    END IF;
  END IF;
  IF execution IS NULL OR execution->>'check_id' IS DISTINCT FROM NEW.check_id::text
     OR (execution->>'next_check_at')::timestamptz <= clock_timestamp() THEN
    RAISE EXCEPTION 'Middesk response claim expired';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER opportunity_middesk_response_guard_trigger BEFORE INSERT OR UPDATE ON opportunity_middesk_responses
FOR EACH ROW EXECUTE FUNCTION public.opportunity_middesk_response_guard();
