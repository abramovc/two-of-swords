CREATE TABLE "merchant_operational_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"merchant_id" uuid NOT NULL,
	"actor_user_id" uuid,
	"field" text NOT NULL,
	"previous_value" text,
	"next_value" text,
	"previous_reason" text,
	"next_reason" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_operational_history_field_check" CHECK ("merchant_operational_history"."field" in ('status', 'waitingOn', 'assigneeUserId', 'ownerUserId', 'mid'))
);
--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "status" text DEFAULT 'boarding' NOT NULL;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "status_reason" text;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "waiting_on" text DEFAULT 'payline';--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "owner_user_id" uuid;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "assignee_user_id" uuid;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "mid" text;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "operational_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "merchant_operational_history" ADD CONSTRAINT "merchant_operational_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_operational_history" ADD CONSTRAINT "merchant_operational_history_scope_fk" FOREIGN KEY ("merchant_id","organization_id") REFERENCES "public"."merchants"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "merchant_operational_history_record_idx" ON "merchant_operational_history" USING btree ("merchant_id","occurred_at","id");--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_assignee_user_id_users_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_status_reason_check" CHECK (
      ("merchants"."status" in ('boarding', 'live') and "merchants"."status_reason" is null)
      or ("merchants"."status" = 'canceled' and "merchants"."status_reason" is not null and "merchants"."status_reason" in ('Pricing', 'Support', 'Solutions', 'Not boarded', 'Other'))
      or ("merchants"."status" = 'closed' and "merchants"."status_reason" is not null and "merchants"."status_reason" in ('Likely fraud', 'Chargebacks', 'Compliance / risk', 'Processor decision', 'Other'))
    );--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_waiting_on_check" CHECK ("merchants"."waiting_on" is null or "merchants"."waiting_on" in ('payline', 'merchant'));--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_mid_check" CHECK ("merchants"."mid" is null or "merchants"."mid" ~ '^[0-9]{12,}$');--> statement-breakpoint
-- Initialize from an authoritative promotion source, or an unambiguous linked
-- Owner. Unknown legacy ownership remains unset; no transition or time is invented.
WITH source_owner AS (
  SELECT m.id, coalesce(
    (SELECT a.owner_user_id FROM merchant_products p
      JOIN payment_processing_economics_profiles e ON e.merchant_product_id = p.id AND e.organization_id = p.organization_id
      JOIN applications a ON a.id = e.source_application_id AND a.organization_id = e.organization_id
      WHERE p.merchant_id = m.id AND p.organization_id = m.organization_id AND a.merchant_id = m.id),
    (SELECT CASE WHEN count(DISTINCT a.owner_user_id) = 1 THEN min(a.owner_user_id::text)::uuid END
      FROM applications a WHERE a.merchant_id = m.id AND a.organization_id = m.organization_id)
  ) AS owner_id FROM merchants m
)
UPDATE merchants m SET owner_user_id = s.owner_id, assignee_user_id = s.owner_id
FROM source_owner s WHERE m.id = s.id AND s.owner_id IS NOT NULL;
--> statement-breakpoint
-- The Application link is the promotion boundary. This also supports the old
-- promotion writer between schema expansion and application deployment.
CREATE FUNCTION initialize_merchant_responsibility() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.merchant_id IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.merchant_id IS DISTINCT FROM NEW.merchant_id) THEN
    UPDATE merchants SET owner_user_id = NEW.owner_user_id,
      assignee_user_id = coalesce(assignee_user_id, NEW.owner_user_id)
    WHERE id = NEW.merchant_id AND organization_id = NEW.organization_id AND owner_user_id IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER initialize_merchant_responsibility AFTER INSERT OR UPDATE OF merchant_id ON applications
  FOR EACH ROW EXECUTE FUNCTION initialize_merchant_responsibility();
