CREATE TYPE "public"."application_responsibility_type" AS ENUM('owner', 'assignee', 'waiting_on');--> statement-breakpoint
CREATE TYPE "public"."application_waiting_on" AS ENUM('payline', 'merchant');--> statement-breakpoint
CREATE TABLE "application_responsibility_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"responsibility_type" "application_responsibility_type" NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"previous_user_id" uuid,
	"next_user_id" uuid,
	"previous_waiting_on" "application_waiting_on",
	"next_waiting_on" "application_waiting_on",
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_responsibility_history_payload_check" CHECK ((
        ("application_responsibility_history"."responsibility_type" in ('owner', 'assignee')
          and "application_responsibility_history"."previous_user_id" is not null
          and "application_responsibility_history"."next_user_id" is not null
          and "application_responsibility_history"."previous_waiting_on" is null
          and "application_responsibility_history"."next_waiting_on" is null)
        or
        ("application_responsibility_history"."responsibility_type" = 'waiting_on'
          and "application_responsibility_history"."previous_user_id" is null
          and "application_responsibility_history"."next_user_id" is null)
      ))
);
--> statement-breakpoint
ALTER TABLE "application_packet_setups" ALTER COLUMN "assigned_agent_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "owner_user_id" uuid;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "assignee_user_id" uuid;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "waiting_on" "application_waiting_on";--> statement-breakpoint
UPDATE "applications"
SET
  "owner_user_id" = "created_by_user_id",
  "assignee_user_id" = "created_by_user_id"
WHERE "owner_user_id" IS NULL OR "assignee_user_id" IS NULL;--> statement-breakpoint
ALTER TABLE "application_responsibility_history" ADD CONSTRAINT "application_responsibility_history_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_responsibility_history" ADD CONSTRAINT "application_responsibility_history_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_responsibility_history" ADD CONSTRAINT "application_responsibility_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_responsibility_history" ADD CONSTRAINT "application_responsibility_history_previous_user_id_users_id_fk" FOREIGN KEY ("previous_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_responsibility_history" ADD CONSTRAINT "application_responsibility_history_next_user_id_users_id_fk" FOREIGN KEY ("next_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_responsibility_history_organization_id_idx" ON "application_responsibility_history" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "application_responsibility_history_application_occurred_at_idx" ON "application_responsibility_history" USING btree ("application_id","occurred_at");--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_assignee_user_id_users_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "applications_owner_user_id_idx" ON "applications" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "applications_assignee_user_id_idx" ON "applications" USING btree ("assignee_user_id");--> statement-breakpoint
CREATE INDEX "applications_org_owner_user_id_idx" ON "applications" USING btree ("organization_id","owner_user_id");--> statement-breakpoint
CREATE INDEX "applications_org_assignee_user_id_idx" ON "applications" USING btree ("organization_id","assignee_user_id");--> statement-breakpoint
