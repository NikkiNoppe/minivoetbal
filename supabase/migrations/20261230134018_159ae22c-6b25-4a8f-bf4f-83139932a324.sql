CREATE OR REPLACE FUNCTION public.manage_team_cost_for_session(
  p_session_token uuid,
  p_cost_id integer,
  p_operation text,
  p_amount numeric DEFAULT NULL::numeric,
  p_cost_setting_id integer DEFAULT NULL::integer,
  p_team_id integer DEFAULT NULL::integer,
  p_transaction_date timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE sql
SET search_path TO 'public', 'private'
AS $function$
  SELECT private.manage_team_cost_for_session($1, $2, $3, $4, $5, $6, $7);
$function$;

GRANT EXECUTE ON FUNCTION public.manage_team_cost_for_session(uuid, integer, text, numeric, integer, integer, timestamp with time zone) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.manage_team_cost_for_session(uuid, integer, text, numeric, integer, integer, timestamp with time zone) TO authenticated;

NOTIFY pgrst, 'reload schema';