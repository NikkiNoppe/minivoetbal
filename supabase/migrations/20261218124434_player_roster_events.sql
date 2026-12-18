-- Spelershistoriek voor seizoens- en verzekeringsoverzicht.
-- Inschrijving, ploegwissel, uitschrijving en gegevenswijziging blijven staan
-- nadat de speler van de actieve lijst verdwijnt.

CREATE TABLE IF NOT EXISTS public.player_roster_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id integer NOT NULL REFERENCES public.organizations(id),
  player_id integer,
  first_name text NOT NULL,
  last_name text NOT NULL,
  birth_date date NOT NULL,
  event_type text NOT NULL,
  team_id integer,
  from_team_id integer,
  team_name text,
  from_team_name text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  date_known boolean NOT NULL DEFAULT true,
  season_label text,
  note text,
  CONSTRAINT player_roster_events_type_check CHECK (
    event_type IN ('registered', 'transferred', 'deregistered', 'details_updated')
  )
);

COMMENT ON TABLE public.player_roster_events IS
  'Inschrijving, ploegwissel, uitschrijving en gegevenswijziging. Geen FK naar players: de rij blijft na uitschrijving.';

COMMENT ON COLUMN public.player_roster_events.player_id IS
  'Speler-id op het moment van het event. Blijft ingevuld nadat de speler verwijderd is.';

COMMENT ON COLUMN public.player_roster_events.date_known IS
  'False voor spelers die al op de lijst stonden bij de start van deze historiek.';

COMMENT ON COLUMN public.player_roster_events.season_label IS
  'NULL = lopend seizoen. Bij afsluiten krijgen ploegwissels, uitschrijvingen en gegevenswijzigingen dit label. Inschrijvingen blijven staan als eerste datum.';

CREATE INDEX IF NOT EXISTS player_roster_events_org_player_idx
  ON public.player_roster_events (organization_id, player_id, event_type, occurred_at);

CREATE INDEX IF NOT EXISTS player_roster_events_org_season_idx
  ON public.player_roster_events (organization_id, season_label, event_type);

ALTER TABLE public.player_roster_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.player_roster_events FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS player_roster_events_no_direct_access ON public.player_roster_events;
CREATE POLICY player_roster_events_no_direct_access
  ON public.player_roster_events
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

CREATE OR REPLACE FUNCTION private.record_player_roster_event(
  p_organization_id integer,
  p_player_id integer,
  p_first_name text,
  p_last_name text,
  p_birth_date date,
  p_event_type text,
  p_team_id integer,
  p_from_team_id integer,
  p_date_known boolean DEFAULT true,
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, private
AS $function$
DECLARE
  v_team_name text;
  v_from_name text;
BEGIN
  IF p_organization_id IS NULL OR p_event_type IS NULL THEN
    RETURN;
  END IF;

  IF p_event_type NOT IN ('registered', 'transferred', 'deregistered', 'details_updated') THEN
    RAISE EXCEPTION 'Onbekend roster-event %', p_event_type;
  END IF;

  SELECT t.team_name INTO v_team_name
  FROM public.teams t
  WHERE t.team_id = p_team_id;

  SELECT t.team_name INTO v_from_name
  FROM public.teams t
  WHERE t.team_id = p_from_team_id;

  INSERT INTO public.player_roster_events (
    organization_id,
    player_id,
    first_name,
    last_name,
    birth_date,
    event_type,
    team_id,
    from_team_id,
    team_name,
    from_team_name,
    date_known,
    note
  ) VALUES (
    p_organization_id,
    p_player_id,
    COALESCE(p_first_name, ''),
    COALESCE(p_last_name, ''),
    COALESCE(p_birth_date, DATE '1900-01-01'),
    p_event_type,
    p_team_id,
    p_from_team_id,
    v_team_name,
    v_from_name,
    COALESCE(p_date_known, true),
    NULLIF(btrim(COALESCE(p_note, '')), '')
  );
END;
$function$;

REVOKE ALL ON FUNCTION private.record_player_roster_event(
  integer, integer, text, text, date, text, integer, integer, boolean, text
) FROM PUBLIC;

INSERT INTO public.player_roster_events (
  organization_id,
  player_id,
  first_name,
  last_name,
  birth_date,
  event_type,
  team_id,
  team_name,
  date_known,
  note
)
SELECT
  p.organization_id,
  p.player_id,
  p.first_name,
  p.last_name,
  p.birth_date,
  'registered',
  p.team_id,
  t.team_name,
  false,
  'Al ingeschreven bij start van deze registratie. Datum onbekend.'
FROM public.players p
LEFT JOIN public.teams t ON t.team_id = p.team_id
WHERE NOT EXISTS (
  SELECT 1
  FROM public.player_roster_events e
  WHERE e.player_id = p.player_id
    AND e.organization_id = p.organization_id
    AND e.event_type = 'registered'
);

CREATE OR REPLACE FUNCTION public.insert_player_for_session(
  p_session_token uuid,
  p_first_name character varying,
  p_last_name character varying,
  p_birth_date date,
  p_team_id integer
)
RETURNS TABLE(player_id integer, success boolean, message text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_role text;
  v_team_ids integer[];
  v_org_id integer;
  v_team_org_id integer;
  v_new_player_id integer;
BEGIN
  SELECT s.role, s.team_ids, s.organization_id
  INTO v_role, v_team_ids, v_org_id
  FROM private.resolve_app_session(p_session_token) s
  LIMIT 1;

  IF v_role IS NULL OR v_org_id IS NULL THEN
    RETURN QUERY SELECT NULL::integer, false, 'Geen actieve sessie'::text;
    RETURN;
  END IF;

  SELECT t.organization_id
  INTO v_team_org_id
  FROM public.teams t
  WHERE t.team_id = p_team_id;

  IF NOT FOUND OR v_team_org_id IS DISTINCT FROM v_org_id THEN
    RETURN QUERY SELECT NULL::integer, false, 'Team hoort niet bij deze organisatie'::text;
    RETURN;
  END IF;

  IF v_role = 'admin' THEN
    NULL;
  ELSIF v_role = 'player_manager' THEN
    IF v_team_ids IS NULL OR NOT (p_team_id = ANY(v_team_ids)) THEN
      RETURN QUERY SELECT NULL::integer, false, 'Geen toegang tot dit team'::text;
      RETURN;
    END IF;
    IF public.is_player_list_locked(v_org_id) THEN
      RETURN QUERY SELECT NULL::integer, false,
        'Spelerslijst is vergrendeld. Wijzigingen zijn momenteel niet toegestaan.'::text;
      RETURN;
    END IF;
  ELSE
    RETURN QUERY SELECT NULL::integer, false, 'Onvoldoende rechten'::text;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.players p
    WHERE p.team_id = p_team_id
      AND p.first_name = p_first_name
      AND p.last_name = p_last_name
      AND p.birth_date = p_birth_date
  ) THEN
    RETURN QUERY SELECT NULL::integer, false, 'Speler staat al op dit team'::text;
    RETURN;
  END IF;

  INSERT INTO public.players (
    first_name,
    last_name,
    birth_date,
    team_id,
    organization_id
  )
  VALUES (
    p_first_name,
    p_last_name,
    p_birth_date,
    p_team_id,
    v_org_id
  )
  RETURNING public.players.player_id INTO v_new_player_id;

  PERFORM private.record_player_roster_event(
    v_org_id,
    v_new_player_id,
    p_first_name,
    p_last_name,
    p_birth_date,
    'registered',
    p_team_id,
    NULL,
    true,
    NULL
  );

  RETURN QUERY SELECT v_new_player_id, true, 'Speler toegevoegd'::text;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_player_for_session(
  p_session_token uuid,
  p_player_id integer,
  p_first_name character varying,
  p_last_name character varying,
  p_birth_date date
)
RETURNS TABLE(success boolean, message text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_role text;
  v_team_ids integer[];
  v_org_id integer;
  v_team_id integer;
  v_old_first text;
  v_old_last text;
  v_old_birth date;
BEGIN
  SELECT s.role, s.team_ids, s.organization_id
  INTO v_role, v_team_ids, v_org_id
  FROM private.resolve_app_session(p_session_token) s
  LIMIT 1;

  IF v_role IS NULL OR v_org_id IS NULL THEN
    RETURN QUERY SELECT false, 'Geen actieve sessie'::text;
    RETURN;
  END IF;

  SELECT p.team_id, p.first_name, p.last_name, p.birth_date
  INTO v_team_id, v_old_first, v_old_last, v_old_birth
  FROM public.players p
  WHERE p.player_id = p_player_id
    AND p.organization_id = v_org_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'Speler niet gevonden'::text;
    RETURN;
  END IF;

  IF v_role = 'admin' THEN
    NULL;
  ELSIF v_role = 'player_manager' THEN
    IF v_team_ids IS NULL OR NOT (v_team_id = ANY(v_team_ids)) THEN
      RETURN QUERY SELECT false, 'Geen toegang tot deze speler'::text;
      RETURN;
    END IF;
    IF public.is_player_list_locked(v_org_id) THEN
      RETURN QUERY SELECT false,
        'Spelerslijst is vergrendeld. Wijzigingen zijn momenteel niet toegestaan.'::text;
      RETURN;
    END IF;
  ELSE
    RETURN QUERY SELECT false, 'Onvoldoende rechten'::text;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.players p
    WHERE p.team_id = v_team_id
      AND p.first_name = p_first_name
      AND p.last_name = p_last_name
      AND p.birth_date = p_birth_date
      AND p.player_id <> p_player_id
  ) THEN
    RETURN QUERY SELECT false, 'Speler staat al op dit team'::text;
    RETURN;
  END IF;

  UPDATE public.players
  SET first_name = p_first_name,
      last_name = p_last_name,
      birth_date = p_birth_date
  WHERE player_id = p_player_id
    AND organization_id = v_org_id;

  IF v_old_first IS DISTINCT FROM p_first_name::text
     OR v_old_last IS DISTINCT FROM p_last_name::text
     OR v_old_birth IS DISTINCT FROM p_birth_date THEN
    PERFORM private.record_player_roster_event(
      v_org_id,
      p_player_id,
      p_first_name,
      p_last_name,
      p_birth_date,
      'details_updated',
      v_team_id,
      NULL,
      true,
      format(
        'Vorige gegevens: %s %s, %s',
        v_old_first,
        v_old_last,
        to_char(v_old_birth, 'DD-MM-YYYY')
      )
    );
  END IF;

  RETURN QUERY SELECT true, 'Speler bijgewerkt'::text;
END;
$function$;

CREATE OR REPLACE FUNCTION public.delete_player_for_session(
  p_session_token uuid,
  p_player_id integer
)
RETURNS TABLE(success boolean, message text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_role text;
  v_team_ids integer[];
  v_org_id integer;
  v_team_id integer;
  v_first text;
  v_last text;
  v_birth date;
BEGIN
  SELECT s.role, s.team_ids, s.organization_id
  INTO v_role, v_team_ids, v_org_id
  FROM private.resolve_app_session(p_session_token) s
  LIMIT 1;

  IF v_role IS NULL OR v_org_id IS NULL THEN
    RETURN QUERY SELECT false, 'Geen actieve sessie'::text;
    RETURN;
  END IF;

  SELECT p.team_id, p.first_name, p.last_name, p.birth_date
  INTO v_team_id, v_first, v_last, v_birth
  FROM public.players p
  WHERE p.player_id = p_player_id
    AND p.organization_id = v_org_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'Speler niet gevonden'::text;
    RETURN;
  END IF;

  IF v_role = 'admin' THEN
    NULL;
  ELSIF v_role = 'player_manager' THEN
    IF v_team_ids IS NULL OR NOT (v_team_id = ANY(v_team_ids)) THEN
      RETURN QUERY SELECT false, 'Geen toegang tot deze speler'::text;
      RETURN;
    END IF;
    IF public.is_player_list_locked(v_org_id) THEN
      RETURN QUERY SELECT false,
        'Spelerslijst is vergrendeld. Wijzigingen zijn momenteel niet toegestaan.'::text;
      RETURN;
    END IF;
  ELSE
    RETURN QUERY SELECT false, 'Onvoldoende rechten'::text;
    RETURN;
  END IF;

  PERFORM private.record_player_roster_event(
    v_org_id,
    p_player_id,
    v_first,
    v_last,
    v_birth,
    'deregistered',
    NULL,
    v_team_id,
    true,
    NULL
  );

  DELETE FROM public.players
  WHERE player_id = p_player_id
    AND organization_id = v_org_id;

  RETURN QUERY SELECT true, 'Speler verwijderd'::text;
END;
$function$;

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

  PERFORM private.record_player_roster_event(
    v_org_id,
    p_player_id,
    v_first_name,
    v_last_name,
    v_birth_date,
    'transferred',
    p_new_team_id,
    v_old_team_id,
    true,
    NULL
  );

  PERFORM private.recalculate_automatic_suspensions(v_org_id);

  RETURN QUERY SELECT true, 'Speler overgeplaatst'::text;
END;
$function$;

CREATE OR REPLACE FUNCTION private.get_player_roster_export_for_session(p_session_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, private
AS $function$
DECLARE
  v_role text;
  v_org_id integer;
  v_teams jsonb;
  v_events jsonb;
BEGIN
  SELECT s.role, s.organization_id
  INTO v_role, v_org_id
  FROM private.resolve_app_session(p_session_token) s
  LIMIT 1;

  IF v_role IS NULL OR v_org_id IS NULL THEN
    RETURN jsonb_build_object('error', 'Geen actieve sessie');
  END IF;

  IF v_role IS DISTINCT FROM 'admin' THEN
    RETURN jsonb_build_object('error', 'Alleen admin kan de spelerslijst exporteren');
  END IF;

  WITH appearances AS (
    SELECT
      m.match_id,
      CASE
        WHEN COALESCE(player->>'playerId', player->>'player_id', player->>'id') ~ '^[0-9]+$'
        THEN COALESCE(player->>'playerId', player->>'player_id', player->>'id')::integer
      END AS player_id
    FROM public.matches m
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(m.home_players) = 'array' THEN m.home_players
        ELSE '[]'::jsonb
      END
      ||
      CASE
        WHEN jsonb_typeof(m.away_players) = 'array' THEN m.away_players
        ELSE '[]'::jsonb
      END
    ) AS player
    WHERE m.organization_id = v_org_id
      AND m.season_label IS NULL
      AND m.is_submitted IS TRUE
  ),
  played AS (
    SELECT player_id, COUNT(DISTINCT match_id)::integer AS matches_played
    FROM appearances
    WHERE player_id IS NOT NULL
    GROUP BY player_id
  ),
  roster AS (
    SELECT
      p.player_id,
      p.team_id,
      p.first_name,
      p.last_name,
      p.birth_date,
      reg.occurred_at AS registered_on,
      COALESCE(reg.date_known, false) AS registered_known,
      CASE
        WHEN tr.date_known THEN tr.occurred_at
        WHEN reg.date_known THEN reg.occurred_at
        ELSE NULL
      END AS team_since,
      CASE
        WHEN tr.player_id IS NOT NULL THEN COALESCE(tr.date_known, false)
        ELSE COALESCE(reg.date_known, false)
      END AS team_since_known,
      COALESCE(played.matches_played, 0) AS matches_played,
      COALESCE(p.yellow_cards, 0) AS yellow_cards,
      COALESCE(p.red_cards, 0) AS red_cards,
      COALESCE(p.suspended_matches_remaining, 0) AS suspended_matches_remaining
    FROM public.players p
    LEFT JOIN played ON played.player_id = p.player_id
    LEFT JOIN LATERAL (
      SELECT e.occurred_at, e.date_known
      FROM public.player_roster_events e
      WHERE e.organization_id = p.organization_id
        AND e.player_id = p.player_id
        AND e.event_type = 'registered'
      ORDER BY e.occurred_at ASC, e.event_id ASC
      LIMIT 1
    ) reg ON true
    LEFT JOIN LATERAL (
      SELECT e.player_id, e.occurred_at, e.date_known
      FROM public.player_roster_events e
      WHERE e.organization_id = p.organization_id
        AND e.player_id = p.player_id
        AND e.event_type = 'transferred'
        AND e.team_id IS NOT DISTINCT FROM p.team_id
        AND e.season_label IS NULL
      ORDER BY e.occurred_at DESC, e.event_id DESC
      LIMIT 1
    ) tr ON true
    WHERE p.organization_id = v_org_id
  )
  SELECT COALESCE(jsonb_agg(listed.team_json), '[]'::jsonb)
  INTO v_teams
  FROM (
    SELECT jsonb_build_object(
      'teamId', t.team_id,
      'teamName', t.team_name,
      'clubColors', t.club_colors,
      'players', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'playerId', r.player_id,
            'firstName', r.first_name,
            'lastName', r.last_name,
            'birthDate', r.birth_date,
            'registeredOn', r.registered_on,
            'registeredKnown', r.registered_known,
            'teamSince', r.team_since,
            'teamSinceKnown', r.team_since_known,
            'matchesPlayed', r.matches_played,
            'yellowCards', r.yellow_cards,
            'redCards', r.red_cards,
            'suspendedMatchesRemaining', r.suspended_matches_remaining
          )
          ORDER BY r.last_name, r.first_name, r.player_id
        )
        FROM roster r
        WHERE r.team_id = t.team_id
      ), '[]'::jsonb)
    ) AS team_json
    FROM public.teams t
    WHERE t.organization_id = v_org_id

    UNION ALL

    SELECT jsonb_build_object(
      'teamId', NULL,
      'teamName', 'Zonder ploeg',
      'clubColors', NULL,
      'players', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'playerId', r.player_id,
            'firstName', r.first_name,
            'lastName', r.last_name,
            'birthDate', r.birth_date,
            'registeredOn', r.registered_on,
            'registeredKnown', r.registered_known,
            'teamSince', r.team_since,
            'teamSinceKnown', r.team_since_known,
            'matchesPlayed', r.matches_played,
            'yellowCards', r.yellow_cards,
            'redCards', r.red_cards,
            'suspendedMatchesRemaining', r.suspended_matches_remaining
          )
          ORDER BY r.last_name, r.first_name, r.player_id
        )
        FROM roster r
        WHERE r.team_id IS NULL
      ), '[]'::jsonb)
    )
    WHERE EXISTS (SELECT 1 FROM roster r WHERE r.team_id IS NULL)
  ) listed;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'occurredAt', e.occurred_at,
        'eventType', e.event_type,
        'firstName', e.first_name,
        'lastName', e.last_name,
        'birthDate', e.birth_date,
        'fromTeamName', e.from_team_name,
        'teamName', e.team_name,
        'note', e.note
      )
      ORDER BY e.occurred_at DESC, e.event_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_events
  FROM public.player_roster_events e
  WHERE e.organization_id = v_org_id
    AND e.season_label IS NULL
    AND e.date_known IS TRUE
    AND e.event_type IN ('registered', 'transferred', 'deregistered', 'details_updated');

  RETURN jsonb_build_object('teams', v_teams, 'events', v_events);
END;
$function$;

REVOKE ALL ON FUNCTION private.get_player_roster_export_for_session(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.get_player_roster_export_for_session(uuid) TO postgres, service_role;

SELECT private.create_public_invoker_wrapper(
  'private.get_player_roster_export_for_session(uuid)'::regprocedure
);

REVOKE ALL ON FUNCTION public.get_player_roster_export_for_session(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_player_roster_export_for_session(uuid) TO anon, authenticated;

COMMENT ON FUNCTION private.get_player_roster_export_for_session(uuid) IS
  'Admin: spelers per ploeg, gespeelde wedstrijden en mutaties van het lopende seizoen.';
COMMENT ON FUNCTION public.get_player_roster_export_for_session(uuid) IS
  'INVOKER wrapper → private.get_player_roster_export_for_session.';

-- Seizoensafsluiting: mutaties archiveren, eerste inschrijving behouden.
DO $patch$
DECLARE
  def text;
  stamped text;
BEGIN
  def := pg_get_functiondef('private.close_season_for_session(uuid, text, date, numeric)'::regprocedure);
  IF position('player_roster_events' IN def) > 0 THEN
    RETURN;
  END IF;
  IF position('UPDATE public.matches' IN def) = 0 THEN
    RAISE EXCEPTION 'close_season_for_session heeft geen UPDATE public.matches';
  END IF;
  stamped := $sql$UPDATE public.player_roster_events
  SET season_label = p_season_label
  WHERE organization_id = v_org_id
    AND season_label IS NULL
    AND event_type IN ('transferred', 'deregistered', 'details_updated')
    AND occurred_at < p_cutoff_date::timestamptz;

  UPDATE public.matches$sql$;
  def := replace(def, 'UPDATE public.matches', stamped);
  EXECUTE def;
END;
$patch$;
