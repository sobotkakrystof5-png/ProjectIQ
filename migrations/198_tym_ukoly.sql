-- Tým TM04 (R-214): úkoly od Kryštofa.
--
-- Kryštof zadá úkol člověku z týmu (k zakázce, nebo bez ní, D-T15) s termínem.
-- Člověk ho přijme, naplánuje na den, začne a odevzdá s popisem, odkazy
-- a soubory. Kryštof odevzdání schválí, nebo vrátí s důvodem. Přibývá:
--   1. team.tasks — úkol a jeho stav,
--   2. team.task_events — historie (kdo, kdy, co), nic se z ní nemaže kromě
--      vrácení vlastní akce přes Zpět v adminu,
--   3. team.deliveries a team.delivery_files — odevzdání a soubory (úložiště
--      `chat-prilohy`, složka `tym-ukoly/<úkol>/`; vydá je jen naše routa),
--   4. funkce team.* pro roli team_app — jen vlastní úkoly aktivního člověka,
--      zakázka u úkolu jen dokud ji má přidělenou (D-T9, D-T11),
--   5. upozornění v /tym na úkoly a druh odkladu `team_task_notice`.
--
-- Datum termínu a „po termínu" podle Europe/Prague. Vyžaduje 195–197.
-- Aditivní a idempotentní. Po ní pustit `node scripts/team-create-role.js`.

-- --------------------------------------------------------------- 1. Úkoly

CREATE TABLE IF NOT EXISTS team.tasks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id    uuid NOT NULL REFERENCES team.members(id) ON DELETE CASCADE,
  -- Zakázka je nepovinná (D-T15). Smazaná zakázka úkol nesmaže.
  project_id   uuid,
  title        text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  brief        text CHECK (brief IS NULL OR char_length(brief) <= 4000),
  due_on       date,
  planned_on   date,
  status       text NOT NULL DEFAULT 'assigned'
               CHECK (status IN ('assigned', 'accepted', 'in_progress', 'submitted', 'returned', 'approved', 'cancelled')),
  -- Poslední důvod vrácení (D-T3); historie je v task_events.
  feedback     text CHECK (feedback IS NULL OR char_length(feedback) <= 2000),
  created_by   text CHECK (created_by IS NULL OR char_length(created_by) <= 320),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  accepted_at  timestamptz,
  submitted_at timestamptz,
  approved_at  timestamptz,
  -- Na který termín už odešla připomínka den předem a upozornění po termínu.
  due_reminded_for     date,
  overdue_notified_for date
);
CREATE INDEX IF NOT EXISTS team_tasks_member_idx ON team.tasks (member_id, status, due_on);
CREATE INDEX IF NOT EXISTS team_tasks_project_idx ON team.tasks (project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS team_tasks_open_due_idx ON team.tasks (due_on)
  WHERE status IN ('assigned', 'accepted', 'in_progress', 'returned');

DO $$
BEGIN
  IF to_regclass('public.projects') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'team_tasks_project_fkey') THEN
    ALTER TABLE team.tasks
      ADD CONSTRAINT team_tasks_project_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;
  END IF;
END $$;

-- --------------------------------------------------------------- 2. Historie

CREATE TABLE IF NOT EXISTS team.task_events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id    uuid NOT NULL REFERENCES team.tasks(id) ON DELETE CASCADE,
  actor      text NOT NULL CHECK (actor IN ('admin', 'member', 'system')),
  member_id  uuid REFERENCES team.members(id) ON DELETE SET NULL,
  kind       text NOT NULL CHECK (kind IN (
    'assigned', 'accepted', 'planned', 'started', 'submitted', 'returned', 'approved', 'cancelled', 'edited'
  )),
  body       text CHECK (body IS NULL OR char_length(body) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_task_events_task_idx ON team.task_events (task_id, created_at);

-- --------------------------------------------------------------- 3. Odevzdání

CREATE TABLE IF NOT EXISTS team.deliveries (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id    uuid NOT NULL REFERENCES team.tasks(id) ON DELETE CASCADE,
  member_id  uuid REFERENCES team.members(id) ON DELETE SET NULL,
  what       text NOT NULL CHECK (char_length(btrim(what)) BETWEEN 1 AND 4000),
  how        text CHECK (how IS NULL OR char_length(how) <= 4000),
  -- Pole odkazů https (nejvýš 10), kontroluje team.submit_task.
  links      jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(links) = 'array' AND pg_column_size(links) <= 6000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_deliveries_task_idx ON team.deliveries (task_id, created_at DESC);

CREATE TABLE IF NOT EXISTS team.delivery_files (
  id           uuid PRIMARY KEY,
  delivery_id  uuid NOT NULL REFERENCES team.deliveries(id) ON DELETE CASCADE,
  task_id      uuid NOT NULL REFERENCES team.tasks(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE CHECK (storage_path ~ '^tym-ukoly/[0-9a-f-]{36}/[0-9a-f-]{36}$'),
  mime         text NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp', 'application/pdf')),
  filename     text NOT NULL CHECK (char_length(filename) BETWEEN 1 AND 120),
  size_bytes   integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5000000),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_delivery_files_delivery_idx ON team.delivery_files (delivery_id);

-- --------------------------------------------------------------- 4. Upozornění v /tym

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_type_check' AND conrelid = 'team.notifications'::regclass) THEN
    ALTER TABLE team.notifications DROP CONSTRAINT notifications_type_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_type_kind' AND conrelid = 'team.notifications'::regclass) THEN
    ALTER TABLE team.notifications ADD CONSTRAINT notifications_type_kind CHECK (type IN (
      'client_message', 'task_assigned', 'task_due', 'task_overdue', 'task_returned', 'task_approved', 'task_cancelled'
    ));
  END IF;
END $$;

-- --------------------------------------------------------------- 5. Funkce pro team_app

-- Dnešek v Praze (termíny jsou dny bez času).
CREATE OR REPLACE FUNCTION team.today() RETURNS date
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT (now() AT TIME ZONE 'Europe/Prague')::date
$$;

-- Moje úkoly. Zakázka (id a název) jen dokud ji mám přidělenou (D-T11).
CREATE OR REPLACE FUNCTION team.my_tasks()
RETURNS TABLE (id uuid, project_id uuid, project_name text, title text, brief text, due_on date, planned_on date,
               status text, feedback text, created_at timestamptz, updated_at timestamptz, overdue boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT t.id,
         CASE WHEN team.owns_project(t.project_id) THEN t.project_id END,
         CASE WHEN team.owns_project(t.project_id) THEN COALESCE(NULLIF(btrim(p.company), ''), p.client_name) END,
         t.title, t.brief, t.due_on, t.planned_on, t.status, t.feedback, t.created_at, t.updated_at,
         (t.due_on IS NOT NULL AND t.due_on < team.today() AND t.status IN ('assigned', 'accepted', 'in_progress', 'returned'))
  FROM team.tasks t
  LEFT JOIN public.projects p ON p.id = t.project_id
  WHERE t.member_id = team.current_member()
    AND (t.status NOT IN ('approved', 'cancelled') OR t.updated_at > now() - interval '30 days')
  ORDER BY t.updated_at DESC
  LIMIT 300
$$;

-- Jeden můj úkol (i starší hotový). Cizí = žádný řádek.
CREATE OR REPLACE FUNCTION team.task(p_id uuid)
RETURNS TABLE (id uuid, project_id uuid, project_name text, title text, brief text, due_on date, planned_on date,
               status text, feedback text, created_at timestamptz, updated_at timestamptz, overdue boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT t.id,
         CASE WHEN team.owns_project(t.project_id) THEN t.project_id END,
         CASE WHEN team.owns_project(t.project_id) THEN COALESCE(NULLIF(btrim(p.company), ''), p.client_name) END,
         t.title, t.brief, t.due_on, t.planned_on, t.status, t.feedback, t.created_at, t.updated_at,
         (t.due_on IS NOT NULL AND t.due_on < team.today() AND t.status IN ('assigned', 'accepted', 'in_progress', 'returned'))
  FROM team.tasks t
  LEFT JOIN public.projects p ON p.id = t.project_id
  WHERE t.id = p_id AND t.member_id = team.current_member()
$$;

-- Historie mého úkolu, nejstarší první.
CREATE OR REPLACE FUNCTION team.task_history(p_id uuid)
RETURNS TABLE (id uuid, kind text, actor text, body text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT e.id, e.kind, e.actor, e.body, e.created_at
  FROM team.task_events e
  JOIN team.tasks t ON t.id = e.task_id
  WHERE e.task_id = p_id AND t.member_id = team.current_member()
  ORDER BY e.created_at, e.id
$$;

-- Moje odevzdání úkolu, nejnovější první, se soubory.
CREATE OR REPLACE FUNCTION team.task_deliveries(p_id uuid)
RETURNS TABLE (id uuid, what text, how text, links jsonb, files json, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT d.id, d.what, d.how, d.links,
         COALESCE((
           SELECT json_agg(json_build_object('id', f.id, 'mime', f.mime, 'filename', f.filename, 'size', f.size_bytes)
                           ORDER BY f.created_at, f.id)
           FROM team.delivery_files f WHERE f.delivery_id = d.id
         ), '[]'::json),
         d.created_at
  FROM team.deliveries d
  JOIN team.tasks t ON t.id = d.task_id
  WHERE d.task_id = p_id AND t.member_id = team.current_member()
  ORDER BY d.created_at DESC
$$;

-- Vnitřní: můj úkol zamčený pro změnu stavu, jinak výjimka P0002.
CREATE OR REPLACE FUNCTION team.lock_my_task(p_id uuid) RETURNS team.tasks
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  r team.tasks;
BEGIN
  IF mid IS NULL THEN
    RAISE EXCEPTION 'team: bez přihlášeného člověka' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM team.tasks t WHERE t.id = p_id AND t.member_id = mid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN r;
END $$;

-- Přijmout nový úkol.
CREATE OR REPLACE FUNCTION team.accept_task(p_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r team.tasks := team.lock_my_task(p_id);
BEGIN
  IF r.status <> 'assigned' THEN
    RAISE EXCEPTION 'wrong_state' USING ERRCODE = 'P0409';
  END IF;
  UPDATE team.tasks SET status = 'accepted', accepted_at = now(), updated_at = now() WHERE id = r.id;
  INSERT INTO team.task_events (task_id, actor, member_id, kind) VALUES (r.id, 'member', r.member_id, 'accepted');
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (r.member_id, 'task.accept', r.project_id, jsonb_build_object('task', r.id));
  RETURN 'accepted';
END $$;

-- Naplánovat na den (NULL = zrušit plán). Nový úkol se tím zároveň přijme.
-- Den nejdřív dnes a nejpozději za rok.
CREATE OR REPLACE FUNCTION team.plan_task(p_id uuid, p_day date) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r team.tasks := team.lock_my_task(p_id);
  v_status text;
BEGIN
  IF r.status NOT IN ('assigned', 'accepted', 'in_progress', 'returned') THEN
    RAISE EXCEPTION 'wrong_state' USING ERRCODE = 'P0409';
  END IF;
  IF p_day IS NOT NULL AND (p_day < team.today() OR p_day > team.today() + 366) THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  IF r.planned_on IS NOT DISTINCT FROM p_day THEN
    RETURN r.status;
  END IF;
  v_status := CASE WHEN r.status = 'assigned' THEN 'accepted' ELSE r.status END;
  UPDATE team.tasks
  SET planned_on = p_day, status = v_status,
      accepted_at = CASE WHEN r.status = 'assigned' THEN now() ELSE accepted_at END,
      updated_at = now()
  WHERE id = r.id;
  IF r.status = 'assigned' THEN
    INSERT INTO team.task_events (task_id, actor, member_id, kind) VALUES (r.id, 'member', r.member_id, 'accepted');
  END IF;
  INSERT INTO team.task_events (task_id, actor, member_id, kind, body)
  VALUES (r.id, 'member', r.member_id, 'planned', CASE WHEN p_day IS NULL THEN NULL ELSE to_char(p_day, 'YYYY-MM-DD') END);
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (r.member_id, 'task.plan', r.project_id, jsonb_build_object('task', r.id, 'day', p_day));
  RETURN v_status;
END $$;

-- Začít pracovat (stopky přidá TM05).
CREATE OR REPLACE FUNCTION team.start_task(p_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r team.tasks := team.lock_my_task(p_id);
BEGIN
  IF r.status NOT IN ('assigned', 'accepted', 'returned') THEN
    RAISE EXCEPTION 'wrong_state' USING ERRCODE = 'P0409';
  END IF;
  UPDATE team.tasks
  SET status = 'in_progress', accepted_at = coalesce(accepted_at, now()), updated_at = now()
  WHERE id = r.id;
  INSERT INTO team.task_events (task_id, actor, member_id, kind) VALUES (r.id, 'member', r.member_id, 'started');
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (r.member_id, 'task.start', r.project_id, jsonb_build_object('task', r.id));
  RETURN 'in_progress';
END $$;

-- Odevzdat: co jsem udělal (povinně), jak, odkazy https a soubory nahrané
-- do složky úkolu. Nejvýš 20 odevzdání za hodinu a 30 souborů za den.
CREATE OR REPLACE FUNCTION team.submit_task(p_id uuid, p_what text, p_how text, p_links jsonb, p_files jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r team.tasks := team.lock_my_task(p_id);
  v_what text := btrim(coalesce(p_what, ''));
  v_how text := NULLIF(btrim(coalesce(p_how, '')), '');
  v_links jsonb := CASE WHEN jsonb_typeof(p_links) = 'array' THEN p_links ELSE '[]'::jsonb END;
  v_files jsonb := CASE WHEN jsonb_typeof(p_files) = 'array' THEN p_files ELSE '[]'::jsonb END;
  v_id uuid;
  f jsonb;
  l jsonb;
BEGIN
  IF r.status NOT IN ('assigned', 'accepted', 'in_progress', 'returned') THEN
    RAISE EXCEPTION 'wrong_state' USING ERRCODE = 'P0409';
  END IF;
  IF char_length(v_what) NOT BETWEEN 1 AND 4000 OR char_length(coalesce(v_how, '')) > 4000
     OR jsonb_array_length(v_links) > 10 OR jsonb_array_length(v_files) > 5 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  FOR l IN SELECT * FROM jsonb_array_elements(v_links) LOOP
    IF jsonb_typeof(l) <> 'string' OR char_length(l #>> '{}') NOT BETWEEN 11 AND 500
       OR (l #>> '{}') !~ '^https://[^\s<>"]+$' THEN
      RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM team.deliveries d
      WHERE d.member_id = r.member_id AND d.created_at > now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;
  IF jsonb_array_length(v_files) > 0 AND (
    SELECT count(*) FROM team.delivery_files df JOIN team.deliveries d ON d.id = df.delivery_id
    WHERE d.member_id = r.member_id AND df.created_at > now() - interval '1 day'
  ) + jsonb_array_length(v_files) > 30 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;

  INSERT INTO team.deliveries (task_id, member_id, what, how, links)
  VALUES (r.id, r.member_id, v_what, v_how, v_links)
  RETURNING id INTO v_id;

  FOR f IN SELECT * FROM jsonb_array_elements(v_files) LOOP
    -- Soubor smí ležet jen ve složce tohohle úkolu.
    IF (f->>'path') IS NULL OR (f->>'path') <> ('tym-ukoly/' || r.id::text || '/' || (f->>'id')) THEN
      RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO team.delivery_files (id, delivery_id, task_id, storage_path, mime, filename, size_bytes)
    VALUES ((f->>'id')::uuid, v_id, r.id, f->>'path', f->>'mime', left(coalesce(f->>'filename', 'priloha'), 120), (f->>'size')::int);
  END LOOP;

  UPDATE team.tasks
  SET status = 'submitted', submitted_at = now(), accepted_at = coalesce(accepted_at, now()), updated_at = now()
  WHERE id = r.id;
  INSERT INTO team.task_events (task_id, actor, member_id, kind, body)
  VALUES (r.id, 'member', r.member_id, 'submitted', left(v_what, 2000));
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (r.member_id, 'task.submit', r.project_id,
          jsonb_build_object('task', r.id, 'delivery', v_id, 'files', jsonb_array_length(v_files), 'links', jsonb_array_length(v_links)));
  RETURN v_id;
END $$;

-- Soubor z odevzdání ke stažení: jen u mého úkolu. Stažení se zapíše.
CREATE OR REPLACE FUNCTION team.delivery_file(p_file uuid)
RETURNS TABLE (storage_path text, mime text, filename text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  r record;
BEGIN
  IF p_file IS NULL OR mid IS NULL THEN RETURN; END IF;
  SELECT f.storage_path, f.mime, f.filename, t.id AS task_id, t.project_id INTO r
  FROM team.delivery_files f JOIN team.tasks t ON t.id = f.task_id
  WHERE f.id = p_file AND t.member_id = mid;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'task.file_download', r.project_id, jsonb_build_object('task', r.task_id, 'file', p_file));
  storage_path := r.storage_path; mime := r.mime; filename := r.filename;
  RETURN NEXT;
END $$;

-- Odznaky v menu: nepřečtené zprávy, upozornění a úkoly, které čekají na mě
-- (nové a vrácené). Návratový typ se mění, proto DROP.
DROP FUNCTION IF EXISTS team.badges();
CREATE FUNCTION team.badges()
RETURNS TABLE (unread_messages integer, unread_notifications integer, open_tasks integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT COALESCE((SELECT sum(t.unread)::int FROM team.chat_threads() t), 0),
         (SELECT count(*)::int FROM team.notifications nn
           WHERE nn.member_id = team.current_member() AND nn.read_at IS NULL),
         (SELECT count(*)::int FROM team.tasks tk
           WHERE tk.member_id = team.current_member() AND tk.status IN ('assigned', 'returned'))
$$;

-- --------------------------------------------------------------- Práva a RLS

ALTER TABLE team.tasks          ENABLE ROW LEVEL SECURITY;
ALTER TABLE team.task_events    ENABLE ROW LEVEL SECURITY;
ALTER TABLE team.deliveries     ENABLE ROW LEVEL SECURITY;
ALTER TABLE team.delivery_files ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON team.tasks, team.task_events, team.deliveries, team.delivery_files FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON team.tasks, team.task_events, team.deliveries, team.delivery_files FROM anon';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON team.tasks, team.task_events, team.deliveries, team.delivery_files FROM authenticated';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM authenticated';
  END IF;
END $$;

DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    FOREACH t IN ARRAY ARRAY['tasks', 'task_events', 'deliveries', 'delivery_files'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'team' AND tablename = t AND policyname = 'admin_all') THEN
        EXECUTE format('CREATE POLICY admin_all ON team.%I TO admin_app USING (true) WITH CHECK (true)', t);
      END IF;
    END LOOP;
    -- Admin zadává, schvaluje, vrací a ruší; historii doplňuje, maže jen
    -- vlastní akci přes Zpět. Odevzdání a soubory jen čte.
    GRANT SELECT, INSERT, UPDATE, DELETE ON team.tasks TO admin_app;
    GRANT SELECT, INSERT, DELETE ON team.task_events TO admin_app;
    GRANT SELECT ON team.deliveries, team.delivery_files TO admin_app;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'team_app') THEN
    -- Práva z 195–197 (REVOKE výš je smazal) a nové funkce úkolů.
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
    -- owns_project, lock_my_task a today záměrně ne: jsou to vnitřní pomůcky.
  END IF;
END $$;

-- --------------------------------------------------------------- Fronta odkladu

-- Upozornění člověku na nový, vrácený, schválený a zrušený úkol jde přes
-- frontu admin_deferred (Zpět). Seznam opakuje 195 a přidává jen ten jeden.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'admin_deferred' AND relkind = 'r') THEN
    ALTER TABLE admin_deferred DROP CONSTRAINT IF EXISTS admin_deferred_kind_check;
    ALTER TABLE admin_deferred ADD CONSTRAINT admin_deferred_kind_check CHECK (kind IN (
      'project_email', 'survey_request', 'invoice_draft_done',
      'detractor_alert', 'phase_email', 'portal_invite', 'google_event_delete',
      'meeting_cancel_notice', 'meeting_invite', 'contract_send', 'site_report_send',
      'team_invite', 'team_task_notice'
    ));
  END IF;
END
$$;
