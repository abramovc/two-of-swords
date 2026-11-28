CREATE TABLE "partner_credential_operations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"caller_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"clerk_actor_id" text NOT NULL,
	"environment" "partner_environment" NOT NULL,
	"clerk_issuer" text NOT NULL,
	"subject" text NOT NULL,
	"scopes" "partner_capability"[] NOT NULL,
	"predecessor_key_id" text,
	"provider_key_id" text,
	"state" text DEFAULT 'reserved' NOT NULL,
	"delivered_at" timestamp with time zone,
	"revoke_requested_at" timestamp with time zone,
	"revoked_by_user_id" uuid,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_credential_state_check" CHECK ("partner_credential_operations"."state" in ('reserved', 'pending', 'abandoned', 'issued', 'delivered', 'revoking', 'revoked')),
	CONSTRAINT "partner_credential_key_check" CHECK (("partner_credential_operations"."state" in ('reserved', 'pending', 'abandoned') and "partner_credential_operations"."provider_key_id" is null) or ("partner_credential_operations"."state" not in ('reserved', 'pending', 'abandoned') and "partner_credential_operations"."provider_key_id" is not null)),
	CONSTRAINT "partner_credential_delivery_check" CHECK ("partner_credential_operations"."state" <> 'delivered' or "partner_credential_operations"."delivered_at" is not null),
	CONSTRAINT "partner_credential_revoke_check" CHECK (("partner_credential_operations"."revoked_by_user_id" is null) = ("partner_credential_operations"."revoke_requested_at" is null)
    and ("partner_credential_operations"."state" not in ('revoking', 'revoked') or "partner_credential_operations"."revoked_by_user_id" is not null)
    and ("partner_credential_operations"."state" <> 'revoked' or "partner_credential_operations"."revoked_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "partner_credential_operations" ADD CONSTRAINT "partner_credential_operations_caller_id_partner_callers_id_fk" FOREIGN KEY ("caller_id") REFERENCES "public"."partner_callers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_credential_operations" ADD CONSTRAINT "partner_credential_operations_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_credential_operations" ADD CONSTRAINT "partner_credential_operations_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "partner_credential_provider_key_idx" ON "partner_credential_operations" USING btree ("clerk_issuer","provider_key_id");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_credential_unresolved_idx" ON "partner_credential_operations" USING btree ("caller_id") WHERE "partner_credential_operations"."delivered_at" is null and "partner_credential_operations"."state" not in ('revoked', 'abandoned');--> statement-breakpoint
CREATE INDEX "partner_credential_caller_created_idx" ON "partner_credential_operations" USING btree ("caller_id","created_at");
--> statement-breakpoint
-- Preserve nonsecret security/retry evidence, immutable scope and one-way outcomes.
CREATE FUNCTION partner_credential_operation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Credential evidence must be retained';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'reserved' OR NEW.provider_key_id IS NOT NULL OR NEW.delivered_at IS NOT NULL
      OR NEW.revoke_requested_at IS NOT NULL OR NEW.revoked_by_user_id IS NOT NULL OR NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'Credential operation must start reserved';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM partner_callers c JOIN partner_bindings b ON b.id = c.binding_id
      JOIN users u ON u.id = NEW.actor_user_id
      WHERE c.id = NEW.caller_id AND b.environment = NEW.environment AND b.clerk_issuer = NEW.clerk_issuer
        AND b.clerk_organization_id = NEW.subject AND u.clerk_user_id = NEW.clerk_actor_id) THEN
      RAISE EXCEPTION 'Credential scope mismatch';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.caller_id, NEW.actor_user_id, NEW.clerk_actor_id, NEW.environment, NEW.clerk_issuer,
      NEW.subject, NEW.scopes, NEW.predecessor_key_id, NEW.created_at)
    IS DISTINCT FROM (OLD.id, OLD.caller_id, OLD.actor_user_id, OLD.clerk_actor_id, OLD.environment, OLD.clerk_issuer,
      OLD.subject, OLD.scopes, OLD.predecessor_key_id, OLD.created_at)
    OR (OLD.provider_key_id IS NOT NULL AND NEW.provider_key_id IS DISTINCT FROM OLD.provider_key_id)
    OR (OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at)
    OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at)
    OR (OLD.revoke_requested_at IS NOT NULL AND NEW.revoke_requested_at IS DISTINCT FROM OLD.revoke_requested_at)
    OR (OLD.revoked_by_user_id IS NOT NULL AND NEW.revoked_by_user_id IS DISTINCT FROM OLD.revoked_by_user_id) THEN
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
CREATE TRIGGER partner_credential_operation_guard BEFORE INSERT OR UPDATE OR DELETE ON partner_credential_operations
FOR EACH ROW EXECUTE FUNCTION partner_credential_operation_guard();
