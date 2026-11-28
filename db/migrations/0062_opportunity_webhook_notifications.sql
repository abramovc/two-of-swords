ALTER TABLE "opportunity_business_enrichments" ADD COLUMN "webhook_generation" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "opportunity_business_enrichments" ADD COLUMN "webhook_handled_generation" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "opportunity_website_analyses" ADD COLUMN "webhook_generation" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "opportunity_website_analyses" ADD COLUMN "webhook_handled_generation" bigint DEFAULT 0 NOT NULL;