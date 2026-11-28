CREATE TABLE "merchant_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"merchant_id" uuid NOT NULL,
	"product_type" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_products_product_type_check" CHECK ("merchant_products"."product_type" = 'payment_processing')
);
--> statement-breakpoint
CREATE TABLE "payment_processing_economics_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"merchant_product_id" uuid NOT NULL,
	"source_application_id" uuid NOT NULL,
	"rules_version" text NOT NULL,
	"processor" text NOT NULL,
	"other_processor_name" text,
	"risk_type" text NOT NULL,
	"approved_monthly_processing_volume_cents" bigint NOT NULL,
	"basis_points" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_processing_economics_profiles_rules_version_check" CHECK ("payment_processing_economics_profiles"."rules_version" = 'payment_processing_economics_v1'),
	CONSTRAINT "payment_processing_economics_profiles_processor_check" CHECK ("payment_processing_economics_profiles"."processor" in ('nexio', 'maverick', 'nuvei', 'ems', 'cardconnect', 'fiserv', 'other')),
	CONSTRAINT "payment_processing_economics_profiles_other_processor_name_check" CHECK ((
        ("payment_processing_economics_profiles"."processor" = 'other'
          and nullif(btrim("payment_processing_economics_profiles"."other_processor_name"), '') is not null)
        or
        ("payment_processing_economics_profiles"."processor" <> 'other'
          and "payment_processing_economics_profiles"."other_processor_name" is null)
      )),
	CONSTRAINT "payment_processing_economics_profiles_risk_type_check" CHECK ("payment_processing_economics_profiles"."risk_type" in ('low', 'moderate', 'high')),
	CONSTRAINT "payment_processing_economics_profiles_volume_check" CHECK ("payment_processing_economics_profiles"."approved_monthly_processing_volume_cents" > 0),
	CONSTRAINT "payment_processing_economics_profiles_basis_points_check" CHECK ("payment_processing_economics_profiles"."basis_points" > 0),
	CONSTRAINT "payment_processing_economics_profiles_high_risk_basis_points_check" CHECK ((
        "payment_processing_economics_profiles"."risk_type" <> 'high'
        or "payment_processing_economics_profiles"."basis_points" > case "payment_processing_economics_profiles"."processor"
          when 'nexio' then 6
          when 'maverick' then 30
          when 'nuvei' then 30
          when 'ems' then 20
          when 'cardconnect' then 2
          when 'fiserv' then 2
          when 'other' then 30
        end
      ))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "merchants_id_organization_scope_idx" ON "merchants" USING btree ("id","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "merchant_products_id_organization_scope_idx" ON "merchant_products" USING btree ("id","organization_id");--> statement-breakpoint
ALTER TABLE "merchant_products" ADD CONSTRAINT "merchant_products_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_products" ADD CONSTRAINT "merchant_products_merchant_scope_fk" FOREIGN KEY ("merchant_id","organization_id") REFERENCES "public"."merchants"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_processing_economics_profiles" ADD CONSTRAINT "payment_processing_economics_profiles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_processing_economics_profiles" ADD CONSTRAINT "payment_processing_economics_profiles_product_scope_fk" FOREIGN KEY ("merchant_product_id","organization_id") REFERENCES "public"."merchant_products"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_processing_economics_profiles" ADD CONSTRAINT "payment_processing_economics_profiles_source_application_scope_fk" FOREIGN KEY ("source_application_id","organization_id") REFERENCES "public"."applications"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "merchant_products_organization_id_idx" ON "merchant_products" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "merchant_products_merchant_product_type_idx" ON "merchant_products" USING btree ("merchant_id","product_type");--> statement-breakpoint
CREATE INDEX "payment_processing_economics_profiles_organization_id_idx" ON "payment_processing_economics_profiles" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_processing_economics_profiles_product_id_idx" ON "payment_processing_economics_profiles" USING btree ("merchant_product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_processing_economics_profiles_source_application_id_idx" ON "payment_processing_economics_profiles" USING btree ("source_application_id");
