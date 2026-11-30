-- 153 · Společný kalendář klienta a Kryštofa (KP22, R-162)
--
-- Klient v prostoru uvidí kromě svých konzultací a termínů i ty Kryštofovy
-- události, které Kryštof v kalendáři adminu výslovně označí „Vidí klient"
-- a přiřadí k zakázce. Ostatní události klient nevidí (ani jako „obsazeno").
--
--   1. calendar_events dostane client_visible (výchozí NE), client_title
--      a client_note — text pro klienta zvlášť od interního názvu a popisu.
--   2. Projekce portal.events: jen viditelné události zakázek propojených
--      s prostorem. Bez interního popisu, kontaktu, pozvánek i Google ID;
--      odkaz jen na Google Meet. Událost bez názvu pro klienta dostane
--      obecné „Schůzka" — interní název se klientovi nikdy neukáže sám.
--   3. portal.calendar_feeds: tajný odkaz na odběr kalendáře (webcal) —
--      v databázi jen HMAC otisk, jeden odkaz na člena, jde zneplatnit.
--
-- Konzultace z volna (consultation_slots) mají zrcadlenou událost
-- (consultation_slot_id), ta se do projekce nikdy nedostane — klient je vidí
-- jako konzultace z portal.consultations (migrace 123), ne dvakrát.
--
-- Závisí na 095 (schéma portal), 105 (consultation_slot_id) a 115 (meet_url).
-- Idempotentní: druhý běh nic nezmění. Aplikace bez téhle migrace běží dál,
-- jen v prostoru chybí události z adminu a odběr a okno události v adminu
-- zaškrtnutí „Vidí klient" neuloží.

ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS client_visible boolean NOT NULL DEFAULT false;
ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS client_title   text;
ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS client_note    text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'calendar_events_client_title_check') THEN
    ALTER TABLE public.calendar_events ADD CONSTRAINT calendar_events_client_title_check
      CHECK (client_title IS NULL OR char_length(client_title) <= 120);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'calendar_events_client_note_check') THEN
    ALTER TABLE public.calendar_events ADD CONSTRAINT calendar_events_client_note_check
      CHECK (client_note IS NULL OR char_length(client_note) <= 500);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS calendar_events_client_visible_idx
  ON public.calendar_events (project_id) WHERE client_visible;

-- ─── Projekce pro klienta ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal.events (
  id         uuid PRIMARY KEY,
  client_id  uuid NOT NULL,
  project_id uuid NOT NULL,
  starts_at  timestamptz NOT NULL,
  ends_at    timestamptz NOT NULL,
  title      text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  note       text CHECK (note IS NULL OR char_length(note) <= 500),
  meet_url   text CHECK (meet_url IS NULL OR meet_url LIKE 'https://meet.google.com/%'),
  FOREIGN KEY (client_id, project_id) REFERENCES portal.projects (client_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS portal_events_client_idx ON portal.events (client_id, starts_at);

ALTER TABLE portal.events ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'portal' AND tablename = 'events' AND policyname = 'client_isolation') THEN
    CREATE POLICY client_isolation ON portal.events
      USING (client_id = portal.current_client()) WITH CHECK (client_id = portal.current_client());
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION portal.put_event(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  e record;
  v_client uuid;
BEGIN
  SELECT ev.id, ev.project_id, ev.starts_at, ev.ends_at, ev.event_type, ev.client_visible,
         ev.client_title, ev.client_note, ev.meet_url, ev.consultation_slot_id
  INTO e FROM public.calendar_events ev WHERE ev.id = p_id;

  -- Neviditelná, blokace, zrcadlo konzultace nebo událost bez zakázky: v prostoru nic.
  IF NOT FOUND OR NOT e.client_visible OR e.event_type <> 'manual'
     OR e.project_id IS NULL OR e.consultation_slot_id IS NOT NULL THEN
    DELETE FROM portal.events WHERE id = p_id;
    RETURN;
  END IF;

  SELECT pp.client_id INTO v_client FROM portal.projects pp WHERE pp.id = e.project_id;
  IF v_client IS NULL THEN
    DELETE FROM portal.events WHERE id = p_id;
    RETURN;
  END IF;

  INSERT INTO portal.events (id, client_id, project_id, starts_at, ends_at, title, note, meet_url)
  VALUES (
    e.id, v_client, e.project_id, e.starts_at, e.ends_at,
    left(COALESCE(NULLIF(btrim(e.client_title), ''), 'Schůzka'), 120),
    left(NULLIF(btrim(e.client_note), ''), 500),
    CASE WHEN e.meet_url LIKE 'https://meet.google.com/%' THEN e.meet_url END
  )
  ON CONFLICT (id) DO UPDATE
    SET client_id = EXCLUDED.client_id, project_id = EXCLUDED.project_id,
        starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at,
        title = EXCLUDED.title, note = EXCLUDED.note, meet_url = EXCLUDED.meet_url;
END
$$;

REVOKE ALL ON FUNCTION portal.put_event(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION portal.sync_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM portal.put_event(OLD.id);
  ELSE
    PERFORM portal.put_event(NEW.id);
  END IF;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION portal.sync_event() FROM PUBLIC;

DROP TRIGGER IF EXISTS portal_sync_event ON public.calendar_events;
CREATE TRIGGER portal_sync_event
  AFTER INSERT OR DELETE OR UPDATE OF
    project_id, starts_at, ends_at, event_type, client_visible, client_title, client_note, meet_url, consultation_slot_id
  ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION portal.sync_event();

-- Zakázka propojená s prostorem později: její viditelné události se doplní.
CREATE OR REPLACE FUNCTION portal.backfill_events() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
BEGIN
  PERFORM portal.put_event(ev.id) FROM public.calendar_events ev WHERE ev.project_id = NEW.id AND ev.client_visible;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION portal.backfill_events() FROM PUBLIC;

DROP TRIGGER IF EXISTS portal_backfill_events ON portal.projects;
CREATE TRIGGER portal_backfill_events
  AFTER INSERT ON portal.projects
  FOR EACH ROW EXECUTE FUNCTION portal.backfill_events();

-- ─── Odběr kalendáře ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal.calendar_feeds (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id    uuid NOT NULL,
  member_id    uuid NOT NULL UNIQUE,
  token_hash   text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_read_at timestamptz,
  FOREIGN KEY (client_id, member_id) REFERENCES portal.members (client_id, id) ON DELETE CASCADE
);

ALTER TABLE portal.calendar_feeds ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'portal' AND tablename = 'calendar_feeds' AND policyname = 'client_isolation') THEN
    CREATE POLICY client_isolation ON portal.calendar_feeds
      USING (client_id = portal.current_client()) WITH CHECK (client_id = portal.current_client());
  END IF;
END
$$;

-- Nový odkaz nahradí starý (jeden na člena). Člen musí patřit do klienta
-- z kontextu a nesmí být odebraný.
CREATE OR REPLACE FUNCTION portal.create_calendar_feed(p_member uuid, p_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal AS $$
DECLARE
  v_client uuid := portal.current_client();
BEGIN
  IF v_client IS NULL OR p_member IS NULL OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM portal.members m WHERE m.id = p_member AND m.client_id = v_client AND m.removed_at IS NULL) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO portal.calendar_feeds (client_id, member_id, token_hash)
  VALUES (v_client, p_member, p_hash)
  ON CONFLICT (member_id) DO UPDATE
    SET token_hash = EXCLUDED.token_hash, created_at = now(), last_read_at = NULL;
END
$$;

CREATE OR REPLACE FUNCTION portal.revoke_calendar_feed(p_member uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal AS $$
DECLARE
  v_client uuid := portal.current_client();
BEGIN
  IF v_client IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  DELETE FROM portal.calendar_feeds WHERE member_id = p_member AND client_id = v_client;
END
$$;

-- Vstup z veřejné adresy odběru: kalendářová aplikace nemá přihlášení, jen
-- tajný odkaz. Vrátí klienta a člena jen pro platný otisk, člena, který
-- není odebraný, a klienta, který není v archivu; čtení si zapíše (nejvýš
-- jednou za minutu, ať se tabulka nepřepisuje při každém dotazu aplikace).
CREATE OR REPLACE FUNCTION portal.calendar_feed_lookup(p_hash text)
RETURNS TABLE (client_id uuid, member_id uuid, client_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal AS $$
BEGIN
  IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN;
  END IF;
  UPDATE portal.calendar_feeds f SET last_read_at = now()
  WHERE f.token_hash = p_hash AND (f.last_read_at IS NULL OR f.last_read_at < now() - interval '1 minute');
  RETURN QUERY
    SELECT f.client_id, f.member_id, c.name
    FROM portal.calendar_feeds f
    JOIN portal.members m ON m.client_id = f.client_id AND m.id = f.member_id AND m.removed_at IS NULL
    JOIN portal.clients c ON c.id = f.client_id AND c.archived_at IS NULL
    WHERE f.token_hash = p_hash;
END
$$;

REVOKE ALL ON FUNCTION portal.create_calendar_feed(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION portal.revoke_calendar_feed(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION portal.calendar_feed_lookup(text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
    GRANT SELECT ON portal.events TO portal_app;
    GRANT SELECT (id, client_id, member_id, created_at, last_read_at) ON portal.calendar_feeds TO portal_app;
    GRANT EXECUTE ON FUNCTION portal.create_calendar_feed(uuid, text) TO portal_app;
    GRANT EXECUTE ON FUNCTION portal.revoke_calendar_feed(uuid) TO portal_app;
    GRANT EXECUTE ON FUNCTION portal.calendar_feed_lookup(text) TO portal_app;
  END IF;
END
$$;

COMMENT ON TABLE portal.events IS
  'Události z kalendáře adminu, které Kryštof označil „Vidí klient" (KP22, R-162). Bez interního popisu a kontaktu.';
COMMENT ON TABLE portal.calendar_feeds IS
  'Tajný odkaz na odběr kalendáře klienta (webcal). V databázi jen HMAC otisk, jeden na člena (KP22).';
