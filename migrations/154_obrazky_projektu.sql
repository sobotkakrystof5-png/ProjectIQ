-- 154 · Obrázky projektu: snímky živé verze a galerie (KP23, R-162, D-K24, D-K27)
--
-- Klient v prostoru uvidí velký náhled živé verze webu (počítač i telefon)
-- a galerii návrhů a hotových obrázků. Snímky dělá ZakazIQ sám (Chromium
-- na serveru), galerii nahrává Kryštof.
--
--   1. public.project_media — obrázky zakázky (admin): druh snimek_pc,
--      snimek_tel, navrh, hotove, pred; cesta v soukromém úložišti, rozměry,
--      popisek, pořadí, „skrýt před klientem". Soubory leží v bucketu
--      chat-prilohy pod prefixem projekty/<zakázka>/…
--   2. projects.snapshot_auto (D-K27: snímek se po schváleném hlášení
--      z Claude Code obnoví sám, výchozí zapnuto) a snapshot_requested_at
--      (nejvýš jeden snímek za minutu na zakázku, hlídá databáze atomicky).
--   3. portal.media — projekce pro klienta: jen viditelné obrázky zakázek
--      propojených s prostorem, BEZ cesty v úložišti a bez adresy snímaného
--      webu. Soubor vydá jen portal.media_file(id, člen) po kontrole členství.
--   4. Smazaný řádek obrázku zařadí soubor do fronty storage_deletions
--      (migrace 124), úklid dělá denní cron client-retention.
--
-- Závisí na 095 (schéma portal) a 124 (storage_deletions, assert_member_project).
-- Idempotentní: druhý běh nic nezmění. Aplikace bez téhle migrace běží dál,
-- jen karta Obrázky v adminu a náhled v prostoru chybí.

ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS snapshot_auto boolean NOT NULL DEFAULT true;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS snapshot_requested_at timestamptz;

-- Stejná definice jako v migraci 124 — kdyby se 124 nepustila, fronta vznikne tady.
CREATE TABLE IF NOT EXISTS public.storage_deletions (
  path text PRIMARY KEY,
  bucket text NOT NULL,
  queued_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.project_media (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('snimek_pc', 'snimek_tel', 'navrh', 'hotove', 'pred')),
  storage_path  text NOT NULL CHECK (storage_path LIKE 'projekty/%' AND char_length(storage_path) <= 200),
  mime          text NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp')),
  size_bytes    integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5000000),
  width         integer CHECK (width IS NULL OR width BETWEEN 1 AND 20000),
  height        integer CHECK (height IS NULL OR height BETWEEN 1 AND 20000),
  caption       text CHECK (caption IS NULL OR char_length(caption) <= 200),
  sort_order    integer NOT NULL DEFAULT 0,
  visible       boolean NOT NULL DEFAULT true,
  source_url    text CHECK (source_url IS NULL OR char_length(source_url) <= 500),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_media_project_idx ON public.project_media (project_id, kind, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS project_media_path_idx ON public.project_media (storage_path);

-- Smazaný obrázek (nebo zakázka s kaskádou) pošle soubor do fronty na úklid.
CREATE OR REPLACE FUNCTION public.queue_media_deletion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO public.storage_deletions (path, bucket) VALUES (OLD.storage_path, 'chat-prilohy')
  ON CONFLICT (path) DO NOTHING;
  RETURN OLD;
END
$$;

REVOKE ALL ON FUNCTION public.queue_media_deletion() FROM PUBLIC;

DROP TRIGGER IF EXISTS queue_media_deletion ON public.project_media;
CREATE TRIGGER queue_media_deletion
  AFTER DELETE ON public.project_media
  FOR EACH ROW EXECUTE FUNCTION public.queue_media_deletion();

-- ─── Projekce pro klienta ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal.media (
  id         uuid PRIMARY KEY,
  client_id  uuid NOT NULL,
  project_id uuid NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('snimek_pc', 'snimek_tel', 'navrh', 'hotove', 'pred')),
  width      integer,
  height     integer,
  caption    text CHECK (caption IS NULL OR char_length(caption) <= 200),
  sort_order integer NOT NULL DEFAULT 0,
  taken_at   timestamptz NOT NULL,
  FOREIGN KEY (client_id, project_id) REFERENCES portal.projects (client_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS portal_media_project_idx ON portal.media (client_id, project_id, kind, sort_order);

ALTER TABLE portal.media ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'portal' AND tablename = 'media' AND policyname = 'client_isolation') THEN
    CREATE POLICY client_isolation ON portal.media
      USING (client_id = portal.current_client()) WITH CHECK (client_id = portal.current_client());
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION portal.put_media(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  m record;
  v_client uuid;
BEGIN
  SELECT pm.id, pm.project_id, pm.kind, pm.width, pm.height, pm.caption, pm.sort_order, pm.visible, pm.created_at
  INTO m FROM public.project_media pm WHERE pm.id = p_id;

  IF NOT FOUND OR NOT m.visible THEN
    DELETE FROM portal.media WHERE id = p_id;
    RETURN;
  END IF;

  SELECT pp.client_id INTO v_client FROM portal.projects pp WHERE pp.id = m.project_id;
  IF v_client IS NULL THEN
    DELETE FROM portal.media WHERE id = p_id;
    RETURN;
  END IF;

  INSERT INTO portal.media (id, client_id, project_id, kind, width, height, caption, sort_order, taken_at)
  VALUES (m.id, v_client, m.project_id, m.kind, m.width, m.height, left(NULLIF(btrim(m.caption), ''), 200), m.sort_order, m.created_at)
  ON CONFLICT (id) DO UPDATE
    SET client_id = EXCLUDED.client_id, project_id = EXCLUDED.project_id, kind = EXCLUDED.kind,
        width = EXCLUDED.width, height = EXCLUDED.height, caption = EXCLUDED.caption,
        sort_order = EXCLUDED.sort_order, taken_at = EXCLUDED.taken_at;
END
$$;

REVOKE ALL ON FUNCTION portal.put_media(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION portal.sync_media() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM portal.put_media(OLD.id);
  ELSE
    PERFORM portal.put_media(NEW.id);
  END IF;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION portal.sync_media() FROM PUBLIC;

DROP TRIGGER IF EXISTS portal_sync_media ON public.project_media;
CREATE TRIGGER portal_sync_media
  AFTER INSERT OR DELETE OR UPDATE OF project_id, kind, width, height, caption, sort_order, visible
  ON public.project_media
  FOR EACH ROW EXECUTE FUNCTION portal.sync_media();

-- Zakázka propojená s prostorem později: její viditelné obrázky se doplní.
CREATE OR REPLACE FUNCTION portal.backfill_media() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
BEGIN
  PERFORM portal.put_media(pm.id) FROM public.project_media pm WHERE pm.project_id = NEW.id AND pm.visible;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION portal.backfill_media() FROM PUBLIC;

DROP TRIGGER IF EXISTS portal_backfill_media ON portal.projects;
CREATE TRIGGER portal_backfill_media
  AFTER INSERT ON portal.projects
  FOR EACH ROW EXECUTE FUNCTION portal.backfill_media();

-- ─── Soubor pro stažení ──────────────────────────────────────────────────────

-- Cestu k souboru vydá jen klientovi, kterému obrázek patří, a jen platnému
-- členovi. Cizí nebo neviditelný obrázek = not_found.
CREATE OR REPLACE FUNCTION portal.media_file(p_media uuid, p_member uuid)
RETURNS TABLE (storage_path text, mime text, size_bytes integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  cid uuid := portal.current_client();
  v_project uuid;
BEGIN
  SELECT pm.project_id INTO v_project FROM portal.media pm WHERE pm.id = p_media AND pm.client_id = cid;
  IF v_project IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM portal.assert_member_project(v_project, p_member);
  RETURN QUERY
    SELECT f.storage_path, f.mime, f.size_bytes FROM public.project_media f WHERE f.id = p_media AND f.visible;
END
$$;

REVOKE ALL ON FUNCTION portal.media_file(uuid, uuid) FROM PUBLIC;

-- Obrázky zakázek, které už jsou v prostoru a mají obrázky z doby před migrací.
DO $$
BEGIN
  PERFORM portal.put_media(pm.id) FROM public.project_media pm WHERE pm.visible;
END
$$;
