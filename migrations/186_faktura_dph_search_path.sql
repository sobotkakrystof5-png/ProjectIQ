-- Migrace 186: vystavení faktury se zakázkou nebo s IČO znovu funguje.
--
-- Trigger z migrace 169 (`admin_invoice_vat_from_contact`, R-182) čte tabulky
-- `projects` a `contacts` bez schématu. Faktury ale vystavuje funkce
-- `admin_invoice_issue` (migrace 107/160) s `SET search_path = pg_catalog,
-- pg_temp`, a ta cesta platí i pro triggery spuštěné jejím INSERTem. Trigger
-- pak padal na `relation "projects" does not exist` a aplikace ukázala jen
-- „Fakturu se nepodařilo vystavit". Týkalo se to každé faktury se zakázkou
-- nebo s IČO odběratele od nasazení 169 (2026-12-06).
--
-- Oprava: tabulky se schématem a funkce s vlastní cestou, aby nezáležela na
-- tom, kdo INSERT spustí. Chování triggeru je jinak stejné jako v 169.
-- Idempotentní.

CREATE OR REPLACE FUNCTION public.admin_invoice_vat_from_contact() RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
DECLARE
  v boolean;
  v_ico text := NULLIF(regexp_replace(COALESCE(NEW.client_ico, ''), '\s', '', 'g'), '');
BEGIN
  IF NEW.client_vat_payer IS NOT NULL OR NEW.client_vat_source IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.project_id IS NOT NULL THEN
    SELECT COALESCE(t.vat_payer, c.vat_payer) INTO v
    FROM public.projects p
    JOIN public.contacts c ON c.id = p.contact_id
    LEFT JOIN public.contacts t ON t.id = c.merged_into
    WHERE p.id = NEW.project_id;
  END IF;

  IF v IS NULL AND v_ico IS NOT NULL THEN
    SELECT c.vat_payer INTO v
    FROM public.contacts c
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

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT EXECUTE ON FUNCTION public.admin_invoice_vat_from_contact() TO admin_app;
  END IF;
END $$;
