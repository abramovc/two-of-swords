ALTER TABLE "residual_term_schedules" DROP CONSTRAINT "residual_schedule_scope_check";--> statement-breakpoint
ALTER TABLE "residual_term_schedules" ALTER COLUMN "payee_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "display_owner_kind" text;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "display_owner_user_id" uuid;--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_display_user_scope_fk" FOREIGN KEY ("organization_id","display_owner_user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "residual_company_account_scope_uidx" ON "residual_term_schedules" USING btree ("organization_id","account_id") WHERE "residual_term_schedules"."component"='company_retention';--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_display_owner_check" CHECK (coalesce(("merchants"."display_owner_kind" is null and "merchants"."display_owner_user_id" is null) or ("merchants"."display_owner_kind" = 'partner' and "merchants"."primary_partner_id" is not null and "merchants"."display_owner_user_id" is null) or ("merchants"."display_owner_kind" = 'user' and "merchants"."primary_partner_id" is null and "merchants"."display_owner_user_id" is not null) or ("merchants"."display_owner_kind" in ('company','unassigned') and "merchants"."primary_partner_id" is null and "merchants"."display_owner_user_id" is null),false));--> statement-breakpoint
ALTER TABLE "residual_term_schedules" ADD CONSTRAINT "residual_schedule_scope_check" CHECK ("residual_term_schedules"."generation" >= 0 and (("residual_term_schedules"."component"='company_retention' and "residual_term_schedules"."payee_id" is null and "residual_term_schedules"."account_id" is not null and "residual_term_schedules"."merchant_id" is not null and "residual_term_schedules"."agreement_schedule_id" is null) or ("residual_term_schedules"."component" in ('primary','merchant_referral','agent_referral','fixed') and "residual_term_schedules"."payee_id" is not null and ("residual_term_schedules"."account_id" is null or "residual_term_schedules"."merchant_id" is not null) and ("residual_term_schedules"."agreement_schedule_id" is null or "residual_term_schedules"."merchant_id" is not null))));
--> statement-breakpoint
-- Same immutable terms authority; follow means return to recipient resolution only
-- on a payee-free company scope. Existing recipient follow semantics are unchanged.
CREATE OR REPLACE FUNCTION residual_term_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE schedule residual_term_schedules%ROWTYPE; predecessor uuid;
BEGIN
 SELECT * INTO schedule FROM residual_term_schedules WHERE id=NEW.schedule_id AND organization_id=NEW.organization_id FOR UPDATE;
 IF NOT FOUND OR NEW.generation <> schedule.generation+1 THEN RAISE EXCEPTION 'Term generation conflict' USING ERRCODE='23514'; END IF;
 SELECT id INTO predecessor FROM residual_term_versions WHERE schedule_id=NEW.schedule_id AND effective_month=NEW.effective_month ORDER BY generation DESC LIMIT 1;
 IF NEW.replaces_term_version_id IS DISTINCT FROM predecessor THEN RAISE EXCEPTION 'Explicit current boundary predecessor required' USING ERRCODE='23514'; END IF;
 IF schedule.component='company_retention' AND NEW.mode NOT IN ('no_residual','follow') THEN RAISE EXCEPTION 'Company treatment must retain or resume recipient resolution' USING ERRCODE='23514'; END IF;
 IF NEW.mode='follow' AND schedule.component<>'company_retention' AND schedule.agreement_schedule_id IS NULL THEN RAISE EXCEPTION 'Missing inherited agreement' USING ERRCODE='23514'; END IF;
 UPDATE residual_term_schedules SET generation=NEW.generation,updated_at=clock_timestamp() WHERE id=schedule.id;
 RETURN NEW;
END; $$;

--> statement-breakpoint
CREATE FUNCTION residual_company_allocation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM residual_term_schedules WHERE id=NEW.schedule_id AND component='company_retention') THEN
  RAISE EXCEPTION 'Company treatment is persistent dated authority, not a recipient allocation' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_company_allocation_guard BEFORE INSERT OR UPDATE ON residual_allocation_changes FOR EACH ROW EXECUTE FUNCTION residual_company_allocation_guard();
