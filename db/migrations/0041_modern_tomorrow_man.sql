CREATE TABLE "completed_month_economic_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"completed_month" date NOT NULL,
	"monthly_recurring_revenue_cents" bigint NOT NULL,
	"mid_count" integer NOT NULL,
	"gross_processing_volume_cents" bigint,
	"source_kind" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "completed_month_economic_snapshots_first_day_check" CHECK (extract(day from "completed_month_economic_snapshots"."completed_month") = 1),
	CONSTRAINT "completed_month_economic_snapshots_mrr_nonnegative_check" CHECK ("completed_month_economic_snapshots"."monthly_recurring_revenue_cents" >= 0),
	CONSTRAINT "completed_month_economic_snapshots_mid_count_nonnegative_check" CHECK ("completed_month_economic_snapshots"."mid_count" >= 0),
	CONSTRAINT "completed_month_economic_snapshots_gpv_nonnegative_check" CHECK ("completed_month_economic_snapshots"."gross_processing_volume_cents" is null or "completed_month_economic_snapshots"."gross_processing_volume_cents" >= 0),
	CONSTRAINT "completed_month_economic_snapshots_source_kind_check" CHECK ("completed_month_economic_snapshots"."source_kind" ~ '^[a-z][a-z0-9_]{0,63}$'),
	CONSTRAINT "completed_month_economic_snapshots_revision_positive_check" CHECK ("completed_month_economic_snapshots"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "completed_month_economic_snapshots" ADD CONSTRAINT "completed_month_economic_snapshots_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "completed_month_economic_snapshots_org_month_uidx" ON "completed_month_economic_snapshots" USING btree ("organization_id","completed_month");