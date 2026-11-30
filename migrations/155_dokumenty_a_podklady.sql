-- 155 · Dokumenty projektu, podklady od klienta a komentáře do obrázku (KP24, R-162, N2, N5, N8)
--
--   1. public.project_documents — soubory zakázky (PDF, PNG, JPEG, WebP, Word
--      DOCX, prostý text): od Kryštofa smlouva nebo jiný dokument, od klienta
--      podklad (texty, logo, fotky). Leží v soukromém bucketu chat-prilohy pod
--      projekty/<zakázka>/dokumenty/… a projekty/<zakázka>/podklady/….
--      „Skrýt před klientem" (visible) platí jen pro dokumenty od Kryštofa.
--   2. portal.documents — projekce pro klienta BEZ cesty v úložišti, jen
--      viditelné soubory zakázek propojených s prostorem. Soubor vydá jen
--      portal.document_file(id, člen) po kontrole členství.
--   3. portal.add_upload / portal.delete_upload — klient nahraje a smaže svůj
--      podklad. Cestu skládá databáze sama z id a typu, ne z aplikace.
--   4. portal.work_item_pins + portal.request_pin_work_item — klient klikne
--      do obrázku (návrh, hotové, Před i snímek živé verze), napíše „tohle menší" a vznikne položka Procesu (čeká na
--      Kryštofa) se špendlíkem v obrázku (x, y v rozsahu 0–1).
--   5. portal.project_extras / portal.handover_for_member — odkaz na nabídku
--      a vystavený předávací dokument zakázky pro člena prostoru. Hesla ani
--      přihlašovací údaje v předávacím dokumentu nejsou (AD16, R-102).
--   6. GDPR a retence: export podkladů člena, výmaz jeho podkladů při výmazu
--      člena (trigger), úklid podkladů dokončených zakázek po 3 letech.
--   7. public.media_has_pins (okomentovaný snímek živé verze se při obnově
--      nesmaže) a fotka v kartě Kryštofa: admin_settings.client_photo_*,
--      portal.studio.photo_at a portal.studio_photo() pro routu s fotkou.
--
-- Závisí na 095, 107 a 149 (admin_settings, portal.studio), 124 (storage_deletions, assert_member_project), 142
-- (offer_proposals — chybí-li, project_extras vrátí bez nabídky), 150 (Proces)
-- a 154 (portal.media). Idempotentní. Po ní scripts/portal-grants.sql
-- a scripts/admin-grants.sql.

-- ─── 1. Soubory zakázky ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.storage_deletions (
  path text PRIMARY KEY,
  bucket text NOT NULL,
  queued_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.project_documents (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('smlouva', 'dokument', 'podklad')),
  title         text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  storage_path  text NOT NULL CHECK (storage_path LIKE 'projekty/%' AND char_length(storage_path) <= 200),
  mime          text NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp', 'application/pdf',
                                         'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain')),
  size_bytes    integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5000000),
  note          text CHECK (note IS NULL OR char_length(note) <= 500),
  visible       boolean NOT NULL DEFAULT true,
  uploaded_by   text NOT NULL CHECK (uploaded_by IN ('admin', 'client')),
  member_id     uuid REFERENCES portal.members(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- Podklad nahrává jen klient, smlouvu a dokument jen Kryštof.
  CHECK ((kind = 'podklad') = (uploaded_by = 'client'))
);
CREATE INDEX IF NOT EXISTS project_documents_project_idx ON public.project_documents (project_id, kind, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS project_documents_path_idx ON public.project_documents (storage_path);
CREATE INDEX IF NOT EXISTS project_documents_member_idx ON public.project_documents (member_id) WHERE member_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.queue_document_deletion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO public.storage_deletions (path, bucket) VALUES (OLD.storage_path, 'chat-prilohy')
  ON CONFLICT (path) DO NOTHING;
  RETURN OLD;
END
$$;

REVOKE ALL ON FUNCTION public.queue_document_deletion() FROM PUBLIC;

DROP TRIGGER IF EXISTS queue_document_deletion ON public.project_documents;
CREATE TRIGGER queue_document_deletion
  AFTER DELETE ON public.project_documents
  FOR EACH ROW EXECUTE FUNCTION public.queue_document_deletion();

-- ─── 2. Projekce pro klienta ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal.documents (
  id          uuid PRIMARY KEY,
  client_id   uuid NOT NULL,
  project_id  uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('smlouva', 'dokument', 'podklad')),
  title       text NOT NULL,
  mime        text NOT NULL,
  size_bytes  integer NOT NULL,
  note        text,
  uploaded_by text NOT NULL CHECK (uploaded_by IN ('admin', 'client')),
  member_id   uuid,
  created_at  timestamptz NOT NULL,
  FOREIGN KEY (client_id, project_id) REFERENCES portal.projects (client_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS portal_documents_project_idx ON portal.documents (client_id, project_id, kind, created_at);

ALTER TABLE portal.documents ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'portal' AND tablename = 'documents' AND policyname = 'client_isolation') THEN
    CREATE POLICY client_isolation ON portal.documents
      USING (client_id = portal.current_client()) WITH CHECK (client_id = portal.current_client());
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION portal.put_document(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  d record;
  v_client uuid;
BEGIN
  SELECT pd.id, pd.project_id, pd.kind, pd.title, pd.mime, pd.size_bytes, pd.note, pd.visible,
         pd.uploaded_by, pd.member_id, pd.created_at
  INTO d FROM public.project_documents pd WHERE pd.id = p_id;

  IF NOT FOUND OR NOT d.visible THEN
    DELETE FROM portal.documents WHERE id = p_id;
    RETURN;
  END IF;

  SELECT pp.client_id INTO v_client FROM portal.projects pp WHERE pp.id = d.project_id;
  IF v_client IS NULL THEN
    DELETE FROM portal.documents WHERE id = p_id;
    RETURN;
  END IF;

  INSERT INTO portal.documents (id, client_id, project_id, kind, title, mime, size_bytes, note, uploaded_by, member_id, created_at)
  VALUES (d.id, v_client, d.project_id, d.kind, left(btrim(d.title), 120), d.mime, d.size_bytes,
          left(NULLIF(btrim(COALESCE(d.note, '')), ''), 500), d.uploaded_by, d.member_id, d.created_at)
  ON CONFLICT (id) DO UPDATE
    SET client_id = EXCLUDED.client_id, project_id = EXCLUDED.project_id, kind = EXCLUDED.kind,
        title = EXCLUDED.title, mime = EXCLUDED.mime, size_bytes = EXCLUDED.size_bytes, note = EXCLUDED.note,
        uploaded_by = EXCLUDED.uploaded_by, member_id = EXCLUDED.member_id, created_at = EXCLUDED.created_at;
END
$$;

REVOKE ALL ON FUNCTION portal.put_document(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION portal.sync_document() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM portal.put_document(OLD.id);
  ELSE
    PERFORM portal.put_document(NEW.id);
  END IF;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION portal.sync_document() FROM PUBLIC;

DROP TRIGGER IF EXISTS portal_sync_document ON public.project_documents;
CREATE TRIGGER portal_sync_document
  AFTER INSERT OR DELETE OR UPDATE OF project_id, kind, title, note, visible, member_id
  ON public.project_documents
  FOR EACH ROW EXECUTE FUNCTION portal.sync_document();

CREATE OR REPLACE FUNCTION portal.backfill_documents() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
BEGIN
  PERFORM portal.put_document(pd.id) FROM public.project_documents pd WHERE pd.project_id = NEW.id AND pd.visible;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION portal.backfill_documents() FROM PUBLIC;

DROP TRIGGER IF EXISTS portal_backfill_documents ON portal.projects;
CREATE TRIGGER portal_backfill_documents
  AFTER INSERT ON portal.projects
  FOR EACH ROW EXECUTE FUNCTION portal.backfill_documents();

-- Soubor vydá jen klientovi, kterému patří, a jen platnému členovi.
CREATE OR REPLACE FUNCTION portal.document_file(p_document uuid, p_member uuid)
RETURNS TABLE (storage_path text, mime text, title text, size_bytes integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  cid uuid := portal.current_client();
  v_project uuid;
BEGIN
  SELECT d.project_id INTO v_project FROM portal.documents d WHERE d.id = p_document AND d.client_id = cid;
  IF v_project IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM portal.assert_member_project(v_project, p_member);
  RETURN QUERY
    SELECT f.storage_path, f.mime, f.title, f.size_bytes FROM public.project_documents f
    WHERE f.id = p_document AND f.visible;
END
$$;

REVOKE ALL ON FUNCTION portal.document_file(uuid, uuid) FROM PUBLIC;

-- ─── 3. Podklady od klienta ──────────────────────────────────────────────────

-- Aplikace nejdřív nahraje soubor do úložiště pod cestou, kterou tu databáze
-- složí z id a typu; když funkce odmítne, aplikace soubor smaže. Nejvýš 30
-- podkladů za hodinu na člena a 150 na zakázku.
CREATE OR REPLACE FUNCTION portal.add_upload(
  p_project uuid, p_member uuid, p_id uuid, p_mime text, p_size integer, p_title text, p_note text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  cid uuid := portal.current_client();
  v_ext text;
  v_path text;
  v_title text := left(btrim(COALESCE(p_title, '')), 120);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM portal.projects pp WHERE pp.id = p_project AND pp.client_id = cid) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM portal.assert_member_project(p_project, p_member);
  v_ext := CASE p_mime
    WHEN 'image/png' THEN 'png' WHEN 'image/jpeg' THEN 'jpg'
    WHEN 'image/webp' THEN 'webp' WHEN 'application/pdf' THEN 'pdf'
    WHEN 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' THEN 'docx'
    WHEN 'text/plain' THEN 'txt' END;
  IF v_ext IS NULL OR p_id IS NULL OR p_size IS NULL OR p_size < 1 OR p_size > 5000000
     OR char_length(v_title) < 1 OR char_length(btrim(COALESCE(p_note, ''))) > 500 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM public.project_documents d
      WHERE d.member_id = p_member AND d.kind = 'podklad' AND d.created_at > now() - interval '1 hour') >= 30
     OR (SELECT count(*) FROM public.project_documents d WHERE d.project_id = p_project AND d.kind = 'podklad') >= 150 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;
  v_path := format('projekty/%s/podklady/%s.%s', p_project, p_id, v_ext);
  INSERT INTO public.project_documents (id, project_id, kind, title, storage_path, mime, size_bytes, note, uploaded_by, member_id)
  VALUES (p_id, p_project, 'podklad', v_title, v_path, p_mime, p_size,
          NULLIF(btrim(COALESCE(p_note, '')), ''), 'client', p_member);
  RETURN v_path;
END
$$;

REVOKE ALL ON FUNCTION portal.add_upload(uuid, uuid, uuid, text, integer, text, text) FROM PUBLIC;

-- Klient smaže svůj podklad (jen ten, který sám nahrál).
CREATE OR REPLACE FUNCTION portal.delete_upload(p_document uuid, p_member uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  cid uuid := portal.current_client();
  v_project uuid;
BEGIN
  SELECT d.project_id INTO v_project FROM portal.documents d
  WHERE d.id = p_document AND d.client_id = cid AND d.kind = 'podklad' AND d.member_id = p_member;
  IF v_project IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM portal.assert_member_project(v_project, p_member);
  DELETE FROM public.project_documents WHERE id = p_document AND kind = 'podklad' AND member_id = p_member;
  RETURN v_project;
END
$$;

REVOKE ALL ON FUNCTION portal.delete_upload(uuid, uuid) FROM PUBLIC;

-- Výmaz člena (portal_erase_member) smaže i jeho podklady. Soubory jdou do
-- fronty úklidu triggerem výš.
CREATE OR REPLACE FUNCTION public.forget_member_uploads() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  DELETE FROM public.project_documents WHERE member_id = OLD.id AND kind = 'podklad';
  RETURN OLD;
END
$$;

REVOKE ALL ON FUNCTION public.forget_member_uploads() FROM PUBLIC;

DROP TRIGGER IF EXISTS forget_member_uploads ON portal.members;
CREATE TRIGGER forget_member_uploads
  BEFORE DELETE ON portal.members
  FOR EACH ROW EXECUTE FUNCTION public.forget_member_uploads();

-- ─── 4. Komentář do obrázku ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal.work_item_pins (
  client_id    uuid NOT NULL,
  work_item_id uuid NOT NULL,
  -- Bez cizího klíče: skrytý obrázek zmizí z projekce, ale komentář zůstává.
  media_id     uuid NOT NULL,
  x            real NOT NULL CHECK (x >= 0 AND x <= 1),
  y            real NOT NULL CHECK (y >= 0 AND y <= 1),
  PRIMARY KEY (client_id, work_item_id),
  FOREIGN KEY (client_id, work_item_id) REFERENCES portal.work_items (client_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS portal_work_item_pins_media_idx ON portal.work_item_pins (client_id, media_id);

ALTER TABLE portal.work_item_pins ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'portal' AND tablename = 'work_item_pins' AND policyname = 'client_isolation') THEN
    CREATE POLICY client_isolation ON portal.work_item_pins
      USING (client_id = portal.current_client()) WITH CHECK (client_id = portal.current_client());
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app')
     AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'portal' AND tablename = 'work_item_pins' AND policyname = 'admin_app_vsechny_ucty') THEN
    CREATE POLICY admin_app_vsechny_ucty ON portal.work_item_pins AS PERMISSIVE FOR ALL TO admin_app USING (true) WITH CHECK (true);
  END IF;
END
$$;

-- Klient klikne do obrázku a napíše, co změnit. Vznikne položka Procesu od
-- klienta (čeká na Kryštofa) se špendlíkem. Jakýkoli viditelný obrázek vlastní
-- zakázky včetně snímku živé verze: okomentovaný snímek se při obnově nesmaže
-- (public.media_has_pins níž), ať špendlík ukazuje pořád na ten obrázek, do
-- kterého klient klikl. Limit 30 položek za hodinu jako ze zprávy.
CREATE OR REPLACE FUNCTION portal.request_pin_work_item(
  p_media uuid, p_member uuid, p_x real, p_y real, p_body text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal AS $$
DECLARE
  cid uuid := portal.current_client();
  v_project uuid;
  v_body text := btrim(COALESCE(p_body, ''));
  v_id uuid;
BEGIN
  SELECT m.project_id INTO v_project FROM portal.media m
  WHERE m.id = p_media AND m.client_id = cid;
  IF v_project IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM portal.assert_member_project(v_project, p_member);
  IF char_length(v_body) < 3 OR char_length(v_body) > 2000
     OR p_x IS NULL OR p_y IS NULL OR p_x < 0 OR p_x > 1 OR p_y < 0 OR p_y > 1 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM portal.work_items w
      WHERE w.client_id = cid AND w.proposed_member_id = p_member AND w.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;
  INSERT INTO portal.work_items (client_id, project_id, body, proposed_by, proposed_member_id)
  VALUES (cid, v_project, v_body, 'client', p_member)
  RETURNING id INTO v_id;
  INSERT INTO portal.work_item_pins (client_id, work_item_id, media_id, x, y) VALUES (cid, v_id, p_media, p_x, p_y);
  PERFORM portal.work_item_log(cid, v_id, 'client', p_member, 'created', 'pending', NULL);
  RETURN v_id;
END
$$;

REVOKE ALL ON FUNCTION portal.request_pin_work_item(uuid, uuid, real, real, text) FROM PUBLIC;

-- ─── 5. Nabídka a předávací dokument ─────────────────────────────────────────

-- Odkaz na poslední odeslanou nabídku zakázky a datum vystavení předávacího
-- dokumentu. Nic víc z public klient nedostane.
CREATE OR REPLACE FUNCTION portal.project_extras(p_project uuid, p_member uuid)
RETURNS TABLE (offer_token uuid, offer_sent_at timestamptz, handover_issued_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  cid uuid := portal.current_client();
  v_token uuid;
  v_sent timestamptz;
  v_handover timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM portal.projects pp WHERE pp.id = p_project AND pp.client_id = cid) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM portal.assert_member_project(p_project, p_member);
  BEGIN
    SELECT o.public_token, o.sent_at INTO v_token, v_sent FROM public.offer_proposals o
    WHERE o.project_id = p_project AND o.status <> 'draft' AND o.sent_at IS NOT NULL
    ORDER BY o.sent_at DESC LIMIT 1;
  EXCEPTION WHEN undefined_table OR undefined_column THEN
    v_token := NULL;
    v_sent := NULL;
  END;
  BEGIN
    SELECT p.handover_issued_at INTO v_handover FROM public.projects p WHERE p.id = p_project;
  EXCEPTION WHEN undefined_column THEN
    v_handover := NULL;
  END;
  RETURN QUERY SELECT v_token, v_sent, v_handover;
END
$$;

REVOKE ALL ON FUNCTION portal.project_extras(uuid, uuid) FROM PUBLIC;

-- Obsah vystaveného předávacího dokumentu pro PDF v prostoru. Před vystavením
-- (handover_issued_at je prázdné) nic — Kryštof ho může ještě dopisovat.
CREATE OR REPLACE FUNCTION portal.handover_for_member(p_project uuid, p_member uuid)
RETURNS TABLE (handover jsonb, title text, client_name text, issuer_name text, issued_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  cid uuid := portal.current_client();
  v_issuer text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM portal.projects pp WHERE pp.id = p_project AND pp.client_id = cid) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM portal.assert_member_project(p_project, p_member);
  BEGIN
    SELECT COALESCE(NULLIF(btrim(s.issuer_profile->>'tradeName'), ''), NULLIF(btrim(s.issuer_profile->>'name'), ''))
    INTO v_issuer FROM public.admin_settings s LIMIT 1;
  EXCEPTION WHEN undefined_table OR undefined_column THEN
    v_issuer := NULL;
  END;
  RETURN QUERY
    SELECT p.handover, pp.name, p.client_name, COALESCE(v_issuer, 'ZakazIQ'), p.handover_issued_at
    FROM public.projects p JOIN portal.projects pp ON pp.id = p.id
    WHERE p.id = p_project AND p.handover IS NOT NULL AND p.handover_issued_at IS NOT NULL;
END
$$;

REVOKE ALL ON FUNCTION portal.handover_for_member(uuid, uuid) FROM PUBLIC;

-- ─── 6. GDPR a retence ───────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.portal_export_member_documents(p_member uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'podklady', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'zakazka', pp.name, 'nazev', d.title, 'typ', d.mime, 'velikost', d.size_bytes,
        'poznamka', d.note, 'nahrano', d.created_at) ORDER BY d.created_at)
      FROM public.project_documents d LEFT JOIN portal.projects pp ON pp.id = d.project_id
      WHERE d.member_id = p_member AND d.kind = 'podklad'
    ), '[]'::jsonb)
  );
$$;

-- Podklady dokončené zakázky bez pohybu p_years let (R-076). Smlouvy
-- a dokumenty od Kryštofa zůstávají.
CREATE OR REPLACE FUNCTION public.purge_documents_retention(p_years integer DEFAULT 3)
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
      AND NOT EXISTS (SELECT 1 FROM public.project_documents d WHERE d.project_id = p.id AND d.created_at >= v_cutoff)
  ), gone AS (
    DELETE FROM public.project_documents d USING stale s
    WHERE d.project_id = s.id AND d.kind = 'podklad' RETURNING 1
  )
  SELECT count(*)::int INTO v_count FROM gone;
  RETURN v_count;
END
$$;

REVOKE ALL ON FUNCTION public.portal_export_member_documents(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.purge_documents_retention(integer) FROM PUBLIC;

-- ─── 7. Okomentovaný snímek a fotka v kartě Kryštofa ────────────────────────

-- Má obrázek špendlík z komentáře klienta? Obnova snímku živé verze
-- (lib/admin/project-media.ts) takový snímek nesmaže, jen ho přestane ukazovat
-- jako aktuální.
CREATE OR REPLACE FUNCTION public.media_has_pins(p_media uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, portal AS $$
  SELECT EXISTS (SELECT 1 FROM portal.work_item_pins p WHERE p.media_id = p_media);
$$;

REVOKE ALL ON FUNCTION public.media_has_pins(uuid) FROM PUBLIC;

-- Fotka do karty Kryštofa v prostoru (KP18 odkázalo sem). Soubor leží v bucketu
-- chat-prilohy pod studio/…; do portal jde jen čas, cesta ne.
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS client_photo_path text
  CHECK (client_photo_path IS NULL OR (client_photo_path LIKE 'studio/%' AND char_length(client_photo_path) <= 120));
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS client_photo_mime text
  CHECK (client_photo_mime IS NULL OR client_photo_mime IN ('image/png', 'image/jpeg', 'image/webp'));
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS client_photo_at timestamptz;
ALTER TABLE portal.studio ADD COLUMN IF NOT EXISTS photo_at timestamptz;

-- Vyměněná nebo odebraná fotka jde do fronty na smazání (cron client-retention).
CREATE OR REPLACE FUNCTION public.queue_client_photo_deletion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.client_photo_path IS NOT NULL AND OLD.client_photo_path IS DISTINCT FROM NEW.client_photo_path THEN
    INSERT INTO public.storage_deletions (path, bucket) VALUES (OLD.client_photo_path, 'chat-prilohy')
    ON CONFLICT (path) DO NOTHING;
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.queue_client_photo_deletion() FROM PUBLIC;

DROP TRIGGER IF EXISTS queue_client_photo_deletion ON public.admin_settings;
CREATE TRIGGER queue_client_photo_deletion
  AFTER UPDATE OF client_photo_path ON public.admin_settings
  FOR EACH ROW EXECUTE FUNCTION public.queue_client_photo_deletion();

-- Kopie kontaktu do portal.studio z migrace 149, nově i s časem fotky.
CREATE OR REPLACE FUNCTION portal.sync_studio() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  c jsonb := NEW.client_contact;
BEGIN
  IF c IS NULL OR jsonb_typeof(c) <> 'object' THEN
    DELETE FROM portal.studio;
    RETURN NEW;
  END IF;
  INSERT INTO portal.studio (id, name, phone, email, whatsapp, hours, photo_at, updated_at)
  VALUES (
    true,
    left(nullif(btrim(c ->> 'name'), ''), 80),
    left(nullif(btrim(c ->> 'phone'), ''), 20),
    left(nullif(btrim(c ->> 'email'), ''), 160),
    coalesce(c -> 'whatsapp' = 'true'::jsonb, false),
    CASE WHEN jsonb_typeof(c -> 'hours') = 'array' THEN c -> 'hours' ELSE '[]'::jsonb END,
    CASE WHEN NEW.client_photo_path IS NOT NULL THEN coalesce(NEW.client_photo_at, now()) END,
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    phone = EXCLUDED.phone,
    email = EXCLUDED.email,
    whatsapp = EXCLUDED.whatsapp,
    hours = EXCLUDED.hours,
    photo_at = EXCLUDED.photo_at,
    updated_at = EXCLUDED.updated_at;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION portal.sync_studio() FROM PUBLIC;

DROP TRIGGER IF EXISTS portal_sync_studio ON public.admin_settings;
CREATE TRIGGER portal_sync_studio
  AFTER INSERT OR UPDATE OF client_contact, client_photo_path, client_photo_at ON public.admin_settings
  FOR EACH ROW EXECUTE FUNCTION portal.sync_studio();

-- Cesta k fotce pro routu /api/klient/foto: jen s nastaveným klientem a jen
-- když je kontakt v prostoru zveřejněný.
CREATE OR REPLACE FUNCTION portal.studio_photo()
RETURNS TABLE (storage_path text, mime text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
BEGIN
  IF portal.current_client() IS NULL OR NOT EXISTS (SELECT 1 FROM portal.studio s WHERE s.photo_at IS NOT NULL) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT a.client_photo_path, a.client_photo_mime FROM public.admin_settings a
    WHERE a.client_photo_path IS NOT NULL AND a.client_photo_mime IS NOT NULL
    LIMIT 1;
END
$$;

REVOKE ALL ON FUNCTION portal.studio_photo() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_documents, portal.documents, portal.work_item_pins TO admin_app;
    GRANT EXECUTE ON FUNCTION public.portal_export_member_documents(uuid) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.purge_documents_retention(integer) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.media_has_pins(uuid) TO admin_app;
  END IF;
END $$;

-- Dokumenty zakázek, které už jsou v prostoru (druhý běh nic nezmění).
DO $$
BEGIN
  PERFORM portal.put_document(pd.id) FROM public.project_documents pd WHERE pd.visible;
END
$$;
