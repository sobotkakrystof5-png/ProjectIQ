-- Migrace 209 (R-217): newsletter napojený na Ecomail
--
--   newsletter_subscribers    stav předání do Ecomailu, odkud přišlo odhlášení,
--                             komu e-mail trvale nedochází
--   newsletter_sends          rozesílky a automatizace z Ecomailu se statistikami
--   newsletter_events         co kdo s e-mailem udělal (přišel, otevřel, klikl,
--                             odhlásil se…). Bez IP adresy a zařízení: Ecomail je
--                             zná, my je nepotřebujeme a nebereme
--   newsletter_ecomail_erase  fronta výmazů: koho jsme smazali tady a Ecomail to
--                             ještě nepotvrdil. Řádek po potvrzení zmizí
--   admin_settings.newsletter_settings  seznam v Ecomailu, do kterého se posílá
--
-- Rozesílá se v Ecomailu, tady se nic neposílá. Aditivní a idempotentní.
-- Práva pro admin_app (R-165, R-200).

ALTER TABLE newsletter_subscribers
  ADD COLUMN IF NOT EXISTS ecomail_state text NOT NULL DEFAULT 'pending' CHECK (ecomail_state IN ('pending', 'synced', 'error')),
  ADD COLUMN IF NOT EXISTS ecomail_error text CHECK (ecomail_error IS NULL OR char_length(ecomail_error) <= 300),
  ADD COLUMN IF NOT EXISTS ecomail_attempts int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ecomail_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS unsubscribed_via text CHECK (unsubscribed_via IS NULL OR unsubscribed_via IN ('admin', 'ecomail', 'spam')),
  ADD COLUMN IF NOT EXISTS undeliverable_at timestamptz;

CREATE INDEX IF NOT EXISTS newsletter_subscribers_ecomail_idx ON newsletter_subscribers (updated_at) WHERE ecomail_state <> 'synced';

CREATE TABLE IF NOT EXISTS newsletter_sends (
  kind         text NOT NULL CHECK (kind IN ('campaign', 'automation')),
  ecomail_id   bigint NOT NULL,
  title        text NOT NULL CHECK (char_length(title) <= 300),
  subject      text CHECK (subject IS NULL OR char_length(subject) <= 300),
  sent_at      timestamptz,
  recipients   int NOT NULL DEFAULT 0,
  delivered    int NOT NULL DEFAULT 0,
  opened       int NOT NULL DEFAULT 0,
  clicked      int NOT NULL DEFAULT 0,
  bounced      int NOT NULL DEFAULT 0,
  unsubscribed int NOT NULL DEFAULT 0,
  spam         int NOT NULL DEFAULT 0,
  -- Celá odpověď Ecomailu, ať jde později ukázat i to, co teď nečteme.
  stats        jsonb NOT NULL DEFAULT '{}'::jsonb,
  archive_url  text CHECK (archive_url IS NULL OR archive_url ~ '^https://'),
  -- Kolik řádků záznamu po lidech už je přečtených (jen rozesílky).
  log_seen     int NOT NULL DEFAULT 0,
  synced_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ecomail_id)
);

CREATE INDEX IF NOT EXISTS newsletter_sends_sent_idx ON newsletter_sends (sent_at DESC);

CREATE TABLE IF NOT EXISTS newsletter_events (
  -- `c:<id záznamu v Ecomailu>` u rozesílky, u automatizace otisk (Ecomail id nevrací).
  event_key     text PRIMARY KEY CHECK (char_length(event_key) <= 80),
  subscriber_id uuid NOT NULL REFERENCES newsletter_subscribers(id) ON DELETE CASCADE,
  kind          text NOT NULL,
  ecomail_id    bigint NOT NULL,
  type          text NOT NULL CHECK (type IN ('send', 'open', 'click', 'soft_bounce', 'hard_bounce', 'unsub', 'spam')),
  url           text CHECK (url IS NULL OR char_length(url) <= 1000),
  occurred_at   timestamptz NOT NULL,
  FOREIGN KEY (kind, ecomail_id) REFERENCES newsletter_sends(kind, ecomail_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS newsletter_events_subscriber_idx ON newsletter_events (subscriber_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS newsletter_events_send_idx ON newsletter_events (kind, ecomail_id, type);

CREATE TABLE IF NOT EXISTS newsletter_ecomail_erase (
  email      text PRIMARY KEY CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  queued_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE admin_settings ADD COLUMN IF NOT EXISTS newsletter_settings jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON newsletter_sends, newsletter_events, newsletter_ecomail_erase TO admin_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON newsletter_sends, newsletter_events, newsletter_ecomail_erase FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON newsletter_sends, newsletter_events, newsletter_ecomail_erase FROM authenticated';
  END IF;
END
$$;
