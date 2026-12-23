-- Tým (R-214, TM01): lidé, kteří dělají weby pro VIZEON, a jejich přístup.
--
-- Pravidlo stejné jako u klientského prostoru (R-073): člověk z týmu vidí jen
-- zakázky, které má přidělené, a nikdy peníze (cena, zálohy, faktury, platby).
-- Role team_app nemá žádná práva na tabulky; data dostává jen přes funkce
-- team.* (SECURITY DEFINER), které nejdřív ověří, že člověk je aktivní a že
-- zakázka patří jemu. Člověk se bere z app.member_id, které nastaví aplikace
-- v transakci podle přihlášení (lib/team/db.ts), nikdy z URL ani formuláře.
--
-- Role team_app se zakládá skriptem scripts/team-create-role.js (práva
-- v scripts/team-grants.sql). Spravuje admin rolí admin_app. Idempotentní.
-- Vyžaduje public.projects a admin_deferred (migrace 158).

CREATE SCHEMA IF NOT EXISTS team;

-- --------------------------------------------------------------- Lidé

CREATE TABLE IF NOT EXISTS team.members (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Účet v Supabase Auth; vyplní ho až uplatněná pozvánka.
  auth_user_id  text UNIQUE CHECK (auth_user_id IS NULL OR char_length(auth_user_id) BETWEEN 1 AND 200),
  email         text NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 320),
  name          text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  -- Jméno, které klient vidí u zpráv (D-T12); prázdné = name.
  chat_name     text CHECK (chat_name IS NULL OR char_length(chat_name) <= 60),
  phone         text CHECK (phone IS NULL OR char_length(phone) <= 40),
  status        text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'disabled')),
  -- Kdy podepsal NDA (D-T16); systém nevynucuje, jen připomíná.
  nda_on        date,
  created_at    timestamptz NOT NULL DEFAULT now(),
  activated_at  timestamptz,
  disabled_at   timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS team_members_email_key ON team.members (email);

-- Pozvánky: v DB jen HMAC otisk jednorázového kódu (pepř TEAM_INVITE_PEPPER).
CREATE TABLE IF NOT EXISTS team.invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id   uuid NOT NULL REFERENCES team.members(id) ON DELETE CASCADE,
  code_hash   text NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  email       text NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 320),
  created_by  text CHECK (created_by IS NULL OR char_length(created_by) <= 320),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  revoked_at  timestamptz
);
CREATE INDEX IF NOT EXISTS team_invites_member_idx ON team.invites (member_id);

-- --------------------------------------------------------------- Přidělení zakázek

-- Na zakázce je vždy jen jeden člověk z týmu (D-T8), nebo nikdo.
DO $$
BEGIN
  IF to_regclass('public.projects') IS NOT NULL THEN
    ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS team_member_id uuid;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_team_member_fkey') THEN
      ALTER TABLE public.projects
        ADD CONSTRAINT projects_team_member_fkey FOREIGN KEY (team_member_id) REFERENCES team.members(id) ON DELETE SET NULL;
    END IF;
    CREATE INDEX IF NOT EXISTS projects_team_member_idx ON public.projects (team_member_id) WHERE team_member_id IS NOT NULL;
  END IF;
END $$;

-- Historie přidělení (kdo, komu, kdy). Zůstává i po smazání člověka.
CREATE TABLE IF NOT EXISTS team.assignments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   uuid NOT NULL,
  from_member  uuid REFERENCES team.members(id) ON DELETE SET NULL,
  to_member    uuid REFERENCES team.members(id) ON DELETE SET NULL,
  changed_by   text CHECK (changed_by IS NULL OR char_length(changed_by) <= 320),
  changed_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_assignments_project_idx ON team.assignments (project_id, changed_at DESC);
DO $$
BEGIN
  IF to_regclass('public.projects') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'team_assignments_project_fkey') THEN
    ALTER TABLE team.assignments
      ADD CONSTRAINT team_assignments_project_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
  END IF;
END $$;

-- --------------------------------------------------------------- Záznam akcí

-- Každá akce člověka z týmu (oddíl 4 plánu). Zapisuje jen funkce team.log.
CREATE TABLE IF NOT EXISTS team.audit (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id   uuid REFERENCES team.members(id) ON DELETE SET NULL,
  action      text NOT NULL CHECK (action ~ '^[a-z][a-z0-9_.]{1,59}$'),
  project_id  uuid,
  detail      jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(detail) <= 4000),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_audit_member_idx ON team.audit (member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS team_audit_project_idx ON team.audit (project_id, created_at DESC) WHERE project_id IS NOT NULL;

-- --------------------------------------------------------------- Funkce pro team_app

-- Přihlášený a aktivní člověk z týmu, jinak NULL. Vypnutý člověk (D-T11)
-- tu propadne hned, takže všechny funkce níž přestanou vracet data.
CREATE OR REPLACE FUNCTION team.current_member() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  raw text := current_setting('app.member_id', true);
  mid uuid;
BEGIN
  IF raw IS NULL OR raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN NULL;
  END IF;
  SELECT m.id INTO mid FROM team.members m WHERE m.id = raw::uuid AND m.status = 'active';
  RETURN mid;
END $$;

-- Členství podle účtu a e-mailu z tokenu. Jen aktivní člověk.
CREATE OR REPLACE FUNCTION team.member_lookup(p_auth_user_id text, p_email text)
RETURNS TABLE (member_id uuid, name text, chat_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT m.id, m.name, m.chat_name
  FROM team.members m
  WHERE m.auth_user_id = p_auth_user_id
    AND m.email = lower(btrim(coalesce(p_email, '')))
    AND m.status = 'active'
$$;

-- Uplatnění pozvánky: platná, nepoužitá, nezrušená, neprošlá, vázaná na tentýž
-- e-mail, člověk není vypnutý a nemá jiný účet. Vrací id člověka, jinak NULL.
CREATE OR REPLACE FUNCTION team.redeem_invite(p_code_hash text, p_auth_user_id text, p_email text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  inv record;
BEGIN
  IF p_code_hash IS NULL OR p_code_hash !~ '^[0-9a-f]{64}$'
     OR p_auth_user_id IS NULL OR char_length(p_auth_user_id) NOT BETWEEN 1 AND 200 THEN
    RETURN NULL;
  END IF;

  SELECT i.id AS invite_id, m.id AS member_id, m.auth_user_id
  INTO inv
  FROM team.invites i JOIN team.members m ON m.id = i.member_id
  WHERE i.code_hash = p_code_hash
    AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
    AND i.email = lower(btrim(coalesce(p_email, '')))
    AND m.email = i.email
    AND m.status <> 'disabled'
  FOR UPDATE OF i, m;

  IF NOT FOUND THEN RETURN NULL; END IF;
  IF inv.auth_user_id IS NOT NULL AND inv.auth_user_id <> p_auth_user_id THEN RETURN NULL; END IF;

  UPDATE team.members
  SET auth_user_id = p_auth_user_id, status = 'active',
      activated_at = coalesce(activated_at, now()), updated_at = now()
  WHERE id = inv.member_id;
  UPDATE team.invites SET used_at = now() WHERE id = inv.invite_id;
  UPDATE team.invites SET revoked_at = now()
  WHERE member_id = inv.member_id AND id <> inv.invite_id AND used_at IS NULL AND revoked_at IS NULL;
  INSERT INTO team.audit (member_id, action) VALUES (inv.member_id, 'invite.redeemed');
  RETURN inv.member_id;
END $$;

-- Profil přihlášeného člověka.
CREATE OR REPLACE FUNCTION team.me()
RETURNS TABLE (id uuid, email text, name text, chat_name text, phone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT m.id, m.email, m.name, m.chat_name, m.phone
  FROM team.members m
  WHERE m.id = team.current_member()
$$;

-- Přidělené zakázky. Záměrně bez ceny, záloh, plateb, poznámek a tokenu /p (D-T2).
CREATE OR REPLACE FUNCTION team.my_projects()
RETURNS TABLE (
  id uuid, client_name text, company text, description text, service_type text,
  status text, progress integer, deadline date, project_url text, closed boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p.id, p.client_name, p.company, p.description, p.service_type,
         p.status::text, p.progress, p.deadline, p.project_url, p.closed_at IS NOT NULL
  FROM public.projects p
  WHERE p.team_member_id = team.current_member()
  ORDER BY p.closed_at IS NOT NULL, p.deadline NULLS LAST, p.client_name
$$;

-- Jedna přidělená zakázka i s kontaktem klienta (D-T2). Cizí = žádný řádek.
CREATE OR REPLACE FUNCTION team.project(p_id uuid)
RETURNS TABLE (
  id uuid, client_name text, company text, description text, service_type text,
  status text, progress integer, deadline date, project_url text, closed boolean,
  client_email text, client_phone text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p.id, p.client_name, p.company, p.description, p.service_type,
         p.status::text, p.progress, p.deadline, p.project_url, p.closed_at IS NOT NULL,
         p.client_email, p.client_phone
  FROM public.projects p
  WHERE p.id = p_id AND p.team_member_id = team.current_member()
$$;

-- Zápis akce přihlášeného člověka. Bez aktivního člověka chyba (nic se nezapíše).
CREATE OR REPLACE FUNCTION team.log(p_action text, p_project uuid, p_detail jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
BEGIN
  IF mid IS NULL THEN
    RAISE EXCEPTION 'team.log: bez přihlášeného člověka' USING ERRCODE = '42501';
  END IF;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, p_action, p_project, coalesce(p_detail, '{}'::jsonb));
END $$;

-- --------------------------------------------------------------- Práva a RLS

-- Nikdo kromě vlastníka a určených rolí: ani PUBLIC, ani role API Supabase.
REVOKE ALL ON SCHEMA team FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA team FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA team FROM anon';
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA team FROM anon';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA team FROM authenticated';
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA team FROM authenticated';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA team FROM authenticated';
  END IF;
END $$;

-- RLS je druhá pojistka: kdyby někdy někdo team_app omylem dal právo na tabulku,
-- bez politiky neuvidí nic. admin_app spravuje tým, proto má politiku na všechno.
ALTER TABLE team.members     ENABLE ROW LEVEL SECURITY;
ALTER TABLE team.invites     ENABLE ROW LEVEL SECURITY;
ALTER TABLE team.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE team.audit       ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    FOREACH t IN ARRAY ARRAY['members', 'invites', 'assignments', 'audit'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'team' AND tablename = t AND policyname = 'admin_all') THEN
        EXECUTE format('CREATE POLICY admin_all ON team.%I TO admin_app USING (true) WITH CHECK (true)', t);
      END IF;
    END LOOP;
    GRANT USAGE ON SCHEMA team TO admin_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON team.members, team.invites, team.assignments TO admin_app;
    -- Záznam akcí admin jen čte; zapisuje ho team.log a redeem_invite.
    GRANT SELECT ON team.audit TO admin_app;
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON team.audit FROM admin_app;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'team_app') THEN
    GRANT USAGE ON SCHEMA team TO team_app;
    GRANT EXECUTE ON FUNCTION team.current_member() TO team_app;
    GRANT EXECUTE ON FUNCTION team.member_lookup(text, text) TO team_app;
    GRANT EXECUTE ON FUNCTION team.redeem_invite(text, text, text) TO team_app;
    GRANT EXECUTE ON FUNCTION team.me() TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_projects() TO team_app;
    GRANT EXECUTE ON FUNCTION team.project(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.log(text, uuid, jsonb) TO team_app;
  END IF;
END $$;

-- --------------------------------------------------------------- Fronta odkladu

-- Pozvánka do týmu jde přes frontu admin_deferred (Zpět, plán Z6): nový druh
-- team_invite. Seznam opakuje 194 a přidává jen ten jeden.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'admin_deferred' AND relkind = 'r') THEN
    ALTER TABLE admin_deferred DROP CONSTRAINT IF EXISTS admin_deferred_kind_check;
    ALTER TABLE admin_deferred ADD CONSTRAINT admin_deferred_kind_check CHECK (kind IN (
      'project_email', 'survey_request', 'invoice_draft_done',
      'detractor_alert', 'phase_email', 'portal_invite', 'google_event_delete',
      'meeting_cancel_notice', 'meeting_invite', 'contract_send', 'site_report_send',
      'team_invite'
    ));
  END IF;
END
$$;
