-- Migrace 158: fronta odložených zpráv kvůli „Zpět" (plán Z6, audit K1)
--
-- Několik akcí adminu (změna stavu zakázky, uzavření, hotová etapa, pozvánka
-- do klientského prostoru, nízká známka v dotazníku, smazání schůzky v Googlu)
-- čeká 10–23 s na „Zpět" a teprve pak pošle e-mail nebo upozornění. Dosud se
-- čekalo jen v `after()` v paměti funkce: když funkce skončila dřív, zpráva
-- neodešla nikdy a nikdo se to nedozvěděl.
--
-- Od teď akce nejdřív zapíše záměr sem (`send_after` = teď + odklad).
-- `after()` po odkladu zkusí řádek zabrat a doručit, a když nedoběhne,
-- doručí ho minutový spouštěč `/api/cron/meeting-reminders` (pg_cron v
-- Supabase, R-137). „Zpět" záměr zruší (`cancelled`) a doručení si navíc
-- před odesláním přečte stav z databáze znovu.
--
-- Stav: `pending` → `sending` jedním UPDATE (zábor, dvakrát neodejde) →
-- `sent` / `cancelled` (už nebylo co poslat) / `failed` (3 pokusy, nebo se
-- odesílání přerušilo — znovu se naslepo neposílá).
--
-- `payload` nese jen id a příznaky, žádné osobní údaje. Výjimka je pozvánka
-- do prostoru: její odkaz s kódem je zašifrovaný (`GOOGLE_TOKEN_KEY`) a po
-- doručení se z řádku smaže. Hotové řádky maže denní cron po 30 dnech.
--
-- Aditivní a idempotentní, smí jít před nasazením i po něm. Bez ní kód jede
-- postaru (odklad jen v paměti).

CREATE TABLE IF NOT EXISTS admin_deferred (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text        NOT NULL CHECK (kind IN (
                            'project_email', 'survey_request', 'invoice_draft_done',
                            'detractor_alert', 'phase_email', 'portal_invite', 'google_event_delete'
                          )),
  -- Čeho se záměr týká (zakázka, odpověď v dotazníku, událost v kalendáři).
  ref_id      uuid        NOT NULL,
  -- Klíč proti zdvojení: dva čekající záměry se stejným klíčem nevzniknou,
  -- druhý jen posune čas a přepíše payload.
  dedupe_key  text        NOT NULL CHECK (char_length(dedupe_key) <= 200),
  payload     jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(payload) <= 8192),
  send_after  timestamptz NOT NULL,
  status      text        NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending', 'sending', 'sent', 'cancelled', 'failed')),
  attempts    integer     NOT NULL DEFAULT 0,
  last_error  text        CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);

-- Jen jeden čekající záměr na klíč. Rozesílaný (`sending`) do indexu nepatří,
-- takže nový záměr vedle něj vznikne a nic se neztratí.
CREATE UNIQUE INDEX IF NOT EXISTS admin_deferred_pending_key
  ON admin_deferred (dedupe_key)
  WHERE status = 'pending';

-- Spouštěč každou minutu hledá jen čekající záměry, kterým nadešel čas.
CREATE INDEX IF NOT EXISTS admin_deferred_due_idx
  ON admin_deferred (send_after)
  WHERE status = 'pending';

-- Úklid hotových řádků podle stáří.
CREATE INDEX IF NOT EXISTS admin_deferred_done_idx
  ON admin_deferred (updated_at)
  WHERE status IN ('sent', 'cancelled', 'failed');

-- Role adminu bez DDL (R-165), když už existuje. Jinak práva doplní
-- `node scripts/admin-create-role.js` (scripts/admin-grants.sql bere všechny tabulky).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON admin_deferred TO admin_app;
  END IF;
END
$$;
