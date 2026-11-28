-- Práva role admin_app pro admin konzoli (SP05, D-S6, DECISIONS #064).
-- Idempotentní, pouští se rolí vlastníka tabulek (ta, která pouští migrace):
--   node scripts/admin-create-role.js          (založí roli a pustí tenhle soubor)
-- Po každé migraci, která přidá tabulku s RLS ve ws nebo portal, skript pusťte znovu.
--
-- Co role SMÍ: číst a zapisovat data adminu (public), spravovat klientský prostor
-- (portal), číst Workspace (ws) přes všechny účty jako dřív (R-052, RD11),
-- zapisovat jen novinky ZakazIQ a audit. Spouštět funkce (crony, faktury, retence).
-- Co role NESMÍ: DDL (CREATE/ALTER/DROP — role nic nevlastní a nemá CREATE na schématech),
-- TRUNCATE, vypnout RLS, obejít RLS (NOBYPASSRLS), zakládat role ani databáze,
-- měnit data klientů Workspace (to jde dál přes lib/ws rolí ws_app).
--
-- Proč politika „admin_app vidí všechny účty" místo BYPASSRLS: admin čte ws a portal
-- napříč klienty z podstaty věci. Politika to říká výslovně jen pro tuhle roli
-- a jen pro tabulky, kde to grant dovolí; BYPASSRLS by platil všude a navždy,
-- i pro tabulky, které vzniknou později. Rozdíl proti dnešku (vlastník s BYPASSRLS):
-- admin nemůže smazat ani změnit strukturu tabulek, vypnout RLS ani přepsat data ws.
--
-- Soubor obsahuje blok DO $$ … $$; admin-create-role.js ho dělí s ohledem na $$.

GRANT USAGE ON SCHEMA public, ws, portal TO admin_app;

-- Admin data (schéma public): plné čtení a zápis, bez TRUNCATE, REFERENCES a TRIGGER.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO admin_app;

-- Klientský prostor: admin zakládá klienty, píše do chatu, ruší pozvánky, maže při GDPR.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA portal TO admin_app;

-- Workspace: jen čtení (Klienti, hook registrace, úklid přístupů v Supabase).
GRANT SELECT ON ALL TABLES IN SCHEMA ws TO admin_app;
-- Novinky ZakazIQ píše jen admin (S17) a každá akce v Klientech jde do auditu.
GRANT INSERT, UPDATE, DELETE ON ws.product_news TO admin_app;
GRANT INSERT ON ws.audit_log TO admin_app;

GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public, ws, portal TO admin_app;

-- Funkce: crony (retence, opakované náklady), vystavení faktury, chat, portal.link_project…
-- SECURITY DEFINER funkce běží dál jako vlastník, ostatní jako admin_app pod těmito právy.
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public, ws, portal TO admin_app;

-- Tabulky, sekvence a funkce z dalších migrací (vlastník = role, která pouští migrace).
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO admin_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA portal GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO admin_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA ws GRANT SELECT ON TABLES TO admin_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO admin_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA portal GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO admin_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA ws GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO admin_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO admin_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA portal GRANT EXECUTE ON FUNCTIONS TO admin_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA ws GRANT EXECUTE ON FUNCTIONS TO admin_app;

-- Každá tabulka s RLS dostane politiku jen pro admin_app. Co role s řádky smí,
-- určuje grant výš (ws jen SELECT), politika jen říká „přes všechny účty".
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT n.nspname, c.relname
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND c.relrowsecurity AND n.nspname IN ('public', 'ws', 'portal')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS admin_app_vsechny_ucty ON %I.%I', r.nspname, r.relname);
    EXECUTE format(
      'CREATE POLICY admin_app_vsechny_ucty ON %I.%I AS PERMISSIVE FOR ALL TO admin_app USING (true) WITH CHECK (true)',
      r.nspname, r.relname
    );
  END LOOP;
END
$$;
