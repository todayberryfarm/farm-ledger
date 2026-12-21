-- Administrative migration: apply only after inspecting RLS and testing on a separate project.
-- No record data is changed or migrated by creating this function.
BEGIN;
CREATE OR REPLACE FUNCTION public.farm_guarded_save_v1(p_key text, p_expected text, p_value text)
RETURNS TABLE(key text, value text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF p_key NOT IN ('ledger-entries','farm-journal-entries','farm-journal-pest') OR p_value IS NULL THEN
    RAISE EXCEPTION 'unsupported record key';
  END IF;
  IF jsonb_typeof(p_value::jsonb) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'expected record array';
  END IF;
  IF p_expected IS NULL THEN
    RETURN QUERY INSERT INTO public.app_storage AS a(key, shared, value)
      VALUES (p_key, true, p_value) RETURNING a.key::text, a.value::text;
  ELSE
    RETURN QUERY UPDATE public.app_storage AS a
      SET value = p_value
      WHERE a.key = p_key AND a.shared = true AND a.value IS NOT DISTINCT FROM p_expected
      RETURNING a.key::text, a.value::text;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'record changed or access denied';
    END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.farm_guarded_save_v1(text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.farm_guarded_save_v1(text,text,text) TO authenticated;
COMMIT;
