CREATE TABLE "partner_application_access_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"environment" "partner_environment" NOT NULL,
	"organization_id" uuid NOT NULL,
	"caller_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_user_id" uuid,
	"actor_clerk_user_id" text,
	"credential_operation_id" uuid,
	"provider_key_id" text,
	"access_class" text NOT NULL,
	"artifact_version_id" uuid,
	"result" text NOT NULL,
	"policy" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_access_actor_check" CHECK (("partner_application_access_events"."actor_kind" = 'machine' and "partner_application_access_events"."actor_user_id" is null and "partner_application_access_events"."actor_clerk_user_id" is null and "partner_application_access_events"."credential_operation_id" is not null and "partner_application_access_events"."provider_key_id" is not null) or ("partner_application_access_events"."actor_kind" in ('partner_user','platform_inspection') and "partner_application_access_events"."actor_user_id" is not null and "partner_application_access_events"."actor_clerk_user_id" is not null and "partner_application_access_events"."credential_operation_id" is null and "partner_application_access_events"."provider_key_id" is null)),
	CONSTRAINT "partner_access_class_check" CHECK (("partner_application_access_events"."access_class" = 'current_answers' and "partner_application_access_events"."artifact_version_id" is null) or ("partner_application_access_events"."access_class" in ('signed_pdf','esignature_certificate') and "partner_application_access_events"."artifact_version_id" is not null)),
	CONSTRAINT "partner_access_result_policy_check" CHECK ("partner_application_access_events"."result" in ('released','unavailable') and "partner_application_access_events"."policy" = 'partner_application_retrieval:v1')
);
--> statement-breakpoint
ALTER TABLE "partner_application_access_events" ADD CONSTRAINT "partner_application_access_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_access_events" ADD CONSTRAINT "partner_application_access_events_caller_id_partner_callers_id_fk" FOREIGN KEY ("caller_id") REFERENCES "public"."partner_callers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_access_events" ADD CONSTRAINT "partner_application_access_events_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_access_events" ADD CONSTRAINT "partner_application_access_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_access_events" ADD CONSTRAINT "partner_application_access_events_credential_operation_id_partner_credential_operations_id_fk" FOREIGN KEY ("credential_operation_id") REFERENCES "public"."partner_credential_operations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_access_events" ADD CONSTRAINT "partner_application_access_events_artifact_version_id_application_final_artifact_versions_id_fk" FOREIGN KEY ("artifact_version_id") REFERENCES "public"."application_final_artifact_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "partner_access_application_time_idx" ON "partner_application_access_events" USING btree ("application_id","occurred_at");--> statement-breakpoint
CREATE INDEX "partner_access_caller_time_idx" ON "partner_application_access_events" USING btree ("caller_id","occurred_at");--> statement-breakpoint
CREATE FUNCTION guard_partner_application_access_event() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE scoped_binding uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Partner access evidence is append-only';
  END IF;
  SELECT b.id INTO scoped_binding FROM partner_callers c
    JOIN partner_bindings b ON b.id = c.binding_id
    JOIN applications a ON a.id = NEW.application_id
      AND a.organization_id = b.organization_id AND a.created_by_caller_id = c.id
    WHERE c.id = NEW.caller_id AND b.organization_id = NEW.organization_id
      AND b.environment = NEW.environment AND c.enabled AND b.enabled
      AND 'applications:read' = ANY(c.capabilities)
      AND (b.environment = 'sandbox' OR b.production_approved_at IS NOT NULL);
  IF scoped_binding IS NULL THEN RAISE EXCEPTION 'Partner access scope unavailable'; END IF;
  IF NEW.actor_kind = 'machine' THEN
    IF NOT EXISTS (SELECT 1 FROM partner_credential_operations k
      JOIN partner_bindings b ON b.id = scoped_binding
      WHERE k.id = NEW.credential_operation_id AND k.caller_id = NEW.caller_id
        AND k.provider_key_id = NEW.provider_key_id AND k.environment = NEW.environment
        AND k.clerk_issuer = b.clerk_issuer AND k.subject = b.clerk_organization_id
        AND k.state IN ('issued','delivered') AND 'applications:read' = ANY(k.scopes))
    THEN RAISE EXCEPTION 'Partner access credential unavailable'; END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.actor_user_id
      AND u.clerk_user_id = NEW.actor_clerk_user_id)
    THEN RAISE EXCEPTION 'Partner access actor unavailable'; END IF;
    IF NEW.actor_kind = 'partner_user' THEN
      IF NOT EXISTS (SELECT 1 FROM partner_engineer_admissions a
        WHERE a.binding_id = scoped_binding AND a.user_id = NEW.actor_user_id AND a.enabled)
      THEN RAISE EXCEPTION 'Partner access admission unavailable'; END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM partner_inspection_grants g
      JOIN organization_memberships m ON m.user_id = g.actor_user_id
      JOIN organizations o ON o.id = m.organization_id
      WHERE g.caller_id = NEW.caller_id AND g.actor_user_id = NEW.actor_user_id
        AND g.enabled AND m.status = 'active' AND o.slug = 'tennickels-internal')
    THEN RAISE EXCEPTION 'Partner inspection grant unavailable'; END IF;
  END IF;
  IF NEW.artifact_version_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM application_final_artifact_versions v WHERE v.id = NEW.artifact_version_id
      AND v.application_id = NEW.application_id AND v.organization_id = NEW.organization_id)
  THEN RAISE EXCEPTION 'Partner artifact scope unavailable'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER partner_application_access_event_guard
BEFORE INSERT OR UPDATE OR DELETE ON partner_application_access_events
FOR EACH ROW EXECUTE FUNCTION guard_partner_application_access_event();
--> statement-breakpoint
CREATE TRIGGER partner_application_access_event_no_truncate
BEFORE TRUNCATE ON partner_application_access_events
FOR EACH STATEMENT EXECUTE FUNCTION guard_partner_application_access_event();
