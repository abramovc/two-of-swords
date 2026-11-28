CREATE TYPE "public"."partner_capability" AS ENUM('applications:create', 'applications:read', 'applications:handoff:reissue', 'applications:eligible-users:read');--> statement-breakpoint
CREATE TYPE "public"."partner_environment" AS ENUM('sandbox', 'production');--> statement-breakpoint
CREATE TABLE "partner_bindings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"environment" "partner_environment" NOT NULL,
	"clerk_issuer" text NOT NULL,
	"clerk_organization_id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"production_approved_at" timestamp with time zone,
	"production_approved_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_bindings_subject_check" CHECK ("partner_bindings"."clerk_organization_id" ~ '^org_[a-zA-Z0-9]+$'),
	CONSTRAINT "partner_bindings_issuer_check" CHECK ("partner_bindings"."clerk_issuer" ~ '^https://[a-zA-Z0-9.-]+$'),
	CONSTRAINT "partner_bindings_approval_check" CHECK (("partner_bindings"."production_approved_at" is null) = ("partner_bindings"."production_approved_by_user_id" is null))
);
--> statement-breakpoint
CREATE TABLE "partner_callers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"binding_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"capabilities" "partner_capability"[] DEFAULT '{}'::partner_capability[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partner_engineer_admissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"binding_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partner_inspection_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"caller_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "partner_bindings" ADD CONSTRAINT "partner_bindings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_bindings" ADD CONSTRAINT "partner_bindings_production_approved_by_user_id_users_id_fk" FOREIGN KEY ("production_approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_callers" ADD CONSTRAINT "partner_callers_binding_id_partner_bindings_id_fk" FOREIGN KEY ("binding_id") REFERENCES "public"."partner_bindings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_engineer_admissions" ADD CONSTRAINT "partner_engineer_admissions_binding_id_partner_bindings_id_fk" FOREIGN KEY ("binding_id") REFERENCES "public"."partner_bindings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_engineer_admissions" ADD CONSTRAINT "partner_engineer_admissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_inspection_grants" ADD CONSTRAINT "partner_inspection_grants_caller_id_partner_callers_id_fk" FOREIGN KEY ("caller_id") REFERENCES "public"."partner_callers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_inspection_grants" ADD CONSTRAINT "partner_inspection_grants_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "partner_bindings_provider_scope_idx" ON "partner_bindings" USING btree ("environment","clerk_issuer","clerk_organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_bindings_tenant_scope_idx" ON "partner_bindings" USING btree ("environment","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_engineer_admissions_scope_idx" ON "partner_engineer_admissions" USING btree ("binding_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_inspection_grants_actor_target_idx" ON "partner_inspection_grants" USING btree ("actor_user_id","caller_id");--> statement-breakpoint
-- Stable identities cannot be rebound by an update. Disable and create a new
-- identity instead; credential replacement keeps the original caller ID.
CREATE FUNCTION partner_authority_identity_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Partner authority identity is immutable';
  END IF;
  IF TG_TABLE_NAME = 'partner_bindings' THEN
    IF (NEW.environment, NEW.clerk_issuer, NEW.clerk_organization_id, NEW.organization_id)
       IS DISTINCT FROM (OLD.environment, OLD.clerk_issuer, OLD.clerk_organization_id, OLD.organization_id) THEN
      RAISE EXCEPTION 'Partner binding scope is immutable';
    END IF;
  ELSIF TG_TABLE_NAME = 'partner_callers' THEN
    IF NEW.binding_id IS DISTINCT FROM OLD.binding_id THEN
      RAISE EXCEPTION 'Partner caller binding is immutable';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER partner_binding_identity_immutable BEFORE UPDATE ON partner_bindings
FOR EACH ROW EXECUTE FUNCTION partner_authority_identity_immutable();
--> statement-breakpoint
CREATE TRIGGER partner_caller_identity_immutable BEFORE UPDATE ON partner_callers
FOR EACH ROW EXECUTE FUNCTION partner_authority_identity_immutable();
