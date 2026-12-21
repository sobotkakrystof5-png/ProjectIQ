-- Migrace 191: zprávy o schůzce odeslané přes WhatsApp Business API (R-209, 2026-12-21)
--
-- Kryštof v panelu schůzky schválí hotovou zprávu (šablonu v Metě) a admin ji
-- pošle přes Cloud API. Každé odeslání je jeden řádek: ke které schůzce
-- a hostovi, jaká zpráva, kdy, id zprávy od Mety a jestli ji Meta přijala.
-- Slouží k nápisu „Odesláno přes WhatsApp" u hosta a jako pojistka proti
-- dvojímu odeslání stejné zprávy.
--
-- Telefon ani text se neukládají (text je šablona, telefon je u hosta).
-- Smazání schůzky nebo hosta řádek ponechá bez vazby; zrušení schůzky se
-- zapisuje bez vazby rovnou (schůzka už neexistuje).
--
-- Aditivní a idempotentní. Bez tabulky zpráva odejde, jen se nezapíše.

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id    uuid        REFERENCES calendar_events (id) ON DELETE SET NULL,
  guest_id    uuid        REFERENCES meeting_guests (id) ON DELETE SET NULL,
  kind        text        NOT NULL CHECK (kind IN ('invite', 'h24', 'soon', 'moved', 'cancelled')),
  template    text        NOT NULL CHECK (char_length(template) BETWEEN 1 AND 100),
  status      text        NOT NULL CHECK (status IN ('sent', 'failed')),
  provider_id text        CHECK (provider_id IS NULL OR char_length(provider_id) <= 200),
  error       text        CHECK (error IS NULL OR char_length(error) <= 300),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS whatsapp_messages_guest_idx
  ON whatsapp_messages (guest_id, created_at DESC) WHERE guest_id IS NOT NULL;

COMMENT ON TABLE whatsapp_messages IS
  'Zprávy o schůzce poslané přes WhatsApp Business API po schválení v adminu (R-209); bez telefonu a textu.';

-- Výchozí práva v Supabase by roli adminu daly i UPDATE a DELETE; stačí číst a zapisovat.
REVOKE ALL ON whatsapp_messages FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON whatsapp_messages FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON whatsapp_messages FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    EXECUTE 'REVOKE ALL ON whatsapp_messages FROM admin_app';
    EXECUTE 'GRANT SELECT, INSERT ON whatsapp_messages TO admin_app';
  END IF;
END
$$;
