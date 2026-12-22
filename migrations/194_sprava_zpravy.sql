-- Migrace 194 (SW04, R-213): měsíční zpráva o webu pro klienta
--
-- 1. den v měsíci vznikne ke každému webu ve správě koncept zprávy za minulý
-- měsíc se zmrazenými čísly. Kryštof ho zkontroluje, doplní úvod a pošle
-- (docs/admin/SPRAVA-WEBU-PLAN.md, oddíl 4):
--   site_reports                  koncept a odeslaná zpráva, jedna na web a měsíc
--   admin_deferred                nový druh site_report_send (Zpět 15 s, plán Z6)
--   portal.managed_sites_for()    klient vidí, jestli jeho web běží a dostupnost za měsíc
--   portal.site_reports_for()     klient vidí odeslané zprávy svých webů
-- Klient se k webu dostane jen přes zakázku webu, která je v jeho prostoru
-- (portal.projects). Bez prostoru přes odkaz /zprava/<token>; v databázi je
-- jen otisk tokenu (sha256), samotný token zná jen e-mail.
--
-- Jeden admin, bez account_id. Aditivní a idempotentní. Práva pro admin_app
-- (R-165, R-200) a portal_app (jen funkce).

CREATE TABLE IF NOT EXISTS site_reports (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id     uuid        NOT NULL REFERENCES managed_sites(id) ON DELETE CASCADE,
  -- Měsíc, za který zpráva je (pražský čas).
  period      text        NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  status      text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent')),
  -- Čísla zmrazená při vzniku konceptu; po odeslání se nemění.
  data        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  -- Úvod od Kryštofa nad čísly.
  intro       text        NOT NULL DEFAULT '' CHECK (char_length(intro) <= 2000),
  -- Otisk tokenu odkazu /zprava/<token> (sha256, hex).
  token_hash  text        CHECK (token_hash IS NULL OR token_hash ~ '^[0-9a-f]{64}$'),
  -- Komu má jít (zapsáno při Poslat, odešle fronta po odkladu na Zpět).
  send_to     text        CHECK (send_to IS NULL OR char_length(send_to) <= 254),
  sent_at     timestamptz,
  sent_to     text        CHECK (sent_to IS NULL OR char_length(sent_to) <= 254),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_reports_sent CHECK (status = 'draft' OR (sent_at IS NOT NULL AND token_hash IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS site_reports_period_key ON site_reports (site_id, period);
CREATE UNIQUE INDEX IF NOT EXISTS site_reports_token_key ON site_reports (token_hash) WHERE token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS site_reports_draft_idx ON site_reports (period) WHERE status = 'draft';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON site_reports TO admin_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON site_reports FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON site_reports FROM authenticated';
  END IF;
END
$$;

-- ---------------------------------------------------------------- Fronta odkladu

-- Zpráva klientovi jde přes frontu admin_deferred (Zpět 15 s, plán Z6):
-- nový druh site_report_send. Seznam opakuje 190 a přidává jen ten jeden.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'admin_deferred' AND relkind = 'r') THEN
    ALTER TABLE admin_deferred DROP CONSTRAINT IF EXISTS admin_deferred_kind_check;
    ALTER TABLE admin_deferred ADD CONSTRAINT admin_deferred_kind_check CHECK (kind IN (
      'project_email', 'survey_request', 'invoice_draft_done',
      'detractor_alert', 'phase_email', 'portal_invite', 'google_event_delete',
      'meeting_cancel_notice', 'meeting_invite', 'contract_send', 'site_report_send'
    ));
  END IF;
END
$$;

-- ---------------------------------------------------------------- Klientský prostor

-- Členství se ověřuje jako u portal.contracts (migrace 190). Web patří klientovi
-- jen přes zakázku webu v jeho prostoru; ukončená správa se neukazuje.
DO $outer$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'portal') THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION portal.managed_sites_for(p_member uuid)
      RETURNS TABLE (site_id uuid, project_id uuid, name text, domain text, url text, status text,
                     down_since timestamptz, last_checked_at timestamptz, month_total integer, month_ok integer)
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $body$
      DECLARE
        cid uuid := portal.current_client();
        month_start timestamptz := (date_trunc('month', now() AT TIME ZONE 'Europe/Prague') AT TIME ZONE 'Europe/Prague');
      BEGIN
        IF cid IS NULL OR NOT EXISTS (
          SELECT 1 FROM portal.members m WHERE m.id = p_member AND m.client_id = cid AND m.removed_at IS NULL
        ) THEN
          RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
        END IF;

        RETURN QUERY
        SELECT s.id, s.project_id, s.name, s.domain, s.url, s.status,
               (SELECT i.started_at FROM public.site_incidents i WHERE i.site_id = s.id AND i.ended_at IS NULL LIMIT 1),
               s.last_checked_at,
               (SELECT count(*)::integer FROM public.site_checks c
                 WHERE c.site_id = s.id AND c.kind = 'uptime' AND c.checked_at >= month_start),
               (SELECT count(*)::integer FROM public.site_checks c
                 WHERE c.site_id = s.id AND c.kind = 'uptime' AND c.ok AND c.checked_at >= month_start)
        FROM public.managed_sites s
        JOIN portal.projects pp ON pp.id = s.project_id AND pp.client_id = cid
        WHERE s.status IN ('active', 'paused')
        ORDER BY lower(s.name)
        LIMIT 50;
      END
      $body$
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION portal.site_reports_for(p_member uuid)
      RETURNS TABLE (id uuid, site_id uuid, period text, data jsonb, intro text, sent_at timestamptz)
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
        SELECT r.id, r.site_id, r.period, r.data, r.intro, r.sent_at
        FROM (
          SELECT sr.*, row_number() OVER (PARTITION BY sr.site_id ORDER BY sr.period DESC) AS n
          FROM public.site_reports sr
          JOIN public.managed_sites s ON s.id = sr.site_id AND s.status IN ('active', 'paused')
          JOIN portal.projects pp ON pp.id = s.project_id AND pp.client_id = cid
          WHERE sr.status = 'sent'
        ) r
        WHERE r.n <= 24
        ORDER BY r.period DESC;
      END
      $body$
    $fn$;

    EXECUTE 'REVOKE ALL ON FUNCTION portal.managed_sites_for(uuid) FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON FUNCTION portal.site_reports_for(uuid) FROM PUBLIC';
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
      EXECUTE 'GRANT EXECUTE ON FUNCTION portal.managed_sites_for(uuid) TO portal_app';
      EXECUTE 'GRANT EXECUTE ON FUNCTION portal.site_reports_for(uuid) TO portal_app';
    END IF;
  END IF;
END
$outer$;
