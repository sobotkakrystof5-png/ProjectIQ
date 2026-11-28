-- 151 · Záznam práce a výkaz času (KP20, R-162, D-K23)
--
-- Kolik času vzala která položka Procesu a zakázka. Tři zdroje:
--   timer        stopky u položky (Začít / Hotovo), běží vždy jen jedny,
--   manual       ruční zápis: den, délka, věta,
--   claude_code  schválené hlášení z Claude Code s volbou položky (KP04);
--                záznam založí trigger po schválení, délka jen když hlášení
--                neslo čas od–do.
--
-- Délky a minuty žijí jen v public (D-K23): klient je nikdy nevidí. Do
-- klientského prostoru jde projekcí portal.work_notes jen věta a den, a jen
-- u záznamu navázaného na položku. portal_app na public.work_time_entries
-- žádné právo nemá.
--
-- Smazání je měkké (deleted_at), ať jde „Zpět"; smazaný záznam z projekce
-- zmizí hned.
--
-- Vyžaduje 093 (project_activity), 095 (portal) a 150 (portal.work_items).
-- Aditivní a idempotentní. Po ní scripts/portal-grants.sql (portal_app čte
-- portal.work_notes) a scripts/admin-grants.sql (admin_app; tady se práva
-- a politika založí taky, když role existuje).

-- ─── 1. Záznamy práce ────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.work_time_entries (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  work_item_id  uuid REFERENCES portal.work_items(id) ON DELETE SET NULL,
  source        text NOT NULL CHECK (source IN ('timer', 'manual', 'claude_code')),
  started_at    timestamptz,
  ended_at      timestamptz,
  minutes       integer CHECK (minutes IS NULL OR minutes BETWEEN 0 AND 1440),
  -- Pražský den práce (výkaz po měsících, věta u položky).
  day           date NOT NULL,
  note          text CHECK (note IS NULL OR char_length(note) <= 500),
  activity_id   uuid REFERENCES public.project_activity(id) ON DELETE SET NULL,
  -- Kdy se zvonek zeptal, jestli zapomenuté stopky ještě běží (po 4 h).
  reminded_at   timestamptz,
  deleted_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  -- Běží jen stopky; ty mají vždy začátek.
  CHECK (source <> 'timer' OR started_at IS NOT NULL),
  CHECK (source = 'timer' OR ended_at IS NULL OR started_at IS NOT NULL),
  CHECK (ended_at IS NULL OR started_at IS NULL OR ended_at >= started_at),
  -- Zastavené stopky mají délku, ruční zápis kladnou délku.
  CHECK (source <> 'timer' OR ended_at IS NULL OR minutes IS NOT NULL),
  CHECK (source <> 'manual' OR minutes > 0),
  -- Hotový záznam má větu „co jsem udělal" (u hlášení je to jeho nadpis).
  CHECK (
    (source = 'timer' AND ended_at IS NULL)
    OR (source = 'claude_code' AND char_length(btrim(COALESCE(note, ''))) >= 1)
    OR char_length(btrim(COALESCE(note, ''))) >= 3
  )
);

CREATE INDEX IF NOT EXISTS work_time_entries_project_idx ON public.work_time_entries (project_id, day DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS work_time_entries_item_idx ON public.work_time_entries (work_item_id) WHERE work_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS work_time_entries_day_idx ON public.work_time_entries (day) WHERE deleted_at IS NULL;
-- Dvoje stopky naráz nejdou: nejvýš jeden běžící záznam v celé databázi (jeden admin, R-001).
CREATE UNIQUE INDEX IF NOT EXISTS work_time_entries_one_running
  ON public.work_time_entries ((true)) WHERE source = 'timer' AND ended_at IS NULL AND deleted_at IS NULL;
-- Z jednoho hlášení nejvýš jeden záznam (trigger je opakovatelný).
CREATE UNIQUE INDEX IF NOT EXISTS work_time_entries_activity_uniq
  ON public.work_time_entries (activity_id) WHERE activity_id IS NOT NULL;

-- Položka musí patřit stejné zakázce. Cizí klíč to neumí (položka nese
-- client_id + project_id ve schématu portal).
CREATE OR REPLACE FUNCTION public.work_time_entries_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, portal AS $$
BEGIN
  IF NEW.work_item_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM portal.work_items w WHERE w.id = NEW.work_item_id AND w.project_id = NEW.project_id
  ) THEN
    RAISE EXCEPTION 'work_item_mismatch' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS work_time_entries_check ON public.work_time_entries;
CREATE TRIGGER work_time_entries_check
  BEFORE INSERT OR UPDATE OF project_id, work_item_id, ended_at, minutes, note, day, deleted_at ON public.work_time_entries
  FOR EACH ROW EXECUTE FUNCTION public.work_time_entries_check();

-- ─── 2. Co z toho vidí klient: věta a den ────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal.work_notes (
  id           uuid PRIMARY KEY,
  client_id    uuid NOT NULL,
  project_id   uuid NOT NULL,
  work_item_id uuid NOT NULL,
  day          date NOT NULL,
  note         text NOT NULL CHECK (char_length(note) <= 500),
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (client_id, work_item_id) REFERENCES portal.work_items (client_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS portal_work_notes_item_idx ON portal.work_notes (client_id, work_item_id, day);

ALTER TABLE portal.work_notes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'portal' AND tablename = 'work_notes' AND policyname = 'client_isolation') THEN
    CREATE POLICY client_isolation ON portal.work_notes
      USING (client_id = portal.current_client()) WITH CHECK (client_id = portal.current_client());
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app')
     AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'portal' AND tablename = 'work_notes' AND policyname = 'admin_app_vsechny_ucty') THEN
    CREATE POLICY admin_app_vsechny_ucty ON portal.work_notes AS PERMISSIVE FOR ALL TO admin_app USING (true) WITH CHECK (true);
  END IF;
END $$;

-- Projekce: hotový, nesmazaný záznam s položkou a větou → portal.work_notes.
-- Vše ostatní (běžící stopky, smazané, bez položky) z projekce zmizí.
CREATE OR REPLACE FUNCTION portal.sync_work_note() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  w_client uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM portal.work_notes WHERE id = OLD.id;
    RETURN OLD;
  END IF;
  IF NEW.deleted_at IS NULL AND NEW.work_item_id IS NOT NULL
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

DROP TRIGGER IF EXISTS portal_sync_work_note ON public.work_time_entries;
CREATE TRIGGER portal_sync_work_note
  AFTER INSERT OR UPDATE OR DELETE ON public.work_time_entries
  FOR EACH ROW EXECUTE FUNCTION portal.sync_work_note();

-- ─── 3. Hlášení z Claude Code s položkou ─────────────────────────────────────

ALTER TABLE public.project_activity ADD COLUMN IF NOT EXISTS work_item_id uuid;
ALTER TABLE public.project_activity ADD COLUMN IF NOT EXISTS work_started_at timestamptz;
ALTER TABLE public.project_activity ADD COLUMN IF NOT EXISTS work_ended_at timestamptz;

-- Po schválení hlášení s položkou vznikne záznam práce. Délka jen z času
-- od–do (nejvýš 24 h); položka, která mezitím zmizela, se vynechá a záznam
-- zůstane u zakázky.
CREATE OR REPLACE FUNCTION public.work_time_from_activity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, portal AS $$
DECLARE
  v_item uuid;
  v_minutes integer;
  v_at timestamptz;
BEGIN
  IF NEW.status <> 'published' OR NEW.work_item_id IS NULL OR NEW.contains_sensitive THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'published' THEN
    RETURN NEW;
  END IF;
  SELECT w.id INTO v_item FROM portal.work_items w WHERE w.id = NEW.work_item_id AND w.project_id = NEW.project_id;
  IF NEW.work_started_at IS NOT NULL AND NEW.work_ended_at IS NOT NULL AND NEW.work_ended_at >= NEW.work_started_at THEN
    v_minutes := LEAST(1440, round(extract(epoch FROM (NEW.work_ended_at - NEW.work_started_at)) / 60)::int);
  END IF;
  v_at := COALESCE(NEW.work_ended_at, NEW.published_at, now());
  INSERT INTO public.work_time_entries (project_id, work_item_id, source, started_at, ended_at, minutes, day, note, activity_id)
  VALUES (
    NEW.project_id, v_item, 'claude_code',
    CASE WHEN v_minutes IS NULL THEN NULL ELSE NEW.work_started_at END,
    CASE WHEN v_minutes IS NULL THEN NULL ELSE NEW.work_ended_at END,
    v_minutes, (v_at AT TIME ZONE 'Europe/Prague')::date, left(btrim(NEW.title), 500), NEW.id
  )
  ON CONFLICT (activity_id) WHERE activity_id IS NOT NULL DO NOTHING;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS work_time_from_activity ON public.project_activity;
CREATE TRIGGER work_time_from_activity
  AFTER INSERT OR UPDATE OF status ON public.project_activity
  FOR EACH ROW EXECUTE FUNCTION public.work_time_from_activity();

-- ─── 4. Kdo smí co ───────────────────────────────────────────────────────────

REVOKE ALL ON public.work_time_entries FROM PUBLIC;
REVOKE ALL ON portal.work_notes FROM PUBLIC;
REVOKE ALL ON FUNCTION public.work_time_entries_check() FROM PUBLIC;
REVOKE ALL ON FUNCTION portal.sync_work_note() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.work_time_from_activity() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.work_time_entries TO admin_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON portal.work_notes TO admin_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
    GRANT SELECT ON portal.work_notes TO portal_app;
  END IF;
END $$;
