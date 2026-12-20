-- Migrace 188: Reklamy (R-205, plán docs/admin/REKLAMY-PLAN.md, sezení RK01)
--
-- Sekce Reklamy čte kampaně, sady reklam, reklamy a denní čísla z Mety
-- (Marketing API, jen ke čtení, D-R4) a spojuje je s CRM. Do RK05 je plní
-- ukázkový zdroj dat (D-R5); účet z něj nese `is_demo`.
--
-- Co migrace dělá:
--  1. `ads_accounts` — reklamní účet; vlastní podnikání nebo klient (D-R1);
--  2. `ads_campaigns`, `ads_adsets`, `ads_ads` — struktura účtu, jak ji vrátí
--     zdroj; `settings_hash` je otisk nastavení pro deník změn (RK03);
--  3. `ads_insights_daily` — jeden řádek na položku a den; synchronizace
--     přepisuje posledních 28 dní (Meta čísla zpětně opravuje);
--  4. `ads_attributions` — přiřazení leadu k reklamě (RK02, RK06);
--  5. `ads_changes`, `ads_learnings` — deník a poznatky (RK03);
--  6. `ads_reviews`, `ads_recommendations` — rozbory od AI (RK04);
--  7. `ads_alerts` — upozornění (RK03);
--  8. `admin_settings.ads_settings` — cíle, prahy, kontext podnikání;
--  9. práva pro `admin_app` (R-165). Klientský prostor ani Workspace nic z toho nevidí.
--
-- Peníze `numeric(12,2)` v měně účtu, měny se nesčítají (R-049).
-- Aditivní a idempotentní. Starý kód nové tabulky nečte, nový bez nich ukáže,
-- že sekce čeká na nastavení.

-- ─── 1. Reklamní účty ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ads_accounts (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  provider        text        NOT NULL DEFAULT 'meta' CHECK (provider IN ('meta')),
  external_id     text        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 64),
  name            text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  currency        text        NOT NULL DEFAULT 'CZK' CHECK (currency ~ '^[A-Z]{3}$'),
  timezone        text        NOT NULL DEFAULT 'Europe/Prague' CHECK (char_length(timezone) <= 64),
  owner           text        NOT NULL DEFAULT 'self' CHECK (owner IN ('self', 'client')),
  contact_id      uuid        REFERENCES contacts(id) ON DELETE SET NULL,
  project_id      uuid        REFERENCES projects(id) ON DELETE SET NULL,
  is_demo         boolean     NOT NULL DEFAULT false,
  active          boolean     NOT NULL DEFAULT true,
  last_synced_at  timestamptz,
  sync_error      text        CHECK (sync_error IS NULL OR char_length(sync_error) <= 500),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ads_accounts_client_owner CHECK (owner = 'client' OR (contact_id IS NULL AND project_id IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS ads_accounts_external_key ON ads_accounts (provider, external_id);

-- ─── 2. Struktura účtu ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ads_campaigns (
  id                uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        uuid          NOT NULL REFERENCES ads_accounts(id) ON DELETE CASCADE,
  external_id       text          NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 64),
  name              text          NOT NULL CHECK (char_length(name) BETWEEN 1 AND 400),
  objective         text          CHECK (objective IS NULL OR char_length(objective) <= 64),
  status            text          CHECK (status IS NULL OR char_length(status) <= 40),
  effective_status  text          CHECK (effective_status IS NULL OR char_length(effective_status) <= 40),
  daily_budget      numeric(12,2) CHECK (daily_budget IS NULL OR daily_budget >= 0),
  lifetime_budget   numeric(12,2) CHECK (lifetime_budget IS NULL OR lifetime_budget >= 0),
  bid_strategy      text          CHECK (bid_strategy IS NULL OR char_length(bid_strategy) <= 64),
  start_at          timestamptz,
  stop_at           timestamptz,
  created_at_source timestamptz,
  settings_hash     text          CHECK (settings_hash IS NULL OR char_length(settings_hash) <= 64),
  raw               jsonb         NOT NULL DEFAULT '{}'::jsonb,
  removed_at        timestamptz,
  synced_at         timestamptz   NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ads_campaigns_external_key ON ads_campaigns (account_id, external_id);

CREATE TABLE IF NOT EXISTS ads_adsets (
  id                  uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id          uuid          NOT NULL REFERENCES ads_accounts(id) ON DELETE CASCADE,
  campaign_id         uuid          NOT NULL REFERENCES ads_campaigns(id) ON DELETE CASCADE,
  external_id         text          NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 64),
  name                text          NOT NULL CHECK (char_length(name) BETWEEN 1 AND 400),
  status              text          CHECK (status IS NULL OR char_length(status) <= 40),
  effective_status    text          CHECK (effective_status IS NULL OR char_length(effective_status) <= 40),
  optimization_goal   text          CHECK (optimization_goal IS NULL OR char_length(optimization_goal) <= 64),
  daily_budget        numeric(12,2) CHECK (daily_budget IS NULL OR daily_budget >= 0),
  lifetime_budget     numeric(12,2) CHECK (lifetime_budget IS NULL OR lifetime_budget >= 0),
  targeting           jsonb         NOT NULL DEFAULT '{}'::jsonb,
  targeting_summary   text          CHECK (targeting_summary IS NULL OR char_length(targeting_summary) <= 1000),
  start_at            timestamptz,
  stop_at             timestamptz,
  settings_hash       text          CHECK (settings_hash IS NULL OR char_length(settings_hash) <= 64),
  raw                 jsonb         NOT NULL DEFAULT '{}'::jsonb,
  removed_at          timestamptz,
  synced_at           timestamptz   NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ads_adsets_external_key ON ads_adsets (account_id, external_id);
CREATE INDEX IF NOT EXISTS ads_adsets_campaign_idx ON ads_adsets (campaign_id);

CREATE TABLE IF NOT EXISTS ads_ads (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        uuid        NOT NULL REFERENCES ads_accounts(id) ON DELETE CASCADE,
  adset_id          uuid        NOT NULL REFERENCES ads_adsets(id) ON DELETE CASCADE,
  external_id       text        NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 64),
  name              text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 400),
  status            text        CHECK (status IS NULL OR char_length(status) <= 40),
  effective_status  text        CHECK (effective_status IS NULL OR char_length(effective_status) <= 40),
  -- Nadpis, text, obrázek, video, výzva, odkaz, url_tags — jak je vrátí zdroj.
  creative          jsonb       NOT NULL DEFAULT '{}'::jsonb,
  settings_hash     text        CHECK (settings_hash IS NULL OR char_length(settings_hash) <= 64),
  raw               jsonb       NOT NULL DEFAULT '{}'::jsonb,
  removed_at        timestamptz,
  synced_at         timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ads_ads_external_key ON ads_ads (account_id, external_id);
CREATE INDEX IF NOT EXISTS ads_ads_adset_idx ON ads_ads (adset_id);

-- ─── 3. Denní čísla ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ads_insights_daily (
  account_id    uuid          NOT NULL REFERENCES ads_accounts(id) ON DELETE CASCADE,
  level         text          NOT NULL CHECK (level IN ('campaign', 'adset', 'ad')),
  external_id   text          NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 64),
  day           date          NOT NULL,
  spend         numeric(12,2) NOT NULL DEFAULT 0 CHECK (spend >= 0),
  impressions   integer       NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  reach         integer       NOT NULL DEFAULT 0 CHECK (reach >= 0),
  clicks        integer       NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  link_clicks   integer       NOT NULL DEFAULT 0 CHECK (link_clicks >= 0),
  results       integer       NOT NULL DEFAULT 0 CHECK (results >= 0),
  result_type   text          CHECK (result_type IS NULL OR char_length(result_type) <= 64),
  leads         integer       NOT NULL DEFAULT 0 CHECK (leads >= 0),
  frequency     numeric(8,3)  CHECK (frequency IS NULL OR frequency >= 0),
  extra         jsonb         NOT NULL DEFAULT '{}'::jsonb,
  synced_at     timestamptz   NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, level, external_id, day)
);

CREATE INDEX IF NOT EXISTS ads_insights_day_idx ON ads_insights_daily (account_id, level, day);

-- ─── 4. Přiřazení leadu k reklamě (RK02, RK06) ──────────────────────────────
CREATE TABLE IF NOT EXISTS ads_attributions (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      uuid        REFERENCES ads_accounts(id) ON DELETE SET NULL,
  contact_id      uuid        REFERENCES contacts(id) ON DELETE CASCADE,
  client_lead_id  uuid,
  web_lead_id     uuid,
  campaign_ext    text        CHECK (campaign_ext IS NULL OR char_length(campaign_ext) <= 64),
  adset_ext       text        CHECK (adset_ext IS NULL OR char_length(adset_ext) <= 64),
  ad_ext          text        CHECK (ad_ext IS NULL OR char_length(ad_ext) <= 64),
  utm             jsonb       NOT NULL DEFAULT '{}'::jsonb,
  fbclid          text        CHECK (fbclid IS NULL OR char_length(fbclid) <= 500),
  source          text        NOT NULL CHECK (source IN ('lead_form', 'utm', 'manual')),
  external_lead_id text       CHECK (external_lead_id IS NULL OR char_length(external_lead_id) <= 64),
  captured_at     timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ads_attributions_target CHECK (contact_id IS NOT NULL OR client_lead_id IS NOT NULL OR web_lead_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS ads_attributions_contact_idx ON ads_attributions (contact_id);
CREATE INDEX IF NOT EXISTS ads_attributions_campaign_idx ON ads_attributions (account_id, campaign_ext, captured_at);
CREATE UNIQUE INDEX IF NOT EXISTS ads_attributions_external_lead_key ON ads_attributions (external_lead_id) WHERE external_lead_id IS NOT NULL;

-- ─── 5. Deník a poznatky (RK03) ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ads_learnings (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid        REFERENCES ads_accounts(id) ON DELETE CASCADE,
  text        text        NOT NULL CHECK (char_length(text) BETWEEN 1 AND 500),
  evidence    text        CHECK (evidence IS NULL OR char_length(evidence) <= 1000),
  confidence  text        NOT NULL DEFAULT 'once' CHECK (confidence IN ('once', 'repeated')),
  active      boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ads_reviews (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    uuid        REFERENCES ads_accounts(id) ON DELETE CASCADE,
  period_from   date        NOT NULL,
  period_to     date        NOT NULL CHECK (period_to >= period_from),
  source        text        NOT NULL CHECK (source IN ('cloud', 'pasted', 'manual')),
  summary       text        NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 20000),
  context_hash  text        CHECK (context_hash IS NULL OR char_length(context_hash) <= 64),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ads_recommendations (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id         uuid        NOT NULL REFERENCES ads_reviews(id) ON DELETE CASCADE,
  title             text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  reason            text        CHECK (reason IS NULL OR char_length(reason) <= 2000),
  expected_effect   text        CHECK (expected_effect IS NULL OR char_length(expected_effect) <= 500),
  priority          text        NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  target_level      text        CHECK (target_level IS NULL OR target_level IN ('account', 'campaign', 'adset', 'ad')),
  target_ext        text        CHECK (target_ext IS NULL OR char_length(target_ext) <= 64),
  status            text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'done', 'rejected', 'later')),
  reject_reason     text        CHECK (reject_reason IS NULL OR char_length(reject_reason) <= 500),
  decided_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ads_recommendations_status_idx ON ads_recommendations (status, created_at DESC);

CREATE TABLE IF NOT EXISTS ads_changes (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id          uuid        NOT NULL REFERENCES ads_accounts(id) ON DELETE CASCADE,
  level               text        NOT NULL CHECK (level IN ('account', 'campaign', 'adset', 'ad')),
  external_id         text        CHECK (external_id IS NULL OR char_length(external_id) <= 64),
  kind                text        NOT NULL CHECK (kind IN ('status', 'budget', 'bid', 'optimization', 'targeting', 'creative', 'created', 'removed', 'other')),
  before              jsonb,
  after               jsonb,
  source              text        NOT NULL CHECK (source IN ('sync', 'manual', 'meta_activity')),
  why                 text        CHECK (why IS NULL OR char_length(why) <= 1000),
  expected            text        CHECK (expected IS NULL OR char_length(expected) <= 1000),
  detected_at         timestamptz NOT NULL DEFAULT now(),
  review_due          date,
  outcome             text        CHECK (outcome IS NULL OR outcome IN ('worked', 'no_effect', 'worse', 'unclear')),
  outcome_note        text        CHECK (outcome_note IS NULL OR char_length(outcome_note) <= 1000),
  reviewed_at         timestamptz,
  recommendation_id   uuid        REFERENCES ads_recommendations(id) ON DELETE SET NULL,
  learning_id         uuid        REFERENCES ads_learnings(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ads_changes_account_idx ON ads_changes (account_id, detected_at DESC);

-- ─── 7. Upozornění (RK03) ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ads_alerts (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    uuid        NOT NULL REFERENCES ads_accounts(id) ON DELETE CASCADE,
  rule          text        NOT NULL CHECK (char_length(rule) BETWEEN 1 AND 40),
  level         text        NOT NULL CHECK (level IN ('account', 'campaign', 'adset', 'ad', 'lead')),
  external_id   text        NOT NULL DEFAULT '' CHECK (char_length(external_id) <= 64),
  day           date        NOT NULL,
  status        text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  detail        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS ads_alerts_key ON ads_alerts (account_id, rule, level, external_id, day);
CREATE INDEX IF NOT EXISTS ads_alerts_open_idx ON ads_alerts (status) WHERE status = 'open';

-- ─── 8. Nastavení ───────────────────────────────────────────────────────────
ALTER TABLE admin_settings ADD COLUMN IF NOT EXISTS ads_settings jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ─── 9. Práva ───────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      ads_accounts, ads_campaigns, ads_adsets, ads_ads, ads_insights_daily, ads_attributions,
      ads_learnings, ads_reviews, ads_recommendations, ads_changes, ads_alerts
    TO admin_app;
  END IF;
END
$$;
