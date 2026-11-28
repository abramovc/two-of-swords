CREATE TABLE "application_packet_setups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"packet_package" text DEFAULT 'pre_application' NOT NULL,
	"assigned_agent_user_id" uuid NOT NULL,
	"signature_required" boolean,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_pricing" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"pricing_mode" text,
	"selected_pricing_template_key" text,
	"pricing_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"modified_from_template" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"email" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "product_type" text DEFAULT 'payment_processing' NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "processor_target" text;--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD CONSTRAINT "application_packet_setups_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD CONSTRAINT "application_packet_setups_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD CONSTRAINT "application_packet_setups_assigned_agent_user_id_users_id_fk" FOREIGN KEY ("assigned_agent_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_pricing" ADD CONSTRAINT "application_pricing_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_pricing" ADD CONSTRAINT "application_pricing_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_recipients" ADD CONSTRAINT "application_recipients_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_recipients" ADD CONSTRAINT "application_recipients_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_packet_setups_organization_id_idx" ON "application_packet_setups" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_packet_setups_application_id_idx" ON "application_packet_setups" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_packet_setups_assigned_agent_user_id_idx" ON "application_packet_setups" USING btree ("assigned_agent_user_id");--> statement-breakpoint
CREATE INDEX "application_pricing_organization_id_idx" ON "application_pricing" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_pricing_application_id_idx" ON "application_pricing" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_recipients_organization_id_idx" ON "application_recipients" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_recipients_application_id_idx" ON "application_recipients" USING btree ("application_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_recipients_application_sort_order_idx" ON "application_recipients" USING btree ("application_id","sort_order");