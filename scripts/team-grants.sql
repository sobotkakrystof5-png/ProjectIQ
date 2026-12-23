-- Práva role team_app na schéma team (R-214, TM01). Idempotentní, pouští se po
-- migraci 195+ rolí, která migrace pouští (vlastník tabulek):
--   node scripts/team-create-role.js
--
-- team_app nedostává NIC ve schématu public a žádnou tabulku ve schématu team.
-- Data dostává jen přes funkce, které ověří aktivního člověka a přidělení
-- zakázky (D-T2, D-T9, D-T11). Tenhle soubor nemá bloky DO $$, skript ho dělí
-- podle středníků.

GRANT USAGE ON SCHEMA team TO team_app;
REVOKE ALL ON ALL TABLES IN SCHEMA team FROM team_app;

GRANT EXECUTE ON FUNCTION team.current_member() TO team_app;
GRANT EXECUTE ON FUNCTION team.member_lookup(text, text) TO team_app;
GRANT EXECUTE ON FUNCTION team.redeem_invite(text, text, text) TO team_app;
GRANT EXECUTE ON FUNCTION team.me() TO team_app;
GRANT EXECUTE ON FUNCTION team.my_projects() TO team_app;
GRANT EXECUTE ON FUNCTION team.project(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.log(text, uuid, jsonb) TO team_app
