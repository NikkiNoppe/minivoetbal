DO $do$
DECLARE def text;
BEGIN
SELECT pg_get_functiondef('private.bulk_manage_matches_for_session(uuid,text,jsonb)'::regprocedure) INTO def;
def := replace(def, 'IF p_operation = ''fill_playoff_slots'' THEN', 'IF p_operation IN (''fill_playoff_slots'', ''finalize_playoff_concepts'') THEN');
def := replace(def, '          AND m.home_position IS NULL AND m.away_position IS NULL', '          AND ((p_operation = ''fill_playoff_slots'' AND m.home_position IS NULL AND m.away_position IS NULL)
            OR (p_operation = ''finalize_playoff_concepts'' AND m.home_position = v_home_pos AND m.away_position = v_away_pos))');
def := replace(def, '        IF v_home_id = v_away_id THEN', '        IF v_home_pos < 1 OR v_away_pos < 1 OR v_home_pos = v_away_pos THEN
          RAISE EXCEPTION ''Ongeldige play-offposities voor wedstrijd %'', v_match_id;
        END IF;
        IF v_home_id = v_away_id THEN');
EXECUTE def;
END;
$do$;
CREATE OR REPLACE FUNCTION public.bulk_manage_matches_for_session(p_session_token uuid, p_operation text, p_payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT private.bulk_manage_matches_for_session($1, $2, $3); $function$;
REVOKE EXECUTE ON FUNCTION public.bulk_manage_matches_for_session(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bulk_manage_matches_for_session(uuid,text,jsonb) TO anon, authenticated, service_role;