-- 176 · Ranní přehled: vypínač e-mailu (R-190, RP01)
--
-- Kryštof si ranní e-mail (a v RP02 e-mail s podklady ke schůzce) vypne
-- v Profilu bez nasazení. Jeden sloupec v jediném řádku `admin_settings`,
-- tvar `{"morning": true, "prep": true}`. Prázdný sloupec = obojí zapnuté.
--
-- Odeslání jednou denně drží řádek `morning-brief` v `cron_runs` (migrace 148),
-- nová tabulka není potřeba. Práva `admin_app` platí pro celou tabulku.
--
-- Idempotentní a aditivní: běží dvakrát po sobě bez chyby a nic nemaže.

ALTER TABLE admin_settings ADD COLUMN IF NOT EXISTS briefing jsonb;
