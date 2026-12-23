CREATE FUNCTION public.farm_sales_guarded_save_v1(
  p_key text, p_expected text, p_value text
)
RETURNS TABLE(key text, value text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  old_obj jsonb;
  new_obj jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.app_storage'::regclass AND relrowsecurity
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'access denied';
  END IF;
  IF p_key IS NULL OR p_expected IS NULL OR p_value IS NULL
     OR length(p_key) > 160
     OR p_key !~ '^[A-Za-z0-9_-]+$' THEN
    RAISE EXCEPTION 'invalid sales record';
  END IF;
  old_obj := p_expected::jsonb;
  new_obj := p_value::jsonb;
  IF jsonb_typeof(old_obj) IS DISTINCT FROM 'object'
     OR jsonb_typeof(new_obj) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid sales data';
  END IF;
  IF left(p_key,17) = 'farm-delivery-v1-' THEN
    IF p_key IS DISTINCT FROM 'farm-delivery-v1-' || (old_obj->>'id')
       OR p_key IS DISTINCT FROM 'farm-delivery-v1-' || (new_obj->>'id') THEN
      RAISE EXCEPTION 'invalid delivery identity';
    END IF;
  ELSIF left(p_key,16) = 'farm-auction-v1-' THEN
    IF p_key IS DISTINCT FROM 'farm-auction-v1-' || (old_obj->>'date') || '-' || (old_obj->>'corp')
       OR p_key IS DISTINCT FROM 'farm-auction-v1-' || (new_obj->>'date') || '-' || (new_obj->>'corp') THEN
      RAISE EXCEPTION 'invalid auction identity';
    END IF;
  ELSE
    RAISE EXCEPTION 'unsupported sales key';
  END IF;
  RETURN QUERY UPDATE public.app_storage AS a
    SET value = to_jsonb(p_value), updated_at = now()
    WHERE a.key = p_key AND a.shared = true
      AND a.value = to_jsonb(p_expected)
    RETURNING a.key, a.value #>> '{}';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '40001',
      MESSAGE = 'record changed or access denied';
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.farm_sales_guarded_save_v1(text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.farm_sales_guarded_save_v1(text,text,text) TO authenticated;
