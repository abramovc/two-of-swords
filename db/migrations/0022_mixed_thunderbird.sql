CREATE TYPE "public"."document_request_round_item_status" AS ENUM('active', 'removed');--> statement-breakpoint
CREATE TYPE "public"."document_request_round_status" AS ENUM('draft', 'active', 'submitted', 'cancelled', 'expired');--> statement-breakpoint
CREATE TABLE "document_request_round_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"document_request_round_id" uuid NOT NULL,
	"document_request_row_id" uuid NOT NULL,
	"status" "document_request_round_item_status" DEFAULT 'active' NOT NULL,
	"included_by_user_id" uuid,
	"removed_by_user_id" uuid,
	"removed_at" timestamp with time zone,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_request_rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"public_document_upload_link_id" uuid NOT NULL,
	"status" "document_request_round_status" DEFAULT 'active' NOT NULL,
	"request_message_snapshot" text,
	"created_by_user_id" uuid,
	"activated_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD COLUMN "document_request_round_id" uuid;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD COLUMN "document_request_round_item_id" uuid;--> statement-breakpoint
ALTER TABLE "document_request_round_items" ADD CONSTRAINT "document_request_round_items_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_round_items" ADD CONSTRAINT "document_request_round_items_document_request_round_id_document_request_rounds_id_fk" FOREIGN KEY ("document_request_round_id") REFERENCES "public"."document_request_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_round_items" ADD CONSTRAINT "document_request_round_items_document_request_row_id_document_request_rows_id_fk" FOREIGN KEY ("document_request_row_id") REFERENCES "public"."document_request_rows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_round_items" ADD CONSTRAINT "document_request_round_items_included_by_user_id_users_id_fk" FOREIGN KEY ("included_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_round_items" ADD CONSTRAINT "document_request_round_items_removed_by_user_id_users_id_fk" FOREIGN KEY ("removed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_rounds" ADD CONSTRAINT "document_request_rounds_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_rounds" ADD CONSTRAINT "document_request_rounds_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_rounds" ADD CONSTRAINT "document_request_rounds_public_document_upload_link_id_public_document_upload_links_id_fk" FOREIGN KEY ("public_document_upload_link_id") REFERENCES "public"."public_document_upload_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_request_rounds" ADD CONSTRAINT "document_request_rounds_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_request_round_items_organization_id_idx" ON "document_request_round_items" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "document_request_round_items_round_id_idx" ON "document_request_round_items" USING btree ("document_request_round_id");--> statement-breakpoint
CREATE INDEX "document_request_round_items_row_id_idx" ON "document_request_round_items" USING btree ("document_request_row_id");--> statement-breakpoint
CREATE INDEX "document_request_round_items_status_idx" ON "document_request_round_items" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "document_request_round_items_round_row_uidx" ON "document_request_round_items" USING btree ("document_request_round_id","document_request_row_id");--> statement-breakpoint
CREATE INDEX "document_request_rounds_organization_id_idx" ON "document_request_rounds" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "document_request_rounds_application_id_idx" ON "document_request_rounds" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "document_request_rounds_link_id_idx" ON "document_request_rounds" USING btree ("public_document_upload_link_id");--> statement-breakpoint
CREATE INDEX "document_request_rounds_status_idx" ON "document_request_rounds" USING btree ("status");--> statement-breakpoint
CREATE INDEX "document_request_rounds_link_status_idx" ON "document_request_rounds" USING btree ("public_document_upload_link_id","status");--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD CONSTRAINT "public_submission_documents_document_request_round_id_document_request_rounds_id_fk" FOREIGN KEY ("document_request_round_id") REFERENCES "public"."document_request_rounds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_documents" ADD CONSTRAINT "public_submission_documents_document_request_round_item_id_document_request_round_items_id_fk" FOREIGN KEY ("document_request_round_item_id") REFERENCES "public"."document_request_round_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "public_submission_documents_request_round_id_idx" ON "public_submission_documents" USING btree ("document_request_round_id");--> statement-breakpoint
CREATE INDEX "public_submission_documents_request_round_item_id_idx" ON "public_submission_documents" USING btree ("document_request_round_item_id");