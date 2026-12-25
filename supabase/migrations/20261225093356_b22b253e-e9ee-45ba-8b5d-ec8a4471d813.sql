DO $do$
DECLARE def text;
BEGIN
SELECT pg_get_functiondef('private.bulk_manage_matches_for_session(uuid,text,jsonb)'::regprocedure) INTO def;
def := replace(def, 'IF p_operation = ''reset_playoff_slots'' THEN', 'IF p_operation IN (''reset_playoff_slots'', ''unfinalize_playoff_concepts'') THEN');
def := replace(def, '      home_position = NULL,
      away_position = NULL,', '      home_position = CASE WHEN p_operation = ''unfinalize_playoff_concepts'' THEN m.home_position ELSE NULL END,
      away_position = CASE WHEN p_operation = ''unfinalize_playoff_concepts'' THEN m.away_position ELSE NULL END,');
EXECUTE def;
END;
$do$;