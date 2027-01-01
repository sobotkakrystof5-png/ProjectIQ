-- Migrace 215 (R-222): kontakty převedené do Newsletteru
--
--   newsletter_contacts                        koho Kryštof převedl z Kontaktů, Hovorů nebo od AI
--                                              asistenta. Jen vazba: kontakt zůstává v Kontaktech
--                                              a jméno i e-mail se čtou odtamtud
--   newsletter_subscribers.mailing_consent_id  zapsaný souhlas (R-220), na kterém odběr stojí.
--                                              U přihlášených z webu prázdné
--
-- Řádek v newsletter_contacts neznamená, že člověk něco dostává. Odběratelem se stane, až když
-- má jeho adresa platný záznam v mailing_consents (lib/admin/newsletter/contacts.ts). Do té doby
-- je v pohledu „Čekají na souhlas" a do Ecomailu se nedostane.
--
-- Trigger: zmizí-li nebo se odvolá souhlas, zmizí i odběr, který na něm stojí, a zařadí se
-- k výmazu v Ecomailu. Doklad zůstává v mailing_consents. Odhlášeného a toho, kdo se mezitím
-- přihlásil sám na webu (má vlastní souhlas), se netýká.
--
-- Potřebuje 209 a 214. Aditivní a idempotentní. Práva pro admin_app (R-165, R-200).

CREATE TABLE IF NOT EXISTS newsletter_contacts (
  contact_id  uuid PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,
  source      text NOT NULL CHECK (source IN ('kontakty', 'hovory', 'ai-asistent')),
  added_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE newsletter_subscribers
  ADD COLUMN IF NOT EXISTS mailing_consent_id uuid REFERENCES mailing_consents(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS newsletter_subscribers_consent_idx ON newsletter_subscribers (mailing_consent_id) WHERE mailing_consent_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.newsletter_consent_ended()
RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  WITH gone AS (
    DELETE FROM newsletter_subscribers
     WHERE mailing_consent_id = OLD.id AND consent_version = 'zapsany-souhlas' AND unsubscribed_at IS NULL
    RETURNING email, ecomail_synced_at)
  INSERT INTO newsletter_ecomail_erase (email)
  SELECT email FROM gone WHERE ecomail_synced_at IS NOT NULL ON CONFLICT (email) DO NOTHING;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;

DROP TRIGGER IF EXISTS newsletter_consent_revoked ON mailing_consents;
CREATE TRIGGER newsletter_consent_revoked AFTER UPDATE OF revoked_at ON mailing_consents
  FOR EACH ROW WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL)
  EXECUTE FUNCTION public.newsletter_consent_ended();

DROP TRIGGER IF EXISTS newsletter_consent_deleted ON mailing_consents;
CREATE TRIGGER newsletter_consent_deleted BEFORE DELETE ON mailing_consents
  FOR EACH ROW EXECUTE FUNCTION public.newsletter_consent_ended();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON newsletter_contacts TO admin_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON newsletter_contacts FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON newsletter_contacts FROM authenticated';
  END IF;
END
$$;
