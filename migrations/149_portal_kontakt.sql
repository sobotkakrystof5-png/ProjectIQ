-- 149 · Kontakt na Kryštofa v klientském prostoru (KP18, R-162)
--
-- Kryštof si v Profilu nastaví, jak ho klienti zastihnou: jméno, telefon,
-- e-mail, WhatsApp a dny a hodiny, kdy je k zastižení. Ukládá se do
-- admin_settings.client_contact (jsonb, tvar hlídá aplikace,
-- lib/client-contact/schema.ts). Do klientského prostoru jde kopie triggerem
-- do jednořádkové tabulky portal.studio.
--
-- Telefon a e-mail dodavatele z faktury se tu nepoužijí (DECISIONS #042 je drží
-- mimo portal.invoices). Kontakt pro klienty je vědomě samostatné nastavení,
-- které Kryštof vyplní, a vidí ho každý přihlášený člen kteréhokoli klienta
-- (DECISIONS #065). Proto RLS pouští čtení jen s nastaveným klientem.
--
-- Závisí na 095 (schéma portal, current_client) a 107 (admin_settings).
-- Idempotentní: druhý běh nic nezmění. Aplikace bez téhle migrace běží dál,
-- jen karta s kontaktem v prostoru chybí a Profil kontakt neuloží.

ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS client_contact jsonb;

CREATE TABLE IF NOT EXISTS portal.studio (
  id         boolean PRIMARY KEY DEFAULT true CHECK (id),
  name       text CHECK (name IS NULL OR char_length(name) <= 80),
  phone      text CHECK (phone IS NULL OR char_length(phone) <= 20),
  email      text CHECK (email IS NULL OR char_length(email) <= 160),
  whatsapp   boolean NOT NULL DEFAULT false,
  hours      jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(hours) = 'array'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE portal.studio ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'portal' AND tablename = 'studio' AND policyname = 'client_read') THEN
    CREATE POLICY client_read ON portal.studio FOR SELECT USING (portal.current_client() IS NOT NULL);
  END IF;
END
$$;

-- Kopie z admin_settings. Neplatný tvar (ne objekt) kontakt z prostoru smaže,
-- texty se ořežou na délky z tabulky, ať zápis v adminu nikdy nespadne na kopii.
CREATE OR REPLACE FUNCTION portal.sync_studio() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  c jsonb := NEW.client_contact;
BEGIN
  IF c IS NULL OR jsonb_typeof(c) <> 'object' THEN
    DELETE FROM portal.studio;
    RETURN NEW;
  END IF;
  INSERT INTO portal.studio (id, name, phone, email, whatsapp, hours, updated_at)
  VALUES (
    true,
    left(nullif(btrim(c ->> 'name'), ''), 80),
    left(nullif(btrim(c ->> 'phone'), ''), 20),
    left(nullif(btrim(c ->> 'email'), ''), 160),
    coalesce(c -> 'whatsapp' = 'true'::jsonb, false),
    CASE WHEN jsonb_typeof(c -> 'hours') = 'array' THEN c -> 'hours' ELSE '[]'::jsonb END,
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    phone = EXCLUDED.phone,
    email = EXCLUDED.email,
    whatsapp = EXCLUDED.whatsapp,
    hours = EXCLUDED.hours,
    updated_at = EXCLUDED.updated_at;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION portal.sync_studio() FROM PUBLIC;

DROP TRIGGER IF EXISTS portal_sync_studio ON public.admin_settings;
CREATE TRIGGER portal_sync_studio
  AFTER INSERT OR UPDATE OF client_contact ON public.admin_settings
  FOR EACH ROW EXECUTE FUNCTION portal.sync_studio();

-- Jednorázové doplnění kopie (při druhém běhu zapíše totéž).
UPDATE public.admin_settings SET client_contact = client_contact;
