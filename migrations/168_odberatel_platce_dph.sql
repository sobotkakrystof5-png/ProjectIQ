-- Migrace 168: je odběratel faktury plátce DPH?
--
-- Kryštof chce v Fakturách odlišit klienty, kteří jsou plátci DPH, od neplátců
-- a vidět, kolik jich je a kolik u kterých vydělal.
--
-- 1. `invoices.client_vat_payer` — true = plátce, false = neplátce, NULL = zatím
--    nevíme. Platí pro odběratele v době faktury (registrace se může změnit).
-- 2. `invoices.client_vat_source` — odkud to víme: `rejstrik` (ARES),
--    `rucne` (Kryštof v detailu faktury) nebo `nenalezeno` (IČO v rejstříku
--    není). Rejstřík se na fakturu s vyplněným zdrojem znovu neptá a ruční
--    volbu nepřepíše.
--
-- Faktura bez IČO i DIČ se v aplikaci počítá jako neplátce (soukromá osoba),
-- aniž by se sem cokoli zapisovalo; ruční volba má vždy přednost.
--
-- Trigger `admin_invoice_locked` tyhle sloupce nehlídá: je to zařazení klienta,
-- ne obsah vystaveného dokladu, takže jde opravit i u vystavené faktury.
-- Aditivní a idempotentní, starý build sloupce nečte.

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS client_vat_payer boolean;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS client_vat_source text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_client_vat_source_check') THEN
    ALTER TABLE invoices ADD CONSTRAINT invoices_client_vat_source_check
      CHECK (client_vat_source IS NULL OR client_vat_source IN ('rejstrik', 'rucne', 'nenalezeno'));
  END IF;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Doplnění z rejstříku vybírá jen faktury, které ještě nikdo neověřil.
CREATE INDEX IF NOT EXISTS invoices_client_vat_pending_idx
  ON invoices (client_ico)
  WHERE client_vat_payer IS NULL AND client_vat_source IS NULL AND client_ico IS NOT NULL;
