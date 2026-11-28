CREATE TABLE "partner_api_rate_counters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"environment" "partner_environment" NOT NULL,
	"organization_id" uuid NOT NULL,
	"caller_id" uuid NOT NULL,
	"operation" text NOT NULL,
	"window_started_at" timestamp with time zone NOT NULL,
	"attempts" integer NOT NULL,
	CONSTRAINT "partner_api_rate_operation_check" CHECK ("partner_api_rate_counters"."operation" in ('create', 'read')),
	CONSTRAINT "partner_api_rate_attempts_check" CHECK ("partner_api_rate_counters"."attempts" between 1 and 121)
);
--> statement-breakpoint
CREATE TABLE "partner_application_create_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"environment" "partner_environment" NOT NULL,
	"organization_id" uuid NOT NULL,
	"caller_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"normalization_version" integer NOT NULL,
	"original_intent" jsonb NOT NULL,
	"encrypted_payload" jsonb NOT NULL,
	"encryption_key_id" text NOT NULL,
	"encryption_version" integer NOT NULL,
	"resolved_pricing" jsonb NOT NULL,
	"application_id" uuid NOT NULL,
	"initial_link_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_create_version_check" CHECK ("partner_application_create_receipts"."normalization_version" = 1 and "partner_application_create_receipts"."encryption_version" = 1),
	CONSTRAINT "partner_create_json_check" CHECK (jsonb_typeof("partner_application_create_receipts"."original_intent") = 'object' and jsonb_typeof("partner_application_create_receipts"."resolved_pricing") = 'object' and jsonb_typeof("partner_application_create_receipts"."encrypted_payload") = 'object')
);
--> statement-breakpoint
ALTER TABLE "partner_api_rate_counters" ADD CONSTRAINT "partner_api_rate_counters_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_api_rate_counters" ADD CONSTRAINT "partner_api_rate_counters_caller_id_partner_callers_id_fk" FOREIGN KEY ("caller_id") REFERENCES "public"."partner_callers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_create_receipts" ADD CONSTRAINT "partner_application_create_receipts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_create_receipts" ADD CONSTRAINT "partner_application_create_receipts_caller_id_partner_callers_id_fk" FOREIGN KEY ("caller_id") REFERENCES "public"."partner_callers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_create_receipts" ADD CONSTRAINT "partner_application_create_receipts_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_application_create_receipts" ADD CONSTRAINT "partner_application_create_receipts_initial_link_id_individual_packet_completion_links_id_fk" FOREIGN KEY ("initial_link_id") REFERENCES "public"."individual_packet_completion_links"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "partner_api_rate_scope_idx" ON "partner_api_rate_counters" USING btree ("environment","organization_id","caller_id","operation");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_create_identity_idx" ON "partner_application_create_receipts" USING btree ("environment","organization_id","caller_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_create_application_idx" ON "partner_application_create_receipts" USING btree ("application_id");--> statement-breakpoint
-- Receipt identities are permanent. No Application deletion or ordinary update
-- may turn a completed request into a second create. A future key-maintenance
-- operation needs its own reviewed migration; retain the existing key meanwhile.
CREATE FUNCTION guard_partner_application_create_receipt() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Partner create receipt is immutable';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM partner_callers c JOIN partner_bindings b ON b.id = c.binding_id
    JOIN applications a ON a.id = NEW.application_id AND a.organization_id = b.organization_id
    JOIN individual_packet_completion_links l ON l.id = NEW.initial_link_id
      AND l.application_id = a.id AND l.organization_id = a.organization_id
    JOIN public_submission_sessions s ON s.individual_packet_completion_link_id = l.id
      AND s.organization_id = a.organization_id AND s.initialized_by_caller_id = c.id
    WHERE c.id = NEW.caller_id AND b.environment = NEW.environment
      AND b.organization_id = NEW.organization_id AND a.created_by_caller_id = c.id
      AND a.created_by_user_id IS NULL AND l.created_by_caller_id = c.id
      AND l.created_by_user_id IS NULL AND s.status = 'initialized'
      AND a.status = 'draft' AND a.archived_at IS NULL
      AND l.status = 'active' AND l.revoked_at IS NULL AND l.token_expires_at > clock_timestamp()
      AND l.setup_snapshot -> 'applicationAccessContractVersion' = '1'::jsonb
      AND l.setup_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
  ) THEN
    RAISE EXCEPTION 'Partner create receipt lineage unavailable';
  END IF;
  IF NEW.original_intent -> 'version' IS DISTINCT FROM '1'::jsonb
    OR jsonb_typeof(NEW.original_intent -> 'merchantData') IS DISTINCT FROM 'object'
    OR (NEW.original_intent -> 'merchantData') ?| ARRAY['owner_ssn','owner_date_of_birth','bank_name','bank_account_type','bank_routing_number','bank_account_number']
    OR NEW.encrypted_payload ->> 'algorithm' IS DISTINCT FROM 'aes-256-gcm'
    OR NEW.encryption_key_id <> 'public_form_sensitive_data_key_v1'
    OR NEW.resolved_pricing ->> 'pricingContract' IS DISTINCT FROM 'fiserv_v3'
    OR NEW.resolved_pricing ->> 'pricingRevision' IS DISTINCT FROM 'four_model_v1'
  THEN
    RAISE EXCEPTION 'Partner create receipt contract unavailable';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER partner_application_create_receipt_guard
BEFORE INSERT OR UPDATE OR DELETE ON partner_application_create_receipts
FOR EACH ROW EXECUTE FUNCTION guard_partner_application_create_receipt();
