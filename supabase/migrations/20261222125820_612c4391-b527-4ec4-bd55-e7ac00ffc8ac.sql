DO $do$
DECLARE def text;
BEGIN
SELECT pg_get_functiondef('private.bulk_manage_matches_for_session(uuid,text,jsonb)'::regprocedure) INTO def;
def := replace(def, '    BEGIN
      FOR v_item IN SELECT value FROM jsonb_array_elements(p_payload)', '    PERFORM 1 FROM public.matches m WHERE m.organization_id = v_org_id AND m.is_playoff_match = true AND m.season_label IS NULL ORDER BY m.match_id FOR UPDATE;
    IF jsonb_array_length(p_payload) <> (SELECT count(*) FROM public.matches m WHERE m.organization_id = v_org_id AND m.is_playoff_match = true AND m.season_label IS NULL)
       OR jsonb_array_length(p_payload) <> (SELECT count(DISTINCT value->>''match_id'') FROM jsonb_array_elements(p_payload)) THEN
      RETURN jsonb_build_object(''success'', false, ''error'', ''Het voorbeeld is onvolledig of verouderd. Genereer opnieuw.'');
    END IF;
    BEGIN
      FOR v_item IN SELECT value FROM jsonb_array_elements(p_payload)');
def := replace(def, '          AND m.season_label IS NULL
          AND m.home_score IS NULL', '          AND m.season_label IS NULL
          AND m.home_team_id IS NULL AND m.away_team_id IS NULL
          AND m.home_position IS NULL AND m.away_position IS NULL
          AND COALESCE(m.is_playoff_finalized, false) = false
          AND m.match_date = (v_item->>''match_date'')::timestamptz
          AND m.location IS NOT DISTINCT FROM (v_item->>''location'')
          AND m.speeldag IS NOT DISTINCT FROM (v_item->>''speeldag'')
          AND m.playoff_type IS NOT DISTINCT FROM (v_item->>''playoff_type'')
          AND m.home_score IS NULL');
def := replace(def, '  IF p_operation = ''reset_playoff_slots'' THEN
    SELECT count(*)', '  IF p_operation = ''reset_playoff_slots'' THEN
    PERFORM 1 FROM public.matches m WHERE m.organization_id = v_org_id AND m.is_playoff_match = true AND m.season_label IS NULL ORDER BY m.match_id FOR UPDATE;
    SELECT count(*)');
EXECUTE def;
END;
$do$;