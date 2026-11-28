ALTER TABLE "opportunities" ADD COLUMN "internal_autocomplete" jsonb;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_internal_autocomplete_check" CHECK ("opportunities"."internal_autocomplete" is null or
      ("opportunities"."created_by_user_id" is not null and "opportunities"."source" = 'internal_manual'
       and jsonb_typeof("opportunities"."internal_autocomplete") = 'object'
       and jsonb_typeof("opportunities"."internal_autocomplete"->'candidateReference') = 'string'
       and length("opportunities"."internal_autocomplete"->>'candidateReference') between 1 and 256
       and jsonb_typeof("opportunities"."internal_autocomplete"->'selectedCandidate') = 'object'
       and jsonb_typeof("opportunities"."internal_autocomplete"->'selectedCandidate'->'name') = 'string'
       and length("opportunities"."internal_autocomplete"->'selectedCandidate'->>'name') between 1 and 2000) is true);
--> statement-breakpoint
-- Correlation is part of the human start receipt. There is no post-create
-- selection writer in 767; even late calls cannot append it after materialization.
CREATE FUNCTION public.opportunity_internal_autocomplete_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.internal_autocomplete IS DISTINCT FROM OLD.internal_autocomplete THEN
    RAISE EXCEPTION 'Opportunity start correlation is immutable';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER opportunity_internal_autocomplete_immutable_trigger
BEFORE UPDATE OF internal_autocomplete ON opportunities
FOR EACH ROW EXECUTE FUNCTION public.opportunity_internal_autocomplete_immutable();
