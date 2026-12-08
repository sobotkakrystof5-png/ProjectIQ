-- Migrace 171: denní cíl hovorů v cold callingu (R-184, plán docs/admin/COLDCALLING-PLAN.md oddíl 15, sezení CC07)
--
-- Kryštof chce vidět posun: kolik hovorů denně proti cíli, série dní se
-- splněným cílem, rekordy a milníky. Rekordy, série i milníky se počítají
-- z hovorů (`cold_calls`) a schůzek (`cold_leads`), nic z toho se neukládá.
-- Uloží se jen cíl, a to na volajícího: model počítá s dalšími obchodníky.
--
-- Výchozí cíl je 30 hovorů denně (rozhodnutí Kryštofa 2026-12-08), změní se
-- v Cold calling › Přehled › Denní cíl.
--
-- Aditivní a idempotentní. Starý kód sloupec nečte; nový bez něj počítá s 30
-- (čte přes `to_jsonb(c) ->> 'daily_goal'`). Práva `admin_app` na tabulku
-- `cold_callers` jsou z migrace 165 (SELECT, INSERT, UPDATE, DELETE).

ALTER TABLE cold_callers ADD COLUMN IF NOT EXISTS daily_goal integer NOT NULL DEFAULT 30;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cold_callers_daily_goal_check') THEN
    ALTER TABLE cold_callers ADD CONSTRAINT cold_callers_daily_goal_check CHECK (daily_goal BETWEEN 1 AND 500);
  END IF;
END $$;
