-- 10N-945 / 955: inherited optional reference/comparison definitions may remain
-- Awaiting without a file. Required revenue and supplied unresolved inputs still
-- block approval. Preserve all other revision, authority and package guards.
CREATE OR REPLACE FUNCTION residual_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE package residual_artifacts%ROWTYPE; month residual_months%ROWTYPE; baseline record;
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.status='approved' THEN RAISE EXCEPTION 'Approved revision is immutable' USING ERRCODE='23514'; END IF;
  RETURN OLD;
 END IF;
 IF TG_OP='INSERT' AND NEW.status<>'draft' THEN RAISE EXCEPTION 'Start as draft' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  SELECT * INTO month FROM residual_months WHERE id=NEW.month_id AND organization_id=NEW.organization_id;
  IF FOUND THEN
   PERFORM residual_lock_month(NEW.organization_id,month.reporting_month);
   SELECT * INTO month FROM residual_months WHERE id=NEW.month_id AND organization_id=NEW.organization_id;
   IF NEW.parent_approved_revision_id IS DISTINCT FROM month.published_revision_id THEN RAISE EXCEPTION 'Draft parent is not current publication' USING ERRCODE='23514'; END IF;
   IF NEW.revision <> (SELECT coalesce(max(revision),0)+1 FROM residual_revisions WHERE month_id=NEW.month_id) THEN RAISE EXCEPTION 'Revision number conflict' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 IF TG_OP='UPDATE' AND (OLD.status='approved' OR (NEW.id,NEW.organization_id,NEW.month_id,NEW.revision,NEW.parent_approved_revision_id) IS DISTINCT FROM (OLD.id,OLD.organization_id,OLD.month_id,OLD.revision,OLD.parent_approved_revision_id)) THEN
   RAISE EXCEPTION 'Revision identity/approval is immutable' USING ERRCODE='23514';
 END IF;
 IF NEW.status='approved' THEN
  PERFORM 1 FROM organization_memberships WHERE organization_id=NEW.organization_id AND user_id=NEW.approved_by_user_id AND status='active' AND role='admin' AND can_approve_residuals FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Residual approval denied' USING ERRCODE='42501'; END IF;
  SELECT * INTO month FROM residual_months WHERE id=NEW.month_id AND organization_id=NEW.organization_id;
  PERFORM residual_lock_month(NEW.organization_id,month.reporting_month);
  IF NEW.parent_approved_revision_id IS DISTINCT FROM month.published_revision_id THEN RAISE EXCEPTION 'Draft parent publication changed' USING ERRCODE='23514'; END IF;
  SELECT * INTO package FROM residual_artifacts WHERE id=NEW.package_artifact_id AND organization_id=NEW.organization_id FOR SHARE;
  IF NOT FOUND OR package.status<>'committed' OR package.kind<>'package' OR package.revision_id<>NEW.id OR package.input_generation<>NEW.generation THEN
   RAISE EXCEPTION 'Package does not match reviewed revision' USING ERRCODE='23514';
  END IF;
  IF NEW.calculated_generation IS DISTINCT FROM NEW.generation OR NEW.calculation_version IS NULL OR NEW.results IS NULL THEN RAISE EXCEPTION 'Stale calculation' USING ERRCODE='23514'; END IF;
  IF EXISTS (SELECT 1 FROM residual_revision_sources s
    JOIN residual_report_definitions d ON d.id=s.definition_id AND d.organization_id=s.organization_id
    WHERE s.revision_id=NEW.id AND s.selected AND s.disposition NOT IN ('ready','excluded')
      AND (d.role='revenue' OR s.artifact_id IS NOT NULL OR s.disposition<>'awaiting')) THEN RAISE EXCEPTION 'Unresolved sources' USING ERRCODE='23514'; END IF;
  -- All relevant schedule rows must be locked by the transaction before checking;
  -- compare after staged inserts by subtracting exactly their own new version.
  FOR baseline IN SELECT b.*,s.generation AS current_generation FROM residual_term_baselines b JOIN residual_term_schedules s ON s.id=b.schedule_id AND s.organization_id=b.organization_id WHERE b.revision_id=NEW.id ORDER BY s.id FOR UPDATE OF s LOOP
   IF baseline.current_generation <> baseline.generation + (SELECT count(*) FROM residual_term_versions v WHERE v.source_revision_id=NEW.id AND v.schedule_id=baseline.schedule_id) THEN
     RAISE EXCEPTION 'Terms changed since review' USING ERRCODE='23514';
   END IF;
  END LOOP;
 END IF;
 RETURN NEW;
END; $$;
