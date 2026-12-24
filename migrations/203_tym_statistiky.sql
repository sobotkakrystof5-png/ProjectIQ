-- Tým TM09 (R-214): čísla člověka z týmu, statistiky pro Kryštofa a novinky pro tým.
--
-- 1. team.member_stats(člověk) — jedna pravda pro Přehled člověka i pro admin:
--    hotové zakázky celkem a tento měsíc (zakázka se počítá tomu, kdo ji má
--    přidělenou při uzavření, tedy po přeřazení novému člověku), rozpracované
--    podle etapy, úkoly hotové včas / po termínu (podle posledního odevzdání),
--    úkoly po termínu teď, hodiny tento týden a měsíc (z výkazu času jako
--    team.my_hours). Bez peněz (D-T2). Volá ji admin_app a přes team.my_stats()
--    přihlášený člověk (jen sám za sebe).
-- 2. ws.product_news.audience smí být i 'tym'; team.news() vydá zveřejněné
--    novinky pro tým (nadpis, text, štítek, odkaz, datum), nic jiného.
--
-- Vyžaduje 195–202, 121 (etapy), 151 (výkaz času), 182 (publikum novinek).
-- Aditivní a idempotentní. Po ní pustit `node scripts/team-create-role.js`.

-- --------------------------------------------------------------- 1. Čísla

CREATE OR REPLACE FUNCTION team.member_stats(p_member uuid)
RETURNS TABLE (done_total integer, done_month integer, open_projects integer, phases jsonb,
               tasks_on_time integer, tasks_late integer, tasks_overdue integer, tasks_open integer,
               week_minutes integer, month_minutes integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  d date := team.today();
  v_month date := date_trunc('month', d)::date;
  v_week date := date_trunc('week', d)::date;
BEGIN
  IF p_member IS NULL THEN RETURN; END IF;

  SELECT count(*) FILTER (WHERE p.closed_at IS NOT NULL)::int,
         count(*) FILTER (WHERE p.closed_at IS NOT NULL AND (p.closed_at AT TIME ZONE 'Europe/Prague')::date >= v_month)::int,
         count(*) FILTER (WHERE p.closed_at IS NULL)::int
  INTO done_total, done_month, open_projects
  FROM public.projects p WHERE p.team_member_id = p_member;

  -- Rozpracované podle etapy: první nehotová etapa podle pořadí, bez etap „Bez etap“.
  IF to_regclass('public.project_phases') IS NOT NULL THEN
    EXECUTE $q$
      SELECT COALESCE(jsonb_agg(jsonb_build_object('name', x.name, 'count', x.n) ORDER BY x.n DESC, x.name), '[]'::jsonb)
      FROM (
        SELECT COALESCE(cur.name, 'Bez etap') AS name, count(*)::int AS n
        FROM public.projects p
        LEFT JOIN LATERAL (
          SELECT ph.name FROM public.project_phases ph
          WHERE ph.project_id = p.id AND ph.status <> 'done'
          ORDER BY ph.position LIMIT 1
        ) cur ON true
        WHERE p.team_member_id = $1 AND p.closed_at IS NULL
        GROUP BY 1
      ) x
    $q$ INTO phases USING p_member;
  ELSE
    phases := CASE WHEN open_projects > 0 THEN jsonb_build_array(jsonb_build_object('name', 'Bez etap', 'count', open_projects)) ELSE '[]'::jsonb END;
  END IF;

  SELECT count(*) FILTER (WHERE t.status = 'approved' AND t.due_on IS NOT NULL
                            AND (t.submitted_at AT TIME ZONE 'Europe/Prague')::date <= t.due_on)::int,
         count(*) FILTER (WHERE t.status = 'approved' AND t.due_on IS NOT NULL
                            AND (t.submitted_at IS NULL OR (t.submitted_at AT TIME ZONE 'Europe/Prague')::date > t.due_on))::int,
         count(*) FILTER (WHERE t.status IN ('assigned', 'accepted', 'in_progress', 'returned') AND t.due_on < d)::int,
         count(*) FILTER (WHERE t.status IN ('assigned', 'accepted', 'in_progress', 'returned', 'submitted'))::int
  INTO tasks_on_time, tasks_late, tasks_overdue, tasks_open
  FROM team.tasks t WHERE t.member_id = p_member;

  week_minutes := 0;
  month_minutes := 0;
  IF to_regclass('public.work_time_entries') IS NOT NULL THEN
    EXECUTE $q$
      SELECT COALESCE(sum(t.minutes) FILTER (WHERE t.day >= $2), 0)::int,
             COALESCE(sum(t.minutes) FILTER (WHERE t.day >= $3), 0)::int
      FROM public.work_time_entries t
      WHERE t.team_member_id = $1 AND t.deleted_at IS NULL
        AND NOT (t.source = 'timer' AND t.ended_at IS NULL)
        AND t.day >= LEAST($2, $3)
    $q$ INTO week_minutes, month_minutes USING p_member, v_week, v_month;
  END IF;

  RETURN NEXT;
END $$;

-- Moje čísla: jen přihlášený aktivní člověk, jen sám za sebe.
CREATE OR REPLACE FUNCTION team.my_stats()
RETURNS TABLE (done_total integer, done_month integer, open_projects integer, phases jsonb,
               tasks_on_time integer, tasks_late integer, tasks_overdue integer, tasks_open integer,
               week_minutes integer, month_minutes integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT * FROM team.member_stats(team.current_member()) WHERE team.current_member() IS NOT NULL
$$;

-- --------------------------------------------------------------- 2. Novinky pro tým

-- Bez migrace 182 (sloupec audience) se nic nemění; team.news pak vrátí chybu
-- 42703 a kód to bere jako „novinky nejsou“.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'ws' AND table_name = 'product_news' AND column_name = 'audience') THEN
    ALTER TABLE ws.product_news DROP CONSTRAINT IF EXISTS product_news_audience_check;
    ALTER TABLE ws.product_news ADD CONSTRAINT product_news_audience_check CHECK (audience IN ('workspace', 'klient', 'tym'));
  END IF;
END $$;

-- plpgsql, ať jde funkci založit i bez schématu ws (tělo se kontroluje až při volání).
CREATE OR REPLACE FUNCTION team.news(p_limit integer DEFAULT 20)
RETURNS TABLE (id uuid, title text, body text, tag text, link_url text, published_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF team.current_member() IS NULL THEN RETURN; END IF;
  RETURN QUERY
    SELECT n.id, n.title, n.body, n.tag, n.link_url, n.published_at
    FROM ws.product_news n
    WHERE n.audience = 'tym' AND n.published_at IS NOT NULL AND n.published_at <= now()
      AND n.published_at > now() - interval '365 days'
    ORDER BY n.published_at DESC
    LIMIT least(greatest(coalesce(p_limit, 20), 1), 50);
END $$;

-- --------------------------------------------------------------- Práva

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM authenticated';
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT EXECUTE ON FUNCTION team.member_stats(uuid) TO admin_app;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'team_app') THEN
    -- Práva z 195–202 (REVOKE výš je smazal) a nové funkce čísel a novinek.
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
    GRANT EXECUTE ON FUNCTION team.my_stats() TO team_app;
    GRANT EXECUTE ON FUNCTION team.news(integer) TO team_app;
    -- member_stats jen přes my_stats (člověk ze session); owns_project,
    -- lock_my_task, lock_my_item, flag_review, insert_work_log, today,
    -- forget_google_on_disable a guard_team_meeting záměrně ne.
  END IF;
END $$;
