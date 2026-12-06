-- Migrace 169: je klient (kontakt) plátce DPH?
--
-- Navazuje na 168. Kryštof chce plátce a neplátce označit u klienta, ne jen
-- u faktury, a aby se to propsalo do přehledů samo (R-182).
--
-- 1. `contacts.vat_payer` — true = plátce, false = neplátce, NULL = nevíme.
--    U sloučených kontaktů platí hodnota cílového kontaktu.
-- 2. Trigger `trg_admin_invoice_vat_contact` — nová faktura (a koncept, kterému
--    se změní zakázka nebo IČO) převezme zařazení z kontaktu: přes zakázku
--    (`projects.contact_id`), jinak podle stejného IČO. Ruční volba a údaj
--    z rejstříku na faktuře mají přednost, trigger je nepřepíše.
--
-- Zápis z obrazovky kontaktu přepíše i faktury toho klienta (aplikace, ne
-- trigger), zápis z detailu faktury zase kontakt — oba směry jako R-153.
-- Aditivní a idempotentní, starý build sloupec nečte.

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS vat_payer boolean;

CREATE OR REPLACE FUNCTION admin_invoice_vat_from_contact() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v boolean;
  v_ico text := NULLIF(regexp_replace(COALESCE(NEW.client_ico, ''), '\s', '', 'g'), '');
BEGIN
  IF NEW.client_vat_payer IS NOT NULL OR NEW.client_vat_source IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.project_id IS NOT NULL THEN
    SELECT COALESCE(t.vat_payer, c.vat_payer) INTO v
    FROM projects p
    JOIN contacts c ON c.id = p.contact_id
    LEFT JOIN contacts t ON t.id = c.merged_into
    WHERE p.id = NEW.project_id;
  END IF;

  IF v IS NULL AND v_ico IS NOT NULL THEN
    SELECT c.vat_payer INTO v
    FROM contacts c
    WHERE c.merged_into IS NULL
      AND c.vat_payer IS NOT NULL
      AND regexp_replace(COALESCE(c.ico, ''), '\s', '', 'g') = v_ico
    ORDER BY c.updated_at DESC NULLS LAST
    LIMIT 1;
  END IF;

  IF v IS NOT NULL THEN
    NEW.client_vat_payer := v;
    NEW.client_vat_source := 'rucne';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_admin_invoice_vat_contact ON invoices;
CREATE TRIGGER trg_admin_invoice_vat_contact
  BEFORE INSERT OR UPDATE OF project_id, client_ico ON invoices
  FOR EACH ROW EXECUTE FUNCTION admin_invoice_vat_from_contact();

-- Běh pod rolí admin_app (R-165): sloupec dědí práva tabulky, funkce
-- výchozí EXECUTE ze `scripts/admin-grants.sql`. Pojistka pro případ, že
-- výchozí práva na databázi chybí.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT EXECUTE ON FUNCTION admin_invoice_vat_from_contact() TO admin_app;
  END IF;
END $$;
