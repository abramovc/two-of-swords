ALTER TABLE "applications" DROP CONSTRAINT "applications_merchant_id_merchants_id_fk";
--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "merchant_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE set null ON UPDATE no action;