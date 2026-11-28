-- Migrace 146: do klientského prostoru jen s e-mailem, na který přišla pozvánka (R-161)
--
-- Přístup vzniká jen z pozvánky vázané na e-mail (hook Supabase a
-- portal.redeem_invite, migrace 113). Člen se ale dosud poznával jen podle id
-- účtu v Supabase. Kdo by si e-mail účtu změnil (aplikace to nenabízí, API
-- Supabase ano), přihlašoval by se do prostoru dál jinou adresou.
--
-- Nová varianta member_lookup bere i e-mail z podepsaného tokenu a pustí jen
-- člena, jehož uložený e-mail (ten z pozvánky) se s ním shoduje. Stará
-- jednoparametrová varianta zůstává, aby kód nasazený před migrací fungoval.
-- Kód volá novou a na starou spadne jen tehdy, když nová v databázi není.
--
-- Idempotentní: CREATE OR REPLACE a GRANT jen tam, kde role existuje.

CREATE OR REPLACE FUNCTION portal.member_lookup(p_clerk_user_id text, p_email text)
RETURNS TABLE (client_id uuid, member_id uuid, role text, client_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, portal AS $$
  SELECT m.client_id, m.id, m.role, c.name
  FROM portal.members m JOIN portal.clients c ON c.id = m.client_id
  WHERE m.clerk_user_id = p_clerk_user_id AND m.removed_at IS NULL AND c.archived_at IS NULL
    AND p_email IS NOT NULL AND m.email IS NOT NULL
    AND lower(m.email) = lower(btrim(p_email))
  ORDER BY m.created_at
$$;

REVOKE ALL ON FUNCTION portal.member_lookup(text, text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
    GRANT EXECUTE ON FUNCTION portal.member_lookup(text, text) TO portal_app;
  END IF;
END
$$;

COMMENT ON FUNCTION portal.member_lookup(text, text) IS
  'Člen klientského prostoru podle účtu v Supabase a e-mailu z tokenu (R-161). Jiný e-mail než ten z pozvánky = žádný přístup.';
