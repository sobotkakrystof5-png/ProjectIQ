-- 150 · Proces v klientském prostoru: položky, stavy a dohody (KP19, R-162, D-K25)
--
-- Položka Procesu = jeden požadavek klienta, na kterém se dá pracovat a
-- odškrtnout ho. Vzniká třemi cestami:
--   1. klient u své zprávy v chatu „Chci tohle udělat" (portal.request_work_item),
--   2. Kryštof u zprávy klienta „Přidat do Procesu", nebo ručně
--      (public.portal_admin_work_item_add); klient ji pak potvrdí „Ano, chci"
--      (portal.confirm_work_item).
-- Stavy: pending (čeká na potvrzení druhé strany) → accepted → in_progress →
-- review (ke kontrole) → done (klient „Sedí"), nebo zpět in_progress (klient
-- „Ještě upravit"). Vedle toho postponed a declined s důvodem.
--
-- Dohoda (D-K25) = položka potvrzená oběma stranami: proposed_by + confirmed_by
-- s časem a neměnným textem (snímek zprávy). Z dohod jde PDF „Co jsme si
-- domluvili".
--
-- Položky žijí rovnou ve schématu portal (jako zprávy z migrace 096): všechno,
-- co obsahují, klient vidět má. Hodiny práce (KP20) do portal nikdy, budou
-- v public. Klient tabulky jen čte, zapisuje jen třemi funkcemi níž; admin
-- (vlastník nebo admin_app) dvěma funkcemi v public.
--
-- Vyžaduje 095, 096 a 124 (portal.messages s klíčem (client_id, id)).
-- Aditivní a idempotentní. Po ní scripts/portal-grants.sql (portal_app)
-- a scripts/admin-grants.sql (politika pro admin_app; tady se založí taky,
-- když role existuje).

-- ─── 1. Položky ──────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal.work_items (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           uuid NOT NULL REFERENCES portal.clients(id) ON DELETE CASCADE,
  project_id          uuid NOT NULL,
  source_message_id   uuid,
  body                text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 3 AND 2000),
  status              text NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'accepted', 'in_progress', 'review', 'done', 'postponed', 'declined')),
  reason              text CHECK (reason IS NULL OR char_length(reason) <= 500),
  proposed_by         text NOT NULL CHECK (proposed_by IN ('client', 'admin')),
  proposed_member_id  uuid,
  proposed_at         timestamptz NOT NULL DEFAULT now(),
  confirmed_by        text CHECK (confirmed_by IS NULL OR confirmed_by IN ('client', 'admin')),
  confirmed_member_id uuid,
  confirmed_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, id),
  CHECK ((confirmed_by IS NULL) = (confirmed_at IS NULL)),
  CHECK (confirmed_by IS NULL OR confirmed_by <> proposed_by),
  CHECK (status = 'pending' OR status IN ('postponed', 'declined') OR confirmed_by IS NOT NULL),
  FOREIGN KEY (client_id, project_id) REFERENCES portal.projects (client_id, id) ON DELETE CASCADE,
  FOREIGN KEY (client_id, source_message_id) REFERENCES portal.messages (client_id, id) ON DELETE SET NULL (source_message_id),
  FOREIGN KEY (client_id, proposed_member_id) REFERENCES portal.members (client_id, id) ON DELETE SET NULL (proposed_member_id),
  FOREIGN KEY (client_id, confirmed_member_id) REFERENCES portal.members (client_id, id) ON DELETE SET NULL (confirmed_member_id)
);

CREATE INDEX IF NOT EXISTS portal_work_items_project_idx ON portal.work_items (client_id, project_id, status);
-- Ze zprávy nejvýš jedna položka (opakované klepnutí vrátí tu první).
CREATE UNIQUE INDEX IF NOT EXISTS portal_work_items_message_uniq
  ON portal.work_items (client_id, source_message_id) WHERE source_message_id IS NOT NULL;

-- ─── 2. Časová osa ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal.work_item_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Pořadí kroků: dva kroky ve stejném okamžiku se nepřehodí.
  seq          bigint GENERATED ALWAYS AS IDENTITY,
  client_id    uuid NOT NULL,
  work_item_id uuid NOT NULL,
  actor        text NOT NULL CHECK (actor IN ('client', 'admin')),
  member_id    uuid,
  kind         text NOT NULL CHECK (kind IN ('created', 'confirmed', 'status', 'review_ok', 'review_changes')),
  status       text CHECK (status IS NULL OR status IN ('pending', 'accepted', 'in_progress', 'review', 'done', 'postponed', 'declined')),
  note         text CHECK (note IS NULL OR char_length(note) <= 500),
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (client_id, work_item_id) REFERENCES portal.work_items (client_id, id) ON DELETE CASCADE,
  FOREIGN KEY (client_id, member_id) REFERENCES portal.members (client_id, id) ON DELETE SET NULL (member_id)
);

CREATE INDEX IF NOT EXISTS portal_work_item_events_item_idx ON portal.work_item_events (client_id, work_item_id, seq);

-- ─── 3. Oddělení klientů ─────────────────────────────────────────────────────

ALTER TABLE portal.work_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal.work_item_events ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['work_items', 'work_item_events'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'portal' AND tablename = t AND policyname = 'client_isolation') THEN
      EXECUTE format(
        'CREATE POLICY client_isolation ON portal.%I USING (client_id = portal.current_client()) WITH CHECK (client_id = portal.current_client())',
        t
      );
    END IF;
    -- Admin běží rolí admin_app (DECISIONS #064): stejná politika jako ze
    -- scripts/admin-grants.sql, ať admin položky vidí hned po migraci.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app')
       AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'portal' AND tablename = t AND policyname = 'admin_app_vsechny_ucty') THEN
      EXECUTE format(
        'CREATE POLICY admin_app_vsechny_ucty ON portal.%I AS PERMISSIVE FOR ALL TO admin_app USING (true) WITH CHECK (true)',
        t
      );
    END IF;
  END LOOP;
END $$;

-- ─── 4. Zápis ────────────────────────────────────────────────────────────────

-- Společný zápis do časové osy. Nevolá se zvenku (REVOKE).
CREATE OR REPLACE FUNCTION portal.work_item_log(
  p_client uuid, p_item uuid, p_actor text, p_member uuid, p_kind text, p_status text, p_note text
) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, portal AS $$
  INSERT INTO portal.work_item_events (client_id, work_item_id, actor, member_id, kind, status, note)
  VALUES (p_client, p_item, p_actor, p_member, p_kind, p_status, NULLIF(left(btrim(COALESCE(p_note, '')), 500), ''));
$$;

-- Klient u své zprávy „Chci tohle udělat". Jen vlastní zpráva klienta (ne od
-- Kryštofa), jen text nebo hlas s textem; opakované klepnutí vrátí tutéž
-- položku. Nejvýš 30 položek za hodinu na člena.
CREATE OR REPLACE FUNCTION portal.request_work_item(p_message uuid, p_member uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal AS $$
DECLARE
  cid uuid := portal.current_client();
  m record;
  v_id uuid;
BEGIN
  SELECT x.id, x.project_id, x.author, x.kind, x.body INTO m
  FROM portal.messages x
  WHERE x.id = p_message AND x.client_id = cid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM portal.assert_member_project(m.project_id, p_member);
  IF m.author <> 'client' OR m.kind NOT IN ('text', 'voice') OR char_length(btrim(COALESCE(m.body, ''))) < 3 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;

  SELECT w.id INTO v_id FROM portal.work_items w WHERE w.client_id = cid AND w.source_message_id = m.id;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  IF (SELECT count(*) FROM portal.work_items w
      WHERE w.client_id = cid AND w.proposed_member_id = p_member AND w.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;

  INSERT INTO portal.work_items (client_id, project_id, source_message_id, body, proposed_by, proposed_member_id)
  VALUES (cid, m.project_id, m.id, left(btrim(m.body), 2000), 'client', p_member)
  ON CONFLICT (client_id, source_message_id) WHERE source_message_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT w.id INTO v_id FROM portal.work_items w WHERE w.client_id = cid AND w.source_message_id = m.id;
    RETURN v_id;
  END IF;
  PERFORM portal.work_item_log(cid, v_id, 'client', p_member, 'created', 'pending', NULL);
  RETURN v_id;
END
$$;

-- Klient potvrdí položku, kterou navrhl Kryštof („Ano, chci"). Tím vzniká dohoda.
CREATE OR REPLACE FUNCTION portal.confirm_work_item(p_item uuid, p_member uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal AS $$
DECLARE
  cid uuid := portal.current_client();
  w record;
BEGIN
  SELECT x.id, x.project_id, x.status, x.proposed_by INTO w
  FROM portal.work_items x WHERE x.id = p_item AND x.client_id = cid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM portal.assert_member_project(w.project_id, p_member);
  IF w.status <> 'pending' OR w.proposed_by <> 'admin' THEN
    RAISE EXCEPTION 'already_answered' USING ERRCODE = 'P0409';
  END IF;
  UPDATE portal.work_items
  SET status = 'accepted', confirmed_by = 'client', confirmed_member_id = p_member, confirmed_at = now(), updated_at = now()
  WHERE id = w.id;
  PERFORM portal.work_item_log(cid, w.id, 'client', p_member, 'confirmed', 'accepted', NULL);
END
$$;

-- Klient u položky ke kontrole: „Sedí" (hotovo), nebo „Ještě upravit" s textem.
CREATE OR REPLACE FUNCTION portal.review_work_item(p_item uuid, p_member uuid, p_decision text, p_note text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal AS $$
DECLARE
  cid uuid := portal.current_client();
  w record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_status text;
BEGIN
  SELECT x.id, x.project_id, x.status INTO w
  FROM portal.work_items x WHERE x.id = p_item AND x.client_id = cid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM portal.assert_member_project(w.project_id, p_member);
  IF p_decision NOT IN ('ok', 'changes') OR (p_decision = 'changes' AND char_length(v_note) < 3) OR char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  IF w.status <> 'review' THEN
    RAISE EXCEPTION 'already_answered' USING ERRCODE = 'P0409';
  END IF;
  v_status := CASE WHEN p_decision = 'ok' THEN 'done' ELSE 'in_progress' END;
  UPDATE portal.work_items SET status = v_status, reason = NULL, updated_at = now() WHERE id = w.id;
  PERFORM portal.work_item_log(cid, w.id, 'client', p_member,
    CASE WHEN p_decision = 'ok' THEN 'review_ok' ELSE 'review_changes' END, v_status, NULLIF(v_note, ''));
  RETURN v_status;
END
$$;

-- Admin (vlastník tabulek nebo admin_app): položka ze zprávy klienta, nebo ručně.
-- Čeká na „Ano, chci" klienta. Ze stejné zprávy vrátí existující položku.
CREATE OR REPLACE FUNCTION public.portal_admin_work_item_add(p_project uuid, p_message uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cid uuid;
  v_body text := btrim(COALESCE(p_body, ''));
  v_id uuid;
BEGIN
  SELECT pp.client_id INTO cid FROM portal.projects pp WHERE pp.id = p_project;
  IF cid IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF p_message IS NOT NULL THEN
    SELECT w.id INTO v_id FROM portal.work_items w WHERE w.client_id = cid AND w.source_message_id = p_message;
    IF v_id IS NOT NULL THEN
      RETURN v_id;
    END IF;
    SELECT btrim(m.body) INTO v_body FROM portal.messages m
    WHERE m.id = p_message AND m.client_id = cid AND m.project_id = p_project
      AND m.author = 'client' AND m.kind IN ('text', 'voice');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  IF char_length(COALESCE(v_body, '')) < 3 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO portal.work_items (client_id, project_id, source_message_id, body, proposed_by)
  VALUES (cid, p_project, p_message, left(v_body, 2000), 'admin')
  RETURNING id INTO v_id;
  PERFORM portal.work_item_log(cid, v_id, 'admin', NULL, 'created', 'pending', NULL);
  RETURN v_id;
END
$$;

-- Admin mění stav. Pravidla:
--   - položku od klienta (pending) přijme tím, že ji posune do accepted,
--     in_progress nebo review — tím ji potvrdí (vzniká dohoda),
--   - vlastní položku (pending) potvrdit nemůže, to musí klient; smí ji jen
--     stáhnout (declined),
--   - „Hotovo" dává jen klient („Sedí"), admin posílá ke kontrole (review),
--   - postponed a declined chtějí důvod.
CREATE OR REPLACE FUNCTION public.portal_admin_work_item_set(p_item uuid, p_status text, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  w record;
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_confirm boolean := false;
BEGIN
  SELECT x.id, x.client_id, x.status, x.proposed_by, x.confirmed_by INTO w
  FROM portal.work_items x WHERE x.id = p_item FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF p_status NOT IN ('accepted', 'in_progress', 'review', 'postponed', 'declined')
     OR (p_status IN ('postponed', 'declined') AND char_length(v_reason) < 3)
     OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  IF w.status = 'done' OR w.status = p_status THEN
    RAISE EXCEPTION 'already_answered' USING ERRCODE = 'P0409';
  END IF;
  IF w.confirmed_by IS NULL AND p_status IN ('accepted', 'in_progress', 'review') THEN
    IF w.proposed_by = 'admin' THEN
      RAISE EXCEPTION 'needs_client' USING ERRCODE = 'P0409';
    END IF;
    v_confirm := true;
  END IF;
  UPDATE portal.work_items SET
    status = p_status,
    reason = CASE WHEN p_status IN ('postponed', 'declined') THEN v_reason ELSE NULL END,
    confirmed_by = CASE WHEN v_confirm THEN 'admin' ELSE confirmed_by END,
    confirmed_at = CASE WHEN v_confirm THEN now() ELSE confirmed_at END,
    updated_at = now()
  WHERE id = w.id;
  IF v_confirm THEN
    PERFORM portal.work_item_log(w.client_id, w.id, 'admin', NULL, 'confirmed', p_status, NULL);
  ELSE
    PERFORM portal.work_item_log(w.client_id, w.id, 'admin', NULL, 'status', p_status, NULLIF(v_reason, ''));
  END IF;
END
$$;

-- ─── 5. GDPR a retence (R-131, R-076) ────────────────────────────────────────

-- Co člen v Procesu navrhl, potvrdil nebo napsal ke kontrole. Doplňuje
-- portal_export_member z migrace 127 (scripts/portal-gdpr.mjs volá obě).
CREATE OR REPLACE FUNCTION public.portal_export_member_work_items(p_member uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'polozky_procesu', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'zakazka', pp.name, 'text', w.body, 'stav', w.status,
        'navrhl', CASE WHEN w.proposed_member_id = p_member THEN 'vy' ELSE w.proposed_by END,
        'navrzeno', w.proposed_at,
        'potvrdil', CASE WHEN w.confirmed_member_id = p_member THEN 'vy' ELSE w.confirmed_by END,
        'potvrzeno', w.confirmed_at) ORDER BY w.created_at)
      FROM portal.work_items w JOIN portal.projects pp ON pp.client_id = w.client_id AND pp.id = w.project_id
      WHERE w.proposed_member_id = p_member OR w.confirmed_member_id = p_member
    ), '[]'::jsonb),
    'poznamky_ke_kontrole', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('kdy', e.created_at, 'co', e.kind, 'text', e.note) ORDER BY e.created_at)
      FROM portal.work_item_events e WHERE e.member_id = p_member
    ), '[]'::jsonb)
  );
$$;

-- Dokončená zakázka bez pohybu p_years let přijde o Proces stejně jako o zprávy
-- (purge_client_retention, R-076). Volá cron client-retention.
CREATE OR REPLACE FUNCTION public.purge_work_items_retention(p_years integer DEFAULT 3)
RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_cutoff timestamptz;
  v_count integer;
BEGIN
  IF p_years IS NULL OR p_years < 1 THEN
    RAISE EXCEPTION 'retence musí být aspoň 1 rok';
  END IF;
  v_cutoff := now() - make_interval(years => p_years);
  WITH stale AS (
    SELECT p.id FROM public.projects p
    WHERE p.status IN ('done', 'paid')
      AND COALESCE(p.updated_at, p.created_at) < v_cutoff
      AND NOT EXISTS (SELECT 1 FROM portal.messages m WHERE m.project_id = p.id AND m.created_at >= v_cutoff)
      AND NOT EXISTS (SELECT 1 FROM portal.work_items w WHERE w.project_id = p.id AND w.updated_at >= v_cutoff)
  ), gone AS (
    DELETE FROM portal.work_items w USING stale s WHERE w.project_id = s.id RETURNING 1
  )
  SELECT count(*)::int INTO v_count FROM gone;
  RETURN v_count;
END
$$;

-- ─── 6. Kdo smí co spustit ───────────────────────────────────────────────────

REVOKE ALL ON FUNCTION portal.work_item_log(uuid, uuid, text, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION portal.request_work_item(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION portal.confirm_work_item(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION portal.review_work_item(uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.portal_admin_work_item_add(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.portal_admin_work_item_set(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.portal_export_member_work_items(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.purge_work_items_retention(integer) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON portal.work_items, portal.work_item_events TO admin_app;
    GRANT EXECUTE ON FUNCTION portal.work_item_log(uuid, uuid, text, uuid, text, text, text) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.portal_admin_work_item_add(uuid, uuid, text) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.portal_admin_work_item_set(uuid, text, text) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.portal_export_member_work_items(uuid) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.purge_work_items_retention(integer) TO admin_app;
  END IF;
END $$;
