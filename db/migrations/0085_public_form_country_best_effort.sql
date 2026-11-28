-- Country is secondary Activity evidence. Isolate only its INSERT in a
-- subtransaction, retaining the authoritative writer's locks and occurrence.
CREATE FUNCTION public.record_public_form_country(
  p_organization_id uuid,
  p_application_id uuid,
  p_session_id uuid,
  p_source_key text,
  p_action text,
  p_country text,
  p_occurred_at timestamptz
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog
SET lock_timeout = '250ms'
AS $country_observation$
BEGIN
  INSERT INTO public.application_country_observations
    (organization_id, application_id, public_submission_session_id,
     source_key, action, country, occurred_at, provenance)
  VALUES (p_organization_id, p_application_id, p_session_id,
          p_source_key, p_action, p_country, p_occurred_at, 'live')
  ON CONFLICT (organization_id, source_key) DO NOTHING;
  RETURN true;
EXCEPTION WHEN OTHERS THEN
  -- Never include record identifiers, request data, or the database error text.
  RAISE WARNING 'Public form country observation unavailable (SQLSTATE %)', SQLSTATE;
  RETURN false;
END;
$country_observation$;
