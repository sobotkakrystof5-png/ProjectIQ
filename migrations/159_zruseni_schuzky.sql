-- Migrace 159: zpráva klientovi o zrušení schůzky přes frontu odložených zpráv
--
-- Zrušená schůzka z kalendáře (smazání s volbou „Dát klientovi vědět") čeká
-- na „Zpět" a pak pošle klientovi e-mail se souborem do kalendáře a SMS.
-- Záměr jde do `admin_deferred` (migrace 158) jako nový druh
-- `meeting_cancel_notice`. Údaje klienta nese jen zašifrovaná kopie v payloadu
-- (`sealed`), která se po doručení z řádku smaže, stejně jako u pozvánky.
--
-- Aditivní a idempotentní. Bez ní kód posílá zprávu postaru z `after()`.
-- Bez migrace 158 nedělá nic.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'admin_deferred' AND relkind = 'r') THEN
    ALTER TABLE admin_deferred DROP CONSTRAINT IF EXISTS admin_deferred_kind_check;
    ALTER TABLE admin_deferred ADD CONSTRAINT admin_deferred_kind_check CHECK (kind IN (
      'project_email', 'survey_request', 'invoice_draft_done',
      'detractor_alert', 'phase_email', 'portal_invite', 'google_event_delete',
      'meeting_cancel_notice'
    ));
  END IF;
END
$$;
