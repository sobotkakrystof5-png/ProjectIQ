-- Migrace 193 (SW02, R-211): hlídání webů ve správě
--
-- Každých 15 minut se zkusí, jestli web odpovídá, jednou denně platnost SSL
-- a domény (docs/admin/SPRAVA-WEBU-PLAN.md, oddíl 4):
--   site_checks     výsledky kontrol (dostupnost, SSL, doména, PageSpeed), drží se 13 měsíců (D-SW12)
--   site_incidents  výpadek od druhého neúspěchu po sobě do obnovení, s časem upozornění a SMS
-- Na managed_sites poslední stav, ať výpis nemusí číst kontroly.
--
-- Jeden admin, bez account_id. Aditivní a idempotentní. Práva pro admin_app (R-165, R-200).

ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS last_checked_at   timestamptz;
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS last_ok_at        timestamptz;
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS last_fail_at      timestamptz;
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS consecutive_fails integer NOT NULL DEFAULT 0;
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS last_fail_cause   text;
-- Kdy začala současná řada neúspěchů (začátek výpadku); po úspěchu prázdné.
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS fail_since        timestamptz;
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS ssl_valid_to      date;
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS ssl_checked_at    timestamptz;
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS ssl_warned        text;
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS domain_valid_to   date;
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS domain_checked_at timestamptz;
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS domain_warned     text;
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS last_pagespeed    jsonb;
-- Vypínač SMS u webu (cena SMS, plán oddíl 8). Upozornění ve zvonku chodí vždy.
ALTER TABLE managed_sites ADD COLUMN IF NOT EXISTS monitor_sms       boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS managed_sites_check_due_idx ON managed_sites (last_checked_at NULLS FIRST) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS site_checks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id      uuid NOT NULL REFERENCES managed_sites(id) ON DELETE CASCADE,
  checked_at   timestamptz NOT NULL DEFAULT now(),
  kind         text NOT NULL CHECK (kind IN ('uptime', 'ssl', 'domain', 'pagespeed')),
  ok           boolean NOT NULL,
  status_code  integer,
  ms           integer CHECK (ms IS NULL OR ms >= 0),
  detail       jsonb
);

CREATE INDEX IF NOT EXISTS site_checks_site_kind_idx ON site_checks (site_id, kind, checked_at DESC);
CREATE INDEX IF NOT EXISTS site_checks_checked_idx ON site_checks (checked_at);

CREATE TABLE IF NOT EXISTS site_incidents (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id       uuid NOT NULL REFERENCES managed_sites(id) ON DELETE CASCADE,
  started_at    timestamptz NOT NULL,
  ended_at      timestamptz,
  cause         text CHECK (cause IS NULL OR char_length(cause) <= 200),
  notified_at   timestamptz,
  sms_sent_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Nejvýš jeden otevřený výpadek na web: souběžný běh kontroly ho nezaloží dvakrát.
CREATE UNIQUE INDEX IF NOT EXISTS site_incidents_open_key ON site_incidents (site_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS site_incidents_site_idx ON site_incidents (site_id, started_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON site_checks, site_incidents TO admin_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON site_checks, site_incidents FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON site_checks, site_incidents FROM authenticated';
  END IF;
END
$$;
