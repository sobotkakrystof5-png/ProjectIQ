-- Tým TM07 (R-214): hovory s klienty, kalendář a harmonogram člověka.
--
-- Člověk z týmu zapíše hovor s klientem své zakázky (D-T6): kdy, kdo volal,
-- délka, co se domluvilo a další krok s termínem. Další krok se ukáže v jeho
-- kalendáři a Kryštof hovory vidí v detailu člověka i u zakázky. Kalendář
-- a harmonogram skládá jedna funkce: úkoly (termín, naplánováno), etapy
-- a termíny přidělených zakázek, další kroky z hovorů a schůzky k zakázce
-- (jen čas, bez interního názvu a odkazu; zakládání schůzek je TM08).
-- Přibývá:
--   1. team.calls — hovor (jen přidělená zakázka; po přeřazení ho vidí nový
--      člověk u zakázky, ten předchozí už ne).
--   2. funkce team.* pro roli team_app: add_call, undo_call (do 15 minut),
--      set_call_step, call_list, my_calendar.
--
-- Dny a časy podle Europe/Prague. Vyžaduje 195–200.
-- Aditivní a idempotentní. Po ní pustit `node scripts/team-create-role.js`.

-- --------------------------------------------------------------- 1. Hovory

CREATE TABLE IF NOT EXISTS team.calls (
  id            uuid PRIMARY KEY,
  member_id     uuid NOT NULL REFERENCES team.members(id),
  project_id    uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  called_at     timestamptz NOT NULL,
  -- Kdo volal: já klientovi, nebo klient mně.
  direction     text NOT NULL CHECK (direction IN ('out', 'in')),
  minutes       integer CHECK (minutes IS NULL OR minutes BETWEEN 0 AND 600),
  summary       text NOT NULL CHECK (char_length(btrim(summary)) BETWEEN 3 AND 2000),
  next_step     text CHECK (next_step IS NULL OR char_length(btrim(next_step)) BETWEEN 2 AND 300),
  next_on       date,
  next_done_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- Další krok jen s termínem a termín jen s krokem.
  CHECK ((next_step IS NULL) = (next_on IS NULL)),
  CHECK (next_done_at IS NULL OR next_step IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS team_calls_project_idx ON team.calls (project_id, called_at DESC);
CREATE INDEX IF NOT EXISTS team_calls_member_idx ON team.calls (member_id, called_at DESC);
CREATE INDEX IF NOT EXISTS team_calls_next_idx ON team.calls (next_on) WHERE next_on IS NOT NULL AND next_done_at IS NULL;
CREATE INDEX IF NOT EXISTS team_calls_created_idx ON team.calls (created_at DESC);

-- --------------------------------------------------------------- 2. Funkce

-- Zapsat hovor k mé zakázce. Kdy: nejvýš 90 dní zpátky, ne v budoucnu.
CREATE OR REPLACE FUNCTION team.add_call(
  p_id uuid, p_project uuid, p_called_at timestamptz, p_direction text, p_minutes integer,
  p_summary text, p_next_step text, p_next_on date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  v_summary text := btrim(coalesce(p_summary, ''));
  v_step text := NULLIF(btrim(coalesce(p_next_step, '')), '');
BEGIN
  IF mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_id IS NULL OR p_project IS NULL OR NOT team.owns_project(p_project) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF p_called_at IS NULL OR p_called_at > now() + interval '10 minutes' OR p_called_at < now() - interval '90 days'
     OR p_direction IS NULL OR p_direction NOT IN ('out', 'in')
     OR (p_minutes IS NOT NULL AND p_minutes NOT BETWEEN 0 AND 600)
     OR char_length(v_summary) NOT BETWEEN 3 AND 2000
     OR (v_step IS NULL) <> (p_next_on IS NULL)
     OR (v_step IS NOT NULL AND char_length(v_step) NOT BETWEEN 2 AND 300)
     OR (p_next_on IS NOT NULL AND (p_next_on < team.today() OR p_next_on > team.today() + 366)) THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM team.calls c WHERE c.member_id = mid AND c.created_at > now() - interval '1 hour') >= 60 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;
  INSERT INTO team.calls (id, member_id, project_id, called_at, direction, minutes, summary, next_step, next_on)
  VALUES (p_id, mid, p_project, p_called_at, p_direction, p_minutes, v_summary, v_step, p_next_on);
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'call.add', p_project, jsonb_build_object('call', p_id, 'direction', p_direction, 'next_on', p_next_on));
  RETURN p_id;
END $$;

-- Zpět u hovoru (do 15 minut, jen můj).
CREATE OR REPLACE FUNCTION team.undo_call(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  c team.calls;
BEGIN
  SELECT * INTO c FROM team.calls x WHERE x.id = p_id AND x.member_id = mid FOR UPDATE;
  IF NOT FOUND OR mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF c.created_at < now() - interval '15 minutes' THEN RAISE EXCEPTION 'too_late' USING ERRCODE = 'P0409'; END IF;
  DELETE FROM team.calls WHERE id = c.id;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'call.undo', c.project_id, jsonb_build_object('call', c.id));
END $$;

-- Další krok hotový (nebo zpátky nehotový). Jen u zakázky, kterou mám teď.
CREATE OR REPLACE FUNCTION team.set_call_step(p_id uuid, p_done boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  c team.calls;
BEGIN
  SELECT * INTO c FROM team.calls x WHERE x.id = p_id FOR UPDATE;
  IF NOT FOUND OR mid IS NULL OR c.next_step IS NULL OR NOT team.owns_project(c.project_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  UPDATE team.calls SET next_done_at = CASE WHEN coalesce(p_done, false) THEN now() END WHERE id = c.id;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, CASE WHEN coalesce(p_done, false) THEN 'call.step_done' ELSE 'call.step_open' END, c.project_id,
          jsonb_build_object('call', c.id));
END $$;

-- Hovory: u zakázky (jen moje zakázka, všechny hovory k ní), nebo bez zakázky
-- mé hovory za 90 dní a otevřené další kroky u mých zakázek. Telefon klienta
-- kvůli tlačítku Zavolat.
CREATE OR REPLACE FUNCTION team.call_list(p_project uuid)
RETURNS TABLE (id uuid, project_id uuid, project_name text, client_phone text, called_at timestamptz, direction text,
               minutes integer, summary text, next_step text, next_on date, next_done_at timestamptz,
               author text, mine boolean, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT c.id, c.project_id, COALESCE(NULLIF(btrim(p.company), ''), p.client_name), p.client_phone,
         c.called_at, c.direction, c.minutes, c.summary, c.next_step, c.next_on, c.next_done_at,
         COALESCE(m.chat_name, m.name), c.member_id = team.current_member(), c.created_at
  FROM team.calls c
  JOIN public.projects p ON p.id = c.project_id
  JOIN team.members m ON m.id = c.member_id
  WHERE team.current_member() IS NOT NULL
    AND team.owns_project(c.project_id)
    AND CASE WHEN p_project IS NOT NULL THEN c.project_id = p_project
             ELSE (c.member_id = team.current_member() AND c.called_at > now() - interval '90 days')
                  OR (c.next_step IS NOT NULL AND c.next_done_at IS NULL) END
  ORDER BY c.called_at DESC
  LIMIT 200
$$;

-- Můj kalendář a harmonogram v rozsahu dní (nejvýš 400 dní):
--   task_due / task_planned  — moje otevřené úkoly (termín, naplánováno na),
--   phase                    — etapy mých otevřených zakázek (od = den po předchozí etapě),
--   project                  — termín mé otevřené zakázky,
--   call_step                — nehotový další krok z hovoru u mé zakázky,
--   meeting                  — schůzka k mé zakázce (jen čas, bez názvu a odkazu).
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
    SELECT 'meeting'::text, e.id, 'Schůzka s klientem'::text, e.project_id, COALESCE(NULLIF(btrim(p.company), ''), p.client_name),
           (e.starts_at AT TIME ZONE 'Europe/Prague')::date, (e.ends_at AT TIME ZONE 'Europe/Prague')::date,
           e.starts_at, e.ends_at, NULL::text
    FROM public.calendar_events e JOIN public.projects p ON p.id = e.project_id
    WHERE p.team_member_id = mid AND e.event_type <> 'block'
      AND (e.starts_at AT TIME ZONE 'Europe/Prague')::date BETWEEN p_from AND p_to;
  END IF;
END $$;

-- --------------------------------------------------------------- Práva a RLS

ALTER TABLE team.calls ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON team.calls FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON team.calls FROM anon';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON team.calls FROM authenticated';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM authenticated';
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'team' AND tablename = 'calls' AND policyname = 'admin_all') THEN
      CREATE POLICY admin_all ON team.calls TO admin_app USING (true) WITH CHECK (true);
    END IF;
    -- Admin hovory jen čte (záznam práce člověka, D-T6).
    GRANT SELECT ON team.calls TO admin_app;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'team_app') THEN
    -- Práva z 195–199 (REVOKE výš je smazal) a nové funkce hovorů a kalendáře.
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
    -- owns_project, lock_my_task, lock_my_item, flag_review, insert_work_log
    -- a today záměrně ne: jsou to vnitřní pomůcky.
  END IF;
END $$;
