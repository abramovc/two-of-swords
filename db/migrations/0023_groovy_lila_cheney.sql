CREATE TABLE "operational_email_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"notification_type" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"provider_message_id" text,
	"last_reason" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "operational_email_notifications_type_check" CHECK ("operational_email_notifications"."notification_type" in ('application_submitted')),
	CONSTRAINT "operational_email_notifications_status_check" CHECK ("operational_email_notifications"."status" in ('pending', 'sent', 'failed', 'skipped'))
);
--> statement-breakpoint
ALTER TABLE "operational_email_notifications" ADD CONSTRAINT "operational_email_notifications_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operational_email_notifications" ADD CONSTRAINT "operational_email_notifications_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "operational_email_notifications_organization_id_idx" ON "operational_email_notifications" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "operational_email_notifications_application_id_idx" ON "operational_email_notifications" USING btree ("application_id");--> statement-breakpoint
CREATE UNIQUE INDEX "operational_email_notifications_application_type_idx" ON "operational_email_notifications" USING btree ("application_id","notification_type");