ALTER TABLE "residual_contributions" ADD COLUMN "source_payout_raw" text;--> statement-breakpoint
ALTER TABLE "residual_contributions" ADD COLUMN "source_payout_amount" numeric;--> statement-breakpoint
ALTER TABLE "residual_contributions" ADD COLUMN "source_payout_coordinate" text;--> statement-breakpoint
ALTER TABLE "residual_contributions" ADD CONSTRAINT "residual_source_payout_values_check" CHECK (case when "residual_contributions"."source_payout_raw" is null then "residual_contributions"."source_payout_amount" is null and "residual_contributions"."source_payout_coordinate" is null else coalesce("residual_contributions"."raw_identifiers"->>'family' = 'cardconnect',false) and "residual_contributions"."source_payout_coordinate" is not null and "residual_contributions"."source_payout_coordinate" ~ '^Sheet0!N[0-9]+$' and (case when "residual_contributions"."source_payout_raw" = '' then "residual_contributions"."source_payout_amount" is null when "residual_contributions"."source_payout_raw" ~ '^-?[0-9]{1,80}([.][0-9]{1,40})?([eE][+-]?[0-9]{1,3})?$' then "residual_contributions"."source_payout_amount" is not null and "residual_contributions"."source_payout_amount" = "residual_contributions"."source_payout_raw"::numeric else false end) end);
--> statement-breakpoint
-- Existing recurring terms remain percentage/risk/fixed/follow/no-residual only.
-- This replacement belongs exclusively to one captured draft month and account.
ALTER TABLE residual_allocation_changes DROP CONSTRAINT residual_change_values_check;
--> statement-breakpoint
ALTER TABLE residual_allocation_changes ADD CONSTRAINT residual_change_values_check CHECK (
 residual_term_values_valid(mode,basis,rate,low_rate,moderate_rate,high_rate,monthly_cents)
 OR (mode='source_payout' AND intent='month_only' AND basis='none'
     AND rate IS NULL AND low_rate IS NULL AND moderate_rate IS NULL AND high_rate IS NULL AND monthly_cents IS NULL));
--> statement-breakpoint
CREATE FUNCTION residual_source_payout_scope_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.mode='source_payout' AND NOT EXISTS (
   SELECT 1 FROM residual_term_schedules s JOIN merchant_accounts a ON a.id=s.account_id AND a.organization_id=s.organization_id AND a.merchant_id=s.merchant_id
   JOIN residual_revisions r ON r.id=NEW.revision_id AND r.organization_id=s.organization_id
   JOIN residual_months m ON m.id=r.month_id
   WHERE s.id=NEW.schedule_id AND s.organization_id=NEW.organization_id AND s.payee_id IS NOT NULL
     AND s.component='primary' AND a.provider='CardConnect / Fiserv' AND a.kind='processor'
     AND NEW.intent='month_only' AND NEW.effective_month=m.reporting_month
 ) THEN RAISE EXCEPTION 'Source payout requires an account recipient and one draft month' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER residual_source_payout_scope BEFORE INSERT OR UPDATE ON residual_allocation_changes FOR EACH ROW EXECUTE FUNCTION residual_source_payout_scope_guard();
