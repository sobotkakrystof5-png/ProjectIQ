-- Migrace 180: připomínka splatnosti faktury den předem (R-194)
--
-- Den před splatností dostane klient sám e-mail s fakturou v příloze.
-- Posílá denní cron `/api/cron/invoice-reminders` dopoledne; zaplacená,
-- stornovaná nebo vypnutá faktura nedostane nic.
--
-- 1. `admin_settings.invoice_reminders` — vypínač a text připomínky
--    ({ enabled, template: { subject, body } | null }). Bez záznamu platí
--    „zapnuto" a výchozí text.
-- 2. `invoices.reminders_off` — „Nepřipomínat" u jedné faktury. Trigger
--    `admin_invoice_locked` sloupec nehlídá (není to náležitost dokladu),
--    takže jde přepnout i u vystavené faktury.
-- 3. `invoice_reminders` — jedna připomínka na fakturu a splatnost.
--    UNIQUE (invoice_id, kind, due_on) drží „nejvýš jednou": dva souběžné
--    běhy cronu stejnou připomínku nezaberou dvakrát. Posunutá splatnost
--    (nová faktura po opravě) má vlastní řádek.
--    `provider_id` je id e-mailu od Resendu; stav doručení zapisuje webhook
--    do `email_deliveries` (R-146), bez cizího klíče jako u faktur (170).
--
-- Aditivní a idempotentní, starý build nové sloupce ani tabulku nečte.

ALTER TABLE admin_settings ADD COLUMN IF NOT EXISTS invoice_reminders jsonb;

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS reminders_off boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS invoice_reminders (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id  uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  kind        text NOT NULL DEFAULT 'before_due',
  -- Splatnost, ke které připomínka patří (snímek v okamžiku odeslání).
  due_on      date NOT NULL,
  -- sending = zabraná během běhu; sent = Resend e-mail převzal;
  -- failed = nepovedlo se, další běh to zkusí znovu (nejvýš 3 pokusy);
  -- unknown = běh spadl uprostřed odesílání, nevíme, jestli e-mail odešel,
  -- a znovu se proto neposílá sám.
  status      text NOT NULL DEFAULT 'sending',
  attempts    integer NOT NULL DEFAULT 1,
  to_email    text,
  subject     text,
  provider_id text,
  error       text,
  started_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoice_reminders_kind_check') THEN
    ALTER TABLE invoice_reminders ADD CONSTRAINT invoice_reminders_kind_check
      CHECK (kind IN ('before_due'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoice_reminders_status_check') THEN
    ALTER TABLE invoice_reminders ADD CONSTRAINT invoice_reminders_status_check
      CHECK (status IN ('sending', 'sent', 'failed', 'unknown'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoice_reminders_attempts_check') THEN
    ALTER TABLE invoice_reminders ADD CONSTRAINT invoice_reminders_attempts_check
      CHECK (attempts BETWEEN 1 AND 10);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoice_reminders_provider_id_check') THEN
    ALTER TABLE invoice_reminders ADD CONSTRAINT invoice_reminders_provider_id_check
      CHECK (provider_id IS NULL OR provider_id ~ '^[A-Za-z0-9-]{1,100}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoice_reminders_text_check') THEN
    ALTER TABLE invoice_reminders ADD CONSTRAINT invoice_reminders_text_check
      CHECK (
        (to_email IS NULL OR length(to_email) <= 254)
        AND (subject IS NULL OR length(subject) <= 200)
        AND (error IS NULL OR length(error) <= 500)
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS invoice_reminders_once_key
  ON invoice_reminders (invoice_id, kind, due_on);

-- Výpis odeslaných v záložce Připomínky (nejnovější nahoře).
CREATE INDEX IF NOT EXISTS invoice_reminders_started_idx
  ON invoice_reminders (started_at DESC);

-- Webhook Resendu hledá připomínku podle id e-mailu.
CREATE INDEX IF NOT EXISTS invoice_reminders_provider_id_idx
  ON invoice_reminders (provider_id) WHERE provider_id IS NOT NULL;

COMMENT ON TABLE invoice_reminders IS
  'Připomínky splatnosti faktur den předem (R-194, migrace 180). Jedna na fakturu a splatnost.';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON invoice_reminders TO admin_app;
  END IF;
END $$;
