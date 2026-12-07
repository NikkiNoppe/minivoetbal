-- Admin: speler overplaatsen naar ander team (zelfde organisatie).
-- Fix: automatic suspensions herberekenen via player_id in match-JSON (niet alleen huidige team_id).

CREATE OR REPLACE FUNCTION private.recalculate_automatic_suspensions(p_organization_id integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  rules_json jsonb;
  red_matches integer := 1;
  player_rec RECORD;
  match_rec RECORD;
  card_rec RECORD;
  roster jsonb;
  home_roster jsonb;
  away_roster jsonb;
  v_remaining integer;
  v_yellow integer;
  yellows_this integer;
  prev_yellow integer;
  rule_item jsonb;
  threshold integer;
  rule_matches integer;
  v_updated integer := 0;
  v_in_home boolean;
  v_in_away boolean;
BEGIN
  IF p_organization_id IS NULL THEN
    RETURN 0;
  END IF;

  SELECT s.setting_value
  INTO rules_json
  FROM public.application_settings s
  WHERE s.organization_id = p_organization_id
    AND s.setting_category = 'suspension_rules'
    AND s.setting_name = 'default_rules'
  LIMIT 1;

  IF rules_json IS NOT NULL THEN
    red_matches := COALESCE(
      (rules_json->'red_card_rules'->>'default_suspension_matches')::integer,
      1
    );
  END IF;

  FOR player_rec IN
    SELECT p.player_id, p.team_id
    FROM public.players p
    WHERE p.organization_id = p_organization_id
      AND p.team_id IS NOT NULL
      AND (
        COALESCE(p.red_cards, 0) > 0
        OR COALESCE(p.yellow_cards, 0) > 0
        OR COALESCE(p.suspended_matches_remaining, 0) > 0
      )
  LOOP
    v_remaining := 0;
    v_yellow := 0;

    -- Matches waar speler in lineup staat (ook oude ploeg) OF huidige team speelt (schorsing uitzitten).
    FOR match_rec IN
      SELECT
        m.match_id,
        m.match_date,
        m.home_team_id,
        m.away_team_id,
        m.home_players,
        m.away_players
      FROM public.matches m
      WHERE m.organization_id = p_organization_id
        AND m.is_submitted = true
        AND m.season_label IS NULL
        AND (
          m.home_team_id = player_rec.team_id
          OR m.away_team_id = player_rec.team_id
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(m.home_players) = 'array' THEN m.home_players ELSE '[]'::jsonb END
            ) AS player
            WHERE COALESCE(player->>'playerId', player->>'player_id', player->>'id') ~ '^[0-9]+$'
              AND COALESCE(player->>'playerId', player->>'player_id', player->>'id')::integer = player_rec.player_id
          )
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(m.away_players) = 'array' THEN m.away_players ELSE '[]'::jsonb END
            ) AS player
            WHERE COALESCE(player->>'playerId', player->>'player_id', player->>'id') ~ '^[0-9]+$'
              AND COALESCE(player->>'playerId', player->>'player_id', player->>'id')::integer = player_rec.player_id
          )
        )
      ORDER BY m.match_date, m.match_id
    LOOP
      IF v_remaining > 0 THEN
        v_remaining := v_remaining - 1;
      END IF;

      home_roster := CASE
        WHEN jsonb_typeof(match_rec.home_players) = 'array' THEN match_rec.home_players
        ELSE '[]'::jsonb
      END;
      away_roster := CASE
        WHEN jsonb_typeof(match_rec.away_players) = 'array' THEN match_rec.away_players
        ELSE '[]'::jsonb
      END;

      SELECT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(home_roster) AS player
        WHERE COALESCE(player->>'playerId', player->>'player_id', player->>'id') ~ '^[0-9]+$'
          AND COALESCE(player->>'playerId', player->>'player_id', player->>'id')::integer = player_rec.player_id
      ) INTO v_in_home;

      SELECT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(away_roster) AS player
        WHERE COALESCE(player->>'playerId', player->>'player_id', player->>'id') ~ '^[0-9]+$'
          AND COALESCE(player->>'playerId', player->>'player_id', player->>'id')::integer = player_rec.player_id
      ) INTO v_in_away;

      roster := CASE
        WHEN v_in_home THEN home_roster
        WHEN v_in_away THEN away_roster
        ELSE '[]'::jsonb
      END;

      FOR card_rec IN
        SELECT LOWER(COALESCE(
          player->>'cardType',
          player->>'card',
          player->>'card_type',
          player->>'kaart',
          'none'
        )) AS card_type
        FROM jsonb_array_elements(roster) AS player
        WHERE COALESCE(player->>'playerId', player->>'player_id', player->>'id') ~ '^[0-9]+$'
          AND COALESCE(player->>'playerId', player->>'player_id', player->>'id')::integer = player_rec.player_id
          AND LOWER(COALESCE(
            player->>'cardType',
            player->>'card',
            player->>'card_type',
            player->>'kaart',
            'none'
          )) NOT IN ('none', '')
      LOOP
        IF card_rec.card_type IN ('red', 'rood') THEN
          v_remaining := v_remaining + red_matches;
        ELSIF card_rec.card_type IN (
          'yellow', 'geel', 'double_yellow', '2x geel', 'double-yellow'
        ) THEN
          yellows_this := CASE
            WHEN card_rec.card_type IN ('double_yellow', '2x geel', 'double-yellow') THEN 2
            ELSE 1
          END;
          prev_yellow := v_yellow;
          v_yellow := v_yellow + yellows_this;

          IF rules_json IS NOT NULL AND jsonb_typeof(rules_json->'yellow_card_rules') = 'array' THEN
            FOR rule_item IN
              SELECT value FROM jsonb_array_elements(rules_json->'yellow_card_rules')
            LOOP
              threshold := COALESCE(
                (rule_item->>'card_count')::integer,
                (rule_item->>'min_cards')::integer,
                0
              );
              rule_matches := COALESCE((rule_item->>'suspension_matches')::integer, 0);

              IF threshold > 0
                 AND rule_matches > 0
                 AND prev_yellow < threshold
                 AND v_yellow >= threshold
              THEN
                v_remaining := v_remaining + rule_matches;
              END IF;
            END LOOP;
          ELSIF prev_yellow < 2 AND v_yellow >= 2 THEN
            v_remaining := v_remaining + 1;
          END IF;
        END IF;
      END LOOP;
    END LOOP;

    UPDATE public.players
    SET suspended_matches_remaining = v_remaining
    WHERE player_id = player_rec.player_id
      AND COALESCE(suspended_matches_remaining, 0) IS DISTINCT FROM v_remaining;

    IF FOUND THEN
      v_updated := v_updated + 1;
    END IF;
  END LOOP;

  RETURN v_updated;
END;
$$;

COMMENT ON FUNCTION private.recalculate_automatic_suspensions(integer) IS
  'Herberekent automatic remaining via kaarten in match-JSON (player_id) + huidige teamwedstrijden voor uitzitten.';

CREATE OR REPLACE FUNCTION private.transfer_player_for_session(
  p_session_token uuid,
  p_player_id integer,
  p_new_team_id integer
)
RETURNS TABLE(success boolean, message text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_role text;
  v_org_id integer;
  v_old_team_id integer;
  v_player_org integer;
  v_first_name character varying;
  v_last_name character varying;
  v_birth_date date;
  v_new_team_org integer;
  v_dest_count integer;
BEGIN
  SELECT s.role, s.organization_id
  INTO v_role, v_org_id
  FROM private.resolve_app_session(p_session_token) s
  LIMIT 1;

  IF v_role IS NULL OR v_org_id IS NULL THEN
    RETURN QUERY SELECT false, 'Geen actieve sessie'::text;
    RETURN;
  END IF;

  -- Enkel admin (reglement: transfers uitzondering)
  IF v_role IS DISTINCT FROM 'admin' THEN
    RETURN QUERY SELECT false, 'Alleen admin mag spelers overplaatsen'::text;
    RETURN;
  END IF;

  SELECT p.team_id, p.organization_id, p.first_name, p.last_name, p.birth_date
  INTO v_old_team_id, v_player_org, v_first_name, v_last_name, v_birth_date
  FROM public.players p
  WHERE p.player_id = p_player_id;

  IF NOT FOUND OR v_player_org IS DISTINCT FROM v_org_id THEN
    RETURN QUERY SELECT false, 'Speler niet gevonden'::text;
    RETURN;
  END IF;

  IF p_new_team_id IS NULL OR p_new_team_id = v_old_team_id THEN
    RETURN QUERY SELECT false, 'Kies een andere ploeg'::text;
    RETURN;
  END IF;

  SELECT t.organization_id
  INTO v_new_team_org
  FROM public.teams t
  WHERE t.team_id = p_new_team_id;

  IF NOT FOUND OR v_new_team_org IS DISTINCT FROM v_org_id THEN
    RETURN QUERY SELECT false, 'Bestemmingsploeg hoort niet bij deze organisatie'::text;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.players p
    WHERE p.team_id = p_new_team_id
      AND p.first_name = v_first_name
      AND p.last_name = v_last_name
      AND p.birth_date = v_birth_date
      AND p.player_id <> p_player_id
  ) THEN
    RETURN QUERY SELECT false, 'Speler met dezelfde naam/geboortedatum staat al op die ploeg'::text;
    RETURN;
  END IF;

  SELECT COUNT(*)::integer
  INTO v_dest_count
  FROM public.players p
  WHERE p.team_id = p_new_team_id;

  IF v_dest_count >= 20 THEN
    RETURN QUERY SELECT false, 'Bestemmingsploeg heeft al het maximum van 20 spelers'::text;
    RETURN;
  END IF;

  UPDATE public.players
  SET team_id = p_new_team_id
  WHERE player_id = p_player_id
    AND organization_id = v_org_id;

  -- Herberekenschorsing na transfer (oude kaarten blijven via player_id)
  PERFORM private.recalculate_automatic_suspensions(v_org_id);

  RETURN QUERY SELECT true, 'Speler overgeplaatst'::text;
END;
$function$;

REVOKE ALL ON FUNCTION private.transfer_player_for_session(uuid, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.transfer_player_for_session(uuid, integer, integer) TO postgres, service_role;

SELECT private.create_public_invoker_wrapper(
  'private.transfer_player_for_session(uuid, integer, integer)'::regprocedure
);

REVOKE ALL ON FUNCTION public.transfer_player_for_session(uuid, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transfer_player_for_session(uuid, integer, integer) TO anon, authenticated;

COMMENT ON FUNCTION private.transfer_player_for_session(uuid, integer, integer) IS
  'Admin-only: verplaatst speler naar ander team binnen dezelfde organisatie; behoudt player_id.';
COMMENT ON FUNCTION public.transfer_player_for_session(uuid, integer, integer) IS
  'INVOKER wrapper → private.transfer_player_for_session.';
