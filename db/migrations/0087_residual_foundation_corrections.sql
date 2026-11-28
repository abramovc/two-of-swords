CREATE TABLE "residual_term_cancellations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"schedule_id" uuid NOT NULL,
	"term_version_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_cancellation_values_check" CHECK ("residual_term_cancellations"."generation" > 0 and length(trim("residual_term_cancellations"."reason")) > 0)
);
--> statement-breakpoint
ALTER TABLE "residual_contributions" DROP CONSTRAINT "residual_contribution_account_fk";
--> statement-breakpoint
ALTER TABLE "residual_term_schedules" DROP CONSTRAINT "residual_schedule_account_fk";
--> statement-breakpoint
DROP INDEX "residual_account_term_scope_uidx";--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "intake_risk_tier" text;--> statement-breakpoint
ALTER TABLE "residual_term_cancellations" ADD CONSTRAINT "residual_term_cancellations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_cancellations" ADD CONSTRAINT "residual_cancellation_term_fk" FOREIGN KEY ("term_version_id","organization_id","schedule_id") REFERENCES "public"."residual_term_versions"("id","organization_id","schedule_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_cancellations" ADD CONSTRAINT "residual_cancellation_actor_fk" FOREIGN KEY ("organization_id","actor_user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "residual_cancellation_term_uidx" ON "residual_term_cancellations" USING btree ("term_version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_cancellation_generation_uidx" ON "residual_term_cancellations" USING btree ("schedule_id","generation");--> statement-breakpoint
ALTER TABLE "residual_contributions" ADD CONSTRAINT "residual_contribution_account_fk" FOREIGN KEY ("account_id","organization_id") REFERENCES "public"."merchant_accounts"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_schedules" ADD CONSTRAINT "residual_schedule_account_fk" FOREIGN KEY ("account_id","organization_id") REFERENCES "public"."merchant_accounts"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "residual_account_term_scope_uidx" ON "residual_term_schedules" USING btree ("organization_id","payee_id","merchant_id","account_id","component") WHERE "residual_term_schedules"."account_id" is not null;--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_intake_risk_check" CHECK ("merchants"."intake_risk_tier" is null or "merchants"."intake_risk_tier" in ('low','moderate','high'));
--> statement-breakpoint
-- One bounded organization lock fences residual dependency insertions, including
-- recipients/identities absent from earlier results. No counter/backfill framework.
CREATE FUNCTION residual_lock_dependencies(org uuid) RETURNS void LANGUAGE sql AS $$
 SELECT pg_advisory_xact_lock(hashtextextended('residual-dependencies:' || org::text,0));
$$;
--> statement-breakpoint
CREATE FUNCTION residual_dependency_write_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
  RAISE EXCEPTION 'Residual dependency organization is immutable' USING ERRCODE='23514';
 END IF;
 PERFORM residual_lock_dependencies(CASE WHEN TG_OP='DELETE' THEN OLD.organization_id ELSE NEW.organization_id END);
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END; $$;
--> statement-breakpoint
CREATE TRIGGER aaa_residual_dependencies BEFORE INSERT OR UPDATE OR DELETE ON merchant_accounts FOR EACH ROW EXECUTE FUNCTION residual_dependency_write_guard();
--> statement-breakpoint
CREATE TRIGGER aaa_residual_dependencies BEFORE INSERT OR UPDATE OR DELETE ON account_crosswalks FOR EACH ROW EXECUTE FUNCTION residual_dependency_write_guard();
--> statement-breakpoint
CREATE TRIGGER aaa_residual_dependencies BEFORE INSERT OR UPDATE OR DELETE ON earnings_payees FOR EACH ROW EXECUTE FUNCTION residual_dependency_write_guard();
--> statement-breakpoint
CREATE TRIGGER aaa_residual_dependencies BEFORE INSERT OR UPDATE OR DELETE ON residual_term_schedules FOR EACH ROW EXECUTE FUNCTION residual_dependency_write_guard();
--> statement-breakpoint
CREATE TRIGGER aaa_residual_dependencies BEFORE INSERT ON residual_term_versions FOR EACH ROW EXECUTE FUNCTION residual_dependency_write_guard();
--> statement-breakpoint
CREATE TRIGGER aaa_residual_dependencies BEFORE INSERT ON residual_term_cancellations FOR EACH ROW EXECUTE FUNCTION residual_dependency_write_guard();
--> statement-breakpoint
CREATE TRIGGER aaa_residual_dependencies BEFORE INSERT OR UPDATE OR DELETE ON payment_processing_economics_profiles FOR EACH ROW EXECUTE FUNCTION residual_dependency_write_guard();
--> statement-breakpoint
CREATE TRIGGER aaa_residual_dependencies BEFORE INSERT OR UPDATE OR DELETE ON merchant_products FOR EACH ROW EXECUTE FUNCTION residual_dependency_write_guard();
--> statement-breakpoint
CREATE TRIGGER aaa_residual_dependencies BEFORE INSERT OR UPDATE OF intake_risk_tier ON merchants FOR EACH ROW EXECUTE FUNCTION residual_dependency_write_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION residual_account_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.id,NEW.organization_id) IS DISTINCT FROM (OLD.id,OLD.organization_id) THEN
  RAISE EXCEPTION 'Account identity is immutable' USING ERRCODE='23514';
 END IF;
 IF NEW.version <> OLD.version+1 THEN RAISE EXCEPTION 'Account correction version conflict' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION residual_mid_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE account merchant_accounts%ROWTYPE;
BEGIN
 IF NEW.account_authority_version < OLD.account_authority_version THEN RAISE EXCEPTION 'Account authority cannot regress' USING ERRCODE='23514'; END IF;
 IF NEW.account_authority_version > 0 THEN
  IF NEW.legacy_account_id IS NULL THEN
   IF NEW.mid IS DISTINCT FROM OLD.mid AND NOT (NEW.mid IS NULL AND NEW.account_authority_version=OLD.account_authority_version+1) THEN
    RAISE EXCEPTION 'Resolve legacy account first' USING ERRCODE='23514';
   END IF;
  ELSE
   SELECT * INTO account FROM merchant_accounts WHERE id=NEW.legacy_account_id AND organization_id=NEW.organization_id AND merchant_id=NEW.id FOR SHARE;
   IF NOT FOUND OR account.kind<>'processor' OR account.identifier !~ '^[0-9]+$' OR NEW.mid IS DISTINCT FROM account.identifier THEN
    RAISE EXCEPTION 'MID must match its authoritative account' USING ERRCODE='23514';
   END IF;
  END IF;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
-- Historical rows retain their original Merchant FK. Only NEW scoped evidence
-- must match the account's current Merchant; nothing cascades to old evidence.
CREATE FUNCTION residual_new_account_scope_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.account_id IS NOT NULL THEN
  PERFORM 1 FROM merchant_accounts WHERE id=NEW.account_id AND organization_id=NEW.organization_id AND merchant_id=NEW.merchant_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'New account scope must match current Merchant' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_new_account_scope BEFORE INSERT ON residual_term_schedules FOR EACH ROW EXECUTE FUNCTION residual_new_account_scope_guard();
--> statement-breakpoint
CREATE TRIGGER aaa_residual_dependencies BEFORE INSERT ON residual_contributions FOR EACH ROW EXECUTE FUNCTION residual_dependency_write_guard();
--> statement-breakpoint
CREATE TRIGGER residual_new_account_scope BEFORE INSERT ON residual_contributions FOR EACH ROW EXECUTE FUNCTION residual_new_account_scope_guard();
--> statement-breakpoint
CREATE FUNCTION residual_risk_authority_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE merchant uuid; org uuid;
BEGIN
 org:=NEW.organization_id;
 IF TG_TABLE_NAME='merchants' THEN
  merchant:=NEW.id;
  IF NEW.intake_risk_tier IS NOT NULL AND EXISTS (
   SELECT 1 FROM merchant_products p JOIN payment_processing_economics_profiles e ON e.merchant_product_id=p.id AND e.organization_id=p.organization_id
   WHERE p.organization_id=org AND p.merchant_id=merchant
  ) THEN RAISE EXCEPTION 'Economics profile owns risk tier' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND NEW.intake_risk_tier IS DISTINCT FROM OLD.intake_risk_tier AND NEW.operational_revision<>OLD.operational_revision+1 THEN
   RAISE EXCEPTION 'Risk selection revision conflict' USING ERRCODE='23514';
  END IF;
 ELSE
  IF TG_TABLE_NAME='merchant_products' THEN
   merchant:=NEW.merchant_id;
   IF NOT EXISTS (SELECT 1 FROM payment_processing_economics_profiles WHERE merchant_product_id=NEW.id) THEN RETURN NEW; END IF;
  ELSE
   SELECT merchant_id INTO merchant FROM merchant_products WHERE id=NEW.merchant_product_id AND organization_id=org;
  END IF;
  PERFORM 1 FROM merchants WHERE id=merchant AND organization_id=org FOR UPDATE;
  IF EXISTS (SELECT 1 FROM merchants WHERE id=merchant AND organization_id=org AND intake_risk_tier IS NOT NULL) THEN
   RAISE EXCEPTION 'Clear explicitly selected intake tier before assigning profile authority' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_risk_authority BEFORE INSERT OR UPDATE OF intake_risk_tier ON merchants FOR EACH ROW EXECUTE FUNCTION residual_risk_authority_guard();
--> statement-breakpoint
CREATE TRIGGER residual_risk_authority BEFORE INSERT OR UPDATE ON payment_processing_economics_profiles FOR EACH ROW EXECUTE FUNCTION residual_risk_authority_guard();
--> statement-breakpoint
CREATE TRIGGER residual_risk_authority BEFORE UPDATE ON merchant_products FOR EACH ROW EXECUTE FUNCTION residual_risk_authority_guard();
--> statement-breakpoint
CREATE FUNCTION residual_merchant_risk(org uuid) RETURNS TABLE(merchant_id uuid, source_kind text, source_id uuid, risk_tier text, source_version text) LANGUAGE sql STABLE AS $$
 SELECT m.id,CASE WHEN e.id IS NOT NULL THEN 'profile' WHEN m.intake_risk_tier IS NOT NULL THEN 'intake' ELSE 'unknown' END,
 coalesce(e.id,m.id),CASE WHEN e.id IS NOT NULL THEN e.risk_type ELSE m.intake_risk_tier END,CASE WHEN e.id IS NOT NULL THEN e.xmin::text ELSE NULL END
 FROM merchants m LEFT JOIN merchant_products p ON p.merchant_id=m.id AND p.organization_id=m.organization_id
 LEFT JOIN payment_processing_economics_profiles e ON e.merchant_product_id=p.id AND e.organization_id=p.organization_id
 WHERE m.organization_id=org;
$$;
--> statement-breakpoint
CREATE FUNCTION residual_cancellation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target residual_term_versions%ROWTYPE; current_generation integer; latest uuid;
BEGIN
 SELECT generation INTO current_generation FROM residual_term_schedules WHERE id=NEW.schedule_id AND organization_id=NEW.organization_id FOR UPDATE;
 SELECT * INTO target FROM residual_term_versions WHERE id=NEW.term_version_id AND schedule_id=NEW.schedule_id AND organization_id=NEW.organization_id;
 IF NOT FOUND OR target.effective_month<=date_trunc('month',current_date)::date THEN
  RAISE EXCEPTION 'Only a future scheduled boundary can be cancelled' USING ERRCODE='23514';
 END IF;
 SELECT id INTO latest FROM residual_term_versions WHERE schedule_id=NEW.schedule_id AND effective_month=target.effective_month ORDER BY generation DESC LIMIT 1;
 IF latest<>target.id OR NEW.generation<>current_generation+1 THEN RAISE EXCEPTION 'Cancellation generation conflict' USING ERRCODE='23514'; END IF;
 UPDATE residual_term_schedules SET generation=NEW.generation,updated_at=clock_timestamp() WHERE id=NEW.schedule_id;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_cancellation_guard BEFORE INSERT ON residual_term_cancellations FOR EACH ROW EXECUTE FUNCTION residual_cancellation_guard();
--> statement-breakpoint
CREATE TRIGGER residual_cancellation_immutable BEFORE UPDATE OR DELETE ON residual_term_cancellations FOR EACH ROW EXECUTE FUNCTION residual_reject_change();
--> statement-breakpoint
CREATE FUNCTION residual_effective_term(org uuid, schedule uuid, reporting date) RETURNS SETOF residual_term_versions LANGUAGE sql STABLE AS $$
 SELECT v.* FROM residual_term_versions v
 WHERE v.organization_id=org AND v.schedule_id=schedule AND v.effective_month<=reporting
 AND NOT EXISTS (SELECT 1 FROM residual_term_versions newer WHERE newer.schedule_id=v.schedule_id AND newer.effective_month=v.effective_month AND newer.generation>v.generation)
 AND NOT EXISTS (SELECT 1 FROM residual_term_cancellations c WHERE c.term_version_id=v.id)
 ORDER BY v.effective_month DESC LIMIT 1;
$$;
--> statement-breakpoint
-- Snapshot all financial identity/entitlement parents in this organization. This
-- deliberately detects absence and unresolved crosswalks without guessing parser
-- JSON shapes or relying on recipients from earlier calculation results. Changes
-- elsewhere in the same org conservatively require recalculation, never publication.
CREATE FUNCTION residual_dependency_snapshot(org uuid, revision uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object(
 'accounts',coalesce((SELECT jsonb_agg(jsonb_build_array(id,merchant_id,product_id,provider,kind,namespace,identifier,version) ORDER BY id) FROM merchant_accounts WHERE organization_id=org),'[]'::jsonb),
 'crosswalks',coalesce((SELECT jsonb_agg(jsonb_build_array(id,account_id,namespace,identifier,version) ORDER BY id) FROM account_crosswalks WHERE organization_id=org),'[]'::jsonb),
 'risk',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY merchant_id) FROM residual_merchant_risk(org) r),'[]'::jsonb),
 'payees',coalesce((SELECT jsonb_agg(jsonb_build_array(id,kind,user_id,user_link_evidence) ORDER BY id) FROM earnings_payees WHERE organization_id=org),'[]'::jsonb),
 'schedules',coalesce((SELECT jsonb_agg(jsonb_build_array(s.id,s.payee_id,s.merchant_id,s.account_id,s.component,s.agreement_schedule_id,s.generation-(SELECT count(*) FROM residual_term_versions v WHERE v.schedule_id=s.id AND v.source_revision_id=revision)) ORDER BY s.id) FROM residual_term_schedules s WHERE s.organization_id=org),'[]'::jsonb)
 );
$$;
--> statement-breakpoint
-- Defense against bypassing the shared finalizer. Its own staged recurring term
-- inserts are subtracted by the snapshot; no unrelated dependency change is.
CREATE FUNCTION residual_approval_dependencies_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='approved' AND OLD.status='draft' THEN
  PERFORM residual_lock_dependencies(NEW.organization_id);
  IF (NEW.results->'foundationDependencies') IS DISTINCT FROM residual_dependency_snapshot(NEW.organization_id,NEW.id) THEN
   RAISE EXCEPTION 'Calculation dependencies changed' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER aaa_residual_approval_dependencies BEFORE UPDATE ON residual_revisions FOR EACH ROW EXECUTE FUNCTION residual_approval_dependencies_guard();

--> statement-breakpoint
CREATE FUNCTION residual_new_term_scope_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE schedule residual_term_schedules%ROWTYPE;
BEGIN
 SELECT * INTO schedule FROM residual_term_schedules WHERE id=NEW.schedule_id AND organization_id=NEW.organization_id;
 IF schedule.account_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM merchant_accounts WHERE id=schedule.account_id AND organization_id=schedule.organization_id AND merchant_id=schedule.merchant_id
 ) THEN RAISE EXCEPTION 'Historical account terms cannot receive current edits after correction' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_new_term_scope BEFORE INSERT ON residual_term_versions FOR EACH ROW EXECUTE FUNCTION residual_new_term_scope_guard();
--> statement-breakpoint
CREATE TRIGGER aaa_residual_dependencies BEFORE INSERT OR UPDATE ON residual_allocation_changes FOR EACH ROW EXECUTE FUNCTION residual_dependency_write_guard();
--> statement-breakpoint
CREATE TRIGGER residual_new_term_scope BEFORE INSERT OR UPDATE ON residual_allocation_changes FOR EACH ROW EXECUTE FUNCTION residual_new_term_scope_guard();
