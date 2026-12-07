-- Migrace 170: doručení faktury podle webhooku Resendu (R-146)
--
-- Faktura odchází z krystof@vizeon.cz přes Resend. Dosud jsme věděli jen,
-- že ji Resend převzal (`sent_at`). Teď se u faktury uloží id e-mailu
-- od Resendu a webhook `/api/resend/vizeon` podle něj zapíše do
-- `email_deliveries`, jestli dorazila, zdržuje se, nebo se vrátila.
-- Detail i výpis faktur pak ukážou stav a nedoručená faktura přijde do zvonku.
--
-- Stejně jako u pozvánek (migrace 135) bez cizího klíče: událost z webhooku
-- může přijít dřív, než se id u faktury zapíše.
--
-- Trigger `admin_invoice_locked` sloupec nehlídá (je to stav odeslání, ne
-- obsah dokladu), takže jde zapsat i u vystavené faktury. Práva `admin_app`
-- platí na celou tabulku. Aditivní a idempotentní, starý build sloupec nečte.

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS sent_provider_id text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_sent_provider_id_check') THEN
    ALTER TABLE invoices ADD CONSTRAINT invoices_sent_provider_id_check
      CHECK (sent_provider_id IS NULL OR sent_provider_id ~ '^[A-Za-z0-9-]{1,100}$');
  END IF;
END $$;

-- Webhook hledá fakturu podle id e-mailu.
CREATE INDEX IF NOT EXISTS invoices_sent_provider_id_idx
  ON invoices (sent_provider_id) WHERE sent_provider_id IS NOT NULL;

COMMENT ON COLUMN invoices.sent_provider_id IS
  'Id posledního e-mailu s fakturou od Resendu; stav doručení je v email_deliveries (R-146, migrace 170).';
