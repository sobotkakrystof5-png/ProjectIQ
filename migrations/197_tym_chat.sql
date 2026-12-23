-- Tým TM03 (R-214): chat s klientem jménem.
--
-- Člověk z týmu píše klientovi do téhož vlákna jako Kryštof (portal.messages,
-- migrace 096 a 124). Přibývá:
--   1. pisatel `team` a `team_member_id` u zprávy; `author_name` dál drží jméno
--      v době odeslání (D-T12), takže přejmenování ani vypnutí člověka historii
--      nepřepíše,
--   2. strana `team` ve stavu vlákna (přečteno, poslední návštěva, upozornění
--      e-mailem) s id člověka, který ji zapsal. Na zakázce je vždy jen jeden
--      člověk (D-T8); nový člověk po přeřazení začíná jako „nic nepřečteno",
--   3. `team.notifications` — zvonek v /tym (zpráva od klienta),
--   4. funkce team.chat_* — vlákna, zprávy, odeslání, přečteno a příloha jen
--      u přidělené zakázky aktivního člověka (D-T9, D-T11). Peníze ve vlákně
--      nejsou; zadání pro Claude Code (`admin_request_id`) se nevrací,
--   5. `portal.team_photo` — fotka člověka pro klienta, jen když mu ten člověk
--      psal (D-T12).
--
-- Vyžaduje 124 a 195, 196. Aditivní a idempotentní. Po ní pustit
-- `node scripts/team-create-role.js` (práva z `scripts/team-grants.sql`).

-- --------------------------------------------------------------- 1. Zprávy

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'messages_author_check' AND conrelid = 'portal.messages'::regclass) THEN
    ALTER TABLE portal.messages DROP CONSTRAINT messages_author_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'messages_author_kind' AND conrelid = 'portal.messages'::regclass) THEN
    ALTER TABLE portal.messages ADD CONSTRAINT messages_author_kind CHECK (author IN ('client', 'admin', 'team'));
  END IF;
END $$;

ALTER TABLE portal.messages ADD COLUMN IF NOT EXISTS team_member_id uuid REFERENCES team.members(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'messages_team_member_check' AND conrelid = 'portal.messages'::regclass) THEN
    ALTER TABLE portal.messages ADD CONSTRAINT messages_team_member_check CHECK (team_member_id IS NULL OR author = 'team');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS portal_messages_team_member_idx ON portal.messages (team_member_id, created_at)
  WHERE team_member_id IS NOT NULL;

-- --------------------------------------------------------------- 2. Stav vlákna

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'thread_state_side_check' AND conrelid = 'portal.thread_state'::regclass) THEN
    ALTER TABLE portal.thread_state DROP CONSTRAINT thread_state_side_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'thread_state_side_kind' AND conrelid = 'portal.thread_state'::regclass) THEN
    ALTER TABLE portal.thread_state ADD CONSTRAINT thread_state_side_kind CHECK (side IN ('client', 'admin', 'team'));
  END IF;
END $$;

-- Kdo z týmu stranu `team` zapsal. Jiný člověk (po přeřazení) ji bere jako nepřečtenou.
ALTER TABLE portal.thread_state ADD COLUMN IF NOT EXISTS team_member_id uuid REFERENCES team.members(id) ON DELETE SET NULL;
-- Strana `admin`: na kterou zprávu klienta bez odpovědi už Kryštofovi přišel zvonek (24 h).
ALTER TABLE portal.thread_state ADD COLUMN IF NOT EXISTS unanswered_notified_for timestamptz;

-- Upozornění e-mailem i straně týmu. Tělo z migrace 124 + strana `team`.
CREATE OR REPLACE FUNCTION public.portal_thread_claim_notify(p_project uuid, p_side text)
RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cid uuid;
  v_ok boolean;
BEGIN
  SELECT pp.client_id INTO cid FROM portal.projects pp WHERE pp.id = p_project;
  IF cid IS NULL OR p_side NOT IN ('client', 'admin', 'team') THEN
    RETURN false;
  END IF;
  INSERT INTO portal.thread_state AS t (project_id, client_id, side, last_notified_at)
  VALUES (p_project, cid, p_side, now())
  ON CONFLICT (project_id, side) DO UPDATE
    SET last_notified_at = now()
    WHERE (t.last_seen_at IS NULL OR t.last_seen_at < now() - interval '1 minute')
      AND (t.last_notified_at IS NULL OR t.last_notified_at < now() - interval '1 hour')
  RETURNING true INTO v_ok;
  RETURN COALESCE(v_ok, false);
END
$$;

-- --------------------------------------------------------------- 3. Zvonek v /tym

CREATE TABLE IF NOT EXISTS team.notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id  uuid NOT NULL REFERENCES team.members(id) ON DELETE CASCADE,
  type       text NOT NULL CHECK (type IN ('client_message')),
  title      text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  body       text CHECK (body IS NULL OR char_length(body) <= 400),
  -- Jen vlastní cesta v /tym, nikdy cizí adresa.
  link       text CHECK (link IS NULL OR (link LIKE '/tym/%' AND char_length(link) <= 200)),
  project_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at    timestamptz
);
CREATE INDEX IF NOT EXISTS team_notifications_member_idx ON team.notifications (member_id, created_at DESC);

ALTER TABLE team.notifications ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------- 4. Chat pro tým

-- Vlákna přidělených zakázek, které jsou propojené s klientským prostorem.
CREATE OR REPLACE FUNCTION team.chat_threads()
RETURNS TABLE (id uuid, name text, client_name text, last_author text, last_mine boolean, last_body text,
               last_at timestamptz, last_attachments integer, unread integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH me AS (SELECT team.current_member() AS mid)
  SELECT pp.id, pp.name, c.name,
         lm.author, (lm.author = 'team' AND lm.team_member_id = me.mid), lm.body, lm.created_at,
         (SELECT count(*)::int FROM portal.message_attachments a WHERE a.client_id = pp.client_id AND a.message_id = lm.id),
         (SELECT count(*)::int FROM portal.messages m
           WHERE m.client_id = pp.client_id AND m.project_id = pp.id
             AND NOT (m.author = 'team' AND m.team_member_id IS NOT DISTINCT FROM me.mid)
             AND m.created_at > COALESCE(
               (SELECT t.last_read_at FROM portal.thread_state t
                 WHERE t.project_id = pp.id AND t.side = 'team' AND t.team_member_id = me.mid),
               '-infinity'::timestamptz))
  FROM me
  JOIN public.projects p ON p.team_member_id IS NOT NULL AND p.team_member_id = me.mid
  JOIN portal.projects pp ON pp.id = p.id
  JOIN portal.clients c ON c.id = pp.client_id
  LEFT JOIN LATERAL (
    SELECT m.id, m.author, m.team_member_id, m.body, m.created_at FROM portal.messages m
    WHERE m.client_id = pp.client_id AND m.project_id = pp.id
    ORDER BY m.created_at DESC LIMIT 1
  ) lm ON true
  WHERE me.mid IS NOT NULL
  ORDER BY COALESCE(lm.created_at, pp.updated_at) DESC
$$;

-- Hlavička vlákna: klient (pro složku přílohy), název, přečteno klientem a mnou.
-- Stav zakázky ne: zrcadlo v portálu umí „Zaplaceno" (D-T2).
CREATE OR REPLACE FUNCTION team.chat_head(p_project uuid)
RETURNS TABLE (client_id uuid, name text, client_name text, client_read_at timestamptz, my_read_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT pp.client_id, pp.name, c.name,
         (SELECT t.last_read_at FROM portal.thread_state t WHERE t.project_id = pp.id AND t.side = 'client'),
         (SELECT t.last_read_at FROM portal.thread_state t
           WHERE t.project_id = pp.id AND t.side = 'team' AND t.team_member_id = team.current_member())
  FROM portal.projects pp
  JOIN portal.clients c ON c.id = pp.client_id
  WHERE pp.id = p_project AND team.owns_project(p_project)
$$;

-- Zprávy vlákna, nejnovější první (stejné sloupce jako THREAD_MESSAGES_SQL).
CREATE OR REPLACE FUNCTION team.chat_messages(p_project uuid)
RETURNS TABLE (id text, author text, author_name text, team_member_id text, kind text, body text, created_at timestamptz,
               approval_state text, approval_url text, request_status text,
               reply_id text, reply_author text, reply_body text, attachments json)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT m.id::text, m.author, m.author_name, m.team_member_id::text, m.kind, m.body, m.created_at,
         m.approval_state, m.approval_url, m.request_status,
         r.id::text, r.author_name, left(r.body, 200),
         COALESCE((
           SELECT json_agg(json_build_object('id', a.id, 'mime', a.mime, 'filename', a.filename, 'size', a.size_bytes)
                           ORDER BY a.created_at)
           FROM portal.message_attachments a WHERE a.client_id = m.client_id AND a.message_id = m.id
         ), '[]'::json)
  FROM portal.messages m
  LEFT JOIN portal.messages r ON r.client_id = m.client_id AND r.id = m.reply_to
  WHERE m.project_id = p_project AND team.owns_project(p_project)
  ORDER BY m.created_at DESC
  LIMIT 300
$$;

-- Staré požadavky z doby před chatem (KP07) — patří do historie zakázky.
CREATE OR REPLACE FUNCTION team.chat_requests(p_project uuid)
RETURNS TABLE (id text, body text, status text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT r.id::text, r.body, r.status, r.created_at FROM portal.requests r
  WHERE r.project_id = p_project AND team.owns_project(p_project)
  ORDER BY r.created_at DESC LIMIT 100
$$;

-- Zpráva člověka z týmu: text nebo přepsaný hlas, nejvýš 60 zpráv za hodinu
-- a 30 příloh za den. Ke schválení posílá jen Kryštof (D-T3, TM05).
CREATE OR REPLACE FUNCTION team.post_message(p_project uuid, p_kind text, p_body text, p_reply_to uuid, p_attachments jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  cid uuid;
  v_name text;
  v_id uuid;
BEGIN
  IF mid IS NULL THEN
    RAISE EXCEPTION 'team.post_message: bez přihlášeného člověka' USING ERRCODE = '42501';
  END IF;
  IF NOT team.owns_project(p_project) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT pp.client_id INTO cid FROM portal.projects pp WHERE pp.id = p_project;
  IF cid IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF p_kind NOT IN ('text', 'voice') THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM portal.messages m
      WHERE m.team_member_id = mid AND m.created_at > now() - interval '1 hour') >= 60 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;
  IF jsonb_typeof(p_attachments) = 'array' AND jsonb_array_length(p_attachments) > 0 AND (
    SELECT count(*) FROM portal.message_attachments ma JOIN portal.messages m ON m.id = ma.message_id
    WHERE m.team_member_id = mid AND ma.created_at > now() - interval '1 day'
  ) + jsonb_array_length(p_attachments) > 30 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;

  SELECT COALESCE(NULLIF(btrim(m.chat_name), ''), btrim(m.name)) INTO v_name FROM team.members m WHERE m.id = mid;
  v_id := portal.insert_message(cid, p_project, 'team', NULL, v_name, p_kind, p_body, p_reply_to, NULL, p_attachments);
  UPDATE portal.messages SET team_member_id = mid WHERE id = v_id;
  UPDATE portal.thread_state SET team_member_id = mid WHERE project_id = p_project AND side = 'team';
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'message.post', p_project,
          jsonb_build_object('message', v_id, 'kind', p_kind,
                             'attachments', COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(p_attachments) = 'array' THEN p_attachments END), 0)));
  RETURN v_id;
END $$;

-- Otevřené vlákno (každých 10 s): poslední návštěva, a když je karta vidět, i přečteno.
CREATE OR REPLACE FUNCTION team.touch_thread(p_project uuid, p_read boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  cid uuid;
BEGIN
  IF mid IS NULL OR NOT team.owns_project(p_project) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT pp.client_id INTO cid FROM portal.projects pp WHERE pp.id = p_project;
  IF cid IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO portal.thread_state AS t (project_id, client_id, side, team_member_id, last_seen_at, last_read_at)
  VALUES (p_project, cid, 'team', mid, now(), CASE WHEN p_read THEN now() END)
  ON CONFLICT (project_id, side) DO UPDATE
    SET last_seen_at = now(),
        -- Jiný člověk po přeřazení: jeho přečteno začíná od nuly.
        last_read_at = CASE
          WHEN p_read THEN now()
          WHEN t.team_member_id IS DISTINCT FROM mid THEN NULL
          ELSE t.last_read_at END,
        team_member_id = mid;
END $$;

-- Příloha ke stažení: jen u přidělené zakázky. Stažení se zapíše (záznam akcí).
CREATE OR REPLACE FUNCTION team.attachment_file(p_attachment uuid)
RETURNS TABLE (storage_path text, mime text, filename text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r record;
BEGIN
  IF p_attachment IS NULL OR team.current_member() IS NULL THEN RETURN; END IF;
  SELECT a.storage_path, a.mime, a.filename, a.project_id INTO r FROM portal.message_attachments a WHERE a.id = p_attachment;
  IF r IS NULL OR NOT team.owns_project(r.project_id) THEN RETURN; END IF;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (team.current_member(), 'attachment.download', r.project_id, jsonb_build_object('attachment', p_attachment));
  storage_path := r.storage_path; mime := r.mime; filename := r.filename;
  RETURN NEXT;
END $$;

-- Otisk pro živé obnovení: nové zprávy, změny, kolik mých zpráv klient přečetl, nové upozornění.
CREATE OR REPLACE FUNCTION team.chat_stamp()
RETURNS TABLE (n integer, u timestamptz, r integer, b integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH mine AS (
    SELECT p.id FROM public.projects p
    WHERE p.team_member_id IS NOT NULL AND p.team_member_id = team.current_member()
  )
  SELECT
    (SELECT count(*)::int FROM portal.messages m WHERE m.project_id IN (SELECT id FROM mine)),
    (SELECT max(m.updated_at) FROM portal.messages m WHERE m.project_id IN (SELECT id FROM mine)),
    (SELECT count(*)::int FROM portal.messages m
       JOIN portal.thread_state ts ON ts.project_id = m.project_id AND ts.side = 'client'
       WHERE m.project_id IN (SELECT id FROM mine) AND m.author <> 'client' AND m.created_at <= ts.last_read_at),
    (SELECT count(*)::int FROM team.notifications nn WHERE nn.member_id = team.current_member())
$$;

-- Odznaky v menu: nepřečtené zprávy a nepřečtená upozornění.
CREATE OR REPLACE FUNCTION team.badges()
RETURNS TABLE (unread_messages integer, unread_notifications integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT COALESCE((SELECT sum(t.unread)::int FROM team.chat_threads() t), 0),
         (SELECT count(*)::int FROM team.notifications nn
           WHERE nn.member_id = team.current_member() AND nn.read_at IS NULL)
$$;

-- Zvonek: posledních 50 upozornění.
CREATE OR REPLACE FUNCTION team.my_notifications()
RETURNS TABLE (id uuid, type text, title text, body text, link text, created_at timestamptz, read_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT nn.id, nn.type, nn.title, nn.body, nn.link, nn.created_at, nn.read_at
  FROM team.notifications nn
  WHERE nn.member_id = team.current_member()
  ORDER BY nn.created_at DESC
  LIMIT 50
$$;

CREATE OR REPLACE FUNCTION team.read_notifications()
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  UPDATE team.notifications SET read_at = now()
  WHERE member_id = team.current_member() AND read_at IS NULL
$$;

-- --------------------------------------------------------------- 5. Fotka pro klienta

-- Fotka člověka z týmu u zpráv (D-T12): klient ji dostane, jen když mu ten
-- člověk někdy psal. Jinak žádný řádek.
CREATE OR REPLACE FUNCTION portal.team_photo(p_member uuid)
RETURNS TABLE (storage_path text, mime text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT m.photo_path, m.photo_mime
  FROM team.members m
  WHERE m.id = p_member AND m.photo_path IS NOT NULL
    AND portal.current_client() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM portal.messages x
      WHERE x.client_id = portal.current_client() AND x.team_member_id = p_member
    )
$$;

-- --------------------------------------------------------------- Práva

REVOKE ALL ON FUNCTION portal.team_photo(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.portal_thread_claim_notify(uuid, text) FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM PUBLIC;
REVOKE ALL ON team.notifications FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM anon';
    EXECUTE 'REVOKE ALL ON team.notifications FROM anon';
    EXECUTE 'REVOKE ALL ON FUNCTION portal.team_photo(uuid) FROM anon';
    EXECUTE 'REVOKE ALL ON FUNCTION public.portal_thread_claim_notify(uuid, text) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM authenticated';
    EXECUTE 'REVOKE ALL ON team.notifications FROM authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION portal.team_photo(uuid) FROM authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.portal_thread_claim_notify(uuid, text) FROM authenticated';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    -- Admin zakládá upozornění (zpráva od klienta) a čte je; nemaže je.
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'team' AND tablename = 'notifications' AND policyname = 'admin_all') THEN
      CREATE POLICY admin_all ON team.notifications TO admin_app USING (true) WITH CHECK (true);
    END IF;
    GRANT SELECT, INSERT ON team.notifications TO admin_app;
    GRANT EXECUTE ON FUNCTION public.portal_thread_claim_notify(uuid, text) TO admin_app;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
    GRANT EXECUTE ON FUNCTION portal.team_photo(uuid) TO portal_app;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'team_app') THEN
    -- Práva z 195 a 196 (REVOKE výš je smazal) a nové funkce chatu.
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
    -- owns_project záměrně ne: je to jen vnitřní kontrola.
  END IF;
END $$;
