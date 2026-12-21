-- Migrace 189: Reklamy pro klienty a Conversions API (R-206, plán docs/admin/REKLAMY-PLAN.md, sezení RK07)
--
-- Co migrace dělá:
--  1. `ads_client_reports` — měsíční zpráva o reklamách pro klienta. Účet klienta
--     je přiřazený k zakázce (`ads_accounts.project_id`, už z migrace 188). Zpráva
--     za ukončený měsíc je snímek čísel (`data`) a slovo od Kryštofa (`note`):
--     koncept drží jen rozepsaný text, čísla se spočítají a zmrazí při zveřejnění,
--     takže pozdější opravy Mety zveřejněnou zprávu nezmění. `activity_id` je
--     zpráva v „Co se dělo" zakázky, kterou zveřejnění založí (a Zpět smaže).
--  2. `ads_capi_sent` — které události z CRM už odešly do Mety přes Conversions
--     API. Drží jen ID události a čas, žádné osobní údaje: e-mail a telefon se
--     zahashují až při odeslání a nikde se neukládají.
--  3. `portal.ads_reports(member)` — klient čte jen zveřejněné zprávy svých
--     zakázek, jen čísla (bez jmen, e-mailů a telefonů). Funkce se založí jen
--     tam, kde schéma `portal` existuje (klientský prostor, migrace 095).
--  4. práva pro `admin_app` (R-165) a `portal_app` (jen funkce).
--
-- Aditivní a idempotentní. Starý kód nové tabulky nečte, nový bez nich ukáže,
-- že zprávy pro klienty čekají na nastavení.

-- ─── 1. Měsíční zprávy pro klienty ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ads_client_reports (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    uuid        NOT NULL REFERENCES ads_accounts(id) ON DELETE CASCADE,
  project_id    uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  -- První den měsíce, za který zpráva je.
  month         date        NOT NULL CHECK (extract(day FROM month) = 1),
  currency      text        NOT NULL DEFAULT 'CZK' CHECK (currency ~ '^[A-Z]{3}$'),
  status        text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  -- Snímek čísel; prázdný, dokud zpráva není zveřejněná.
  data          jsonb       NOT NULL DEFAULT '{}'::jsonb,
  note          text        NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  activity_id   uuid,
  published_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ads_client_reports_published CHECK (status = 'draft' OR published_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS ads_client_reports_key ON ads_client_reports (account_id, month);
CREATE INDEX IF NOT EXISTS ads_client_reports_project_idx ON ads_client_reports (project_id, month DESC) WHERE status = 'published';

-- ─── 2. Odeslané události Conversions API ───────────────────────────────────
CREATE TABLE IF NOT EXISTS ads_capi_sent (
  event_id    text        PRIMARY KEY CHECK (char_length(event_id) BETWEEN 1 AND 120),
  event_name  text        NOT NULL CHECK (event_name IN ('Lead', 'Schedule', 'Purchase')),
  account_id  uuid        REFERENCES ads_accounts(id) ON DELETE SET NULL,
  event_time  timestamptz NOT NULL,
  sent_at     timestamptz,
  attempts    integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error  text        CHECK (last_error IS NULL OR char_length(last_error) <= 300),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ads_capi_sent_time_idx ON ads_capi_sent (event_time DESC);

-- ─── 3. Zprávy v klientském prostoru ────────────────────────────────────────
-- Členství se ověřuje jako u portal.web_lead_months (migrace 126). Posledních
-- 12 zveřejněných zpráv u každé zakázky klienta, nejnovější první.
DO $outer$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'portal') THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION portal.ads_reports(p_member uuid)
      RETURNS TABLE (project_id uuid, month date, currency text, data jsonb, note text, published_at timestamptz)
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $body$
      DECLARE
        cid uuid := portal.current_client();
      BEGIN
        IF cid IS NULL OR NOT EXISTS (
          SELECT 1 FROM portal.members m WHERE m.id = p_member AND m.client_id = cid AND m.removed_at IS NULL
        ) THEN
          RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
        END IF;

        RETURN QUERY
        SELECT r.project_id, r.month, r.currency, r.data, r.note, r.published_at
        FROM (
          SELECT cr.*, row_number() OVER (PARTITION BY cr.project_id ORDER BY cr.month DESC) AS n
          FROM public.ads_client_reports cr
          JOIN portal.projects pp ON pp.id = cr.project_id AND pp.client_id = cid
          WHERE cr.status = 'published'
        ) r
        WHERE r.n <= 12
        ORDER BY r.project_id, r.month DESC;
      END
      $body$
    $fn$;
    EXECUTE 'REVOKE ALL ON FUNCTION portal.ads_reports(uuid) FROM PUBLIC';
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
      EXECUTE 'GRANT EXECUTE ON FUNCTION portal.ads_reports(uuid) TO portal_app';
    END IF;
  END IF;
END
$outer$;

-- ─── 4. Práva ───────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON ads_client_reports, ads_capi_sent TO admin_app;
  END IF;
END
$$;
