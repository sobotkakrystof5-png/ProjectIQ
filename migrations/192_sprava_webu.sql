-- Migrace 192 (SW01, R-210): Správa webů
--
-- Web ve správě je vlastní záznam, ne stav zakázky (D-SW1). Patří vždy ke kontaktu,
-- zakázka, ze které vznikl, je volitelná. Model podle docs/admin/SPRAVA-WEBU-PLAN.md, oddíl 4:
--   managed_sites   web, klient, tarif (cena, hodina úprav a články v ceně, R-207), stav, vazba na pravidelnou fakturu
--   site_work_log   deník prací (co se udělalo, kolik minut, jestli to klient uvidí)
--
-- Pravidelné faktury (117) umí nově i jednou za rok: every_months 1 nebo 12 a u ročních
-- měsíc, ve kterém koncept vzniká. Dosavadní šablony zůstávají měsíční.
--
-- Výmaz kontaktu (admin_erase_contact) maže řádek kontaktu, weby i deník odejdou kaskádou.
-- Pravidelnou fakturu webu bez zakázky smaže aplikace před výmazem (lib/admin/contact-gdpr.ts).
--
-- Jeden admin, bez account_id. Aditivní a idempotentní. Práva pro admin_app (R-165, R-200).

CREATE TABLE IF NOT EXISTS managed_sites (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id            uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  project_id            uuid REFERENCES projects(id) ON DELETE SET NULL,
  offer_proposal_id     uuid REFERENCES offer_proposals(id) ON DELETE SET NULL,
  invoice_recurring_id  uuid REFERENCES invoice_recurring(id) ON DELETE SET NULL,
  name                  text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  -- Adresa může chybět jen u webu, který čeká na spuštění (z přijaté nabídky, web ještě není).
  url                   text CHECK (url IS NULL OR (url ~ '^https://' AND char_length(url) <= 300)),
  domain                text CHECK (domain IS NULL OR char_length(domain) BETWEEN 3 AND 253),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'paused', 'ended')),
  monthly_price         numeric(12,2) NOT NULL DEFAULT 999 CHECK (monthly_price >= 0 AND monthly_price <= 1000000),
  billing               text NOT NULL DEFAULT 'monthly' CHECK (billing IN ('monthly', 'yearly')),
  included_minutes      integer NOT NULL DEFAULT 60 CHECK (included_minutes BETWEEN 0 AND 10000),
  included_articles     integer NOT NULL DEFAULT 4 CHECK (included_articles BETWEEN 0 AND 100),
  started_on            date,
  ended_on              date,
  note                  text CHECK (note IS NULL OR char_length(note) <= 4000),
  report_email          text CHECK (report_email IS NULL OR char_length(report_email) <= 254),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT managed_sites_address_check CHECK (status = 'pending' OR (url IS NOT NULL AND domain IS NOT NULL))
);

-- Jeden živý web na doménu. Ukončený záznam doménu uvolní (nová správa téhož webu).
CREATE UNIQUE INDEX IF NOT EXISTS managed_sites_domain_live_key ON managed_sites (domain) WHERE status <> 'ended';
-- Z jedné nabídky nejvýš jeden web (přijetí nabídky se může opakovat při změně varianty).
CREATE UNIQUE INDEX IF NOT EXISTS managed_sites_offer_key ON managed_sites (offer_proposal_id) WHERE offer_proposal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS managed_sites_contact_idx ON managed_sites (contact_id);
CREATE INDEX IF NOT EXISTS managed_sites_project_idx ON managed_sites (project_id) WHERE project_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS site_work_log (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id            uuid NOT NULL REFERENCES managed_sites(id) ON DELETE CASCADE,
  done_on            date NOT NULL DEFAULT current_date,
  kind               text NOT NULL CHECK (kind IN ('edit', 'article', 'update', 'backup', 'other')),
  text               text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 1000),
  minutes            integer NOT NULL DEFAULT 0 CHECK (minutes BETWEEN 0 AND 1440),
  visible_to_client  boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS site_work_log_site_idx ON site_work_log (site_id, done_on DESC);

-- Pravidelná faktura jednou za rok (správa placená ročně předem).
ALTER TABLE invoice_recurring ADD COLUMN IF NOT EXISTS every_months smallint NOT NULL DEFAULT 1;
ALTER TABLE invoice_recurring ADD COLUMN IF NOT EXISTS month_of_year smallint;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoice_recurring_every_months_check') THEN
    ALTER TABLE invoice_recurring ADD CONSTRAINT invoice_recurring_every_months_check
      CHECK (every_months IN (1, 12) AND (month_of_year IS NULL OR month_of_year BETWEEN 1 AND 12)
             AND (every_months = 1 OR month_of_year IS NOT NULL));
  END IF;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON managed_sites, site_work_log TO admin_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON managed_sites, site_work_log FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON managed_sites, site_work_log FROM authenticated';
  END IF;
END
$$;
