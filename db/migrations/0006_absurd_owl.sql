CREATE TABLE "public_submission_bank_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"public_submission_session_id" uuid NOT NULL,
	"purpose" text DEFAULT 'deposits_and_withdrawals' NOT NULL,
	"encrypted_payload" jsonb NOT NULL,
	"masked_summary" jsonb NOT NULL,
	"encryption_key_id" text NOT NULL,
	"encryption_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "public_submission_bank_accounts" ADD CONSTRAINT "public_submission_bank_accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_bank_accounts" ADD CONSTRAINT "public_submission_bank_accounts_public_submission_session_id_public_submission_sessions_id_fk" FOREIGN KEY ("public_submission_session_id") REFERENCES "public"."public_submission_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "public_submission_bank_accounts_organization_id_idx" ON "public_submission_bank_accounts" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "public_submission_bank_accounts_session_purpose_idx" ON "public_submission_bank_accounts" USING btree ("public_submission_session_id","purpose");