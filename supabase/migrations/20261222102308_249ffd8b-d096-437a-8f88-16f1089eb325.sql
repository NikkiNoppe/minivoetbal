CREATE OR REPLACE FUNCTION private.bulk_manage_matches_for_session(
  p_session_token uuid,
  p_operation text,
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_role text;
  v_org_id integer;
  v_rows integer := 0;
  v_item jsonb;
  v_match_id integer;
  v_home_id integer;
  v_away_id integer;
  v_home_pos integer;
  v_away_pos integer;
  v_home_org integer;
  v_away_org integer;
  v_is_cup boolean;
  v_is_playoff boolean;
  v_played_count integer;
BEGIN
  SELECT s.role, s.organization_id
  INTO v_role, v_org_id
  FROM private.resolve_app_session(p_session_token) s
  LIMIT 1;

  IF v_role IS NULL OR v_role <> 'admin' OR v_org_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Alleen admins');
  END IF;

  IF p_operation IN (
    'delete_by_unique_numbers',
    'delete_by_match_ids',
    'delete_competition',
    'delete_cup'
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error',
      'Wedstrijden mogen niet hard verwijderd worden. Sluit eerst het seizoen af via SuperAdmin → Platform → Seizoen afsluiten.'
    );
  END IF;

  IF p_operation = 'insert' THEN
    IF jsonb_typeof(p_payload) <> 'array' THEN
      RETURN jsonb_build_object('success', false, 'error', 'payload moet een array zijn');
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_payload)
    LOOP
      v_home_id := NULLIF(v_item->>'home_team_id', '')::integer;
      v_away_id := NULLIF(v_item->>'away_team_id', '')::integer;
      v_is_cup := COALESCE((v_item->>'is_cup_match')::boolean, false);
      v_is_playoff := COALESCE((v_item->>'is_playoff_match')::boolean, false);
      v_home_org := NULL;
      v_away_org := NULL;

      IF v_home_id IS NULL THEN
        IF NOT v_is_cup AND NOT v_is_playoff THEN
          RETURN jsonb_build_object(
            'success', false,
            'error',
            'home_team_id is verplicht voor competitiewedstrijden'
          );
        END IF;
      ELSE
        SELECT t.organization_id INTO v_home_org
        FROM public.teams t
        WHERE t.team_id = v_home_id;

        IF v_home_org IS DISTINCT FROM v_org_id THEN
          RETURN jsonb_build_object(
            'success', false,
            'error',
            'Wedstrijd hoort niet bij actieve organisatie'
          );
        END IF;
      END IF;

      IF v_away_id IS NOT NULL THEN
        SELECT t.organization_id INTO v_away_org
        FROM public.teams t
        WHERE t.team_id = v_away_id;

        IF v_away_org IS DISTINCT FROM v_org_id THEN
          RETURN jsonb_build_object(
            'success', false,
            'error',
            'Uitploeg hoort niet bij actieve organisatie'
          );
        END IF;
      END IF;

      INSERT INTO public.matches (
        unique_number,
        speeldag,
        home_team_id,
        away_team_id,
        match_date,
        location,
        is_cup_match,
        is_submitted,
        is_locked,
        home_score,
        away_score,
        organization_id,
        is_playoff_match,
        is_playoff_finalized,
        home_position,
        away_position,
        playoff_type
      ) VALUES (
        v_item->>'unique_number',
        v_item->>'speeldag',
        v_home_id,
        v_away_id,
        (v_item->>'match_date')::timestamptz,
        v_item->>'location',
        v_is_cup,
        COALESCE((v_item->>'is_submitted')::boolean, false),
        COALESCE((v_item->>'is_locked')::boolean, false),
        NULLIF(v_item->>'home_score', '')::integer,
        NULLIF(v_item->>'away_score', '')::integer,
        v_org_id,
        v_is_playoff,
        COALESCE((v_item->>'is_playoff_finalized')::boolean, false),
        NULLIF(v_item->>'home_position', '')::integer,
        NULLIF(v_item->>'away_position', '')::integer,
        NULLIF(v_item->>'playoff_type', '')
      );
      v_rows := v_rows + 1;
    END LOOP;

    RETURN jsonb_build_object('success', true, 'inserted', v_rows);
  END IF;

  IF p_operation = 'fill_playoff_slots' THEN
    IF jsonb_typeof(p_payload) <> 'array' OR jsonb_array_length(p_payload) = 0 THEN
      RETURN jsonb_build_object('success', false, 'error', 'Geen play-offtoewijzingen opgegeven');
    END IF;

    BEGIN
      FOR v_item IN SELECT value FROM jsonb_array_elements(p_payload)
      LOOP
        v_match_id := NULLIF(v_item->>'match_id', '')::integer;
        v_home_id := NULLIF(v_item->>'home_team_id', '')::integer;
        v_away_id := NULLIF(v_item->>'away_team_id', '')::integer;
        v_home_pos := NULLIF(v_item->>'home_position', '')::integer;
        v_away_pos := NULLIF(v_item->>'away_position', '')::integer;

        IF v_match_id IS NULL OR v_home_id IS NULL OR v_away_id IS NULL
           OR v_home_pos IS NULL OR v_away_pos IS NULL THEN
          RAISE EXCEPTION 'Onvolledige play-offtoewijzing voor wedstrijd %', COALESCE(v_match_id::text, '?');
        END IF;

        IF v_home_id = v_away_id THEN
          RAISE EXCEPTION 'Thuis- en uitploeg mogen niet gelijk zijn (wedstrijd %)', v_match_id;
        END IF;

        SELECT t.organization_id INTO v_home_org FROM public.teams t WHERE t.team_id = v_home_id;
        SELECT t.organization_id INTO v_away_org FROM public.teams t WHERE t.team_id = v_away_id;
        IF v_home_org IS DISTINCT FROM v_org_id OR v_away_org IS DISTINCT FROM v_org_id THEN
          RAISE EXCEPTION 'Ploeg hoort niet bij actieve organisatie (wedstrijd %)', v_match_id;
        END IF;

        UPDATE public.matches m
        SET
          home_team_id = v_home_id,
          away_team_id = v_away_id,
          home_position = v_home_pos,
          away_position = v_away_pos,
          is_playoff_finalized = true
        WHERE m.match_id = v_match_id
          AND m.organization_id = v_org_id
          AND m.is_playoff_match = true
          AND m.season_label IS NULL
          AND m.home_score IS NULL
          AND m.away_score IS NULL
          AND COALESCE(m.is_submitted, false) = false;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Open play-offslot % niet gevonden of al gespeeld', v_match_id;
        END IF;

        v_rows := v_rows + 1;
      END LOOP;

      RETURN jsonb_build_object('success', true, 'updated', v_rows);
    EXCEPTION WHEN OTHERS THEN
      RETURN jsonb_build_object('success', false, 'error', SQLERRM);
    END;
  END IF;

  IF p_operation = 'reset_playoff_slots' THEN
    SELECT count(*)
    INTO v_played_count
    FROM public.matches m
    WHERE m.organization_id = v_org_id
      AND m.is_playoff_match = true
      AND m.season_label IS NULL
      AND (m.home_score IS NOT NULL OR m.away_score IS NOT NULL OR COALESCE(m.is_submitted, false) = true);

    IF v_played_count > 0 THEN
      RETURN jsonb_build_object(
        'success', false,
        'error',
        'Kan niet terugzetten naar open momenten: er zijn al play-offuitslagen ingevuld.'
      );
    END IF;

    UPDATE public.matches m
    SET
      home_team_id = NULL,
      away_team_id = NULL,
      home_position = NULL,
      away_position = NULL,
      is_playoff_finalized = false
    WHERE m.organization_id = v_org_id
      AND m.is_playoff_match = true
      AND m.season_label IS NULL;

    GET DIAGNOSTICS v_rows = ROW_COUNT;
    RETURN jsonb_build_object('success', true, 'updated', v_rows);
  END IF;

  RETURN jsonb_build_object('success', false, 'error', 'Onbekende operatie');
END;
$function$;