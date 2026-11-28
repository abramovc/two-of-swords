CREATE TABLE "application_completed_copy_credentials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"signing_ceremony_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_completed_copy_credentials_token_hash_check" CHECK ("application_completed_copy_credentials"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "application_completed_copy_credentials_expiry_check" CHECK ("application_completed_copy_credentials"."expires_at" > "application_completed_copy_credentials"."created_at")
);
--> statement-breakpoint
ALTER TABLE "application_completed_copy_credentials" ADD CONSTRAINT "application_completed_copy_credentials_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_completed_copy_credentials" ADD CONSTRAINT "application_completed_copy_credentials_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_completed_copy_credentials" ADD CONSTRAINT "application_completed_copy_credentials_ceremony_scope_fk" FOREIGN KEY ("signing_ceremony_id","application_id","organization_id") REFERENCES "public"."application_signing_ceremonies"("id","application_id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_completed_copy_credentials_organization_id_idx" ON "application_completed_copy_credentials" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_completed_copy_credentials_application_id_idx" ON "application_completed_copy_credentials" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_completed_copy_credentials_ceremony_scope_idx" ON "application_completed_copy_credentials" USING btree ("signing_ceremony_id","application_id","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_completed_copy_credentials_token_hash_idx" ON "application_completed_copy_credentials" USING btree ("token_hash");--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.application_completed_copy_credential_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(
    NEW.organization_id,
    NEW.application_id,
    NEW.signing_ceremony_id,
    NEW.token_hash,
    NEW.expires_at,
    NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.organization_id,
    OLD.application_id,
    OLD.signing_ceremony_id,
    OLD.token_hash,
    OLD.expires_at,
    OLD.created_at
  ) THEN
    RAISE EXCEPTION 'Completed-copy credential identity and expiry are immutable.';
  END IF;

  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'Revoked completed-copy credentials cannot be reactivated or changed.';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER application_completed_copy_credential_immutable_trigger
BEFORE UPDATE ON application_completed_copy_credentials
FOR EACH ROW EXECUTE FUNCTION public.application_completed_copy_credential_immutable();
