ALTER FUNCTION public.bulk_manage_matches_for_session(uuid,text,jsonb) SECURITY INVOKER;
GRANT EXECUTE ON FUNCTION private.bulk_manage_matches_for_session(uuid,text,jsonb) TO authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;