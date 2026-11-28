-- Read-only projection of the existing immutable inventory snapshot. Keep its
-- format and all generation locks: old calculations need no rewrite/recalculation.
CREATE FUNCTION residual_month_dependencies(org uuid, target_revision uuid, inventory jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
 WITH period AS (
   SELECT m.reporting_month FROM residual_revisions r JOIN residual_months m ON m.id=r.month_id
   WHERE r.id=target_revision AND r.organization_id=org
 ), accounts AS MATERIALIZED (SELECT a FROM jsonb_array_elements(inventory->'accounts') a),
 refs AS MATERIALIZED (SELECT c FROM jsonb_array_elements(inventory->'crosswalks') c),
 lines AS MATERIALIZED (
   SELECT c.*,d.provider
   FROM residual_contributions c JOIN residual_revision_sources s ON s.id=c.source_id AND s.organization_id=c.organization_id
   JOIN residual_report_definitions d ON d.id=s.definition_id AND d.organization_id=s.organization_id
   WHERE c.organization_id=org AND c.revision_id=target_revision AND s.selected AND d.role='revenue'
 ), identifiers AS (
   SELECT l.provider,i.value AS identity,i.ordinality FROM lines l CROSS JOIN LATERAL jsonb_array_elements(coalesce(l.raw_identifiers->'identifiers','[]')) WITH ORDINALITY i(value,ordinality)
   WHERE i.value->>'eligible'='true'
 ), used_accounts AS MATERIALIZED (
   SELECT a FROM accounts WHERE
     a->>0 IN (SELECT account_id::text FROM lines UNION SELECT evidence->>'accountId' FROM residual_decisions WHERE organization_id=org AND revision_id=target_revision AND kind='allocation')
     OR EXISTS (SELECT 1 FROM identifiers i WHERE i.ordinality=1 AND i.provider=a->>3 AND i.identity->>'namespace'=a->>5 AND i.identity->>'value'=a->>6)
     OR EXISTS (SELECT 1 FROM refs r JOIN identifiers i ON i.identity->>'namespace'=r.c->>2 AND i.identity->>'value'=r.c->>3 WHERE r.c->>1=a->>0 AND i.provider=a->>3)
 ), merchants AS MATERIALIZED (
   SELECT merchant_id::text AS id FROM lines WHERE merchant_id IS NOT NULL
   UNION SELECT a->>1 FROM used_accounts
   UNION SELECT evidence->>'merchantId' FROM residual_decisions WHERE organization_id=org AND revision_id=target_revision AND kind='allocation'
   UNION SELECT s.merchant_id::text FROM residual_term_baselines b JOIN residual_term_schedules s ON s.id=b.schedule_id AND s.organization_id=b.organization_id WHERE b.organization_id=org AND b.revision_id=target_revision
   UNION SELECT s.merchant_id::text FROM residual_allocation_changes c JOIN residual_term_schedules s ON s.id=c.schedule_id AND s.organization_id=c.organization_id WHERE c.organization_id=org AND c.revision_id=target_revision
 ), schedules AS MATERIALIZED (
   SELECT s, t.term FROM jsonb_array_elements(inventory->'schedules') s
   LEFT JOIN LATERAL (
     SELECT to_jsonb(v)-'organization_id'-'actor_user_id'-'reason'-'created_at'-'generation'-'source_revision_id' AS term
     FROM residual_term_versions v,period p
     WHERE v.organization_id=org AND v.schedule_id=(s->>0)::uuid AND v.generation<=(s->>6)::integer
       AND v.source_revision_id IS DISTINCT FROM target_revision AND v.effective_month<=p.reporting_month
       AND NOT EXISTS (SELECT 1 FROM residual_term_versions n WHERE n.organization_id=org AND n.schedule_id=v.schedule_id AND n.effective_month=v.effective_month AND n.generation>v.generation AND n.generation<=(s->>6)::integer AND n.source_revision_id IS DISTINCT FROM target_revision)
       AND NOT EXISTS (SELECT 1 FROM residual_term_cancellations c WHERE c.organization_id=org AND c.term_version_id=v.id AND c.generation<=(s->>6)::integer)
     ORDER BY v.effective_month DESC LIMIT 1
   ) t ON true
 ), resolved AS MATERIALIZED (
   SELECT child.s,child.term,parent.term AS inherited,
     coalesce(nullif(coalesce(c.mode,child.term->>'mode'),'follow'),parent.term->>'mode') AS mode,
     c.id IS NOT NULL AS has_change
   FROM schedules child LEFT JOIN schedules parent ON parent.s->>0=child.s->>5
   LEFT JOIN residual_allocation_changes c ON c.organization_id=org AND c.revision_id=target_revision AND c.schedule_id=(child.s->>0)::uuid
   WHERE child.s->>3 IS NULL OR EXISTS (SELECT 1 FROM accounts a WHERE a.a->>0=child.s->>3 AND a.a->>1=child.s->>2)
 ), broad_fixed AS MATERIALIZED (
   SELECT s FROM resolved WHERE s->>2 IN (SELECT id FROM merchants) AND s->>3 IS NULL AND mode='fixed'
     AND (term IS NOT NULL OR has_change)
 ), financial AS MATERIALIZED (
   SELECT * FROM resolved r WHERE s->>2 IN (SELECT id FROM merchants)
     AND (s->>3 IS NULL OR s->>3 IN (SELECT a->>0 FROM used_accounts) OR mode='fixed' OR has_change
       OR EXISTS (SELECT 1 FROM broad_fixed b WHERE b.s->>2=r.s->>2 AND b.s->>1=r.s->>1 AND b.s->>4=r.s->>4))
     AND (term IS NOT NULL OR has_change)
 ), financial_accounts AS MATERIALIZED (
   SELECT a FROM accounts WHERE a->>0 IN (SELECT a->>0 FROM used_accounts UNION SELECT s->>3 FROM financial)
     OR a->>1 IN (SELECT s->>2 FROM broad_fixed)
 )
 SELECT CASE WHEN inventory IS NULL OR NOT (inventory ?& ARRAY['accounts','crosswalks','risk','payees','schedules']) OR NOT EXISTS(SELECT 1 FROM period) THEN NULL ELSE jsonb_build_object(
   'version',1,'month',(SELECT reporting_month FROM period),
   'accounts',coalesce((SELECT jsonb_agg(a ORDER BY a->>0) FROM financial_accounts),'[]'),
   'crosswalks',coalesce((SELECT jsonb_agg(c ORDER BY c->>0) FROM refs WHERE c->>1 IN (SELECT a->>0 FROM used_accounts) AND EXISTS(SELECT 1 FROM identifiers i JOIN used_accounts a ON i.provider=a.a->>3 WHERE a.a->>0=c->>1 AND i.identity->>'namespace'=c->>2 AND i.identity->>'value'=c->>3)),'[]'),
   'risk',coalesce((SELECT jsonb_agg(jsonb_build_object('merchant_id',r->'merchant_id','risk_tier',r->'risk_tier') ORDER BY r->>'merchant_id') FROM jsonb_array_elements(inventory->'risk') r WHERE r->>'merchant_id' IN (SELECT s->>2 FROM financial WHERE mode='risk_rates')),'[]'),
   'payees',coalesce((SELECT jsonb_agg(p ORDER BY p->>0) FROM jsonb_array_elements(inventory->'payees') p WHERE p->>0 IN (SELECT s->>1 FROM financial UNION SELECT payee_id::text FROM residual_adjustments WHERE organization_id=org AND revision_id=target_revision)),'[]'),
   'terms',coalesce((SELECT jsonb_agg(jsonb_build_object('scope',s-6,'term',term,'inherited',CASE WHEN term->>'mode'='follow' OR EXISTS(SELECT 1 FROM residual_allocation_changes c WHERE c.organization_id=org AND c.revision_id=target_revision AND c.schedule_id=(s->>0)::uuid AND c.mode='follow') THEN inherited END) ORDER BY s->>0) FROM financial),'[]')
 ) END;
$$;
--> statement-breakpoint
CREATE FUNCTION residual_dependencies_current(org uuid, target_revision uuid, saved jsonb) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce(residual_month_dependencies(org,target_revision,saved)=residual_month_dependencies(org,target_revision,residual_dependency_snapshot(org,target_revision)),false);
$$;
--> statement-breakpoint
CREATE FUNCTION residual_calculation_current(org uuid, target_revision uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce((SELECT r.calculated_generation=r.generation AND r.calculation_version='residual-955-v1'
   AND residual_dependencies_current(org,target_revision,r.results->'foundationDependencies')
   FROM residual_revisions r WHERE r.organization_id=org AND r.id=target_revision),false);
$$;
--> statement-breakpoint
-- Capturing a schedule is concurrency evidence, but a future version is not a
-- changed effective boundary. The writer's expectedGeneration remains unchanged.
CREATE FUNCTION residual_baseline_changed(org uuid, target_revision uuid, schedule uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce((SELECT b.term_version_id IS DISTINCT FROM (SELECT id FROM residual_effective_term(org,schedule,m.reporting_month))
 FROM residual_term_baselines b JOIN residual_revisions r ON r.id=b.revision_id AND r.organization_id=b.organization_id
 JOIN residual_months m ON m.id=r.month_id
 WHERE b.organization_id=org AND b.revision_id=target_revision AND b.schedule_id=schedule),false);
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION residual_approval_dependencies_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='approved' AND OLD.status='draft' THEN
  PERFORM residual_lock_dependencies(NEW.organization_id);
  IF NOT residual_dependencies_current(NEW.organization_id,NEW.id,NEW.results->'foundationDependencies') THEN
   RAISE EXCEPTION 'Calculation dependencies changed' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
