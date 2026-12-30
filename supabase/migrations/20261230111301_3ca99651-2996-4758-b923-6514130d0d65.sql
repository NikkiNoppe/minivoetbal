ALTER TABLE public.team_costs ADD COLUMN IF NOT EXISTS description text;

DROP FUNCTION IF EXISTS public.add_team_cost_for_session(uuid, integer, integer, numeric, date, integer);
DROP FUNCTION IF EXISTS private.add_team_cost_for_session(uuid, integer, integer, numeric, date, integer);

CREATE OR REPLACE FUNCTION private.add_team_cost_for_session(
  p_session_token uuid,
  p_team_id integer,
  p_cost_setting_id integer,
  p_amount numeric,
  p_transaction_date date DEFAULT CURRENT_DATE,
  p_match_id integer DEFAULT NULL::integer,
  p_description text DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_user_id integer;
  v_role text;
  v_username text;
  v_team_ids integer[];
  v_org_id integer;
  v_new_id integer;
  v_category text;
  v_cost_name text;
  v_description text := NULLIF(btrim(COALESCE(p_description, '')), '');
BEGIN
  SELECT s.user_id, s.role, s.username, s.team_ids, s.organization_id
  INTO v_user_id, v_role, v_username, v_team_ids, v_org_id
  FROM private.resolve_app_session(p_session_token) s
  LIMIT 1;

  IF v_role IS NULL OR v_org_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Geen actieve sessie');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.teams t
    WHERE t.team_id = p_team_id AND t.organization_id = v_org_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Team niet gevonden');
  END IF;

  SELECT c.category::text, trim(c.name)
  INTO v_category, v_cost_name
  FROM public.costs c
  WHERE c.id = p_cost_setting_id
    AND c.organization_id = v_org_id;

  IF v_category IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Kosttype niet gevonden');
  END IF;

  IF p_match_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.matches m
    WHERE m.match_id = p_match_id AND m.organization_id = v_org_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Wedstrijd niet gevonden');
  END IF;

  IF v_role = 'admin' THEN
    NULL;
  ELSIF v_role = 'referee' AND v_category = 'penalty' AND p_match_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.matches m
      WHERE m.match_id = p_match_id
        AND m.organization_id = v_org_id
        AND (m.assigned_referee_id = v_user_id OR (m.referee IS NOT NULL AND m.referee <> '' AND m.referee = v_username))
    ) THEN
      RETURN jsonb_build_object('success', false, 'error', 'Geen rechten om boete toe te voegen voor deze wedstrijd (niet toegewezen als scheids).');
    END IF;
  ELSIF v_role = 'player_manager' AND v_category = 'penalty' AND p_match_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.matches m
      WHERE m.match_id = p_match_id
        AND m.organization_id = v_org_id
        AND p_team_id IS NOT NULL
        AND p_team_id = ANY(v_team_ids)
        AND (m.home_team_id = p_team_id OR m.away_team_id = p_team_id)
    ) THEN
      RETURN jsonb_build_object('success', false, 'error', 'Geen rechten om deze boete toe te voegen (alleen voor je eigen ploeg op deze wedstrijd).');
    END IF;
  ELSE
    RETURN jsonb_build_object('success', false, 'error', 'Alleen admins kunnen deze kost toevoegen (of als scheids alleen boetes voor jouw wedstrijd).');
  END IF;

  IF p_match_id IS NOT NULL THEN
    INSERT INTO public.team_costs (team_id, cost_setting_id, amount, transaction_date, match_id, organization_id, description)
    VALUES (p_team_id, p_cost_setting_id, p_amount, COALESCE(p_transaction_date::date, CURRENT_DATE), p_match_id, v_org_id, v_description)
    ON CONFLICT (match_id, team_id, cost_setting_id) WHERE match_id IS NOT NULL
    DO UPDATE SET amount = EXCLUDED.amount, transaction_date = EXCLUDED.transaction_date,
                  description = COALESCE(EXCLUDED.description, public.team_costs.description)
    RETURNING id INTO v_new_id;
  ELSE
    INSERT INTO public.team_costs (team_id, cost_setting_id, amount, transaction_date, match_id, organization_id, description)
    VALUES (p_team_id, p_cost_setting_id, p_amount, COALESCE(p_transaction_date::date, CURRENT_DATE), NULL, v_org_id, v_description)
    RETURNING id INTO v_new_id;
  END IF;

  IF v_category = 'penalty' AND p_match_id IS NOT NULL AND public.cost_name_implies_match_cost_suppression(v_cost_name) THEN
    DELETE FROM public.team_costs tc
    USING public.costs c
    WHERE tc.match_id = p_match_id
      AND tc.organization_id = v_org_id
      AND tc.cost_setting_id = c.id
      AND c.category = 'match_cost';
  END IF;

  IF v_category = 'penalty' AND p_match_id IS NOT NULL AND public.cost_name_is_forfait_verwittigd(v_cost_name) THEN
    UPDATE public.referee_matches
    SET assigned_by = NULL,
        assigned_at = NULL
    WHERE match_id = p_match_id
      AND organization_id = v_org_id
      AND assigned_at IS NOT NULL;

    DELETE FROM public.referee_matches
    WHERE match_id = p_match_id
      AND organization_id = v_org_id
      AND is_available IS NULL
      AND assigned_at IS NULL;

    UPDATE public.matches
    SET assigned_referee_id = NULL, referee = NULL
    WHERE match_id = p_match_id
      AND organization_id = v_org_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'message', 'Kost succesvol toegevoegd', 'id', v_new_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.add_team_cost_for_session(
  p_session_token uuid,
  p_team_id integer,
  p_cost_setting_id integer,
  p_amount numeric,
  p_transaction_date date,
  p_match_id integer,
  p_description text DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public', 'private'
AS $function$
  SELECT private.add_team_cost_for_session($1, $2, $3, $4, $5, $6, $7);
$function$;

GRANT EXECUTE ON FUNCTION public.add_team_cost_for_session(uuid, integer, integer, numeric, date, integer, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.add_team_cost_for_session(uuid, integer, integer, numeric, date, integer, text) TO anon, service_role;

DROP FUNCTION IF EXISTS public.get_team_costs_transactions(uuid, integer);

CREATE OR REPLACE FUNCTION public.get_team_costs_transactions(
  p_session_token uuid,
  p_team_id integer DEFAULT NULL::integer
)
 RETURNS TABLE(id integer, team_id integer, cost_setting_id integer, match_id integer, amount numeric, transaction_date timestamp with time zone, cost_name text, cost_category text, cost_default_amount numeric, match_unique_number text, match_date timestamp with time zone, home_team_id integer, away_team_id integer, home_team_name text, away_team_name text, season_label text, description text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_user_id integer;
  v_role text;
  v_team_ids integer[];
  v_username text;
  v_org_id integer;
  v_team_ids_text text;
BEGIN
  IF p_session_token IS NULL THEN
    RETURN;
  END IF;

  SELECT s.user_id, s.role, s.team_ids, s.username, s.organization_id
  INTO v_user_id, v_role, v_team_ids, v_username, v_org_id
  FROM private.resolve_app_session(p_session_token) s
  LIMIT 1;

  IF v_role IS NULL OR v_role = '' OR v_org_id IS NULL THEN
    RETURN;
  END IF;

  v_team_ids_text := array_to_string(v_team_ids, ',');

  PERFORM public.apply_app_user_context(
    v_role,
    v_user_id,
    COALESCE(v_team_ids_text, ''),
    COALESCE(v_username, ''),
    v_org_id
  );

  IF v_role = 'player_manager' THEN
    IF p_team_id IS NOT NULL AND NOT (p_team_id = ANY(v_team_ids)) THEN
      RETURN;
    END IF;
  ELSIF v_role <> 'admin' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    tc.id,
    tc.team_id,
    tc.cost_setting_id,
    tc.match_id,
    tc.amount,
    tc.transaction_date,
    c.name::text,
    c.category::text,
    c.amount,
    m.unique_number::text,
    m.match_date,
    m.home_team_id,
    m.away_team_id,
    ht.team_name::text,
    at.team_name::text,
    tc.season_label::text,
    tc.description::text
  FROM public.team_costs tc
  JOIN public.costs c ON c.id = tc.cost_setting_id
  LEFT JOIN public.matches m ON m.match_id = tc.match_id
  LEFT JOIN public.teams ht ON ht.team_id = m.home_team_id
  LEFT JOIN public.teams at ON at.team_id = m.away_team_id
  WHERE tc.organization_id = v_org_id
    AND (
      (
        v_role = 'admin'
        AND (p_team_id IS NULL OR tc.team_id = p_team_id)
      )
      OR (
        v_role = 'player_manager'
        AND tc.team_id = ANY(v_team_ids)
        AND (p_team_id IS NULL OR tc.team_id = p_team_id)
      )
    )
  ORDER BY tc.transaction_date DESC NULLS LAST, tc.id DESC;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_team_costs_transactions(uuid, integer) TO anon, authenticated, service_role;