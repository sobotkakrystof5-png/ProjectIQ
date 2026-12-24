-- Migrace 207 (R-215): odběratelé newsletteru z vizeon.cz
--
-- Člověk se na webu přihlásí, potvrdí to z e-mailu a teprve pak ho web pošle sem
-- (POST /api/public/vizeon-newsletter). Řádek nese důkaz souhlasu: znění, verzi, kdy si
-- o newsletter řekl a kdy to potvrdil. Do databáze se nikdo nedostane bez potvrzení.
--
--   call_promised    prvních 30 odběratelů má slíbených 20 minut hovoru o svém webu
--   call_done_at     hovor proběhl mimo kalendář (ručně). Domluvený termín se neukládá,
--                    čte se z hostů schůzek podle e-mailu, takže přesun i zrušení sedí samy
--   consent_history  dřívější souhlasy, když se člověk přihlásí znovu
--   unsubscribed_at  odhlášení; záznam o souhlasu zůstává 3 roky, pak ho smaže
--                    cron client-retention (lib/admin/newsletter/store.ts)
--
-- Vazba na kontakt není: člověk nemusí být kontakt, výmaz a export kontaktu berou
-- odběratele podle e-mailu (lib/admin/contact-gdpr.ts).
--
-- Jeden admin, bez account_id. Aditivní a idempotentní. Práva pro admin_app (R-165, R-200).

CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email            text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  website          text CHECK (website IS NULL OR char_length(website) BETWEEN 1 AND 300),
  source           text NOT NULL CHECK (source ~ '^[a-z0-9-]{1,40}$'),
  call_promised    boolean NOT NULL DEFAULT false,
  call_done_at     timestamptz,
  consent_version  text NOT NULL CHECK (char_length(consent_version) BETWEEN 1 AND 40),
  consent_text     text NOT NULL CHECK (char_length(consent_text) BETWEEN 1 AND 2000),
  requested_at     timestamptz NOT NULL,
  confirmed_at     timestamptz NOT NULL,
  consent_history  jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(consent_history) = 'array'),
  unsubscribed_at  timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT newsletter_subscribers_order_check CHECK (confirmed_at >= requested_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS newsletter_subscribers_email_key ON newsletter_subscribers (email);
CREATE INDEX IF NOT EXISTS newsletter_subscribers_confirmed_idx ON newsletter_subscribers (confirmed_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON newsletter_subscribers TO admin_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON newsletter_subscribers FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON newsletter_subscribers FROM authenticated';
  END IF;
END
$$;
