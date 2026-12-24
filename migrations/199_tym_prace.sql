-- Tým TM05 (R-214): zápis práce, stopky člověka a hotová práce přes Kryštofa.
--
-- Člověk z týmu popíše každou změnu na webu (D-T4): co, jak, kde (stránka,
-- část webu, odkaz), obrázek a čas. Hotovou položku Procesu pošle klientovi
-- ke schválení, ale nejdřív ji vidí Kryštof (D-T3). Přibývá:
--   1. public.work_time_entries.team_member_id a team_task_id — stopky
--      a ruční čas člověka (prázdné = Kryštof, KP20). Běží nejvýš jedny
--      stopky na člověka (u Kryštofa dál jedny).
--   2. portal.sync_work_note — záznam člověka z týmu se klientovi nepromítne
--      (klient nevidí nic, co Kryštof neschválil).
--   3. team.work_log a team.work_log_files — zápis práce (úložiště
--      `chat-prilohy`, složka `tym-prace/<zápis>/`; vydá je jen naše routa).
--   4. portal.work_items.team_review_* — „čeká na Kryštofa" a vrácení
--      s poznámkou. Stav položky pro klienta se mění až Kryštofovým klepnutím.
--   5. funkce team.* pro roli team_app — jen přidělené zakázky aktivního
--      člověka (D-T9, D-T11), jen vlastní úkoly.
--   6. upozornění work_approved, work_returned a timer_running.
--
-- Den práce podle Europe/Prague. Vyžaduje 150, 151 a 195–198.
-- Aditivní a idempotentní. Po ní pustit `node scripts/team-create-role.js`.

-- --------------------------------------------------------------- 1. Čas člověka

ALTER TABLE public.work_time_entries ADD COLUMN IF NOT EXISTS team_member_id uuid REFERENCES team.members(id);
ALTER TABLE public.work_time_entries ADD COLUMN IF NOT EXISTS team_task_id uuid REFERENCES team.tasks(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS work_time_entries_team_idx ON public.work_time_entries (team_member_id, day DESC)
  WHERE team_member_id IS NOT NULL AND deleted_at IS NULL;

-- Dřív jedny stopky v celé databázi (jeden admin). Teď jedny na člověka;
-- Kryštof je „člověk" s prázdným team_member_id.
DROP INDEX IF EXISTS public.work_time_entries_one_running;
CREATE UNIQUE INDEX IF NOT EXISTS work_time_entries_one_running_each
  ON public.work_time_entries ((COALESCE(team_member_id, '00000000-0000-0000-0000-000000000000'::uuid)))
  WHERE source = 'timer' AND ended_at IS NULL AND deleted_at IS NULL;

-- --------------------------------------------------------------- 2. Klient vidí jen Kryštofovo

-- Jako v 151, navíc jen záznamy Kryštofa (team_member_id IS NULL). Práce
-- člověka z týmu jde ke klientovi jen přes Kryštofovo schválení položky.
CREATE OR REPLACE FUNCTION portal.sync_work_note() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  w_client uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM portal.work_notes WHERE id = OLD.id;
    RETURN OLD;
  END IF;
  IF NEW.deleted_at IS NULL AND NEW.work_item_id IS NOT NULL AND NEW.team_member_id IS NULL
     AND NOT (NEW.source = 'timer' AND NEW.ended_at IS NULL)
     AND char_length(btrim(COALESCE(NEW.note, ''))) >= 1 THEN
    SELECT w.client_id INTO w_client FROM portal.work_items w WHERE w.id = NEW.work_item_id;
    IF w_client IS NOT NULL THEN
      INSERT INTO portal.work_notes (id, client_id, project_id, work_item_id, day, note)
      VALUES (NEW.id, w_client, NEW.project_id, NEW.work_item_id, NEW.day, left(btrim(NEW.note), 500))
      ON CONFLICT (id) DO UPDATE
        SET client_id = EXCLUDED.client_id, work_item_id = EXCLUDED.work_item_id, day = EXCLUDED.day, note = EXCLUDED.note;
      RETURN NEW;
    END IF;
  END IF;
  DELETE FROM portal.work_notes WHERE id = NEW.id;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION portal.sync_work_note() FROM PUBLIC;

-- --------------------------------------------------------------- 3. Zápis práce

CREATE TABLE IF NOT EXISTS team.work_log (
  id            uuid PRIMARY KEY,
  member_id     uuid NOT NULL REFERENCES team.members(id),
  project_id    uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  task_id       uuid REFERENCES team.tasks(id) ON DELETE SET NULL,
  work_item_id  uuid REFERENCES portal.work_items(id) ON DELETE SET NULL,
  time_entry_id uuid REFERENCES public.work_time_entries(id) ON DELETE SET NULL,
  day           date NOT NULL,
  what          text NOT NULL CHECK (char_length(btrim(what)) BETWEEN 3 AND 2000),
  how           text CHECK (how IS NULL OR char_length(how) <= 2000),
  -- Kde: stránka nebo část webu slovy.
  place         text CHECK (place IS NULL OR char_length(place) <= 300),
  link          text CHECK (link IS NULL OR (char_length(link) BETWEEN 11 AND 500 AND link ~ '^https://[^\s<>"]+$')),
  minutes       integer CHECK (minutes IS NULL OR minutes BETWEEN 0 AND 1440),
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- Zápis patří k zakázce, nebo aspoň k úkolu (úkol bez zakázky, D-T15).
  CHECK (project_id IS NOT NULL OR task_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS team_work_log_member_idx ON team.work_log (member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS team_work_log_project_idx ON team.work_log (project_id, created_at DESC) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS team_work_log_created_idx ON team.work_log (created_at DESC);

CREATE TABLE IF NOT EXISTS team.work_log_files (
  id           uuid PRIMARY KEY,
  log_id       uuid NOT NULL REFERENCES team.work_log(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE CHECK (storage_path ~ '^tym-prace/[0-9a-f-]{36}/[0-9a-f-]{36}$'),
  mime         text NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp', 'application/pdf')),
  filename     text NOT NULL CHECK (char_length(filename) BETWEEN 1 AND 120),
  size_bytes   integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5000000),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_work_log_files_log_idx ON team.work_log_files (log_id);

-- --------------------------------------------------------------- 4. Čeká na Kryštofa

ALTER TABLE portal.work_items ADD COLUMN IF NOT EXISTS team_review_at timestamptz;
ALTER TABLE portal.work_items ADD COLUMN IF NOT EXISTS team_review_member uuid REFERENCES team.members(id);
ALTER TABLE portal.work_items ADD COLUMN IF NOT EXISTS team_review_log uuid REFERENCES team.work_log(id) ON DELETE SET NULL;
ALTER TABLE portal.work_items ADD COLUMN IF NOT EXISTS team_returned_at timestamptz;
ALTER TABLE portal.work_items ADD COLUMN IF NOT EXISTS team_return_note text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_items_team_return_note_len' AND conrelid = 'portal.work_items'::regclass) THEN
    ALTER TABLE portal.work_items ADD CONSTRAINT work_items_team_return_note_len
      CHECK (team_return_note IS NULL OR char_length(team_return_note) <= 500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_items_team_review_who' AND conrelid = 'portal.work_items'::regclass) THEN
    ALTER TABLE portal.work_items ADD CONSTRAINT work_items_team_review_who
      CHECK ((team_review_at IS NULL) = (team_review_member IS NULL));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS portal_work_items_team_review_idx ON portal.work_items (team_review_at) WHERE team_review_at IS NOT NULL;

-- --------------------------------------------------------------- 5. Upozornění v /tym

DO $$
BEGIN
  ALTER TABLE team.notifications DROP CONSTRAINT IF EXISTS notifications_type_kind;
  ALTER TABLE team.notifications ADD CONSTRAINT notifications_type_kind CHECK (type IN (
    'client_message', 'task_assigned', 'task_due', 'task_overdue', 'task_returned', 'task_approved', 'task_cancelled',
    'work_approved', 'work_returned', 'timer_running'
  ));
END $$;

-- --------------------------------------------------------------- 6. Funkce pro team_app

-- Proces zakázky jen ke čtení, nově se stavem „čeká na Kryštofa" a vrácením.
-- Návratový typ se mění, proto DROP.
DROP FUNCTION IF EXISTS team.project_work_items(uuid);
CREATE FUNCTION team.project_work_items(p_id uuid)
RETURNS TABLE (id uuid, body text, status text, proposed_by text, proposed_at timestamptz, updated_at timestamptz,
               team_review_at timestamptz, team_returned_at timestamptz, team_return_note text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT team.owns_project(p_id) THEN RETURN; END IF;
  RETURN QUERY EXECUTE $q$
    SELECT w.id, w.body, w.status, w.proposed_by, w.proposed_at, w.updated_at,
           w.team_review_at, w.team_returned_at, w.team_return_note
    FROM portal.work_items w
    WHERE w.project_id = $1
    ORDER BY (w.status IN ('done', 'declined')), w.updated_at DESC
    LIMIT 300
  $q$ USING p_id;
END $$;

-- Vnitřní: položka Procesu mé zakázky, ke které jde psát práci (přijatá
-- nebo rozpracovaná). Jinak výjimka P0002 (cizí) nebo P0409 (stav).
CREATE OR REPLACE FUNCTION team.lock_my_item(p_item uuid, p_project uuid) RETURNS portal.work_items
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  w portal.work_items;
BEGIN
  SELECT * INTO w FROM portal.work_items x WHERE x.id = p_item FOR UPDATE;
  IF NOT FOUND OR NOT team.owns_project(w.project_id) OR (p_project IS NOT NULL AND w.project_id <> p_project) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF w.status NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'wrong_state' USING ERRCODE = 'P0409';
  END IF;
  RETURN w;
END $$;

-- Vnitřní: označit položku „čeká na Kryštofa". Už čekající nejde znovu.
CREATE OR REPLACE FUNCTION team.flag_review(p_item uuid, p_log uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  w portal.work_items := team.lock_my_item(p_item, NULL);
BEGIN
  IF w.team_review_at IS NOT NULL THEN
    RAISE EXCEPTION 'already_waiting' USING ERRCODE = 'P0409';
  END IF;
  UPDATE portal.work_items
  SET team_review_at = now(), team_review_member = mid, team_review_log = p_log,
      team_returned_at = NULL, team_return_note = NULL
  WHERE id = w.id;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'work.review_request', w.project_id, jsonb_build_object('item', w.id, 'log', p_log));
END $$;

-- Vnitřní: uloží zápis práce a soubory. Kontroly: zakázka přidělená mně,
-- úkol můj (a ke stejné zakázce), položka moje a rozpracovaná, den nejvýš
-- 30 dní zpátky, nejvýš 60 zápisů za hodinu a 30 souborů za den.
CREATE OR REPLACE FUNCTION team.insert_work_log(
  p_log uuid, p_project uuid, p_task uuid, p_item uuid, p_day date, p_what text, p_how text,
  p_place text, p_link text, p_minutes integer, p_files jsonb, p_time_entry uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  v_what text := btrim(coalesce(p_what, ''));
  v_how text := NULLIF(btrim(coalesce(p_how, '')), '');
  v_place text := NULLIF(btrim(coalesce(p_place, '')), '');
  v_link text := NULLIF(btrim(coalesce(p_link, '')), '');
  v_files jsonb := CASE WHEN jsonb_typeof(p_files) = 'array' THEN p_files ELSE '[]'::jsonb END;
  v_task team.tasks;
  f jsonb;
BEGIN
  IF mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_log IS NULL OR (p_project IS NULL AND p_task IS NULL) THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  IF p_project IS NOT NULL AND NOT team.owns_project(p_project) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF p_task IS NOT NULL THEN
    SELECT * INTO v_task FROM team.tasks t WHERE t.id = p_task AND t.member_id = mid;
    IF NOT FOUND OR (v_task.project_id IS NOT NULL AND v_task.project_id IS DISTINCT FROM p_project) THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  IF p_item IS NOT NULL THEN
    IF p_project IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
    PERFORM team.lock_my_item(p_item, p_project);
  END IF;
  IF p_day IS NULL OR p_day > team.today() OR p_day < team.today() - 30
     OR char_length(v_what) NOT BETWEEN 3 AND 2000 OR char_length(coalesce(v_how, '')) > 2000
     OR char_length(coalesce(v_place, '')) > 300
     OR (v_link IS NOT NULL AND (char_length(v_link) NOT BETWEEN 11 AND 500 OR v_link !~ '^https://[^\s<>"]+$'))
     OR (p_minutes IS NOT NULL AND p_minutes NOT BETWEEN 0 AND 1440)
     OR jsonb_array_length(v_files) > 5 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM team.work_log l WHERE l.member_id = mid AND l.created_at > now() - interval '1 hour') >= 60 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;
  IF jsonb_array_length(v_files) > 0 AND (
    SELECT count(*) FROM team.work_log_files lf JOIN team.work_log l ON l.id = lf.log_id
    WHERE l.member_id = mid AND lf.created_at > now() - interval '1 day'
  ) + jsonb_array_length(v_files) > 30 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;

  INSERT INTO team.work_log (id, member_id, project_id, task_id, work_item_id, time_entry_id, day, what, how, place, link, minutes)
  VALUES (p_log, mid, p_project, p_task, p_item, p_time_entry, p_day, v_what, v_how, v_place, v_link, p_minutes);

  FOR f IN SELECT * FROM jsonb_array_elements(v_files) LOOP
    -- Soubor smí ležet jen ve složce tohohle zápisu.
    IF (f->>'path') IS NULL OR (f->>'path') <> ('tym-prace/' || p_log::text || '/' || (f->>'id')) THEN
      RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO team.work_log_files (id, log_id, storage_path, mime, filename, size_bytes)
    VALUES ((f->>'id')::uuid, p_log, f->>'path', f->>'mime', left(coalesce(f->>'filename', 'priloha'), 120), (f->>'size')::int);
  END LOOP;

  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'work.log', p_project,
          jsonb_build_object('log', p_log, 'task', p_task, 'item', p_item, 'minutes', p_minutes, 'files', jsonb_array_length(v_files)));
END $$;

-- Zapsat práci ručně. Čas u zakázky jde i do výkazu (ruční záznam KP20).
-- S p_review a položkou se položka zároveň pošle Kryštofovi ke schválení.
CREATE OR REPLACE FUNCTION team.add_work_log(
  p_log uuid, p_project uuid, p_task uuid, p_item uuid, p_day date, p_what text, p_how text,
  p_place text, p_link text, p_minutes integer, p_files jsonb, p_review boolean
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_entry uuid;
BEGIN
  IF p_review AND p_item IS NULL THEN RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001'; END IF;
  PERFORM team.insert_work_log(p_log, p_project, p_task, p_item, p_day, p_what, p_how, p_place, p_link, p_minutes, p_files, NULL);
  IF p_project IS NOT NULL AND coalesce(p_minutes, 0) > 0 THEN
    INSERT INTO public.work_time_entries (project_id, work_item_id, source, minutes, day, note, team_member_id, team_task_id)
    VALUES (p_project, p_item, 'manual', p_minutes, p_day, left(btrim(p_what), 500), team.current_member(), p_task)
    RETURNING id INTO v_entry;
    UPDATE team.work_log SET time_entry_id = v_entry WHERE id = p_log;
  END IF;
  IF p_review THEN PERFORM team.flag_review(p_item, p_log); END IF;
  RETURN p_log;
END $$;

-- Poslat položku Kryštofovi ke schválení i bez nového zápisu.
CREATE OR REPLACE FUNCTION team.request_review(p_item uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (SELECT count(*) FROM team.audit a WHERE a.member_id = team.current_member()
       AND a.action = 'work.review_request' AND a.created_at > now() - interval '1 hour') >= 60 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;
  PERFORM team.flag_review(p_item, NULL);
  RETURN 'waiting';
END $$;

-- Vzít zpátky „čeká na Kryštofa", dokud ho Kryštof nevyřídil.
CREATE OR REPLACE FUNCTION team.cancel_review(p_item uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  w portal.work_items;
BEGIN
  SELECT * INTO w FROM portal.work_items x WHERE x.id = p_item FOR UPDATE;
  IF NOT FOUND OR NOT team.owns_project(w.project_id) THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF w.team_review_at IS NULL THEN RAISE EXCEPTION 'wrong_state' USING ERRCODE = 'P0409'; END IF;
  UPDATE portal.work_items SET team_review_at = NULL, team_review_member = NULL, team_review_log = NULL WHERE id = w.id;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'work.review_cancel', w.project_id, jsonb_build_object('item', w.id));
  RETURN 'cancelled';
END $$;

-- Zpět u vlastního zápisu do 15 minut: zápis, jeho čas a „čeká na Kryštofa"
-- z něj zmizí. Vrací cesty souborů ke smazání z úložiště.
CREATE OR REPLACE FUNCTION team.undo_work_log(p_log uuid) RETURNS SETOF text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  l team.work_log;
BEGIN
  SELECT * INTO l FROM team.work_log x WHERE x.id = p_log AND x.member_id = mid FOR UPDATE;
  IF NOT FOUND OR mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF l.created_at < now() - interval '15 minutes' THEN RAISE EXCEPTION 'too_late' USING ERRCODE = 'P0409'; END IF;
  UPDATE portal.work_items SET team_review_at = NULL, team_review_member = NULL, team_review_log = NULL
  WHERE team_review_log = l.id;
  IF l.time_entry_id IS NOT NULL THEN
    UPDATE public.work_time_entries SET deleted_at = now()
    WHERE id = l.time_entry_id AND team_member_id = mid AND source = 'manual';
  END IF;
  RETURN QUERY SELECT f.storage_path FROM team.work_log_files f WHERE f.log_id = l.id;
  DELETE FROM team.work_log WHERE id = l.id;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'work.undo', l.project_id, jsonb_build_object('log', l.id));
END $$;

-- Moje běžící stopky (nejvýš jedny). Zakázka jen dokud ji mám přidělenou.
CREATE OR REPLACE FUNCTION team.my_timer()
RETURNS TABLE (id uuid, project_id uuid, project_name text, task_id uuid, task_title text, work_item_id uuid,
               item_body text, started_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT t.id, t.project_id, COALESCE(NULLIF(btrim(p.company), ''), p.client_name), t.team_task_id, tk.title,
         t.work_item_id, w.body, t.started_at
  FROM public.work_time_entries t
  JOIN public.projects p ON p.id = t.project_id
  LEFT JOIN team.tasks tk ON tk.id = t.team_task_id
  LEFT JOIN portal.work_items w ON w.id = t.work_item_id
  WHERE t.team_member_id = team.current_member() AND t.source = 'timer' AND t.ended_at IS NULL AND t.deleted_at IS NULL
    AND team.owns_project(t.project_id)
  LIMIT 1
$$;

-- Spustit stopky u zakázky (a úkolu nebo položky). Druhé naráz nejdou
-- (P0409). Úkol, který ještě neběží, se tím začne.
CREATE OR REPLACE FUNCTION team.start_timer(p_project uuid, p_task uuid, p_item uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  v_task team.tasks;
  v_id uuid;
BEGIN
  IF mid IS NULL OR NOT team.owns_project(p_project) THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_task IS NOT NULL THEN
    SELECT * INTO v_task FROM team.tasks t WHERE t.id = p_task AND t.member_id = mid FOR UPDATE;
    IF NOT FOUND OR v_task.project_id IS DISTINCT FROM p_project THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
    IF v_task.status NOT IN ('assigned', 'accepted', 'in_progress', 'returned') THEN
      RAISE EXCEPTION 'wrong_state' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  IF p_item IS NOT NULL THEN PERFORM team.lock_my_item(p_item, p_project); END IF;
  -- Stopky u zakázky, kterou mezitím dostal někdo jiný (D-T11), se zahodí,
  -- jinak by blokovaly nové.
  UPDATE public.work_time_entries x SET deleted_at = now()
  WHERE x.team_member_id = mid AND x.source = 'timer' AND x.ended_at IS NULL AND x.deleted_at IS NULL
    AND NOT team.owns_project(x.project_id);
  IF EXISTS (SELECT 1 FROM public.work_time_entries t
             WHERE t.team_member_id = mid AND t.source = 'timer' AND t.ended_at IS NULL AND t.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'timer_running' USING ERRCODE = 'P0409';
  END IF;
  BEGIN
    INSERT INTO public.work_time_entries (project_id, work_item_id, source, started_at, day, team_member_id, team_task_id)
    VALUES (p_project, p_item, 'timer', now(), team.today(), mid, p_task)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'timer_running' USING ERRCODE = 'P0409';
  END;
  IF p_task IS NOT NULL AND v_task.status <> 'in_progress' THEN
    UPDATE team.tasks SET status = 'in_progress', accepted_at = coalesce(accepted_at, now()), updated_at = now() WHERE id = p_task;
    INSERT INTO team.task_events (task_id, actor, member_id, kind) VALUES (p_task, 'member', mid, 'started');
  END IF;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'work.timer_start', p_project, jsonb_build_object('entry', v_id, 'task', p_task, 'item', p_item));
  RETURN v_id;
END $$;

-- Zastavit stopky a zapsat, co jsem udělal. Délka z času od–do (nejvýš 24 h,
-- jako KP20). S p_review se položka pošle Kryštofovi ke schválení.
CREATE OR REPLACE FUNCTION team.stop_timer(
  p_log uuid, p_what text, p_how text, p_place text, p_link text, p_files jsonb, p_review boolean
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  t public.work_time_entries;
  v_minutes integer;
  v_item uuid;
BEGIN
  SELECT * INTO t FROM public.work_time_entries x
  WHERE x.team_member_id = mid AND x.source = 'timer' AND x.ended_at IS NULL AND x.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND OR mid IS NULL OR NOT team.owns_project(t.project_id) THEN
    RAISE EXCEPTION 'no_timer' USING ERRCODE = 'P0002';
  END IF;
  -- Položka, která mezitím přestala být rozpracovaná, se od zápisu odpojí.
  v_item := t.work_item_id;
  IF v_item IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM portal.work_items w WHERE w.id = v_item AND w.status IN ('accepted', 'in_progress')
  ) THEN
    v_item := NULL;
  END IF;
  IF p_review AND v_item IS NULL THEN RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001'; END IF;
  v_minutes := LEAST(1440, round(extract(epoch FROM (now() - t.started_at)) / 60)::int);
  PERFORM team.insert_work_log(p_log, t.project_id, t.team_task_id, v_item, t.day, p_what, p_how, p_place, p_link,
                               v_minutes, p_files, t.id);
  UPDATE public.work_time_entries
  SET ended_at = now(), minutes = v_minutes, note = left(btrim(p_what), 500), work_item_id = v_item
  WHERE id = t.id;
  IF p_review THEN PERFORM team.flag_review(v_item, p_log); END IF;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'work.timer_stop', t.project_id, jsonb_build_object('entry', t.id, 'minutes', v_minutes));
  RETURN v_minutes;
END $$;

-- Zahodit běžící stopky (Zpět je vrátí přes restore_timer).
CREATE OR REPLACE FUNCTION team.discard_timer() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  v_id uuid;
  v_project uuid;
BEGIN
  UPDATE public.work_time_entries SET deleted_at = now()
  WHERE team_member_id = mid AND source = 'timer' AND ended_at IS NULL AND deleted_at IS NULL
  RETURNING id, project_id INTO v_id, v_project;
  IF v_id IS NULL OR mid IS NULL THEN RAISE EXCEPTION 'no_timer' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'work.timer_discard', v_project, jsonb_build_object('entry', v_id));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION team.restore_timer(p_entry uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  t public.work_time_entries;
BEGIN
  SELECT * INTO t FROM public.work_time_entries x
  WHERE x.id = p_entry AND x.team_member_id = mid AND x.source = 'timer' AND x.ended_at IS NULL
    AND x.deleted_at IS NOT NULL AND x.deleted_at > now() - interval '15 minutes'
  FOR UPDATE;
  IF NOT FOUND OR NOT team.owns_project(t.project_id) THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  BEGIN
    UPDATE public.work_time_entries SET deleted_at = NULL WHERE id = t.id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'timer_running' USING ERRCODE = 'P0409';
  END;
  RETURN 'running';
END $$;

-- Zápisy práce: u zakázky (přidělené mně) všechny včetně předchozího člověka,
-- bez zakázky jen moje za 60 dní. Se soubory a jménem autora.
CREATE OR REPLACE FUNCTION team.work_log_list(p_project uuid)
RETURNS TABLE (id uuid, project_id uuid, project_name text, task_id uuid, task_title text, work_item_id uuid, item_body text,
               day date, what text, how text, place text, link text, minutes integer, author text, mine boolean,
               created_at timestamptz, files jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT l.id,
         CASE WHEN team.owns_project(l.project_id) THEN l.project_id END,
         CASE WHEN team.owns_project(l.project_id) THEN COALESCE(NULLIF(btrim(p.company), ''), p.client_name) END,
         CASE WHEN tk.member_id = team.current_member() THEN l.task_id END,
         CASE WHEN tk.member_id = team.current_member() THEN tk.title END,
         CASE WHEN team.owns_project(l.project_id) THEN l.work_item_id END,
         CASE WHEN team.owns_project(l.project_id) THEN w.body END,
         l.day, l.what, l.how, l.place, l.link, l.minutes,
         COALESCE(m.chat_name, m.name), l.member_id = team.current_member(), l.created_at,
         COALESCE((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'filename', f.filename, 'mime', f.mime) ORDER BY f.created_at)
                   FROM team.work_log_files f WHERE f.log_id = l.id), '[]'::jsonb)
  FROM team.work_log l
  JOIN team.members m ON m.id = l.member_id
  LEFT JOIN public.projects p ON p.id = l.project_id
  LEFT JOIN team.tasks tk ON tk.id = l.task_id
  LEFT JOIN portal.work_items w ON w.id = l.work_item_id
  WHERE team.current_member() IS NOT NULL
    AND CASE WHEN p_project IS NOT NULL THEN l.project_id = p_project AND team.owns_project(p_project)
             ELSE l.member_id = team.current_member() AND l.created_at > now() - interval '60 days' END
  ORDER BY l.created_at DESC
  LIMIT 200
$$;

-- Moje hodiny: tento týden a měsíc (pražské dny), jen dokončený čas.
CREATE OR REPLACE FUNCTION team.my_hours()
RETURNS TABLE (week_minutes integer, month_minutes integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT COALESCE(sum(t.minutes) FILTER (WHERE t.day >= date_trunc('week', team.today())::date), 0)::int,
         COALESCE(sum(t.minutes) FILTER (WHERE t.day >= date_trunc('month', team.today())::date), 0)::int
  FROM public.work_time_entries t
  WHERE t.team_member_id = team.current_member() AND t.deleted_at IS NULL
    AND NOT (t.source = 'timer' AND t.ended_at IS NULL)
    AND t.day >= LEAST(date_trunc('week', team.today())::date, date_trunc('month', team.today())::date)
$$;

-- Soubor ze zápisu: můj zápis, nebo zápis u zakázky přidělené mně. Stažení se zapíše.
CREATE OR REPLACE FUNCTION team.work_log_file(p_file uuid)
RETURNS TABLE (storage_path text, mime text, filename text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  r record;
BEGIN
  IF p_file IS NULL OR mid IS NULL THEN RETURN; END IF;
  SELECT f.storage_path, f.mime, f.filename, l.id AS log_id, l.project_id, l.member_id INTO r
  FROM team.work_log_files f JOIN team.work_log l ON l.id = f.log_id
  WHERE f.id = p_file;
  IF NOT FOUND OR NOT (r.member_id = mid OR team.owns_project(r.project_id)) THEN RETURN; END IF;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'work.file_download', r.project_id, jsonb_build_object('log', r.log_id, 'file', p_file));
  storage_path := r.storage_path; mime := r.mime; filename := r.filename;
  RETURN NEXT;
END $$;

-- --------------------------------------------------------------- Práva a RLS

ALTER TABLE team.work_log       ENABLE ROW LEVEL SECURITY;
ALTER TABLE team.work_log_files ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON team.work_log, team.work_log_files FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON team.work_log, team.work_log_files FROM anon';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON team.work_log, team.work_log_files FROM authenticated';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM authenticated';
  END IF;
END $$;

DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    FOREACH t IN ARRAY ARRAY['work_log', 'work_log_files'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'team' AND tablename = t AND policyname = 'admin_all') THEN
        EXECUTE format('CREATE POLICY admin_all ON team.%I TO admin_app USING (true) WITH CHECK (true)', t);
      END IF;
    END LOOP;
    -- Admin zápisy jen čte (evidence práce, D-T4).
    GRANT SELECT ON team.work_log, team.work_log_files TO admin_app;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'team_app') THEN
    -- Práva z 195–198 (REVOKE výš je smazal) a nové funkce zápisu práce.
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
    -- owns_project, lock_my_task, lock_my_item, flag_review, insert_work_log
    -- a today záměrně ne: jsou to vnitřní pomůcky.
  END IF;
END $$;
