CREATE TABLE "account_crosswalks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"namespace" text NOT NULL,
	"identifier" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_crosswalks_values_check" CHECK (length("account_crosswalks"."namespace") > 0 and length("account_crosswalks"."identifier") > 0 and "account_crosswalks"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "earnings_payees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"phone" text,
	"business_name" text,
	"user_id" uuid,
	"user_link_evidence" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "earnings_payees_values_check" CHECK ("earnings_payees"."kind" in ('agent','referral') and length(trim("earnings_payees"."name")) > 0 and (("earnings_payees"."user_id" is null) = ("earnings_payees"."user_link_evidence" is null)))
);
--> statement-breakpoint
CREATE TABLE "merchant_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"merchant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"kind" text NOT NULL,
	"namespace" text NOT NULL,
	"identifier" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"evidence" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_accounts_values_check" CHECK ("merchant_accounts"."kind" in ('processor','gateway') and length("merchant_accounts"."provider") > 0 and length("merchant_accounts"."namespace") > 0 and length("merchant_accounts"."identifier") > 0 and "merchant_accounts"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "residual_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"payee_id" uuid NOT NULL,
	"merchant_id" uuid NOT NULL,
	"cents" bigint NOT NULL,
	"reason" text NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_adjustment_reason_check" CHECK (length(trim("residual_adjustments"."reason")) > 0)
);
--> statement-breakpoint
CREATE TABLE "residual_allocation_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"schedule_id" uuid NOT NULL,
	"replaces_term_version_id" uuid,
	"intent" text NOT NULL,
	"effective_month" date NOT NULL,
	"mode" text NOT NULL,
	"basis" text NOT NULL,
	"rate" numeric,
	"low_rate" numeric,
	"moderate_rate" numeric,
	"high_rate" numeric,
	"monthly_cents" bigint,
	"reason" text NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_allocation_values_check" CHECK ("residual_allocation_changes"."intent" in ('month_only','recurring') and extract(day from "residual_allocation_changes"."effective_month") = 1 and length(trim("residual_allocation_changes"."reason")) > 0)
);
--> statement-breakpoint
CREATE TABLE "residual_artifacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"month_id" uuid,
	"payee_id" uuid,
	"revision_id" uuid,
	"term_version_id" uuid,
	"schedule_id" uuid,
	"kind" text NOT NULL,
	"input_generation" integer,
	"actor_user_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"storage_key" text NOT NULL,
	"checksum" text NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"manifest" jsonb,
	"committed_at" timestamp with time zone,
	"cleanup_confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_artifact_owner_check" CHECK (("residual_artifacts"."kind" = 'original' and "residual_artifacts"."month_id" is not null and "residual_artifacts"."payee_id" is null and "residual_artifacts"."revision_id" is null and "residual_artifacts"."term_version_id" is null and "residual_artifacts"."schedule_id" is null) or ("residual_artifacts"."kind" = 'package' and "residual_artifacts"."month_id" is not null and "residual_artifacts"."revision_id" is not null and "residual_artifacts"."payee_id" is null and "residual_artifacts"."term_version_id" is null and "residual_artifacts"."schedule_id" is null) or ("residual_artifacts"."kind" = 'agreement' and "residual_artifacts"."payee_id" is not null and "residual_artifacts"."month_id" is null and "residual_artifacts"."revision_id" is null and (("residual_artifacts"."term_version_id" is null) = ("residual_artifacts"."schedule_id" is null)))),
	CONSTRAINT "residual_artifact_state_check" CHECK ("residual_artifacts"."status" in ('pending','committed','abandoned') and (("residual_artifacts"."status" = 'committed') = ("residual_artifacts"."committed_at" is not null)) and ("residual_artifacts"."cleanup_confirmed_at" is null or "residual_artifacts"."status" = 'abandoned') and "residual_artifacts"."checksum" ~ '^[a-f0-9]{64}$' and "residual_artifacts"."size_bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "residual_contributions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"coordinate" text NOT NULL,
	"adapter_version" text NOT NULL,
	"account_id" uuid,
	"merchant_id" uuid,
	"raw_identifiers" jsonb NOT NULL,
	"source_period" jsonb,
	"raw_amount" text,
	"amount" numeric,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_contribution_values_check" CHECK (("residual_contributions"."account_id" is null or "residual_contributions"."merchant_id" is not null) and ("residual_contributions"."amount" is null or "residual_contributions"."amount"::text not in ('NaN','Infinity','-Infinity')))
);
--> statement-breakpoint
CREATE TABLE "residual_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"contribution_id" uuid,
	"source_id" uuid,
	"kind" text NOT NULL,
	"reason" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_decision_values_check" CHECK ("residual_decisions"."kind" in ('amount','allocation','no_residual','exclude') and length(trim("residual_decisions"."reason")) > 0)
);
--> statement-breakpoint
CREATE TABLE "residual_history_supersessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"month_id" uuid NOT NULL,
	"user_id" uuid,
	"company_snapshot_id" uuid,
	"user_snapshot_id" uuid,
	"snapshot_revision" integer,
	CONSTRAINT "residual_supersession_values_check" CHECK (("residual_history_supersessions"."user_id" is null and "residual_history_supersessions"."user_snapshot_id" is null or "residual_history_supersessions"."user_id" is not null and "residual_history_supersessions"."company_snapshot_id" is null) and (("residual_history_supersessions"."company_snapshot_id" is null and "residual_history_supersessions"."user_snapshot_id" is null and "residual_history_supersessions"."snapshot_revision" is null) or (("residual_history_supersessions"."company_snapshot_id" is not null or "residual_history_supersessions"."user_snapshot_id" is not null) and "residual_history_supersessions"."snapshot_revision" > 0)))
);
--> statement-breakpoint
CREATE TABLE "residual_months" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"reporting_month" date NOT NULL,
	"published_revision_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_month_first_day" CHECK (extract(day from "residual_months"."reporting_month") = 1)
);
--> statement-breakpoint
CREATE TABLE "residual_mutation_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"operation" text NOT NULL,
	"input" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "residual_recipient_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"payee_id" uuid NOT NULL,
	"precise_amount" numeric,
	"rounded_cents" bigint,
	"availability" text NOT NULL,
	"detail" jsonb NOT NULL,
	CONSTRAINT "residual_result_values_check" CHECK ("residual_recipient_results"."availability" in ('known','partial','unavailable','excluded') and (("residual_recipient_results"."precise_amount" is null and "residual_recipient_results"."rounded_cents" is null and "residual_recipient_results"."availability" in ('unavailable','excluded')) or ("residual_recipient_results"."precise_amount" is not null and "residual_recipient_results"."precise_amount"::text not in ('NaN','Infinity','-Infinity') and "residual_recipient_results"."rounded_cents" is not null and "residual_recipient_results"."rounded_cents" = round("residual_recipient_results"."precise_amount" * 100) and "residual_recipient_results"."availability" in ('known','partial'))))
);
--> statement-breakpoint
CREATE TABLE "residual_report_definitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"report_scope" text NOT NULL,
	"version" integer NOT NULL,
	"role" text NOT NULL,
	"format" text NOT NULL,
	"mapping" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_report_values_check" CHECK ("residual_report_definitions"."version" > 0 and "residual_report_definitions"."role" in ('revenue','reference','comparison') and "residual_report_definitions"."format" in ('csv','xlsx','xls') and length("residual_report_definitions"."provider") > 0 and length("residual_report_definitions"."report_scope") > 0)
);
--> statement-breakpoint
CREATE TABLE "residual_revision_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"definition_id" uuid NOT NULL,
	"report_scope" text NOT NULL,
	"selected" boolean DEFAULT true NOT NULL,
	"artifact_id" uuid,
	"replaces_source_id" uuid,
	"disposition" text DEFAULT 'awaiting' NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_source_state_check" CHECK ("residual_revision_sources"."disposition" in ('awaiting','attention','ready','excluded') and ("residual_revision_sources"."disposition" <> 'ready' or "residual_revision_sources"."artifact_id" is not null) and ("residual_revision_sources"."disposition" <> 'excluded' or length(trim("residual_revision_sources"."reason")) > 0 and "residual_revision_sources"."reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "residual_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"month_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"parent_approved_revision_id" uuid,
	"status" text DEFAULT 'draft' NOT NULL,
	"generation" integer DEFAULT 0 NOT NULL,
	"calculated_generation" integer,
	"calculation_version" text,
	"results" jsonb,
	"package_artifact_id" uuid,
	"approved_by_user_id" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_revision_state_check" CHECK ("residual_revisions"."revision" > 0 and "residual_revisions"."generation" >= 0 and "residual_revisions"."status" in ('draft','approved') and (("residual_revisions"."status" = 'approved' and "residual_revisions"."approved_by_user_id" is not null and "residual_revisions"."approved_at" is not null and "residual_revisions"."package_artifact_id" is not null and "residual_revisions"."results" is not null and "residual_revisions"."calculated_generation" = "residual_revisions"."generation") or ("residual_revisions"."status" = 'draft' and "residual_revisions"."approved_by_user_id" is null and "residual_revisions"."approved_at" is null)))
);
--> statement-breakpoint
CREATE TABLE "residual_term_baselines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"schedule_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"term_version_id" uuid,
	CONSTRAINT "residual_baseline_generation_check" CHECK ("residual_term_baselines"."generation" >= 0)
);
--> statement-breakpoint
CREATE TABLE "residual_term_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"payee_id" uuid NOT NULL,
	"merchant_id" uuid,
	"account_id" uuid,
	"component" text NOT NULL,
	"generation" integer DEFAULT 0 NOT NULL,
	"agreement_schedule_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_schedule_scope_check" CHECK ("residual_term_schedules"."generation" >= 0 and "residual_term_schedules"."component" in ('primary','merchant_referral','agent_referral','fixed') and ("residual_term_schedules"."account_id" is null or "residual_term_schedules"."merchant_id" is not null) and ("residual_term_schedules"."agreement_schedule_id" is null or "residual_term_schedules"."merchant_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "residual_term_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"schedule_id" uuid NOT NULL,
	"effective_month" date NOT NULL,
	"generation" integer NOT NULL,
	"source_revision_id" uuid,
	"replaces_term_version_id" uuid,
	"mode" text NOT NULL,
	"basis" text NOT NULL,
	"rate" numeric,
	"low_rate" numeric,
	"moderate_rate" numeric,
	"high_rate" numeric,
	"monthly_cents" bigint,
	"actor_user_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "residual_terms_month_check" CHECK (extract(day from "residual_term_versions"."effective_month") = 1 and "residual_term_versions"."generation" > 0 and length(trim("residual_term_versions"."reason")) > 0)
);
--> statement-breakpoint
CREATE TABLE "user_bonus_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"bonus_month" date NOT NULL,
	"revision" integer NOT NULL,
	"cents" bigint NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_bonus_values_check" CHECK (extract(day from "user_bonus_revisions"."bonus_month") = 1 and "user_bonus_revisions"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "merchants" ALTER COLUMN "legal_name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "merchants" ALTER COLUMN "status" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "display_name" text;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "record_origin" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "account_authority_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "merchants" ADD COLUMN "legacy_account_id" uuid;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD COLUMN "can_approve_residuals" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "account_crosswalks_identity_uidx" ON "account_crosswalks" USING btree ("organization_id","account_id","namespace","identifier");--> statement-breakpoint
CREATE UNIQUE INDEX "earnings_payees_scope_uidx" ON "earnings_payees" USING btree ("id","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "earnings_payees_user_uidx" ON "earnings_payees" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "merchant_accounts_scope_uidx" ON "merchant_accounts" USING btree ("id","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "merchant_accounts_merchant_scope_uidx" ON "merchant_accounts" USING btree ("id","organization_id","merchant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "merchant_accounts_identity_uidx" ON "merchant_accounts" USING btree ("organization_id","provider","kind","namespace","identifier");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_allocation_scope_uidx" ON "residual_allocation_changes" USING btree ("revision_id","schedule_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_artifact_scope_uidx" ON "residual_artifacts" USING btree ("id","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_artifact_revision_scope_uidx" ON "residual_artifacts" USING btree ("id","organization_id","revision_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_artifact_request_uidx" ON "residual_artifacts" USING btree ("organization_id","actor_user_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_artifact_storage_uidx" ON "residual_artifacts" USING btree ("storage_key");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_original_content_uidx" ON "residual_artifacts" USING btree ("month_id","checksum") WHERE "residual_artifacts"."kind" = 'original' and "residual_artifacts"."status" <> 'abandoned';--> statement-breakpoint
CREATE UNIQUE INDEX "residual_contribution_scope_uidx" ON "residual_contributions" USING btree ("id","organization_id","revision_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_contribution_line_uidx" ON "residual_contributions" USING btree ("source_id","adapter_version","coordinate");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_company_supersession_uidx" ON "residual_history_supersessions" USING btree ("month_id") WHERE "residual_history_supersessions"."user_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "residual_user_supersession_uidx" ON "residual_history_supersessions" USING btree ("month_id","user_id") WHERE "residual_history_supersessions"."user_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "residual_month_scope_uidx" ON "residual_months" USING btree ("id","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_month_date_uidx" ON "residual_months" USING btree ("organization_id","reporting_month");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_mutation_request_uidx" ON "residual_mutation_receipts" USING btree ("organization_id","actor_user_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_recipient_result_uidx" ON "residual_recipient_results" USING btree ("revision_id","payee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_report_scope_uidx" ON "residual_report_definitions" USING btree ("id","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_report_version_uidx" ON "residual_report_definitions" USING btree ("organization_id","provider","report_scope","version");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_source_scope_uidx" ON "residual_revision_sources" USING btree ("id","organization_id","revision_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_source_entry_uidx" ON "residual_revision_sources" USING btree ("revision_id","definition_id","report_scope") WHERE "residual_revision_sources"."selected";--> statement-breakpoint
CREATE UNIQUE INDEX "residual_revision_scope_uidx" ON "residual_revisions" USING btree ("id","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_revision_month_scope_uidx" ON "residual_revisions" USING btree ("id","organization_id","month_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_revision_number_uidx" ON "residual_revisions" USING btree ("month_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_one_draft_uidx" ON "residual_revisions" USING btree ("month_id") WHERE "residual_revisions"."status" = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX "residual_baseline_scope_uidx" ON "residual_term_baselines" USING btree ("revision_id","schedule_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_term_schedules_scope_uidx" ON "residual_term_schedules" USING btree ("id","organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_agreement_scope_uidx" ON "residual_term_schedules" USING btree ("organization_id","payee_id","component") WHERE "residual_term_schedules"."merchant_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "residual_business_term_scope_uidx" ON "residual_term_schedules" USING btree ("organization_id","payee_id","merchant_id","component") WHERE "residual_term_schedules"."merchant_id" is not null and "residual_term_schedules"."account_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "residual_account_term_scope_uidx" ON "residual_term_schedules" USING btree ("organization_id","payee_id","account_id","component") WHERE "residual_term_schedules"."account_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "residual_terms_scope_uidx" ON "residual_term_versions" USING btree ("id","organization_id","schedule_id");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_terms_generation_uidx" ON "residual_term_versions" USING btree ("schedule_id","generation");--> statement-breakpoint
CREATE UNIQUE INDEX "residual_terms_predecessor_uidx" ON "residual_term_versions" USING btree ("replaces_term_version_id") WHERE "residual_term_versions"."replaces_term_version_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "user_bonus_revision_uidx" ON "user_bonus_revisions" USING btree ("organization_id","user_id","bonus_month","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "user_bonus_request_uidx" ON "user_bonus_revisions" USING btree ("organization_id","actor_user_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "merchant_products_record_scope_idx" ON "merchant_products" USING btree ("id","organization_id","merchant_id");--> statement-breakpoint
ALTER TABLE "account_crosswalks" ADD CONSTRAINT "account_crosswalks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_crosswalks" ADD CONSTRAINT "account_crosswalks_account_fk" FOREIGN KEY ("account_id","organization_id") REFERENCES "public"."merchant_accounts"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earnings_payees" ADD CONSTRAINT "earnings_payees_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earnings_payees" ADD CONSTRAINT "earnings_payees_user_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_accounts" ADD CONSTRAINT "merchant_accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_accounts" ADD CONSTRAINT "merchant_accounts_product_fk" FOREIGN KEY ("product_id","organization_id","merchant_id") REFERENCES "public"."merchant_products"("id","organization_id","merchant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_adjustments" ADD CONSTRAINT "residual_adjustments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_adjustments" ADD CONSTRAINT "residual_adjustment_revision_fk" FOREIGN KEY ("revision_id","organization_id") REFERENCES "public"."residual_revisions"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_adjustments" ADD CONSTRAINT "residual_adjustment_payee_fk" FOREIGN KEY ("payee_id","organization_id") REFERENCES "public"."earnings_payees"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_adjustments" ADD CONSTRAINT "residual_adjustment_merchant_fk" FOREIGN KEY ("merchant_id","organization_id") REFERENCES "public"."merchants"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_adjustments" ADD CONSTRAINT "residual_adjustment_actor_fk" FOREIGN KEY ("organization_id","actor_user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_allocation_changes" ADD CONSTRAINT "residual_allocation_changes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_allocation_changes" ADD CONSTRAINT "residual_allocation_predecessor_fk" FOREIGN KEY ("replaces_term_version_id","organization_id","schedule_id") REFERENCES "public"."residual_term_versions"("id","organization_id","schedule_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_allocation_changes" ADD CONSTRAINT "residual_allocation_baseline_fk" FOREIGN KEY ("revision_id","schedule_id") REFERENCES "public"."residual_term_baselines"("revision_id","schedule_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_allocation_changes" ADD CONSTRAINT "residual_allocation_revision_fk" FOREIGN KEY ("revision_id","organization_id") REFERENCES "public"."residual_revisions"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_allocation_changes" ADD CONSTRAINT "residual_allocation_schedule_fk" FOREIGN KEY ("schedule_id","organization_id") REFERENCES "public"."residual_term_schedules"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_allocation_changes" ADD CONSTRAINT "residual_allocation_actor_fk" FOREIGN KEY ("organization_id","actor_user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_artifacts" ADD CONSTRAINT "residual_artifacts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_artifacts" ADD CONSTRAINT "residual_artifact_month_fk" FOREIGN KEY ("month_id","organization_id") REFERENCES "public"."residual_months"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_artifacts" ADD CONSTRAINT "residual_artifact_revision_fk" FOREIGN KEY ("revision_id","organization_id","month_id") REFERENCES "public"."residual_revisions"("id","organization_id","month_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_artifacts" ADD CONSTRAINT "residual_artifact_payee_fk" FOREIGN KEY ("payee_id","organization_id") REFERENCES "public"."earnings_payees"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_artifacts" ADD CONSTRAINT "residual_artifact_term_fk" FOREIGN KEY ("term_version_id","organization_id","schedule_id") REFERENCES "public"."residual_term_versions"("id","organization_id","schedule_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_artifacts" ADD CONSTRAINT "residual_artifact_actor_fk" FOREIGN KEY ("organization_id","actor_user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_contributions" ADD CONSTRAINT "residual_contributions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_contributions" ADD CONSTRAINT "residual_contribution_source_fk" FOREIGN KEY ("source_id","organization_id","revision_id") REFERENCES "public"."residual_revision_sources"("id","organization_id","revision_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_contributions" ADD CONSTRAINT "residual_contribution_account_fk" FOREIGN KEY ("account_id","organization_id","merchant_id") REFERENCES "public"."merchant_accounts"("id","organization_id","merchant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_contributions" ADD CONSTRAINT "residual_contribution_merchant_fk" FOREIGN KEY ("merchant_id","organization_id") REFERENCES "public"."merchants"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_decisions" ADD CONSTRAINT "residual_decisions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_decisions" ADD CONSTRAINT "residual_decision_revision_fk" FOREIGN KEY ("revision_id","organization_id") REFERENCES "public"."residual_revisions"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_decisions" ADD CONSTRAINT "residual_decision_line_fk" FOREIGN KEY ("contribution_id","organization_id","revision_id") REFERENCES "public"."residual_contributions"("id","organization_id","revision_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_decisions" ADD CONSTRAINT "residual_decision_source_fk" FOREIGN KEY ("source_id","organization_id","revision_id") REFERENCES "public"."residual_revision_sources"("id","organization_id","revision_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_decisions" ADD CONSTRAINT "residual_decision_actor_fk" FOREIGN KEY ("organization_id","actor_user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_history_supersessions" ADD CONSTRAINT "residual_history_supersessions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_history_supersessions" ADD CONSTRAINT "residual_history_supersessions_company_snapshot_id_completed_month_economic_snapshots_id_fk" FOREIGN KEY ("company_snapshot_id") REFERENCES "public"."completed_month_economic_snapshots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_history_supersessions" ADD CONSTRAINT "residual_history_supersessions_user_snapshot_id_user_monthly_earnings_snapshots_id_fk" FOREIGN KEY ("user_snapshot_id") REFERENCES "public"."user_monthly_earnings_snapshots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_history_supersessions" ADD CONSTRAINT "residual_supersession_revision_fk" FOREIGN KEY ("revision_id","organization_id","month_id") REFERENCES "public"."residual_revisions"("id","organization_id","month_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_history_supersessions" ADD CONSTRAINT "residual_supersession_user_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_months" ADD CONSTRAINT "residual_months_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_mutation_receipts" ADD CONSTRAINT "residual_mutation_receipts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_mutation_receipts" ADD CONSTRAINT "residual_receipt_actor_fk" FOREIGN KEY ("organization_id","actor_user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_recipient_results" ADD CONSTRAINT "residual_recipient_results_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_recipient_results" ADD CONSTRAINT "residual_result_revision_fk" FOREIGN KEY ("revision_id","organization_id") REFERENCES "public"."residual_revisions"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_recipient_results" ADD CONSTRAINT "residual_result_payee_fk" FOREIGN KEY ("payee_id","organization_id") REFERENCES "public"."earnings_payees"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_report_definitions" ADD CONSTRAINT "residual_report_definitions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_revision_sources" ADD CONSTRAINT "residual_revision_sources_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_revision_sources" ADD CONSTRAINT "residual_source_revision_fk" FOREIGN KEY ("revision_id","organization_id") REFERENCES "public"."residual_revisions"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_revision_sources" ADD CONSTRAINT "residual_source_definition_fk" FOREIGN KEY ("definition_id","organization_id") REFERENCES "public"."residual_report_definitions"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_revision_sources" ADD CONSTRAINT "residual_source_artifact_fk" FOREIGN KEY ("artifact_id","organization_id") REFERENCES "public"."residual_artifacts"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_revisions" ADD CONSTRAINT "residual_revisions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_revisions" ADD CONSTRAINT "residual_revision_parent_fk" FOREIGN KEY ("parent_approved_revision_id","organization_id","month_id") REFERENCES "public"."residual_revisions"("id","organization_id","month_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_revisions" ADD CONSTRAINT "residual_revision_month_fk" FOREIGN KEY ("month_id","organization_id") REFERENCES "public"."residual_months"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_revisions" ADD CONSTRAINT "residual_revision_actor_fk" FOREIGN KEY ("organization_id","approved_by_user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_baselines" ADD CONSTRAINT "residual_term_baselines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_baselines" ADD CONSTRAINT "residual_baseline_revision_fk" FOREIGN KEY ("revision_id","organization_id") REFERENCES "public"."residual_revisions"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_baselines" ADD CONSTRAINT "residual_baseline_schedule_fk" FOREIGN KEY ("schedule_id","organization_id") REFERENCES "public"."residual_term_schedules"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_baselines" ADD CONSTRAINT "residual_baseline_term_fk" FOREIGN KEY ("term_version_id","organization_id","schedule_id") REFERENCES "public"."residual_term_versions"("id","organization_id","schedule_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_schedules" ADD CONSTRAINT "residual_term_schedules_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_schedules" ADD CONSTRAINT "residual_schedule_payee_fk" FOREIGN KEY ("payee_id","organization_id") REFERENCES "public"."earnings_payees"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_schedules" ADD CONSTRAINT "residual_schedule_merchant_fk" FOREIGN KEY ("merchant_id","organization_id") REFERENCES "public"."merchants"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_schedules" ADD CONSTRAINT "residual_schedule_account_fk" FOREIGN KEY ("account_id","organization_id","merchant_id") REFERENCES "public"."merchant_accounts"("id","organization_id","merchant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_versions" ADD CONSTRAINT "residual_term_versions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_versions" ADD CONSTRAINT "residual_terms_predecessor_fk" FOREIGN KEY ("replaces_term_version_id","organization_id","schedule_id") REFERENCES "public"."residual_term_versions"("id","organization_id","schedule_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_versions" ADD CONSTRAINT "residual_terms_schedule_fk" FOREIGN KEY ("schedule_id","organization_id") REFERENCES "public"."residual_term_schedules"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "residual_term_versions" ADD CONSTRAINT "residual_terms_actor_fk" FOREIGN KEY ("organization_id","actor_user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_bonus_revisions" ADD CONSTRAINT "user_bonus_revisions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_bonus_revisions" ADD CONSTRAINT "user_bonus_subject_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_bonus_revisions" ADD CONSTRAINT "user_bonus_actor_fk" FOREIGN KEY ("organization_id","actor_user_id") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_origin_check" CHECK (("merchants"."record_origin" = 'legacy' and "merchants"."legal_name" is not null and "merchants"."status" is not null) or ("merchants"."record_origin" = 'minimal' and length(trim("merchants"."display_name")) > 0 and "merchants"."display_name" is not null));--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_authority_check" CHECK ("merchants"."account_authority_version" >= 0 and ("merchants"."legacy_account_id" is null or "merchants"."account_authority_version" > 0));--> statement-breakpoint
ALTER TABLE "merchants" ADD CONSTRAINT "merchants_unknown_status_check" CHECK ("merchants"."status" is not null or ("merchants"."status_reason" is null and "merchants"."waiting_on" is null));
--> statement-breakpoint
-- Hand-reviewed cross-table lifecycle guards. No data/config/capability seeds.
ALTER TABLE merchants ADD CONSTRAINT merchants_legacy_account_fk FOREIGN KEY (legacy_account_id, organization_id, id) REFERENCES merchant_accounts(id, organization_id, merchant_id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE residual_months ADD CONSTRAINT residual_published_revision_fk FOREIGN KEY (published_revision_id, organization_id, id) REFERENCES residual_revisions(id, organization_id, month_id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE residual_revisions ADD CONSTRAINT residual_package_revision_fk FOREIGN KEY (package_artifact_id, organization_id, id) REFERENCES residual_artifacts(id, organization_id, revision_id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE residual_term_schedules ADD CONSTRAINT residual_inherited_agreement_fk FOREIGN KEY (agreement_schedule_id, organization_id) REFERENCES residual_term_schedules(id, organization_id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE residual_term_versions ADD CONSTRAINT residual_term_publication_fk FOREIGN KEY (source_revision_id, organization_id) REFERENCES residual_revisions(id, organization_id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE residual_revision_sources ADD CONSTRAINT residual_replacement_fk FOREIGN KEY (replaces_source_id, organization_id, revision_id) REFERENCES residual_revision_sources(id, organization_id, revision_id) ON DELETE RESTRICT;
--> statement-breakpoint
CREATE FUNCTION residual_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Residual evidence is immutable' USING ERRCODE = '23514'; END;
$$;
--> statement-breakpoint
CREATE TRIGGER residual_terms_immutable BEFORE UPDATE OR DELETE ON residual_term_versions FOR EACH ROW EXECUTE FUNCTION residual_reject_change();
--> statement-breakpoint
CREATE TRIGGER residual_reports_immutable BEFORE UPDATE OR DELETE ON residual_report_definitions FOR EACH ROW EXECUTE FUNCTION residual_reject_change();
--> statement-breakpoint
CREATE TRIGGER residual_bonus_immutable BEFORE UPDATE OR DELETE ON user_bonus_revisions FOR EACH ROW EXECUTE FUNCTION residual_reject_change();
--> statement-breakpoint
CREATE TRIGGER residual_receipt_immutable BEFORE UPDATE OR DELETE ON residual_mutation_receipts FOR EACH ROW EXECUTE FUNCTION residual_reject_change();
--> statement-breakpoint
CREATE TRIGGER residual_supersession_immutable BEFORE UPDATE OR DELETE ON residual_history_supersessions FOR EACH ROW EXECUTE FUNCTION residual_reject_change();
--> statement-breakpoint
CREATE FUNCTION residual_lock_month(org uuid, month date) RETURNS void LANGUAGE sql AS $$
 SELECT pg_advisory_xact_lock(hashtextextended('residual-month:' || org::text || ':' || month::text, 0));
$$;
--> statement-breakpoint
-- Fences older create/correct operators even when no snapshot existed at approval.
CREATE FUNCTION residual_legacy_snapshot_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE subject uuid; scoped_org uuid; scoped_month date;
BEGIN
 scoped_org := CASE WHEN TG_OP = 'DELETE' THEN OLD.organization_id ELSE NEW.organization_id END;
 scoped_month := CASE WHEN TG_OP = 'DELETE' THEN OLD.completed_month ELSE NEW.completed_month END;
 IF TG_OP = 'UPDATE' AND (NEW.organization_id, NEW.completed_month) IS DISTINCT FROM (OLD.organization_id, OLD.completed_month) THEN
   RAISE EXCEPTION 'Snapshot identity is immutable' USING ERRCODE='23514';
 END IF;
 IF TG_TABLE_NAME = 'user_monthly_earnings_snapshots' THEN
   subject := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
   IF TG_OP = 'UPDATE' AND NEW.user_id <> OLD.user_id THEN RAISE EXCEPTION 'Snapshot subject is immutable' USING ERRCODE='23514'; END IF;
 END IF;
 PERFORM residual_lock_month(scoped_org, scoped_month);
 IF EXISTS (SELECT 1 FROM residual_history_supersessions s JOIN residual_months m ON m.id=s.month_id AND m.organization_id=s.organization_id
   WHERE s.organization_id=scoped_org AND m.reporting_month=scoped_month AND s.user_id IS NOT DISTINCT FROM subject) THEN
   RAISE EXCEPTION 'Month authority has been superseded' USING ERRCODE='23514';
 END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_company_history_guard BEFORE INSERT OR UPDATE OR DELETE ON completed_month_economic_snapshots FOR EACH ROW EXECUTE FUNCTION residual_legacy_snapshot_guard();
--> statement-breakpoint
CREATE TRIGGER residual_personal_history_guard BEFORE INSERT OR UPDATE OR DELETE ON user_monthly_earnings_snapshots FOR EACH ROW EXECUTE FUNCTION residual_legacy_snapshot_guard();
--> statement-breakpoint
CREATE FUNCTION residual_mid_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE account merchant_accounts%ROWTYPE;
BEGIN
 IF NEW.account_authority_version < OLD.account_authority_version THEN RAISE EXCEPTION 'Account authority cannot regress' USING ERRCODE='23514'; END IF;
 IF NEW.account_authority_version > 0 THEN
   IF NEW.legacy_account_id IS NULL THEN
     IF NEW.mid IS DISTINCT FROM OLD.mid THEN RAISE EXCEPTION 'Resolve legacy account first' USING ERRCODE='23514'; END IF;
   ELSE
     SELECT * INTO account FROM merchant_accounts WHERE id=NEW.legacy_account_id AND organization_id=NEW.organization_id AND merchant_id=NEW.id FOR SHARE;
     IF NOT FOUND OR account.kind <> 'processor' OR account.identifier !~ '^[0-9]+$' OR NEW.mid IS DISTINCT FROM account.identifier THEN
       RAISE EXCEPTION 'MID must match its authoritative account' USING ERRCODE='23514';
     END IF;
   END IF;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_mid_guard BEFORE UPDATE ON merchants FOR EACH ROW EXECUTE FUNCTION residual_mid_guard();
--> statement-breakpoint
CREATE FUNCTION residual_account_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.id,NEW.organization_id,NEW.product_id,NEW.merchant_id,NEW.provider,NEW.kind,NEW.namespace) IS DISTINCT FROM
   (OLD.id,OLD.organization_id,OLD.product_id,OLD.merchant_id,OLD.provider,OLD.kind,OLD.namespace) THEN
   RAISE EXCEPTION 'Account scope requires a separately reviewed reassociation' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' AND NEW.identifier IS DISTINCT FROM OLD.identifier AND NEW.version <> OLD.version+1 THEN
   RAISE EXCEPTION 'Account version conflict' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_account_guard BEFORE UPDATE ON merchant_accounts FOR EACH ROW EXECUTE FUNCTION residual_account_guard();
--> statement-breakpoint
-- A linked projection must be updated in the SAME transaction, not asynchronously.
CREATE FUNCTION residual_account_projection_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM merchants m JOIN merchant_accounts a ON a.id=m.legacy_account_id WHERE a.id=NEW.id AND (m.mid IS DISTINCT FROM a.identifier OR a.kind <> 'processor')) THEN
  RAISE EXCEPTION 'Legacy MID projection is inconsistent' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END; $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER residual_account_projection AFTER UPDATE ON merchant_accounts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION residual_account_projection_guard();
--> statement-breakpoint
CREATE FUNCTION residual_schedule_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent residual_term_schedules%ROWTYPE;
BEGIN
 -- Serialize new schedule scopes against publication's payee snapshot (phantoms).
 IF TG_OP='INSERT' THEN
  PERFORM 1 FROM earnings_payees WHERE id=NEW.payee_id AND organization_id=NEW.organization_id FOR UPDATE;
 END IF;
 IF TG_OP='UPDATE' AND (NEW.id,NEW.organization_id,NEW.payee_id,NEW.merchant_id,NEW.account_id,NEW.component,NEW.agreement_schedule_id) IS DISTINCT FROM
 (OLD.id,OLD.organization_id,OLD.payee_id,OLD.merchant_id,OLD.account_id,OLD.component,OLD.agreement_schedule_id) THEN
  RAISE EXCEPTION 'Term schedule identity is immutable' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' AND NEW.generation<OLD.generation THEN RAISE EXCEPTION 'Schedule generation cannot regress' USING ERRCODE='23514'; END IF;
 IF NEW.agreement_schedule_id IS NOT NULL THEN
  SELECT * INTO parent FROM residual_term_schedules WHERE id=NEW.agreement_schedule_id AND organization_id=NEW.organization_id;
  IF NOT FOUND OR parent.merchant_id IS NOT NULL OR parent.payee_id<>NEW.payee_id OR parent.component<>NEW.component THEN
    RAISE EXCEPTION 'Inherited agreement scope mismatch' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_schedule_guard BEFORE INSERT OR UPDATE ON residual_term_schedules FOR EACH ROW EXECUTE FUNCTION residual_schedule_guard();
--> statement-breakpoint
CREATE FUNCTION residual_term_values_valid(mode text, basis text, rate numeric, low_rate numeric, moderate_rate numeric, high_rate numeric, monthly_cents bigint) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT coalesce((mode IN ('percent','risk_rates','fixed','follow','no_residual'))
 AND (CASE WHEN mode IN ('percent','risk_rates') THEN basis='payline_top_line' WHEN mode='fixed' THEN basis='business_month' ELSE basis='none' END)
 AND (rate IS NULL OR rate BETWEEN 0 AND 1) AND (low_rate IS NULL OR low_rate BETWEEN 0 AND 1)
 AND (moderate_rate IS NULL OR moderate_rate BETWEEN 0 AND 1) AND (high_rate IS NULL OR high_rate BETWEEN 0 AND 1)
 AND CASE mode WHEN 'percent' THEN rate IS NOT NULL AND low_rate IS NULL AND moderate_rate IS NULL AND high_rate IS NULL AND monthly_cents IS NULL
 WHEN 'risk_rates' THEN rate IS NULL AND low_rate IS NOT NULL AND moderate_rate IS NOT NULL AND high_rate IS NOT NULL AND monthly_cents IS NULL
 WHEN 'fixed' THEN monthly_cents IS NOT NULL AND rate IS NULL AND low_rate IS NULL AND moderate_rate IS NULL AND high_rate IS NULL
 ELSE rate IS NULL AND low_rate IS NULL AND moderate_rate IS NULL AND high_rate IS NULL AND monthly_cents IS NULL END, false);
$$;
--> statement-breakpoint
ALTER TABLE residual_term_versions ADD CONSTRAINT residual_term_values_check CHECK (residual_term_values_valid(mode,basis,rate,low_rate,moderate_rate,high_rate,monthly_cents));
--> statement-breakpoint
ALTER TABLE residual_allocation_changes ADD CONSTRAINT residual_change_values_check CHECK (residual_term_values_valid(mode,basis,rate,low_rate,moderate_rate,high_rate,monthly_cents));
--> statement-breakpoint
CREATE FUNCTION residual_term_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE schedule residual_term_schedules%ROWTYPE; predecessor uuid;
BEGIN
 SELECT * INTO schedule FROM residual_term_schedules WHERE id=NEW.schedule_id AND organization_id=NEW.organization_id FOR UPDATE;
 IF NOT FOUND OR NEW.generation <> schedule.generation+1 THEN RAISE EXCEPTION 'Term generation conflict' USING ERRCODE='23514'; END IF;
 SELECT id INTO predecessor FROM residual_term_versions WHERE schedule_id=NEW.schedule_id AND effective_month=NEW.effective_month ORDER BY generation DESC LIMIT 1;
 IF NEW.replaces_term_version_id IS DISTINCT FROM predecessor THEN RAISE EXCEPTION 'Explicit current boundary predecessor required' USING ERRCODE='23514'; END IF;
 IF NEW.mode='follow' AND schedule.agreement_schedule_id IS NULL THEN RAISE EXCEPTION 'Missing inherited agreement' USING ERRCODE='23514'; END IF;
 UPDATE residual_term_schedules SET generation=NEW.generation,updated_at=clock_timestamp() WHERE id=schedule.id;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_term_insert_guard BEFORE INSERT ON residual_term_versions FOR EACH ROW EXECUTE FUNCTION residual_term_insert_guard();
--> statement-breakpoint
-- Every draft input mutation invalidates its prepared calculation, including raw SQL callers.
CREATE FUNCTION residual_draft_child_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rev residual_revisions%ROWTYPE; record_id uuid; org uuid;
BEGIN
 record_id:=CASE WHEN TG_OP='DELETE' THEN OLD.revision_id ELSE NEW.revision_id END;
 org:=CASE WHEN TG_OP='DELETE' THEN OLD.organization_id ELSE NEW.organization_id END;
 IF TG_OP='UPDATE' AND (NEW.revision_id,NEW.organization_id,NEW.id) IS DISTINCT FROM (OLD.revision_id,OLD.organization_id,OLD.id) THEN
   RAISE EXCEPTION 'Draft child identity is immutable' USING ERRCODE='23514';
 END IF;
 SELECT * INTO rev FROM residual_revisions WHERE id=record_id AND organization_id=org FOR UPDATE;
 IF NOT FOUND OR rev.status<>'draft' THEN RAISE EXCEPTION 'Revision is not writable' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME = 'residual_recipient_results' THEN
  UPDATE residual_revisions SET calculated_generation=NULL WHERE id=rev.id;
 ELSE
  UPDATE residual_revisions SET generation=generation+1,calculated_generation=NULL,updated_at=clock_timestamp() WHERE id=rev.id;
 END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_source_draft BEFORE INSERT OR UPDATE OR DELETE ON residual_revision_sources FOR EACH ROW EXECUTE FUNCTION residual_draft_child_guard();
--> statement-breakpoint
CREATE TRIGGER residual_line_draft BEFORE INSERT OR UPDATE OR DELETE ON residual_contributions FOR EACH ROW EXECUTE FUNCTION residual_draft_child_guard();
--> statement-breakpoint
CREATE TRIGGER residual_decision_draft BEFORE INSERT OR UPDATE OR DELETE ON residual_decisions FOR EACH ROW EXECUTE FUNCTION residual_draft_child_guard();
--> statement-breakpoint
CREATE TRIGGER residual_baseline_draft BEFORE INSERT OR UPDATE OR DELETE ON residual_term_baselines FOR EACH ROW EXECUTE FUNCTION residual_draft_child_guard();
--> statement-breakpoint
CREATE TRIGGER residual_change_draft BEFORE INSERT OR UPDATE OR DELETE ON residual_allocation_changes FOR EACH ROW EXECUTE FUNCTION residual_draft_child_guard();
--> statement-breakpoint
CREATE TRIGGER residual_adjustment_draft BEFORE INSERT OR UPDATE OR DELETE ON residual_adjustments FOR EACH ROW EXECUTE FUNCTION residual_draft_child_guard();
--> statement-breakpoint
CREATE TRIGGER residual_result_draft BEFORE INSERT OR UPDATE OR DELETE ON residual_recipient_results FOR EACH ROW EXECUTE FUNCTION residual_draft_child_guard();
--> statement-breakpoint
CREATE FUNCTION residual_source_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE file residual_artifacts%ROWTYPE; rev residual_revisions%ROWTYPE;
BEGIN
 SELECT * INTO rev FROM residual_revisions WHERE id=NEW.revision_id AND organization_id=NEW.organization_id;
 IF NEW.artifact_id IS NOT NULL THEN
  SELECT * INTO file FROM residual_artifacts WHERE id=NEW.artifact_id AND organization_id=NEW.organization_id FOR SHARE;
  IF NOT FOUND OR file.kind<>'original' OR file.month_id<>rev.month_id OR file.status<>'committed' THEN RAISE EXCEPTION 'Source artifact scope/state mismatch' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_source_guard BEFORE INSERT OR UPDATE ON residual_revision_sources FOR EACH ROW EXECUTE FUNCTION residual_source_guard();
--> statement-breakpoint
CREATE FUNCTION residual_artifact_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE schedule residual_term_schedules%ROWTYPE; part jsonb; keys text[] := ARRAY[]::text[];
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Artifact receipt must be retained' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.status='committed' OR (NEW.id,NEW.organization_id,NEW.month_id,NEW.payee_id,NEW.revision_id,NEW.term_version_id,NEW.schedule_id,NEW.kind,NEW.actor_user_id,NEW.request_id,NEW.storage_key,NEW.checksum,NEW.filename,NEW.mime_type,NEW.size_bytes,NEW.input_generation) IS DISTINCT FROM
  (OLD.id,OLD.organization_id,OLD.month_id,OLD.payee_id,OLD.revision_id,OLD.term_version_id,OLD.schedule_id,OLD.kind,OLD.actor_user_id,OLD.request_id,OLD.storage_key,OLD.checksum,OLD.filename,OLD.mime_type,OLD.size_bytes,OLD.input_generation)
  OR (OLD.status='abandoned' AND NEW.status<>'abandoned') THEN RAISE EXCEPTION 'Artifact identity/outcome is immutable' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.kind='package' AND (NEW.input_generation IS NULL OR NEW.input_generation<0) THEN RAISE EXCEPTION 'Package input generation required' USING ERRCODE='23514'; END IF;
 IF NEW.kind='agreement' AND NEW.schedule_id IS NOT NULL THEN
  SELECT * INTO schedule FROM residual_term_schedules WHERE id=NEW.schedule_id AND organization_id=NEW.organization_id;
  IF NOT FOUND OR schedule.payee_id<>NEW.payee_id THEN RAISE EXCEPTION 'Agreement payee mismatch' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.kind='package' AND NEW.status='committed' THEN
  IF NEW.manifest IS NULL OR NOT (NEW.manifest ?& ARRAY['summary','accountRevenue','recipientEarnings','unresolvedExcluded','inputDigest','supersededUserIds','supersessions'])
    OR coalesce(NEW.manifest->>'inputDigest','') !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(NEW.manifest->'supersededUserIds') IS DISTINCT FROM 'array'
    OR jsonb_typeof(NEW.manifest->'supersessions') IS DISTINCT FROM 'object' THEN
   RAISE EXCEPTION 'Complete package manifest required' USING ERRCODE='23514';
  END IF;
  FOR part IN SELECT value FROM jsonb_each(NEW.manifest) WHERE key IN ('summary','accountRevenue','recipientEarnings','unresolvedExcluded') LOOP
   IF coalesce(part->>'checksum','') !~ '^[a-f0-9]{64}$' OR coalesce(part->>'sizeBytes','') !~ '^[1-9][0-9]{0,17}$'
     OR left(coalesce(part->>'storageKey',''),length('residuals/'||NEW.organization_id::text||'/'||NEW.request_id::text||'/')) <> 'residuals/'||NEW.organization_id::text||'/'||NEW.request_id::text||'/'
     OR part->>'storageKey'=ANY(keys) THEN RAISE EXCEPTION 'Invalid package file proof' USING ERRCODE='23514'; END IF;
   keys:=array_append(keys,part->>'storageKey');
  END LOOP;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_artifact_guard BEFORE INSERT OR UPDATE OR DELETE ON residual_artifacts FOR EACH ROW EXECUTE FUNCTION residual_artifact_guard();
--> statement-breakpoint
CREATE FUNCTION residual_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE package residual_artifacts%ROWTYPE; month residual_months%ROWTYPE; baseline record;
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.status='approved' THEN RAISE EXCEPTION 'Approved revision is immutable' USING ERRCODE='23514'; END IF;
  RETURN OLD;
 END IF;
 IF TG_OP='INSERT' AND NEW.status<>'draft' THEN RAISE EXCEPTION 'Start as draft' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  SELECT * INTO month FROM residual_months WHERE id=NEW.month_id AND organization_id=NEW.organization_id;
  IF FOUND THEN
   PERFORM residual_lock_month(NEW.organization_id,month.reporting_month);
   SELECT * INTO month FROM residual_months WHERE id=NEW.month_id AND organization_id=NEW.organization_id;
   IF NEW.parent_approved_revision_id IS DISTINCT FROM month.published_revision_id THEN RAISE EXCEPTION 'Draft parent is not current publication' USING ERRCODE='23514'; END IF;
   IF NEW.revision <> (SELECT coalesce(max(revision),0)+1 FROM residual_revisions WHERE month_id=NEW.month_id) THEN RAISE EXCEPTION 'Revision number conflict' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 IF TG_OP='UPDATE' AND (OLD.status='approved' OR (NEW.id,NEW.organization_id,NEW.month_id,NEW.revision,NEW.parent_approved_revision_id) IS DISTINCT FROM (OLD.id,OLD.organization_id,OLD.month_id,OLD.revision,OLD.parent_approved_revision_id)) THEN
   RAISE EXCEPTION 'Revision identity/approval is immutable' USING ERRCODE='23514';
 END IF;
 IF NEW.status='approved' THEN
  PERFORM 1 FROM organization_memberships WHERE organization_id=NEW.organization_id AND user_id=NEW.approved_by_user_id AND status='active' AND role='admin' AND can_approve_residuals FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Residual approval denied' USING ERRCODE='42501'; END IF;
  SELECT * INTO month FROM residual_months WHERE id=NEW.month_id AND organization_id=NEW.organization_id;
  PERFORM residual_lock_month(NEW.organization_id,month.reporting_month);
  IF NEW.parent_approved_revision_id IS DISTINCT FROM month.published_revision_id THEN RAISE EXCEPTION 'Draft parent publication changed' USING ERRCODE='23514'; END IF;
  SELECT * INTO package FROM residual_artifacts WHERE id=NEW.package_artifact_id AND organization_id=NEW.organization_id FOR SHARE;
  IF NOT FOUND OR package.status<>'committed' OR package.kind<>'package' OR package.revision_id<>NEW.id OR package.input_generation<>NEW.generation THEN
   RAISE EXCEPTION 'Package does not match reviewed revision' USING ERRCODE='23514';
  END IF;
  IF NEW.calculated_generation IS DISTINCT FROM NEW.generation OR NEW.calculation_version IS NULL OR NEW.results IS NULL THEN RAISE EXCEPTION 'Stale calculation' USING ERRCODE='23514'; END IF;
  IF EXISTS (SELECT 1 FROM residual_revision_sources WHERE revision_id=NEW.id AND selected AND disposition NOT IN ('ready','excluded')) THEN RAISE EXCEPTION 'Unresolved sources' USING ERRCODE='23514'; END IF;
  -- All relevant schedule rows must be locked by the transaction before checking;
  -- compare after staged inserts by subtracting exactly their own new version.
  FOR baseline IN SELECT b.*,s.generation AS current_generation FROM residual_term_baselines b JOIN residual_term_schedules s ON s.id=b.schedule_id AND s.organization_id=b.organization_id WHERE b.revision_id=NEW.id ORDER BY s.id FOR UPDATE OF s LOOP
   IF baseline.current_generation <> baseline.generation + (SELECT count(*) FROM residual_term_versions v WHERE v.source_revision_id=NEW.id AND v.schedule_id=baseline.schedule_id) THEN
     RAISE EXCEPTION 'Terms changed since review' USING ERRCODE='23514';
   END IF;
  END LOOP;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_revision_guard BEFORE INSERT OR UPDATE OR DELETE ON residual_revisions FOR EACH ROW EXECUTE FUNCTION residual_revision_guard();
--> statement-breakpoint
CREATE FUNCTION residual_publication_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rev residual_revisions%ROWTYPE; scoped_month_id uuid; org uuid;
BEGIN
 IF TG_TABLE_NAME='residual_months' THEN scoped_month_id:=NEW.id; org:=NEW.organization_id;
 ELSE scoped_month_id:=NEW.month_id; org:=NEW.organization_id; END IF;
 SELECT r.* INTO rev FROM residual_months m JOIN residual_revisions r ON r.id=m.published_revision_id AND r.month_id=m.id AND r.organization_id=m.organization_id WHERE m.id=scoped_month_id AND m.organization_id=org;
 IF TG_TABLE_NAME='residual_revisions' THEN
  IF NEW.status='approved' THEN
   IF NOT FOUND OR rev.revision<NEW.revision THEN RAISE EXCEPTION 'Approval must publish atomically' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 IF FOUND AND rev.status<>'approved' THEN RAISE EXCEPTION 'Published pointer requires approval' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER residual_month_publication AFTER INSERT OR UPDATE ON residual_months DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION residual_publication_guard();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER residual_revision_publication AFTER INSERT OR UPDATE ON residual_revisions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION residual_publication_guard();
--> statement-breakpoint
CREATE FUNCTION residual_supersession_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE month date; actual_revision integer; actual_org uuid; actual_month date; actual_user uuid;
BEGIN
 SELECT reporting_month INTO month FROM residual_months WHERE id=NEW.month_id AND organization_id=NEW.organization_id;
 PERFORM residual_lock_month(NEW.organization_id,month);
 IF NEW.company_snapshot_id IS NOT NULL THEN SELECT organization_id,completed_month,revision INTO actual_org,actual_month,actual_revision FROM completed_month_economic_snapshots WHERE id=NEW.company_snapshot_id;
 ELSIF NEW.user_snapshot_id IS NOT NULL THEN SELECT organization_id,completed_month,revision,user_id INTO actual_org,actual_month,actual_revision,actual_user FROM user_monthly_earnings_snapshots WHERE id=NEW.user_snapshot_id;
 ELSE
   IF NEW.user_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM completed_month_economic_snapshots WHERE organization_id=NEW.organization_id AND completed_month=month) THEN RAISE EXCEPTION 'Expected absent company snapshot' USING ERRCODE='23514'; END IF;
   ELSE
    IF EXISTS (SELECT 1 FROM user_monthly_earnings_snapshots WHERE organization_id=NEW.organization_id AND user_id=NEW.user_id AND completed_month=month) THEN RAISE EXCEPTION 'Expected absent user snapshot' USING ERRCODE='23514'; END IF;
   END IF;
   RETURN NEW;
 END IF;
 IF actual_org IS DISTINCT FROM NEW.organization_id OR actual_month IS DISTINCT FROM month OR actual_revision IS DISTINCT FROM NEW.snapshot_revision OR actual_user IS DISTINCT FROM NEW.user_id THEN RAISE EXCEPTION 'Historical snapshot scope/revision mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_supersession_guard BEFORE INSERT ON residual_history_supersessions FOR EACH ROW EXECUTE FUNCTION residual_supersession_guard();
--> statement-breakpoint
CREATE TRIGGER residual_contributions_immutable BEFORE UPDATE OR DELETE ON residual_contributions FOR EACH ROW EXECUTE FUNCTION residual_reject_change();
--> statement-breakpoint
CREATE FUNCTION residual_month_pointer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_number integer; new_number integer;
BEGIN
 IF (NEW.id,NEW.organization_id,NEW.reporting_month) IS DISTINCT FROM (OLD.id,OLD.organization_id,OLD.reporting_month) THEN RAISE EXCEPTION 'Month identity is immutable' USING ERRCODE='23514'; END IF;
 IF OLD.published_revision_id IS NOT NULL AND NEW.published_revision_id IS DISTINCT FROM OLD.published_revision_id THEN
  SELECT revision INTO old_number FROM residual_revisions WHERE id=OLD.published_revision_id;
  SELECT revision INTO new_number FROM residual_revisions WHERE id=NEW.published_revision_id;
  IF new_number IS NULL OR new_number<=old_number THEN RAISE EXCEPTION 'Publication cannot regress' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_month_pointer_guard BEFORE UPDATE ON residual_months FOR EACH ROW EXECUTE FUNCTION residual_month_pointer_guard();
--> statement-breakpoint
CREATE FUNCTION residual_term_publication_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.source_revision_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM residual_revisions r JOIN residual_allocation_changes c ON c.revision_id=r.id AND c.organization_id=r.organization_id
  WHERE r.id=NEW.source_revision_id AND r.organization_id=NEW.organization_id AND r.status='approved' AND c.intent='recurring'
  AND c.schedule_id=NEW.schedule_id AND c.effective_month=NEW.effective_month
  AND (c.mode,c.basis,c.rate,c.low_rate,c.moderate_rate,c.high_rate,c.monthly_cents,c.replaces_term_version_id) IS NOT DISTINCT FROM (NEW.mode,NEW.basis,NEW.rate,NEW.low_rate,NEW.moderate_rate,NEW.high_rate,NEW.monthly_cents,NEW.replaces_term_version_id)
 ) THEN RAISE EXCEPTION 'Staged terms require matching atomic approval' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER residual_terms_publication AFTER INSERT ON residual_term_versions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION residual_term_publication_guard();
--> statement-breakpoint
CREATE FUNCTION residual_approval_effects_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE manifest jsonb; expected jsonb; subject uuid;
BEGIN
 IF NEW.status='approved' THEN
  IF EXISTS (SELECT 1 FROM residual_allocation_changes c WHERE c.revision_id=NEW.id AND c.intent='recurring' AND NOT EXISTS
    (SELECT 1 FROM residual_term_versions v WHERE v.source_revision_id=NEW.id AND v.schedule_id=c.schedule_id AND v.effective_month=c.effective_month AND
    (v.mode,v.basis,v.rate,v.low_rate,v.moderate_rate,v.high_rate,v.monthly_cents,v.replaces_term_version_id) IS NOT DISTINCT FROM (c.mode,c.basis,c.rate,c.low_rate,c.moderate_rate,c.high_rate,c.monthly_cents,c.replaces_term_version_id))) THEN
    RAISE EXCEPTION 'Approval must commit staged recurring terms' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM residual_history_supersessions WHERE month_id=NEW.month_id AND user_id IS NULL) THEN RAISE EXCEPTION 'Approval must fence company history' USING ERRCODE='23514'; END IF;
  SELECT a.manifest INTO manifest FROM residual_artifacts a WHERE a.id=NEW.package_artifact_id;
  FOR subject IN SELECT DISTINCT value::uuid FROM jsonb_array_elements_text(manifest->'supersededUserIds') LOOP
   IF NOT EXISTS (SELECT 1 FROM residual_history_supersessions WHERE month_id=NEW.month_id AND user_id=subject)
     OR NOT EXISTS (SELECT 1 FROM residual_recipient_results r JOIN earnings_payees p ON p.id=r.payee_id WHERE r.revision_id=NEW.id AND p.user_id=subject AND r.availability IN ('known','partial')) THEN
    RAISE EXCEPTION 'Package user authority scope mismatch' USING ERRCODE='23514';
   END IF;
  END LOOP;
  SELECT jsonb_build_object('reportingMonth',m.reporting_month::text,
    'company',(SELECT jsonb_build_object('snapshotId',h.company_snapshot_id,'snapshotRevision',h.snapshot_revision) FROM residual_history_supersessions h WHERE h.month_id=NEW.month_id AND h.user_id IS NULL),
    'users',coalesce((SELECT jsonb_agg(jsonb_build_object('userId',h.user_id,'snapshotId',h.user_snapshot_id,'snapshotRevision',h.snapshot_revision) ORDER BY h.user_id) FROM residual_history_supersessions h WHERE h.month_id=NEW.month_id AND h.user_id IN (SELECT value::uuid FROM jsonb_array_elements_text(manifest->'supersededUserIds'))),'[]'::jsonb)) INTO expected
    FROM residual_months m WHERE m.id=NEW.month_id;
  IF manifest->'supersessions' IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Package must freeze exact historical authority references' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END; $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER residual_approval_effects AFTER UPDATE ON residual_revisions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION residual_approval_effects_guard();
--> statement-breakpoint
CREATE FUNCTION residual_supersession_publication_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM residual_revisions WHERE id=NEW.revision_id AND organization_id=NEW.organization_id AND status='approved') THEN RAISE EXCEPTION 'Supersession requires approval' USING ERRCODE='23514'; END IF;
 IF NEW.user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM residual_recipient_results r JOIN earnings_payees p ON p.id=r.payee_id AND p.organization_id=r.organization_id WHERE r.revision_id=NEW.revision_id AND r.organization_id=NEW.organization_id AND p.user_id=NEW.user_id AND r.availability IN ('known','partial')) THEN RAISE EXCEPTION 'User supersession requires attributed results' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER residual_supersession_publication AFTER INSERT ON residual_history_supersessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION residual_supersession_publication_guard();

--> statement-breakpoint
-- A staged change names the boundary it proposes to replace, never an implicit winner.
CREATE FUNCTION residual_staged_boundary_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE predecessor uuid; reporting date;
BEGIN
 SELECT m.reporting_month INTO reporting FROM residual_revisions r JOIN residual_months m ON m.id=r.month_id WHERE r.id=NEW.revision_id;
 IF NEW.effective_month IS DISTINCT FROM reporting THEN RAISE EXCEPTION 'Staged term must start in reporting month' USING ERRCODE='23514'; END IF;
 IF NEW.intent='month_only' THEN
  IF NEW.replaces_term_version_id IS NOT NULL THEN RAISE EXCEPTION 'Month-only override cannot replace recurring terms' USING ERRCODE='23514'; END IF;
 ELSE
  SELECT id INTO predecessor FROM residual_term_versions WHERE schedule_id=NEW.schedule_id AND effective_month=NEW.effective_month ORDER BY generation DESC LIMIT 1;
  IF NEW.replaces_term_version_id IS DISTINCT FROM predecessor THEN RAISE EXCEPTION 'Staged boundary predecessor changed' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER residual_staged_boundary_guard BEFORE INSERT OR UPDATE ON residual_allocation_changes FOR EACH ROW EXECUTE FUNCTION residual_staged_boundary_guard();
