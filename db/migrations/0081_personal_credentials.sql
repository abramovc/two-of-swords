CREATE TABLE "partner_personal_grant_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"actor_user_id" uuid,
	"action" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partner_personal_grants" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"approved_at" timestamp with time zone,
	"approved_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_personal_grant_pair" CHECK (("partner_personal_grants"."approved_at" is null) = ("partner_personal_grants"."approved_by_user_id" is null))
);
--> statement-breakpoint
CREATE TABLE "partner_personal_integrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_principal_id" uuid NOT NULL,
	"environment" "partner_environment" NOT NULL,
	"clerk_issuer" text NOT NULL,
	"correlation_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"state" text DEFAULT 'reserved' NOT NULL,
	"caller_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_personal_state_check" CHECK ("partner_personal_integrations"."state" in ('reserved', 'pending', 'ready')),
	CONSTRAINT "partner_personal_ready_check" CHECK (("partner_personal_integrations"."state" = 'ready') = ("partner_personal_integrations"."caller_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "partner_principals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_issuer" text NOT NULL,
	"source_user_id" uuid NOT NULL,
	"source_clerk_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partner_service_nonces" (
	"nonce" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "partner_credential_operations" DROP CONSTRAINT "partner_credential_revoke_check";--> statement-breakpoint
ALTER TABLE "partner_credential_operations" ALTER COLUMN "actor_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "partner_credential_operations" ADD COLUMN "actor_principal_id" uuid;--> statement-breakpoint
ALTER TABLE "partner_credential_operations" ADD COLUMN "revoked_by_principal_id" uuid;--> statement-breakpoint
ALTER TABLE "partner_personal_grant_events" ADD CONSTRAINT "partner_personal_grant_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_personal_grant_events" ADD CONSTRAINT "partner_personal_grant_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_personal_grants" ADD CONSTRAINT "partner_personal_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_personal_grants" ADD CONSTRAINT "partner_personal_grants_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_personal_integrations" ADD CONSTRAINT "partner_personal_integrations_owner_principal_id_partner_principals_id_fk" FOREIGN KEY ("owner_principal_id") REFERENCES "public"."partner_principals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_personal_integrations" ADD CONSTRAINT "partner_personal_integrations_caller_id_partner_callers_id_fk" FOREIGN KEY ("caller_id") REFERENCES "public"."partner_callers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "partner_personal_owner_idx" ON "partner_personal_integrations" USING btree ("owner_principal_id","environment","clerk_issuer");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_personal_caller_idx" ON "partner_personal_integrations" USING btree ("caller_id");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_principals_source_idx" ON "partner_principals" USING btree ("source_issuer","source_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_principals_subject_idx" ON "partner_principals" USING btree ("source_issuer","source_clerk_user_id");--> statement-breakpoint
ALTER TABLE "partner_credential_operations" ADD CONSTRAINT "partner_credential_operations_actor_principal_id_partner_principals_id_fk" FOREIGN KEY ("actor_principal_id") REFERENCES "public"."partner_principals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_credential_operations" ADD CONSTRAINT "partner_credential_operations_revoked_by_principal_id_partner_principals_id_fk" FOREIGN KEY ("revoked_by_principal_id") REFERENCES "public"."partner_principals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_credential_operations" ADD CONSTRAINT "partner_credential_actor_check" CHECK (num_nonnulls("partner_credential_operations"."actor_user_id", "partner_credential_operations"."actor_principal_id") = 1);--> statement-breakpoint
ALTER TABLE "partner_credential_operations" ADD CONSTRAINT "partner_credential_revoke_check" CHECK (num_nonnulls("partner_credential_operations"."revoked_by_user_id", "partner_credential_operations"."revoked_by_principal_id") = case when "partner_credential_operations"."revoke_requested_at" is null then 0 else 1 end
    and ("partner_credential_operations"."state" not in ('revoking', 'revoked') or "partner_credential_operations"."revoke_requested_at" is not null)
    and ("partner_credential_operations"."state" <> 'revoked' or "partner_credential_operations"."revoked_at" is not null));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION partner_credential_operation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Credential evidence must be retained';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'reserved' OR NEW.provider_key_id IS NOT NULL OR NEW.delivered_at IS NOT NULL
      OR NEW.revoke_requested_at IS NOT NULL OR NEW.revoked_by_user_id IS NOT NULL OR NEW.revoked_by_principal_id IS NOT NULL OR NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'Credential operation must start reserved';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM partner_callers c JOIN partner_bindings b ON b.id = c.binding_id
      LEFT JOIN users u ON u.id = NEW.actor_user_id
      LEFT JOIN partner_principals p ON p.id = NEW.actor_principal_id
      WHERE c.id = NEW.caller_id AND b.environment = NEW.environment AND b.clerk_issuer = NEW.clerk_issuer
        AND b.clerk_organization_id = NEW.subject AND
        ((NEW.actor_user_id IS NOT NULL AND u.clerk_user_id = NEW.clerk_actor_id) OR
         (NEW.actor_principal_id IS NOT NULL AND p.source_clerk_user_id = NEW.clerk_actor_id))) THEN
      RAISE EXCEPTION 'Credential scope mismatch';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.caller_id, NEW.actor_user_id, NEW.actor_principal_id, NEW.clerk_actor_id, NEW.environment, NEW.clerk_issuer,
      NEW.subject, NEW.scopes, NEW.predecessor_key_id, NEW.created_at)
    IS DISTINCT FROM (OLD.id, OLD.caller_id, OLD.actor_user_id, OLD.actor_principal_id, OLD.clerk_actor_id, OLD.environment, OLD.clerk_issuer,
      OLD.subject, OLD.scopes, OLD.predecessor_key_id, OLD.created_at)
    OR (OLD.provider_key_id IS NOT NULL AND NEW.provider_key_id IS DISTINCT FROM OLD.provider_key_id)
    OR (OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at)
    OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at)
    OR (OLD.revoke_requested_at IS NOT NULL AND NEW.revoke_requested_at IS DISTINCT FROM OLD.revoke_requested_at)
    OR (OLD.revoked_by_user_id IS NOT NULL AND NEW.revoked_by_user_id IS DISTINCT FROM OLD.revoked_by_user_id) THEN
    RAISE EXCEPTION 'Credential evidence attribution is immutable';
  END IF;
  IF OLD.revoked_by_principal_id IS NOT NULL AND NEW.revoked_by_principal_id IS DISTINCT FROM OLD.revoked_by_principal_id THEN
    RAISE EXCEPTION 'Credential evidence attribution is immutable';
  END IF;
  IF NOT (NEW.state = OLD.state
    OR (OLD.state = 'reserved' AND NEW.state IN ('pending', 'abandoned'))
    OR (OLD.state = 'pending' AND NEW.state IN ('issued', 'revoking', 'abandoned'))
    OR (OLD.state = 'issued' AND NEW.state IN ('delivered', 'revoking'))
    OR (OLD.state = 'delivered' AND NEW.state = 'revoking')
    OR (OLD.state = 'revoking' AND NEW.state = 'revoked')) THEN
    RAISE EXCEPTION 'Invalid credential transition';
  END IF;
  RETURN NEW;
END;
$$;

--> statement-breakpoint
CREATE FUNCTION partner_personal_identity_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Personal ownership evidence must be retained'; END IF;
  IF TG_TABLE_NAME = 'partner_principals' THEN
    IF (NEW.id, NEW.source_issuer, NEW.source_user_id, NEW.source_clerk_user_id, NEW.created_at)
      IS DISTINCT FROM (OLD.id, OLD.source_issuer, OLD.source_user_id, OLD.source_clerk_user_id, OLD.created_at)
      THEN RAISE EXCEPTION 'Principal identity is immutable'; END IF;
  ELSE
    IF TG_OP = 'INSERT' AND (NEW.state <> 'reserved' OR NEW.caller_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Personal integration must start reserved';
    END IF;
    IF TG_OP = 'UPDATE' AND ((NEW.id, NEW.owner_principal_id, NEW.environment, NEW.clerk_issuer, NEW.correlation_id, NEW.created_at)
      IS DISTINCT FROM (OLD.id, OLD.owner_principal_id, OLD.environment, OLD.clerk_issuer, OLD.correlation_id, OLD.created_at)
      OR (OLD.caller_id IS NOT NULL AND NEW.caller_id IS DISTINCT FROM OLD.caller_id)
      OR NOT (NEW.state = OLD.state OR (OLD.state = 'reserved' AND NEW.state = 'pending') OR (OLD.state = 'pending' AND NEW.state IN ('reserved','ready'))))
      THEN RAISE EXCEPTION 'Personal integration identity is immutable'; END IF;
    IF NEW.caller_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM partner_callers c JOIN partner_bindings b ON b.id = c.binding_id
      WHERE c.id = NEW.caller_id AND b.environment = NEW.environment AND b.clerk_issuer = NEW.clerk_issuer)
      THEN RAISE EXCEPTION 'Personal integration scope mismatch'; END IF;
  END IF;
  RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER partner_principal_identity_guard BEFORE UPDATE OR DELETE ON partner_principals
FOR EACH ROW EXECUTE FUNCTION partner_personal_identity_guard();
--> statement-breakpoint
CREATE TRIGGER partner_personal_integration_guard BEFORE INSERT OR UPDATE OR DELETE ON partner_personal_integrations
FOR EACH ROW EXECUTE FUNCTION partner_personal_identity_guard();
--> statement-breakpoint
CREATE FUNCTION partner_personal_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Approval evidence must be retained'; END; $$;
--> statement-breakpoint
CREATE TRIGGER partner_personal_event_guard BEFORE UPDATE OR DELETE ON partner_personal_grant_events
FOR EACH ROW EXECUTE FUNCTION partner_personal_event_guard();
--> statement-breakpoint
CREATE FUNCTION partner_personal_disable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'disabled' AND OLD.status <> 'disabled' AND EXISTS
    (SELECT 1 FROM organizations WHERE id = NEW.organization_id AND slug = 'tennickels-internal') THEN
    UPDATE partner_personal_grants SET approved_at = NULL, approved_by_user_id = NULL, updated_at = now()
      WHERE user_id = NEW.user_id;
    UPDATE partner_bindings b SET production_approved_at = NULL, production_approved_by_user_id = NULL, updated_at = now()
      FROM partner_callers c JOIN partner_personal_integrations i ON i.caller_id = c.id
      JOIN partner_principals p ON p.id = i.owner_principal_id
      WHERE b.id = c.binding_id AND b.environment = 'production' AND p.source_user_id = NEW.user_id
        AND p.source_clerk_user_id = (SELECT clerk_user_id FROM users WHERE id = NEW.user_id)
        AND p.source_issuer = b.clerk_issuer;
    INSERT INTO partner_personal_grant_events(user_id, action) VALUES(NEW.user_id, 'account_disabled');
  END IF;
  RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER partner_personal_disable AFTER UPDATE OF status ON organization_memberships
FOR EACH ROW EXECUTE FUNCTION partner_personal_disable();
