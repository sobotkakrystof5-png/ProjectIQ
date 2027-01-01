-- Migrace 214 (R-220): souhlas s obchodními e-maily
--
--   mailing_consents              kdo smí dostávat e-maily z vln a čím to doložíme. Vázané na
--                                 adresu, ne na kontakt: souhlas platí pro e-mail, který člověk dal.
--                                   basis 'consent'  výslovný souhlas (§ 7 odst. 2 zákona 480/2004 Sb.):
--                                                    na co jsme se ptali a co odpověděl
--                                   basis 'client'   klient (§ 7 odst. 3): `answer` říká, jak mohl
--                                                    nabídky odmítnout, když nám e-mail dával
--   mailing_messages.consent_id   na základě kterého záznamu e-mail odešel
--
-- Bez platného záznamu vlna nikomu nic nepošle (lib/admin/mailing/people.ts). Nic se
-- nedoplňuje zpětně: souhlas, který nikdo nezapsal, neumíme doložit.
--
-- Jeden admin, bez account_id. Aditivní a idempotentní. Práva pro admin_app (R-165, R-200).

CREATE TABLE IF NOT EXISTS mailing_consents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email       text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  basis       text NOT NULL CHECK (basis IN ('consent', 'client')),
  source      text NOT NULL CHECK (source IN ('call', 'meeting', 'message', 'form')),
  given_at    timestamptz NOT NULL,
  question    text CHECK (char_length(question) BETWEEN 1 AND 1000),
  answer      text NOT NULL CHECK (char_length(answer) BETWEEN 1 AND 2000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz,
  CONSTRAINT mailing_consents_consent_has_question CHECK (basis = 'client' OR question IS NOT NULL)
);

-- Platný je nejvýš jeden, odvolané zůstávají jako historie.
CREATE UNIQUE INDEX IF NOT EXISTS mailing_consents_active_key ON mailing_consents (email) WHERE revoked_at IS NULL;

ALTER TABLE mailing_messages ADD COLUMN IF NOT EXISTS consent_id uuid REFERENCES mailing_consents(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS mailing_messages_consent_idx ON mailing_messages (consent_id) WHERE consent_id IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON mailing_consents TO admin_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON mailing_consents FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON mailing_consents FROM authenticated';
  END IF;
END
$$;
