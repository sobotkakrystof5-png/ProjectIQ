-- Tým TM02 (R-214): přihlášení, Zakázky a Profil v /tym.
--
-- Navazuje na 195. Přidává fotku člověka, úpravu profilu a čtení detailu
-- přidělené zakázky: etapy, Proces (jen čtení), obrázky živého webu, dokumenty
-- a podklady. Peníze se nevracejí nikde (D-T2): stav „Zaplaceno" se ukáže jako
-- hotovo a smlouvy (nesou cenu) se do seznamu dokumentů nedávají. Každá funkce
-- nejdřív ověří, že zakázka patří přihlášenému aktivnímu člověku; cizí nebo
-- vypnutý = žádný řádek. Tabulky z jiných migrací (121, 150, 154, 155) se čtou
-- v plpgsql, takže migrace projde i bez nich a funkce pak vrátí chybu 42P01,
-- kterou aplikace bere jako „zatím nic". Idempotentní.

-- --------------------------------------------------------------- Fotka člověka

ALTER TABLE team.members ADD COLUMN IF NOT EXISTS photo_path text;
ALTER TABLE team.members ADD COLUMN IF NOT EXISTS photo_mime text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'team_members_photo_check') THEN
    ALTER TABLE team.members ADD CONSTRAINT team_members_photo_check CHECK (
      (photo_path IS NULL AND photo_mime IS NULL)
      OR (photo_path ~ '^tym/[0-9a-f-]{36}/foto-[A-Za-z0-9]{8,40}\.(png|jpg|webp)$'
          AND photo_mime IN ('image/png', 'image/jpeg', 'image/webp'))
    );
  END IF;
END $$;

-- --------------------------------------------------------------- Pomocná kontrola

-- Patří zakázka přihlášenému aktivnímu člověku? Jen pro funkce níž (team_app ji nedostane).
CREATE OR REPLACE FUNCTION team.owns_project(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id = p_id AND p.team_member_id IS NOT NULL AND p.team_member_id = team.current_member()
  )
$$;

-- --------------------------------------------------------------- Profil

-- Návratový typ se mění (fotka), proto DROP a nové práva níž.
DROP FUNCTION IF EXISTS team.me();
CREATE FUNCTION team.me()
RETURNS TABLE (id uuid, email text, name text, chat_name text, phone text, has_photo boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT m.id, m.email, m.name, m.chat_name, m.phone, m.photo_path IS NOT NULL
  FROM team.members m
  WHERE m.id = team.current_member()
$$;

-- Jméno v chatu a telefon (oba nepovinné). Prázdné = NULL.
CREATE OR REPLACE FUNCTION team.update_profile(p_chat_name text, p_phone text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  cn text := nullif(btrim(coalesce(p_chat_name, '')), '');
  ph text := nullif(btrim(coalesce(p_phone, '')), '');
BEGIN
  IF mid IS NULL THEN
    RAISE EXCEPTION 'team.update_profile: bez přihlášeného člověka' USING ERRCODE = '42501';
  END IF;
  IF cn IS NOT NULL AND char_length(cn) > 60 THEN
    RAISE EXCEPTION 'jméno v chatu je dlouhé' USING ERRCODE = '22001';
  END IF;
  IF ph IS NOT NULL AND (char_length(ph) > 40 OR ph !~ '^\+?[0-9 ]{6,40}$') THEN
    RAISE EXCEPTION 'telefon má špatný tvar' USING ERRCODE = '22023';
  END IF;
  UPDATE team.members SET chat_name = cn, phone = ph, updated_at = now() WHERE id = mid;
  INSERT INTO team.audit (member_id, action) VALUES (mid, 'profile.updated');
END $$;

-- Nová fotka (cesta v soukromém úložišti, vyrobí ji server). Vrací starou
-- cestu, ať ji aplikace smaže; NULL v p_path fotku odebere.
CREATE OR REPLACE FUNCTION team.set_photo(p_path text, p_mime text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  old text;
BEGIN
  IF mid IS NULL THEN
    RAISE EXCEPTION 'team.set_photo: bez přihlášeného člověka' USING ERRCODE = '42501';
  END IF;
  IF p_path IS NOT NULL AND p_path NOT LIKE ('tym/' || mid::text || '/%') THEN
    RAISE EXCEPTION 'team.set_photo: cizí cesta' USING ERRCODE = '42501';
  END IF;
  SELECT photo_path INTO old FROM team.members WHERE id = mid FOR UPDATE;
  UPDATE team.members
  SET photo_path = p_path, photo_mime = CASE WHEN p_path IS NULL THEN NULL ELSE p_mime END, updated_at = now()
  WHERE id = mid;
  INSERT INTO team.audit (member_id, action) VALUES (mid, CASE WHEN p_path IS NULL THEN 'profile.photo_removed' ELSE 'profile.photo_set' END);
  RETURN old;
END $$;

-- Fotka přihlášeného člověka (pro jeho Profil).
CREATE OR REPLACE FUNCTION team.my_photo()
RETURNS TABLE (storage_path text, mime text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT m.photo_path, m.photo_mime FROM team.members m
  WHERE m.id = team.current_member() AND m.photo_path IS NOT NULL
$$;

-- --------------------------------------------------------------- Zakázky

-- Seznam: místo „Zaplaceno" hotovo (D-T2), navíc rozpracovaná etapa a nejbližší termín.
DROP FUNCTION IF EXISTS team.my_projects();
CREATE FUNCTION team.my_projects()
RETURNS TABLE (
  id uuid, client_name text, company text, description text, service_type text,
  status text, progress integer, deadline date, project_url text, closed boolean,
  current_phase text, phase_due date
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF to_regclass('public.project_phases') IS NULL THEN
    RETURN QUERY
    SELECT p.id, p.client_name, p.company, p.description, p.service_type,
           CASE WHEN p.status::text = 'paid' THEN 'done' ELSE p.status::text END,
           p.progress, p.deadline, p.project_url, p.closed_at IS NOT NULL, NULL::text, NULL::date
    FROM public.projects p
    WHERE p.team_member_id IS NOT NULL AND p.team_member_id = team.current_member()
    ORDER BY p.closed_at IS NOT NULL, p.deadline NULLS LAST, p.client_name;
    RETURN;
  END IF;
  RETURN QUERY EXECUTE $q$
    SELECT p.id, p.client_name, p.company, p.description, p.service_type,
           CASE WHEN p.status::text = 'paid' THEN 'done' ELSE p.status::text END,
           p.progress, p.deadline, p.project_url, p.closed_at IS NOT NULL,
           ph.name, ph.due_date
    FROM public.projects p
    LEFT JOIN LATERAL (
      SELECT x.name, x.due_date FROM public.project_phases x
      WHERE x.project_id = p.id AND x.status <> 'done'
      ORDER BY (x.status = 'running') DESC, x.position
      LIMIT 1
    ) ph ON true
    WHERE p.team_member_id IS NOT NULL AND p.team_member_id = team.current_member()
    ORDER BY p.closed_at IS NOT NULL, coalesce(ph.due_date, p.deadline) NULLS LAST, p.client_name
  $q$;
END $$;

-- Detail: stejné sloupce jako v 195, jen stav bez „Zaplaceno".
DROP FUNCTION IF EXISTS team.project(uuid);
CREATE FUNCTION team.project(p_id uuid)
RETURNS TABLE (
  id uuid, client_name text, company text, description text, service_type text,
  status text, progress integer, deadline date, project_url text, closed boolean,
  client_email text, client_phone text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p.id, p.client_name, p.company, p.description, p.service_type,
         CASE WHEN p.status::text = 'paid' THEN 'done' ELSE p.status::text END,
         p.progress, p.deadline, p.project_url, p.closed_at IS NOT NULL,
         p.client_email, p.client_phone
  FROM public.projects p
  WHERE p.id = p_id AND p.team_member_id IS NOT NULL AND p.team_member_id = team.current_member()
$$;

-- Etapy zakázky s úkoly (migrace 121). Úkoly jako JSON pole {body, done}.
CREATE OR REPLACE FUNCTION team.project_phases(p_id uuid)
RETURNS TABLE (id uuid, phase_position integer, name text, description text, due_date date, status text, done_at timestamptz, tasks jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT team.owns_project(p_id) THEN RETURN; END IF;
  RETURN QUERY EXECUTE $q$
    SELECT ph.id, ph.position, ph.name, ph.client_description, ph.due_date, ph.status, ph.done_at,
           coalesce((
             SELECT jsonb_agg(jsonb_build_object('body', t.body, 'done', t.client_done_at IS NOT NULL) ORDER BY t.position)
             FROM public.project_phase_tasks t WHERE t.project_id = ph.project_id AND t.phase_id = ph.id
           ), '[]'::jsonb)
    FROM public.project_phases ph
    WHERE ph.project_id = $1
    ORDER BY ph.position
  $q$ USING p_id;
END $$;

-- Proces zakázky jen ke čtení (migrace 150).
CREATE OR REPLACE FUNCTION team.project_work_items(p_id uuid)
RETURNS TABLE (id uuid, body text, status text, proposed_by text, proposed_at timestamptz, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT team.owns_project(p_id) THEN RETURN; END IF;
  RETURN QUERY EXECUTE $q$
    SELECT w.id, w.body, w.status, w.proposed_by, w.proposed_at, w.updated_at
    FROM portal.work_items w
    WHERE w.project_id = $1
    ORDER BY (w.status IN ('done', 'declined')), w.updated_at DESC
    LIMIT 300
  $q$ USING p_id;
END $$;

-- Obrázky zakázky viditelné klientovi (migrace 154), bez cesty v úložišti.
CREATE OR REPLACE FUNCTION team.project_media(p_id uuid)
RETURNS TABLE (id uuid, kind text, mime text, width integer, height integer, caption text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT team.owns_project(p_id) THEN RETURN; END IF;
  RETURN QUERY EXECUTE $q$
    SELECT m.id, m.kind, m.mime, m.width, m.height, m.caption, m.created_at
    FROM public.project_media m
    WHERE m.project_id = $1 AND m.visible
    ORDER BY m.kind, m.sort_order, m.created_at DESC
    LIMIT 200
  $q$ USING p_id;
END $$;

-- Dokumenty a podklady (migrace 155). Smlouvy ne (nesou cenu, D-T2), skryté taky ne.
CREATE OR REPLACE FUNCTION team.project_documents(p_id uuid)
RETURNS TABLE (id uuid, kind text, title text, mime text, size_bytes integer, note text, uploaded_by text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT team.owns_project(p_id) THEN RETURN; END IF;
  RETURN QUERY EXECUTE $q$
    SELECT d.id, d.kind, d.title, d.mime, d.size_bytes, d.note, d.uploaded_by, d.created_at
    FROM public.project_documents d
    WHERE d.project_id = $1 AND d.visible AND d.kind IN ('dokument', 'podklad')
    ORDER BY d.created_at DESC
    LIMIT 300
  $q$ USING p_id;
END $$;

-- Soubor dokumentu ke stažení. Zapíše stažení do záznamu akcí (plán oddíl 4).
CREATE OR REPLACE FUNCTION team.document_file(p_doc uuid)
RETURNS TABLE (storage_path text, mime text, title text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r record;
BEGIN
  IF p_doc IS NULL OR team.current_member() IS NULL THEN RETURN; END IF;
  EXECUTE $q$
    SELECT d.storage_path, d.mime, d.title, d.project_id, d.kind FROM public.project_documents d
    WHERE d.id = $1 AND d.visible AND d.kind IN ('dokument', 'podklad')
  $q$ INTO r USING p_doc;
  IF r IS NULL OR NOT team.owns_project(r.project_id) THEN RETURN; END IF;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (team.current_member(), 'document.download', r.project_id, jsonb_build_object('document', p_doc, 'kind', r.kind));
  storage_path := r.storage_path; mime := r.mime; title := r.title;
  RETURN NEXT;
END $$;

-- Soubor obrázku zakázky.
CREATE OR REPLACE FUNCTION team.media_file(p_media uuid)
RETURNS TABLE (storage_path text, mime text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r record;
BEGIN
  IF p_media IS NULL OR team.current_member() IS NULL THEN RETURN; END IF;
  EXECUTE $q$
    SELECT m.storage_path, m.mime, m.project_id FROM public.project_media m WHERE m.id = $1 AND m.visible
  $q$ INTO r USING p_media;
  IF r IS NULL OR NOT team.owns_project(r.project_id) THEN RETURN; END IF;
  storage_path := r.storage_path; mime := r.mime;
  RETURN NEXT;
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

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'team_app') THEN
    GRANT EXECUTE ON FUNCTION team.me() TO team_app;
    GRANT EXECUTE ON FUNCTION team.update_profile(text, text) TO team_app;
    GRANT EXECUTE ON FUNCTION team.set_photo(text, text) TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_photo() TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_projects() TO team_app;
    GRANT EXECUTE ON FUNCTION team.project(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.project_phases(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.project_work_items(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.project_media(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.project_documents(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.document_file(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.media_file(uuid) TO team_app;
    -- owns_project záměrně ne: je to jen vnitřní kontrola.
  END IF;
END $$;
