-- Phase 1b of the responsibility rollout. This migration is safe while the
-- previously deployed application code still omits Owner and Assignee: the
-- trigger derives both from immutable creator provenance and rejects inactive
-- or cross-organization responsibility identities atomically with the write.
ALTER TABLE "applications" ALTER COLUMN "owner_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "assignee_user_id" DROP NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "applications_id_organization_scope_idx" ON "applications" USING btree ("id","organization_id");--> statement-breakpoint
ALTER TABLE "application_responsibility_history" ADD CONSTRAINT "application_responsibility_history_application_scope_fk" FOREIGN KEY ("application_id","organization_id") REFERENCES "public"."applications"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'applications_owner_membership_scope_fk'
  ) THEN
    ALTER TABLE "applications"
      ADD CONSTRAINT "applications_owner_membership_scope_fk"
      FOREIGN KEY ("organization_id","owner_user_id")
      REFERENCES "public"."organization_memberships"("organization_id","user_id")
      ON DELETE restrict ON UPDATE no action NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'applications_assignee_membership_scope_fk'
  ) THEN
    ALTER TABLE "applications"
      ADD CONSTRAINT "applications_assignee_membership_scope_fk"
      FOREIGN KEY ("organization_id","assignee_user_id")
      REFERENCES "public"."organization_memberships"("organization_id","user_id")
      ON DELETE restrict ON UPDATE no action NOT VALID;
  END IF;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "ensure_active_application_responsibility_memberships"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  owner_membership_status "organization_membership_status";
  assignee_membership_status "organization_membership_status";
BEGIN
  -- During the mixed-version window, legacy writers still provide only creator
  -- provenance. Their responsibility defaults are derived in the database so
  -- the old code remains writable without granting an unassigned Application.
  NEW."owner_user_id" := COALESCE(NEW."owner_user_id", NEW."created_by_user_id");
  NEW."assignee_user_id" := COALESCE(NEW."assignee_user_id", NEW."created_by_user_id");

  IF NEW."owner_user_id" IS NULL OR NEW."assignee_user_id" IS NULL THEN
    RAISE EXCEPTION 'Application Owner and Assignee are required.' USING ERRCODE = '23502';
  END IF;

  SELECT status
    INTO owner_membership_status
    FROM "organization_memberships"
   WHERE "organization_id" = NEW."organization_id"
     AND "user_id" = NEW."owner_user_id"
   FOR SHARE;

  IF owner_membership_status IS DISTINCT FROM 'active'::"organization_membership_status" THEN
    RAISE EXCEPTION 'Application Owner must be an active member of the Application organization.'
      USING ERRCODE = '23514';
  END IF;

  SELECT status
    INTO assignee_membership_status
    FROM "organization_memberships"
   WHERE "organization_id" = NEW."organization_id"
     AND "user_id" = NEW."assignee_user_id"
   FOR SHARE;

  IF assignee_membership_status IS DISTINCT FROM 'active'::"organization_membership_status" THEN
    RAISE EXCEPTION 'Application Assignee must be an active member of the Application organization.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "applications_active_responsibility_guard" ON "applications";--> statement-breakpoint
CREATE TRIGGER "applications_active_responsibility_guard"
BEFORE INSERT OR UPDATE OF "organization_id", "created_by_user_id", "owner_user_id", "assignee_user_id" ON "applications"
FOR EACH ROW
EXECUTE FUNCTION "ensure_active_application_responsibility_memberships"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "prevent_invalid_application_responsibility_membership"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR (OLD."status" = 'active' AND NEW."status" <> 'active') THEN
    IF EXISTS (
      SELECT 1
      FROM "applications"
      WHERE "organization_id" = OLD."organization_id"
        AND ("owner_user_id" = OLD."user_id" OR "assignee_user_id" = OLD."user_id")
    ) THEN
      RAISE EXCEPTION 'Cannot disable or remove a member while they own or are assigned to Applications. Reassign those Applications first.'
        USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM "online_application_forms"
      WHERE "organization_id" = OLD."organization_id"
        AND "created_by_user_id" = OLD."user_id"
        AND "status" = 'published'
        AND "archived_at" IS NULL
    ) THEN
      RAISE EXCEPTION 'Cannot disable or remove a member while they created published reusable public forms. Reassign, transfer through an approved administrative mechanism, or deactivate those forms first.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "organization_memberships_application_responsibility_guard" ON "organization_memberships";--> statement-breakpoint
CREATE TRIGGER "organization_memberships_application_responsibility_guard"
BEFORE DELETE OR UPDATE OF "status" ON "organization_memberships"
FOR EACH ROW
EXECUTE FUNCTION "prevent_invalid_application_responsibility_membership"();
