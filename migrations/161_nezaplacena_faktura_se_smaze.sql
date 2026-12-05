-- Migrace 161: nezaplacenou vystavenou fakturu jde smazat (R-178)
--
-- Migrace 108 zakázala smazat jakýkoli doklad z vlastní řady (`number_seq`),
-- aby v číslech nevznikla díra. Kryštof 2026-12-01 chce u faktur, které ještě
-- nejsou zaplacené, i možnost fakturu úplně odstranit (např. omylem vystavená,
-- nahrazená opravou). Zaplacená faktura je v přiznané linii a v daních,
-- ta se dál nemaže — opravuje se stornem a novou fakturou.
--
-- Číslo: když je smazaná faktura poslední v roce a nikomu neodešla, admin
-- vrátí počítadlo o jedna a číslo dostane další faktura (bez díry). Jinak
-- číslo v řadě zůstane vynechané. To dělá server action, ne trigger.
--
-- Stornovaná faktura má `paid_on` NULL (storno platbu ruší), takže jde smazat taky.
-- Archivu (`number_seq IS NULL`) se nic nemění.
--
-- Idempotentní (CREATE OR REPLACE), bez změny dat. Starý build funguje dál
-- (vystavenou fakturu mazat nenabízí).
--
-- Aplikovaná na produkci: ne.

CREATE OR REPLACE FUNCTION admin_invoice_undeletable() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF OLD.number_seq IS NOT NULL AND OLD.paid_on IS NOT NULL THEN
    RAISE EXCEPTION 'admin_invoice_undeletable' USING ERRCODE = '23514';
  END IF;
  RETURN OLD;
END
$$;

DROP TRIGGER IF EXISTS trg_admin_invoice_undeletable ON invoices;
CREATE TRIGGER trg_admin_invoice_undeletable
  BEFORE DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION admin_invoice_undeletable();

REVOKE ALL ON FUNCTION admin_invoice_undeletable() FROM PUBLIC;

-- Kontrola po spuštění:
--   SELECT prosrc LIKE '%OLD.paid_on IS NOT NULL%' FROM pg_proc WHERE proname = 'admin_invoice_undeletable';  -- true
