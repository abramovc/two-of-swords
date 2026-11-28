ALTER TYPE "public"."public_submission_session_status" ADD VALUE 'initialized' BEFORE 'opened';--> statement-breakpoint
ALTER TABLE "public_submission_sessions" ADD COLUMN "initialized_by_caller_id" uuid;--> statement-breakpoint
ALTER TABLE "public_submission_sessions" ADD CONSTRAINT "public_submission_sessions_initialized_by_caller_id_partner_callers_id_fk" FOREIGN KEY ("initialized_by_caller_id") REFERENCES "public"."partner_callers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_submission_sessions" ADD CONSTRAINT "public_sessions_initialized_state_check" CHECK ("public_submission_sessions"."status"::text <> 'initialized' or ("public_submission_sessions"."initialized_by_caller_id" is not null and "public_submission_sessions"."last_seen_at" is null and "public_submission_sessions"."submitted_at" is null and "public_submission_sessions"."converted_at" is null and "public_submission_sessions"."converted_application_id" is null and "public_submission_sessions"."converted_merchant_id" is null and "public_submission_sessions"."email" is null));
--> statement-breakpoint
-- Attribution is historical: disabling a caller must not strand its merchant.
-- Scope and provenance remain enforced after the first real Start.
CREATE FUNCTION guard_public_session_initializer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.initialized_by_caller_id IS DISTINCT FROM OLD.initialized_by_caller_id
      OR (OLD.initialized_by_caller_id IS NOT NULL AND (
        NEW.organization_id IS DISTINCT FROM OLD.organization_id
        OR NEW.individual_packet_completion_link_id IS DISTINCT FROM OLD.individual_packet_completion_link_id)) THEN
      RAISE EXCEPTION 'Session initializer provenance is immutable.' USING ERRCODE = '23514';
    END IF;
    IF NEW.status::text = 'initialized' AND OLD.status::text <> 'initialized' THEN
      RAISE EXCEPTION 'A started session cannot become pre-open.' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.initialized_by_caller_id IS NOT NULL THEN
    IF TG_OP = 'INSERT' AND NEW.status::text <> 'initialized' THEN
      RAISE EXCEPTION 'Machine initialization must begin pre-open.' USING ERRCODE = '23514';
    END IF;
    IF NEW.source_type::text <> 'individual_packet' OR NEW.online_application_form_id IS NOT NULL THEN
      RAISE EXCEPTION 'Session initializer scope is invalid.' USING ERRCODE = '23514';
    END IF;
    PERFORM 1 FROM individual_packet_completion_links l
      JOIN applications a ON a.id = l.application_id AND a.organization_id = l.organization_id
      WHERE l.id = NEW.individual_packet_completion_link_id AND l.organization_id = NEW.organization_id
        AND l.created_by_caller_id = NEW.initialized_by_caller_id
        AND a.created_by_caller_id = NEW.initialized_by_caller_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Session initializer scope is invalid.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER public_session_initializer_guard BEFORE INSERT OR UPDATE OF
  initialized_by_caller_id, organization_id, individual_packet_completion_link_id, source_type, online_application_form_id, status
ON public_submission_sessions FOR EACH ROW EXECUTE FUNCTION guard_public_session_initializer();
