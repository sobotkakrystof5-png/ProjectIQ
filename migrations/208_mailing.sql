-- Migrace 208 (R-216): e-mailové vlny z adminu a jejich měření
--
--   mailing_waves     jedna vlna: předmět, text, komu (segmenty) a kdy. Navazující vlna
--                     (`parent_id`) jde jen lidem z předchozí, kteří neklikli a neodpověděli
--   mailing_messages  jeden e-mail jednomu člověku. `token` je v odkazu na odhlášení
--                     a v měřených odkazech, `provider_id` páruje doručení od Resendu
--   mailing_optouts   komu se už nikdy neposílá (odhlášení, ruční zákaz)
--
-- Komu se poslat smí, se nikam nekopíruje: počítá se při spuštění vlny z Hovorů,
-- a AI asistenta (lib/admin/mailing/people.ts). Odběratelům newsletteru píše Ecomail (R-215).
--
-- Jeden admin, bez account_id. Aditivní a idempotentní. Práva pro admin_app (R-165, R-200).

CREATE TABLE IF NOT EXISTS mailing_waves (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id    uuid REFERENCES mailing_waves(id) ON DELETE RESTRICT,
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  subject      text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 150 AND subject !~ '[\r\n]'),
  body         text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
  segments     text[] NOT NULL DEFAULT '{}',
  daily_limit  int NOT NULL DEFAULT 40 CHECK (daily_limit BETWEEN 1 AND 200),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'sending', 'paused', 'done')),
  pause_reason text CHECK (pause_reason IS NULL OR char_length(pause_reason) <= 300),
  send_at      timestamptz,
  started_at   timestamptz,
  finished_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mailing_waves_send_at_check CHECK (status = 'draft' OR send_at IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS mailing_messages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wave_id      uuid NOT NULL REFERENCES mailing_waves(id) ON DELETE CASCADE,
  email        text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  company      text,
  demo_url     text,
  segment      text NOT NULL,
  token        uuid NOT NULL DEFAULT gen_random_uuid(),
  status       text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'skipped')),
  attempts     int NOT NULL DEFAULT 0,
  claimed_at   timestamptz,
  sent_at      timestamptz,
  provider_id  text,
  error        text,
  clicked_at   timestamptz,
  clicks       int NOT NULL DEFAULT 0,
  replied_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mailing_messages_once UNIQUE (wave_id, email)
);

CREATE UNIQUE INDEX IF NOT EXISTS mailing_messages_token_key ON mailing_messages (token);
CREATE INDEX IF NOT EXISTS mailing_messages_email_idx ON mailing_messages (email, sent_at);
CREATE INDEX IF NOT EXISTS mailing_messages_queue_idx ON mailing_messages (created_at) WHERE status IN ('queued', 'sending');
CREATE INDEX IF NOT EXISTS mailing_messages_sent_idx ON mailing_messages (sent_at) WHERE sent_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS mailing_optouts (
  email       text PRIMARY KEY CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  reason      text NOT NULL CHECK (reason IN ('unsubscribed', 'manual')),
  -- Ze které zprávy se odhlásil. Bez cizího klíče: zákaz musí přežít smazání zprávy.
  message_id  uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON mailing_waves, mailing_messages, mailing_optouts TO admin_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON mailing_waves, mailing_messages, mailing_optouts FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON mailing_waves, mailing_messages, mailing_optouts FROM authenticated';
  END IF;
END
$$;
