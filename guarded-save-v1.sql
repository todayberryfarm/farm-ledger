-- Administrative migration: apply first on a separate test project after inspecting RLS.
-- Production schema confirmed on 2026-12-22: app_storage.value is jsonb containing
-- a JSON string (not a JSON array). Preserve that exact representation.
-- Creating this function does not modify any stored farm records.
BEGIN;
CREATE OR REPLACE FUNCTION public.farm_guarded_save_v1(p_key text, p_expected text, p_value text)
RETURNS TABLE(key text, value text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF p_key IS NULL OR p_key NOT IN ('ledger-entries','farm-journal-entries','farm-journal-pest') OR p_value IS NULL THEN
    RAISE EXCEPTION 'unsupported record key';
  END IF;
  IF jsonb_typeof(p_value::jsonb) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'expected record array';
  END IF;
  IF p_expected IS NULL THEN
    RETURN QUERY INSERT INTO public.app_storage AS a(key, shared, value)
      VALUES (p_key, true, to_jsonb(p_value))
      RETURNING a.key, (a.value #>> '{}');
  ELSE
    RETURN QUERY UPDATE public.app_storage AS a
      SET value = to_jsonb(p_value), updated_at = now()
      WHERE a.key = p_key AND a.shared = true
        AND a.value IS NOT DISTINCT FROM to_jsonb(p_expected)
      RETURNING a.key, (a.value #>> '{}');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'record changed or access denied';
    END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.farm_guarded_save_v1(text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.farm_guarded_save_v1(text,text,text) TO authenticated;
COMMIT;
