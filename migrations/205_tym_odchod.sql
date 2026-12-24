-- Tým (R-214): údaje člověka, který z týmu odešel.
--
-- Rozhodnutí Kryštofa 2026-12-24 (docs/admin/TYM-TEXTY-KE-SCHVALENI.md, oddíl 4):
-- přístup a propojení s Googlem končí hned při vypnutí (195, 202), jméno, e-mail,
-- telefon a fotka se anonymizují tři roky po vypnutí, stejně jako data klientů (R-076).
-- Záznam člověka zůstane, aby zprávy, zápisy práce a čísla týmu měly autora
-- („Bývalý člen týmu"); fotka jde do fronty úklidu úložiště, pozvánky pryč.
-- Anonymizovaného člověka už nejde zapnout (lib/admin/team/service.ts).
--
-- team.purge_departed_members() volá denní cron client-retention rolí admin_app.
-- Vyžaduje 195 a 196. Aditivní a idempotentní.

ALTER TABLE team.members ADD COLUMN IF NOT EXISTS anonymized_at timestamptz;

CREATE OR REPLACE FUNCTION team.purge_departed_members()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_ids uuid[];
  n integer := 0;
BEGIN
  SELECT coalesce(array_agg(m.id), '{}') INTO v_ids
    FROM team.members m
   WHERE m.status = 'disabled'
     AND m.anonymized_at IS NULL
     AND m.disabled_at IS NOT NULL
     AND m.disabled_at < now() - interval '3 years';
  IF cardinality(v_ids) = 0 THEN RETURN 0; END IF;

  IF to_regclass('public.storage_deletions') IS NOT NULL THEN
    INSERT INTO public.storage_deletions (path, bucket)
      SELECT m.photo_path, 'chat-prilohy' FROM team.members m
       WHERE m.id = ANY(v_ids) AND m.photo_path IS NOT NULL
    ON CONFLICT (path) DO NOTHING;
  END IF;

  DELETE FROM team.invites WHERE member_id = ANY(v_ids);
  -- Token Googlu maže už vypnutí (202); pojistka pro databázi bez 202 jen přes EXECUTE.
  IF to_regclass('team.google_oauth') IS NOT NULL THEN
    EXECUTE 'DELETE FROM team.google_oauth WHERE member_id = ANY($1)' USING v_ids;
  END IF;

  UPDATE team.members
     SET email = 'byvaly-' || id::text || '@anonym.invalid',
         name = 'Bývalý člen týmu',
         chat_name = NULL,
         phone = NULL,
         auth_user_id = NULL,
         nda_on = NULL,
         photo_path = NULL,
         photo_mime = NULL,
         anonymized_at = now(),
         updated_at = now()
   WHERE id = ANY(v_ids);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION team.purge_departed_members() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION team.purge_departed_members() FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION team.purge_departed_members() FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION team.purge_departed_members() TO admin_app';
  END IF;
END $$;
