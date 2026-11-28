ALTER TABLE "application_packet_setups" ADD COLUMN "primary_signer_recipient_id" uuid;--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD COLUMN "signer_is_owner" boolean;--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD COLUMN "configured_owner_count" integer;--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD COLUMN "owner_one_initialized_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "application_recipients" ADD COLUMN "signer_title" text;--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD CONSTRAINT "application_packet_setups_primary_signer_recipient_id_application_recipients_id_fk" FOREIGN KEY ("primary_signer_recipient_id") REFERENCES "public"."application_recipients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_packet_setups_primary_signer_recipient_id_idx" ON "application_packet_setups" USING btree ("primary_signer_recipient_id");--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD CONSTRAINT "application_packet_setups_configured_owner_count_check" CHECK ("application_packet_setups"."configured_owner_count" is null or "application_packet_setups"."configured_owner_count" in (1, 2, 3));