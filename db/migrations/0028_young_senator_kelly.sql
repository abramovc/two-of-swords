ALTER TABLE "application_packet_setups" DROP CONSTRAINT "application_packet_setups_primary_signer_recipient_id_application_recipients_id_fk";
--> statement-breakpoint
CREATE UNIQUE INDEX "application_recipients_id_application_organization_idx" ON "application_recipients" USING btree ("id","application_id","organization_id");
--> statement-breakpoint
ALTER TABLE "application_packet_setups" ADD CONSTRAINT "application_packet_setups_primary_signer_recipient_scope_fk" FOREIGN KEY ("primary_signer_recipient_id","application_id","organization_id") REFERENCES "public"."application_recipients"("id","application_id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
