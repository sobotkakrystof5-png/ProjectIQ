-- Migrace 147: zdroj účtu Workspace a podle něj délka zkušební doby (SP02, R-134, R-163)
--
-- Účet ví, odkud přišel:
--   self        registrace z landing page (14 dní zdarma),
--   web_client  klient webu pozvaný z adminu (30 dní, R-134),
--   pilot       pilotní klient pozvaný z adminu (30 dní, R-163).
-- Délku zkušební doby počítá jediné místo v kódu (lib/ws/billing.ts, trialDaysFor).
--
-- Zdroj zapisuje jen server při založení účtu (pozvání z adminu). Aplikační role
-- ws_app ho po založení změnit nesmí — hlídá to trigger, ať se delší zkušební
-- doba nedá získat ani chybou v kódu Workspace.
--
-- Idempotentní: ADD COLUMN IF NOT EXISTS, DROP CONSTRAINT/TRIGGER IF EXISTS.

ALTER TABLE ws.accounts ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'self';

ALTER TABLE ws.accounts DROP CONSTRAINT IF EXISTS accounts_origin_check;
ALTER TABLE ws.accounts ADD CONSTRAINT accounts_origin_check
  CHECK (origin IN ('self', 'web_client', 'pilot'));

COMMENT ON COLUMN ws.accounts.origin IS
  'Zdroj účtu: self (registrace, 14 dní), web_client (klient webu, 30 dní), pilot (30 dní). Mění jen admin.';

CREATE OR REPLACE FUNCTION ws.accounts_origin_guard()
RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.origin IS DISTINCT FROM OLD.origin AND current_user = 'ws_app' THEN
    RAISE EXCEPTION 'Zdroj účtu může změnit jen admin' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_accounts_origin_guard ON ws.accounts;
CREATE TRIGGER trg_accounts_origin_guard
  BEFORE UPDATE OF origin ON ws.accounts
  FOR EACH ROW EXECUTE FUNCTION ws.accounts_origin_guard();
