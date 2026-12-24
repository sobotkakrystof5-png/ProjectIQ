-- Tým TM08 (R-214): schůzky s klientem z Google účtu člověka (D-T7, D-T13).
--
-- Člověk z týmu si v Profilu propojí svůj Google účet @vizeon.cz a z `/tym`
-- zakládá schůzky s klientem své zakázky: událost s Meetem v jeho kalendáři,
-- klient jako host (pozvánku, přesun a zrušení mu posílá Google z účtu
-- člověka). Kryštof schůzky týmu vidí ve svém kalendáři a může se připojit,
-- ale nemění je. Přibývá:
--   1. team.google_oauth — obnovovací token Googlu na člověka (zašifrovaný
--      klíčem GOOGLE_TOKEN_KEY jako u Kryštofa); po vypnutí člověka se smaže.
--   2. calendar_events.organizer_member_id — schůzku založil člověk z týmu.
--      Taková schůzka neblokuje Kryštofův kalendář ani jeho konzultace
--      a kryje se jen se schůzkami téhož člověka. Admin (admin_app) ji nesmí
--      přesunout ani smazat, mění ji jen člověk přes funkce team.*.
--   3. funkce team.* pro roli team_app: save_google, my_google, forget_google,
--      add_meeting, move_meeting, cancel_meeting, my_meetings; my_calendar
--      ukazuje vlastní schůzky s jejich názvem.
--
-- Vyžaduje 195–201, 114 (meet_url, google_event_id) a 184.
-- Aditivní a idempotentní. Po ní pustit `node scripts/team-create-role.js`.

-- --------------------------------------------------------------- 1. Token Googlu

CREATE TABLE IF NOT EXISTS team.google_oauth (
  member_id     uuid PRIMARY KEY REFERENCES team.members(id) ON DELETE CASCADE,
  email         text CHECK (email IS NULL OR char_length(email) <= 254),
  -- Zašifrovaný (AES-GCM, GOOGLE_TOKEN_KEY); databáze ho nikdy nevidí v čitelné podobě.
  refresh_token text NOT NULL CHECK (char_length(refresh_token) BETWEEN 20 AND 4000),
  scope         text NOT NULL CHECK (char_length(scope) <= 1000),
  connected_at  timestamptz NOT NULL DEFAULT now()
);

-- Vypnutý člověk o propojení přijde (token se smaže hned, ne až při dalším použití).
CREATE OR REPLACE FUNCTION team.forget_google_on_disable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.status = 'disabled' AND OLD.status IS DISTINCT FROM 'disabled' THEN
    DELETE FROM team.google_oauth WHERE member_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS team_members_forget_google ON team.members;
CREATE TRIGGER team_members_forget_google AFTER UPDATE OF status ON team.members
  FOR EACH ROW EXECUTE FUNCTION team.forget_google_on_disable();

-- --------------------------------------------------------------- 2. Schůzky týmu

ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS organizer_member_id uuid REFERENCES team.members(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS calendar_events_organizer_idx ON public.calendar_events (organizer_member_id, starts_at)
  WHERE organizer_member_id IS NOT NULL;

-- Hlídač kolizí (z 184): schůzka člověka z týmu se kryje jen s jeho schůzkami,
-- Kryštofovy události a konzultace schůzky týmu nevidí.
CREATE OR REPLACE FUNCTION check_calendar_overlap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.appointment_type = 'call' THEN
    RETURN NEW;
  END IF;

  IF NEW.organizer_member_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.calendar_events
      WHERE id <> NEW.id
        AND organizer_member_id = NEW.organizer_member_id
        AND starts_at < NEW.ends_at
        AND ends_at > NEW.starts_at
    ) THEN
      RAISE EXCEPTION 'Tento termín se překrývá s jinou vaší schůzkou.' USING ERRCODE = '23P01';
    END IF;
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.calendar_events
    WHERE id <> NEW.id
      AND starts_at < NEW.ends_at
      AND ends_at > NEW.starts_at
      AND appointment_type IS DISTINCT FROM 'call'
      AND organizer_member_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Tento termín se překrývá s jinou událostí v kalendáři.'
      USING ERRCODE = '23P01';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.consultation_slots
    WHERE scheduled_at >= NEW.starts_at
      AND scheduled_at < NEW.ends_at
      AND id IS DISTINCT FROM NEW.consultation_slot_id
  ) THEN
    RAISE EXCEPTION 'Tento termín se překrývá s jinou konzultací.'
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION check_consultation_overlap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.calendar_events
    WHERE starts_at <= NEW.scheduled_at
      AND ends_at > NEW.scheduled_at
      AND id IS DISTINCT FROM NEW.calendar_event_id
      AND appointment_type IS DISTINCT FROM 'call'
      AND organizer_member_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Tento termín se překrývá s jinou událostí v kalendáři.'
      USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END;
$$;

-- Schůzku týmu mění jen člověk (funkce team.* běží pod vlastníkem). Admin
-- ji nesmí přesunout, přejmenovat ani smazat: událost je v Googlu člověka
-- a Kryštofův token by ji nezměnil. Odpojení zakázky (FK) projde a projde
-- i anonymizace při výmazu kontaktu (admin_erase_contact: čas zůstává,
-- odkaz a id události v Googlu se vymažou).
CREATE OR REPLACE FUNCTION team.guard_team_meeting() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF OLD.organizer_member_id IS NULL OR current_user NOT IN ('admin_app', 'portal_app') THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.starts_at = OLD.starts_at AND NEW.ends_at = OLD.ends_at
     AND NEW.organizer_member_id IS NOT DISTINCT FROM OLD.organizer_member_id
     AND NEW.meet_url IS NULL AND NEW.google_event_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE'
     OR NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.ends_at IS DISTINCT FROM OLD.ends_at
     OR NEW.title IS DISTINCT FROM OLD.title OR NEW.meet_url IS DISTINCT FROM OLD.meet_url
     OR NEW.google_event_id IS DISTINCT FROM OLD.google_event_id
     OR NEW.organizer_member_id IS DISTINCT FROM OLD.organizer_member_id THEN
    RAISE EXCEPTION 'Schůzku založil člověk z týmu, změnit ji může jen on.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS calendar_events_guard_team ON public.calendar_events;
CREATE TRIGGER calendar_events_guard_team BEFORE UPDATE OR DELETE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION team.guard_team_meeting();

-- --------------------------------------------------------------- 3. Funkce

-- Uložit propojení (token už zašifrovaný serverem). Jen sobě.
CREATE OR REPLACE FUNCTION team.save_google(p_email text, p_refresh text, p_scope text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
BEGIN
  IF mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_refresh IS NULL OR char_length(p_refresh) NOT BETWEEN 20 AND 4000 OR char_length(coalesce(p_scope, '')) > 1000
     OR position('calendar.events' IN coalesce(p_scope, '')) = 0 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO team.google_oauth (member_id, email, refresh_token, scope)
  VALUES (mid, left(NULLIF(btrim(coalesce(p_email, '')), ''), 254), p_refresh, p_scope)
  ON CONFLICT (member_id) DO UPDATE SET email = EXCLUDED.email, refresh_token = EXCLUDED.refresh_token,
    scope = EXCLUDED.scope, connected_at = now();
  INSERT INTO team.audit (member_id, action, project_id, detail) VALUES (mid, 'google.connect', NULL, '{}'::jsonb);
END $$;

-- Moje propojení (zašifrovaný token jen pro server, nikdy cizí).
CREATE OR REPLACE FUNCTION team.my_google()
RETURNS TABLE (email text, refresh_token text, scope text, connected_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT g.email, g.refresh_token, g.scope, g.connected_at FROM team.google_oauth g WHERE g.member_id = team.current_member()
$$;

CREATE OR REPLACE FUNCTION team.forget_google() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
BEGIN
  IF mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  DELETE FROM team.google_oauth WHERE member_id = mid;
  INSERT INTO team.audit (member_id, action, project_id, detail) VALUES (mid, 'google.disconnect', NULL, '{}'::jsonb);
END $$;

-- Zapsat schůzku, kterou server právě založil v Googlu člověka.
CREATE OR REPLACE FUNCTION team.add_meeting(
  p_id uuid, p_project uuid, p_title text, p_starts timestamptz, p_ends timestamptz,
  p_note text, p_guest text, p_google_event_id text, p_meet_url text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  v_title text := btrim(coalesce(p_title, ''));
  v_note text := NULLIF(btrim(coalesce(p_note, '')), '');
  v_guest text := NULLIF(lower(btrim(coalesce(p_guest, ''))), '');
BEGIN
  IF mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_id IS NULL OR p_project IS NULL OR NOT team.owns_project(p_project) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM team.google_oauth g WHERE g.member_id = mid) THEN
    RAISE EXCEPTION 'no_google' USING ERRCODE = 'P0409';
  END IF;
  IF p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts OR p_ends - p_starts > interval '12 hours'
     OR p_starts < now() - interval '10 minutes' OR p_starts > now() + interval '366 days'
     OR char_length(v_title) NOT BETWEEN 2 AND 120 OR char_length(coalesce(v_note, '')) > 1000
     OR (v_guest IS NOT NULL AND (char_length(v_guest) > 254 OR v_guest !~ '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$'))
     OR p_meet_url IS NULL OR p_meet_url !~ '^https://meet\.google\.com/[a-z0-9-]+(\?[^\s]*)?$'
     OR p_google_event_id IS NULL OR char_length(p_google_event_id) NOT BETWEEN 1 AND 1024 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM public.calendar_events e WHERE e.organizer_member_id = mid AND e.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;
  INSERT INTO public.calendar_events (id, title, description, starts_at, ends_at, event_type, project_id, meet_url,
                                      google_event_id, organizer_member_id, appointment_type, invite_to)
  VALUES (p_id, v_title, v_note, p_starts, p_ends, 'manual', p_project, p_meet_url,
          p_google_event_id, mid, 'online', v_guest);
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'meeting.add', p_project, jsonb_build_object('event', p_id, 'starts', p_starts));
  RETURN p_id;
END $$;

-- Přesun mé schůzky (u zakázky, kterou mám). Vrátí id události v Googlu.
CREATE OR REPLACE FUNCTION team.move_meeting(p_id uuid, p_starts timestamptz, p_ends timestamptz) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  e record;
BEGIN
  SELECT x.id, x.project_id, x.google_event_id INTO e FROM public.calendar_events x
  WHERE x.id = p_id AND x.organizer_member_id = mid FOR UPDATE;
  IF NOT FOUND OR mid IS NULL OR (e.project_id IS NOT NULL AND NOT team.owns_project(e.project_id)) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts OR p_ends - p_starts > interval '12 hours'
     OR p_starts < now() - interval '10 minutes' OR p_starts > now() + interval '366 days' THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.calendar_events SET starts_at = p_starts, ends_at = p_ends WHERE id = e.id;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'meeting.move', e.project_id, jsonb_build_object('event', e.id, 'starts', p_starts));
  RETURN e.google_event_id;
END $$;

-- Zrušení mé schůzky. Vrátí id události v Googlu (server ji tam smaže).
CREATE OR REPLACE FUNCTION team.cancel_meeting(p_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  e record;
BEGIN
  SELECT x.id, x.project_id, x.google_event_id INTO e FROM public.calendar_events x
  WHERE x.id = p_id AND x.organizer_member_id = mid FOR UPDATE;
  IF NOT FOUND OR mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  DELETE FROM public.calendar_events WHERE id = e.id;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'meeting.cancel', e.project_id, jsonb_build_object('event', e.id));
  RETURN e.google_event_id;
END $$;

-- Moje nadcházející schůzky (a dnešní, které už začaly) s odkazem na Meet.
CREATE OR REPLACE FUNCTION team.my_meetings()
RETURNS TABLE (id uuid, project_id uuid, project_name text, title text, note text, guest text,
               starts_at timestamptz, ends_at timestamptz, meet_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT e.id, CASE WHEN team.owns_project(e.project_id) THEN e.project_id END,
         CASE WHEN team.owns_project(e.project_id) THEN COALESCE(NULLIF(btrim(p.company), ''), p.client_name) END,
         e.title, e.description, e.invite_to, e.starts_at, e.ends_at, e.meet_url
  FROM public.calendar_events e
  LEFT JOIN public.projects p ON p.id = e.project_id
  WHERE team.current_member() IS NOT NULL AND e.organizer_member_id = team.current_member()
    AND e.ends_at > now() - interval '2 hours'
  ORDER BY e.starts_at
  LIMIT 100
$$;

CREATE OR REPLACE FUNCTION team.my_calendar(p_from date, p_to date)
RETURNS TABLE (kind text, ref_id uuid, title text, project_id uuid, project_name text,
               starts_on date, ends_on date, starts_at timestamptz, ends_at timestamptz, status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
BEGIN
  IF mid IS NULL THEN RETURN; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 400 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT 'task_due'::text, t.id, t.title, CASE WHEN team.owns_project(t.project_id) THEN t.project_id END,
         CASE WHEN team.owns_project(t.project_id) THEN COALESCE(NULLIF(btrim(p.company), ''), p.client_name) END,
         t.due_on, t.due_on, NULL::timestamptz, NULL::timestamptz, t.status
  FROM team.tasks t LEFT JOIN public.projects p ON p.id = t.project_id
  WHERE t.member_id = mid AND t.status NOT IN ('approved', 'cancelled') AND t.due_on BETWEEN p_from AND p_to
  UNION ALL
  SELECT 'task_planned', t.id, t.title, CASE WHEN team.owns_project(t.project_id) THEN t.project_id END,
         CASE WHEN team.owns_project(t.project_id) THEN COALESCE(NULLIF(btrim(p.company), ''), p.client_name) END,
         t.planned_on, t.planned_on, NULL, NULL, t.status
  FROM team.tasks t LEFT JOIN public.projects p ON p.id = t.project_id
  WHERE t.member_id = mid AND t.status NOT IN ('approved', 'cancelled', 'submitted') AND t.planned_on BETWEEN p_from AND p_to
    AND t.planned_on IS DISTINCT FROM t.due_on
  UNION ALL
  SELECT 'project', p.id, COALESCE(NULLIF(btrim(p.company), ''), p.client_name), p.id,
         COALESCE(NULLIF(btrim(p.company), ''), p.client_name),
         NULL::date, p.deadline, NULL, NULL, p.status
  FROM public.projects p
  WHERE p.team_member_id = mid AND p.closed_at IS NULL AND (p.deadline IS NULL OR p.deadline >= p_from)
  UNION ALL
  SELECT 'call_step', c.id, c.next_step, c.project_id, COALESCE(NULLIF(btrim(p.company), ''), p.client_name),
         c.next_on, c.next_on, NULL, NULL, 'open'
  FROM team.calls c JOIN public.projects p ON p.id = c.project_id
  WHERE p.team_member_id = mid AND c.next_done_at IS NULL AND c.next_on BETWEEN p_from AND p_to;

  IF to_regclass('public.project_phases') IS NOT NULL THEN
    RETURN QUERY
    SELECT 'phase'::text, x.id, x.name, x.project_id, x.project_name, x.starts_on, x.due_date, NULL::timestamptz, NULL::timestamptz, x.status
    FROM (
      SELECT ph.id, ph.name, ph.project_id, COALESCE(NULLIF(btrim(p.company), ''), p.client_name) AS project_name,
             ph.due_date, ph.status,
             (lag(ph.due_date) OVER (PARTITION BY ph.project_id ORDER BY ph.position) + 1) AS starts_on
      FROM public.project_phases ph JOIN public.projects p ON p.id = ph.project_id
      WHERE p.team_member_id = mid AND p.closed_at IS NULL
    ) x
    WHERE x.due_date IS NOT NULL AND x.due_date >= p_from AND coalesce(x.starts_on, x.due_date) <= p_to;
  END IF;

  IF to_regclass('public.calendar_events') IS NOT NULL THEN
    RETURN QUERY
    SELECT 'meeting'::text, e.id, CASE WHEN e.organizer_member_id = mid THEN e.title ELSE 'Schůzka s klientem' END,
           e.project_id, COALESCE(NULLIF(btrim(p.company), ''), p.client_name),
           (e.starts_at AT TIME ZONE 'Europe/Prague')::date, (e.ends_at AT TIME ZONE 'Europe/Prague')::date,
           e.starts_at, e.ends_at, NULL::text
    FROM public.calendar_events e JOIN public.projects p ON p.id = e.project_id
    WHERE (p.team_member_id = mid OR e.organizer_member_id = mid) AND e.event_type <> 'block'
      AND (e.organizer_member_id IS NULL OR e.organizer_member_id = mid)
      AND (e.starts_at AT TIME ZONE 'Europe/Prague')::date BETWEEN p_from AND p_to;
  END IF;
END $$;


-- --------------------------------------------------------------- Práva a RLS

ALTER TABLE team.google_oauth ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON team.google_oauth FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON team.google_oauth FROM anon';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON team.google_oauth FROM authenticated';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM authenticated';
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'team' AND tablename = 'google_oauth' AND policyname = 'admin_status') THEN
      CREATE POLICY admin_status ON team.google_oauth TO admin_app USING (true);
    END IF;
    -- Kryštof vidí jen, kdo má Google propojený (e-mail, kdy); token ne.
    REVOKE ALL ON team.google_oauth FROM admin_app;
    GRANT SELECT (member_id, email, connected_at) ON team.google_oauth TO admin_app;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'team_app') THEN
    -- Práva z 195–201 (REVOKE výš je smazal) a nové funkce schůzek.
    GRANT EXECUTE ON FUNCTION team.current_member() TO team_app;
    GRANT EXECUTE ON FUNCTION team.member_lookup(text, text) TO team_app;
    GRANT EXECUTE ON FUNCTION team.redeem_invite(text, text, text) TO team_app;
    GRANT EXECUTE ON FUNCTION team.me() TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_projects() TO team_app;
    GRANT EXECUTE ON FUNCTION team.project(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.log(text, uuid, jsonb) TO team_app;
    GRANT EXECUTE ON FUNCTION team.update_profile(text, text) TO team_app;
    GRANT EXECUTE ON FUNCTION team.set_photo(text, text) TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_photo() TO team_app;
    GRANT EXECUTE ON FUNCTION team.project_phases(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.project_work_items(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.project_media(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.project_documents(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.document_file(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.media_file(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.chat_threads() TO team_app;
    GRANT EXECUTE ON FUNCTION team.chat_head(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.chat_messages(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.chat_requests(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.post_message(uuid, text, text, uuid, jsonb) TO team_app;
    GRANT EXECUTE ON FUNCTION team.touch_thread(uuid, boolean) TO team_app;
    GRANT EXECUTE ON FUNCTION team.attachment_file(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.chat_stamp() TO team_app;
    GRANT EXECUTE ON FUNCTION team.badges() TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_notifications() TO team_app;
    GRANT EXECUTE ON FUNCTION team.read_notifications() TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_tasks() TO team_app;
    GRANT EXECUTE ON FUNCTION team.task(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.task_history(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.task_deliveries(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.accept_task(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.plan_task(uuid, date) TO team_app;
    GRANT EXECUTE ON FUNCTION team.start_task(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.submit_task(uuid, text, text, jsonb, jsonb) TO team_app;
    GRANT EXECUTE ON FUNCTION team.delivery_file(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.add_work_log(uuid, uuid, uuid, uuid, date, text, text, text, text, integer, jsonb, boolean) TO team_app;
    GRANT EXECUTE ON FUNCTION team.request_review(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.cancel_review(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.undo_work_log(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_timer() TO team_app;
    GRANT EXECUTE ON FUNCTION team.start_timer(uuid, uuid, uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.stop_timer(uuid, text, text, text, text, jsonb, boolean) TO team_app;
    GRANT EXECUTE ON FUNCTION team.discard_timer() TO team_app;
    GRANT EXECUTE ON FUNCTION team.restore_timer(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.work_log_list(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_hours() TO team_app;
    GRANT EXECUTE ON FUNCTION team.work_log_file(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.add_call(uuid, uuid, timestamptz, text, integer, text, text, date) TO team_app;
    GRANT EXECUTE ON FUNCTION team.undo_call(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.set_call_step(uuid, boolean) TO team_app;
    GRANT EXECUTE ON FUNCTION team.call_list(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_calendar(date, date) TO team_app;
    GRANT EXECUTE ON FUNCTION team.save_google(text, text, text) TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_google() TO team_app;
    GRANT EXECUTE ON FUNCTION team.forget_google() TO team_app;
    GRANT EXECUTE ON FUNCTION team.add_meeting(uuid, uuid, text, timestamptz, timestamptz, text, text, text, text) TO team_app;
    GRANT EXECUTE ON FUNCTION team.move_meeting(uuid, timestamptz, timestamptz) TO team_app;
    GRANT EXECUTE ON FUNCTION team.cancel_meeting(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_meetings() TO team_app;
    -- owns_project, lock_my_task, lock_my_item, flag_review, insert_work_log,
    -- today, forget_google_on_disable a guard_team_meeting záměrně ne.
  END IF;
END $$;
