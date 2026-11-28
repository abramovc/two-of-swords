CREATE TABLE "user_monthly_earnings_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"completed_month" date NOT NULL,
	"total_earnings_cents" bigint NOT NULL,
	"mid_count" integer NOT NULL,
	"source_kind" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_monthly_earnings_first_day_check" CHECK (extract(day from "user_monthly_earnings_snapshots"."completed_month") = 1),
	CONSTRAINT "user_monthly_earnings_nonnegative_check" CHECK ("user_monthly_earnings_snapshots"."total_earnings_cents" >= 0),
	CONSTRAINT "user_monthly_earnings_mids_nonnegative_check" CHECK ("user_monthly_earnings_snapshots"."mid_count" >= 0),
	CONSTRAINT "user_monthly_earnings_source_check" CHECK ("user_monthly_earnings_snapshots"."source_kind" ~ '^[a-z][a-z0-9_]{0,63}$'),
	CONSTRAINT "user_monthly_earnings_revision_check" CHECK ("user_monthly_earnings_snapshots"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "user_monthly_earnings_snapshots" ADD CONSTRAINT "user_monthly_earnings_membership_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_monthly_earnings_org_user_month_uidx" ON "user_monthly_earnings_snapshots" USING btree ("organization_id","user_id","completed_month");