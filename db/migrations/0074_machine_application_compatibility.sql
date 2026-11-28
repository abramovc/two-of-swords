ALTER TABLE "applications" ALTER COLUMN "created_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "owner_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "assignee_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "individual_packet_completion_links" ALTER COLUMN "created_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "individual_packet_completion_links" ALTER COLUMN "assigned_agent_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "created_by_caller_id" uuid;--> statement-breakpoint
ALTER TABLE "individual_packet_completion_links" ADD COLUMN "created_by_caller_id" uuid;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_created_by_caller_id_partner_callers_id_fk" FOREIGN KEY ("created_by_caller_id") REFERENCES "public"."partner_callers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "individual_packet_completion_links" ADD CONSTRAINT "individual_packet_completion_links_created_by_caller_id_partner_callers_id_fk" FOREIGN KEY ("created_by_caller_id") REFERENCES "public"."partner_callers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "applications_caller_idx" ON "applications" USING btree ("created_by_caller_id");--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_creator_check" CHECK (("applications"."created_by_user_id" is null) <> ("applications"."created_by_caller_id" is null));--> statement-breakpoint
ALTER TABLE "individual_packet_completion_links" ADD CONSTRAINT "individual_packet_links_creator_check" CHECK (("individual_packet_completion_links"."created_by_user_id" is null) <> ("individual_packet_completion_links"."created_by_caller_id" is null));
--> statement-breakpoint
-- Preserve 0030 defaults for human writers; machine allocations stay independent.
CREATE OR REPLACE FUNCTION ensure_active_application_responsibility_memberships()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE member_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id
    OR NEW.created_by_caller_id IS DISTINCT FROM OLD.created_by_caller_id) THEN
    RAISE EXCEPTION 'Application provenance is immutable.' USING ERRCODE = '23514';
  END IF;
  IF NEW.created_by_caller_id IS NULL THEN
    NEW.owner_user_id := COALESCE(NEW.owner_user_id, NEW.created_by_user_id);
    NEW.assignee_user_id := COALESCE(NEW.assignee_user_id, NEW.created_by_user_id);
    IF NEW.owner_user_id IS NULL OR NEW.assignee_user_id IS NULL THEN
      RAISE EXCEPTION 'Human Application responsibilities are required.' USING ERRCODE = '23502';
    END IF;
  ELSE
    PERFORM 1 FROM partner_callers c JOIN partner_bindings b ON b.id = c.binding_id
      WHERE c.id = NEW.created_by_caller_id AND b.organization_id = NEW.organization_id
      FOR SHARE OF c, b;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Application caller scope is invalid.' USING ERRCODE = '23514';
    END IF;
  END IF;
  FOR member_id IN SELECT DISTINCT id FROM unnest(ARRAY[NEW.owner_user_id, NEW.assignee_user_id]) id WHERE id IS NOT NULL ORDER BY id LOOP
    PERFORM 1 FROM organization_memberships WHERE organization_id = NEW.organization_id
      AND user_id = member_id AND status = 'active' FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Application responsibility requires an active same-tenant member.' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER applications_active_responsibility_guard ON applications;
--> statement-breakpoint
CREATE TRIGGER applications_active_responsibility_guard
BEFORE INSERT OR UPDATE OF organization_id, created_by_user_id, created_by_caller_id, owner_user_id, assignee_user_id ON applications
FOR EACH ROW EXECUTE FUNCTION ensure_active_application_responsibility_memberships();
--> statement-breakpoint
CREATE FUNCTION guard_packet_link_creator_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.application_id IS DISTINCT FROM OLD.application_id
    OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id
    OR NEW.created_by_caller_id IS DISTINCT FROM OLD.created_by_caller_id) THEN
    RAISE EXCEPTION 'Packet link provenance is immutable.' USING ERRCODE = '23514';
  END IF;
  IF NEW.created_by_caller_id IS NOT NULL THEN
    PERFORM 1 FROM applications a WHERE a.id = NEW.application_id
      AND a.organization_id = NEW.organization_id AND a.created_by_caller_id = NEW.created_by_caller_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Packet link caller scope is invalid.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER packet_link_creator_scope_guard BEFORE INSERT OR UPDATE OF organization_id, application_id, created_by_user_id, created_by_caller_id
ON individual_packet_completion_links FOR EACH ROW EXECUTE FUNCTION guard_packet_link_creator_scope();

-- Caller and binding identity immutability is already enforced by 0073.
