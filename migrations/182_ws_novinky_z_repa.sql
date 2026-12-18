-- 182 · Novinky z repozitáře a pro klientský prostor (R-195)
--
--   1. ws.product_news.audience — komu novinka patří: 'workspace' (zvonek
--      „Co je nového“ v aplikaci, e-mail všem) nebo 'klient' (Přehled
--      v klientském prostoru, čte ji jen funkce portal.product_news z migrace
--      183). E-mailem všem jde jen novinka pro Workspace — příjemci jsou
--      majitelé účtů Workspace.
--   2. ws.product_news.source_key — název souboru novinky z repozitáře
--      (novinky/RRRR-MM-DD-nazev.md bez přípony). Po nasazení ji zapíše
--      a zveřejní lib/novinky/sync.ts. Unikátní klíč: každá se zapíše jednou
--      a co admin skryl, synchronizace znovu nezveřejní. Smazat ji v adminu
--      nejde (vrátila by se), jen skrýt.
--
-- Aditivní, smí běžet před nasazením kódu. Kód Workspace po nasazení filtruje
-- podle audience, takže tahle migrace musí na produkci dřív než kód.

ALTER TABLE ws.product_news ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'workspace';
ALTER TABLE ws.product_news DROP CONSTRAINT IF EXISTS product_news_audience_check;
ALTER TABLE ws.product_news ADD CONSTRAINT product_news_audience_check CHECK (audience IN ('workspace', 'klient'));

ALTER TABLE ws.product_news DROP CONSTRAINT IF EXISTS product_news_email_audience_check;
ALTER TABLE ws.product_news ADD CONSTRAINT product_news_email_audience_check CHECK (emailed_at IS NULL OR audience = 'workspace');

ALTER TABLE ws.product_news ADD COLUMN IF NOT EXISTS source_key text;
ALTER TABLE ws.product_news DROP CONSTRAINT IF EXISTS product_news_source_key_check;
ALTER TABLE ws.product_news ADD CONSTRAINT product_news_source_key_check
  CHECK (source_key IS NULL OR source_key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9]+(-[a-z0-9]+)*$' AND length(source_key) <= 90);
CREATE UNIQUE INDEX IF NOT EXISTS product_news_source_key_key ON ws.product_news (source_key);
