CREATE OR REPLACE FUNCTION private.get_team_insurance_roster_for_session(p_session_token uuid, p_team_id integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_role text;
  v_org_id integer;
  v_players jsonb;
  v_events jsonb;
  v_lock jsonb;
BEGIN
  SELECT s.role, s.organization_id
  INTO v_role, v_org_id
  FROM private.resolve_app_session(p_session_token) s
  LIMIT 1;

  IF v_role IS NULL OR v_org_id IS NULL THEN
    RETURN jsonb_build_object('error', 'Geen actieve sessie');
  END IF;

  IF v_role IS DISTINCT FROM 'admin' THEN
    RETURN jsonb_build_object('error', 'Alleen admins');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.teams t
    WHERE t.team_id = p_team_id AND t.organization_id = v_org_id
  ) THEN
    RETURN jsonb_build_object('error', 'Team niet gevonden');
  END IF;

  SELECT COALESCE(jsonb_agg(p.player_id ORDER BY p.player_id), '[]'::jsonb)
  INTO v_players
  FROM public.players p
  WHERE p.organization_id = v_org_id
    AND p.team_id = p_team_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'playerId', e.player_id,
        'eventType', e.event_type,
        'teamId', e.team_id,
        'fromTeamId', e.from_team_id,
        'occurredAt', e.occurred_at,
        'dateKnown', e.date_known
      )
      ORDER BY e.occurred_at, e.event_id
    ),
    '[]'::jsonb
  )
  INTO v_events
  FROM public.player_roster_events e
  WHERE e.organization_id = v_org_id
    AND e.season_label IS NULL
    AND e.event_type IN ('registered', 'transferred', 'deregistered')
    AND (e.team_id = p_team_id OR e.from_team_id = p_team_id);

  SELECT a.setting_value
  INTO v_lock
  FROM public.application_settings a
  WHERE a.organization_id = v_org_id
    AND a.setting_category = 'player_list_lock'
    AND a.setting_name = 'global_lock'
  LIMIT 1;

  RETURN jsonb_build_object(
    'currentPlayerIds', v_players,
    'events', v_events,
    'lock', v_lock
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_team_insurance_roster_for_session(p_session_token uuid, p_team_id integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'private'
AS $function$
  SELECT private.get_team_insurance_roster_for_session($1, $2);
$function$;

REVOKE ALL ON FUNCTION private.get_team_insurance_roster_for_session(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_team_insurance_roster_for_session(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.get_team_insurance_roster_for_session(uuid, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_team_insurance_roster_for_session(uuid, integer) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.manage_cost_settings_for_session(p_session_token uuid, p_operation text, p_id integer DEFAULT NULL::integer, p_name text DEFAULT NULL::text, p_amount numeric DEFAULT NULL::numeric, p_category text DEFAULT NULL::text, p_cascade_amount boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_role text;
  v_org_id integer;
  v_rows integer;
  v_new_id integer;
  v_old_amount numeric;
BEGIN
  SELECT s.role, s.organization_id
  INTO v_role, v_org_id
  FROM private.resolve_app_session(p_session_token) s
  LIMIT 1;

  IF v_role IS NULL OR v_role <> 'admin' OR v_org_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Alleen admins');
  END IF;

  IF p_operation = 'insert' THEN
    INSERT INTO public.costs (name, amount, category, organization_id)
    VALUES (p_name, p_amount, p_category, v_org_id)
    RETURNING id INTO v_new_id;
    RETURN jsonb_build_object('success', true, 'id', v_new_id);

  ELSIF p_operation = 'update' THEN
    SELECT c.amount INTO v_old_amount
    FROM public.costs c
    WHERE c.id = p_id
      AND c.organization_id = v_org_id;

    UPDATE public.costs
    SET
      name = COALESCE(p_name, name),
      amount = COALESCE(p_amount, amount),
      category = COALESCE(p_category, category)
    WHERE id = p_id
      AND organization_id = v_org_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 THEN
      RETURN jsonb_build_object('success', false, 'error', 'Tarief niet gevonden');
    END IF;
    IF p_cascade_amount AND p_amount IS NOT NULL THEN
      -- Een boeking die een veelvoud van het oude tarief is (bv. 15 spelers x tarief)
      -- behoudt haar aantal; alle andere boekingen krijgen het nieuwe tarief.
      UPDATE public.team_costs
      SET amount = CASE
        WHEN v_old_amount > 0
          AND amount > v_old_amount
          AND mod(amount, v_old_amount) = 0
        THEN p_amount * (amount / v_old_amount)
        ELSE p_amount
      END
      WHERE cost_setting_id = p_id
        AND organization_id = v_org_id;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      RETURN jsonb_build_object('success', true, 'updated_transactions', v_rows);
    END IF;
    RETURN jsonb_build_object('success', true);

  ELSIF p_operation = 'delete' THEN
    DELETE FROM public.costs
    WHERE id = p_id
      AND organization_id = v_org_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 THEN
      RETURN jsonb_build_object('success', false, 'error', 'Tarief niet gevonden');
    END IF;
    RETURN jsonb_build_object('success', true);
  END IF;

  RETURN jsonb_build_object('success', false, 'error', 'Onbekende operatie');
END;
$function$;