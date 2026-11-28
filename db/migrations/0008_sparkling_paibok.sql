CREATE TABLE "individual_packet_completion_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"assigned_agent_user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"token_expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"last_opened_at" timestamp with time zone,
	"setup_snapshot" jsonb DEFAULT '{"sourceType":"individual_packet","sourceLabel":"Individual merchant packet","productType":"payment_processing","packetPackage":"pre_application","sourceMetadata":{"createdFrom":"applications_new","mode":"individual_packet"}}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "public_submission_sessions" ADD COLUMN "individual_packet_completion_link_id" uuid;--> statement-breakpoint
ALTER TABLE "individual_packet_completion_links" ADD CONSTRAINT "individual_packet_completion_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "individual_packet_completion_links" ADD CONSTRAINT "individual_packet_completion_links_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "individual_packet_completion_links" ADD CONSTRAINT "individual_packet_completion_links_assigned_agent_user_id_users_id_fk" FOREIGN KEY ("assigned_agent_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "individual_packet_completion_links_organization_id_idx" ON "individual_packet_completion_links" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "individual_packet_completion_links_assigned_agent_user_id_idx" ON "individual_packet_completion_links" USING btree ("assigned_agent_user_id");--> statement-breakpoint
CREATE INDEX "individual_packet_completion_links_status_idx" ON "individual_packet_completion_links" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "individual_packet_completion_links_token_hash_idx" ON "individual_packet_completion_links" USING btree ("token_hash");--> statement-breakpoint
ALTER TABLE "public_submission_sessions" ADD CONSTRAINT "public_submission_sessions_individual_packet_completion_link_id_individual_packet_completion_links_id_fk" FOREIGN KEY ("individual_packet_completion_link_id") REFERENCES "public"."individual_packet_completion_links"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "public_submission_sessions_individual_packet_completion_link_id_idx" ON "public_submission_sessions" USING btree ("individual_packet_completion_link_id");