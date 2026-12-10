-- Migrace 178: „Poslat ukázku znovu" u firmy od AI asistenta (2026-12-10)
--
-- E-mail s ukázkou webu posílá Growth OS. Někdy neodejde nebo nedorazí, a pak
-- ho Kryštof pošle znovu z detailu firmy v adminu (z krystof@vizeon.cz přes
-- Resend). Každé takové odeslání je jeden řádek: kdy, na jakou adresu, jaký
-- odkaz a id e-mailu od Resendu, podle kterého webhook zapíše doručení
-- (`email_deliveries`, R-146).
--
-- Vlastní tabulka, ne sloupec v `outreach_leads`: ty řádky přepisuje snímek
-- z Growth OS. Smazání firmy (i výmaz kontaktu na žádost, migrace 156) smaže
-- i její odeslání.
--
-- Aditivní a idempotentní. Bez tabulky e-mail odejde, jen se nezapíše.

CREATE TABLE IF NOT EXISTS outreach_demo_resends (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  outreach_lead_id  uuid        NOT NULL REFERENCES outreach_leads (id) ON DELETE CASCADE,
  demo_url          text        NOT NULL CHECK (demo_url LIKE 'https://navrhy.vizeon.cz/%' AND char_length(demo_url) <= 300),
  to_email          text        NOT NULL CHECK (char_length(to_email) BETWEEN 3 AND 254),
  subject           text        NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
  provider_id       text        CHECK (provider_id IS NULL OR char_length(provider_id) <= 100),
  sent_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS outreach_demo_resends_lead_idx
  ON outreach_demo_resends (outreach_lead_id, sent_at DESC);

CREATE INDEX IF NOT EXISTS outreach_demo_resends_provider_idx
  ON outreach_demo_resends (provider_id) WHERE provider_id IS NOT NULL;

COMMENT ON TABLE outreach_demo_resends IS
  'AI asistent: ukázka webu poslaná znovu z adminu (kdy, komu, id e-mailu od Resendu pro doručení).';

-- Práva pro roli adminu bez DDL (R-165).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, DELETE ON outreach_demo_resends TO admin_app;
  END IF;
END
$$;
