-- Práva role team_app na schéma team (R-214, TM01, TM02). Idempotentní, pouští se po
-- migraci 196+ rolí, která migrace pouští (vlastník tabulek):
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
GRANT EXECUTE ON FUNCTION team.log(text, uuid, jsonb) TO team_app;

-- TM02 (migrace 196): profil, fotka a detail přidělené zakázky.
GRANT EXECUTE ON FUNCTION team.update_profile(text, text) TO team_app;
GRANT EXECUTE ON FUNCTION team.set_photo(text, text) TO team_app;
GRANT EXECUTE ON FUNCTION team.my_photo() TO team_app;
GRANT EXECUTE ON FUNCTION team.project_phases(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.project_work_items(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.project_media(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.project_documents(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.document_file(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.media_file(uuid) TO team_app;

-- TM03 (migrace 197): chat s klientem jménem a zvonek.
GRANT EXECUTE ON FUNCTION team.chat_threads() TO team_app;
GRANT EXECUTE ON FUNCTION team.chat_head(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.chat_messages(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.chat_requests(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.post_message(uuid, text, text, uuid, jsonb) TO team_app;
GRANT EXECUTE ON FUNCTION team.touch_thread(uuid, boolean) TO team_app;
GRANT EXECUTE ON FUNCTION team.attachment_file(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.chat_stamp() TO team_app;
GRANT EXECUTE ON FUNCTION team.badges() TO team_app;
GRANT EXECUTE ON FUNCTION team.my_notifications() TO team_app;
GRANT EXECUTE ON FUNCTION team.read_notifications() TO team_app
;

-- TM04 (migrace 198): úkoly, historie, odevzdání a soubory.
GRANT EXECUTE ON FUNCTION team.my_tasks() TO team_app;
GRANT EXECUTE ON FUNCTION team.task(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.task_history(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.task_deliveries(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.accept_task(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.plan_task(uuid, date) TO team_app;
GRANT EXECUTE ON FUNCTION team.start_task(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.submit_task(uuid, text, text, jsonb, jsonb) TO team_app;
GRANT EXECUTE ON FUNCTION team.delivery_file(uuid) TO team_app
;

-- TM05 (migrace 199): zápis práce, stopky a hotová práce přes Kryštofa.
GRANT EXECUTE ON FUNCTION team.add_work_log(uuid, uuid, uuid, uuid, date, text, text, text, text, integer, jsonb, boolean) TO team_app;
GRANT EXECUTE ON FUNCTION team.request_review(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.cancel_review(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.undo_work_log(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.my_timer() TO team_app;
GRANT EXECUTE ON FUNCTION team.start_timer(uuid, uuid, uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.stop_timer(uuid, text, text, text, text, jsonb, boolean) TO team_app;
GRANT EXECUTE ON FUNCTION team.discard_timer() TO team_app;
GRANT EXECUTE ON FUNCTION team.restore_timer(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.work_log_list(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.my_hours() TO team_app;
GRANT EXECUTE ON FUNCTION team.work_log_file(uuid) TO team_app
;

-- TM07 (migrace 201): hovory s klienty, kalendář a harmonogram.
GRANT EXECUTE ON FUNCTION team.add_call(uuid, uuid, timestamptz, text, integer, text, text, date) TO team_app;
GRANT EXECUTE ON FUNCTION team.undo_call(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.set_call_step(uuid, boolean) TO team_app;
GRANT EXECUTE ON FUNCTION team.call_list(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.my_calendar(date, date) TO team_app
;

-- TM08 (migrace 202): Google účet člověka a schůzky s klientem.
GRANT EXECUTE ON FUNCTION team.save_google(text, text, text) TO team_app;
GRANT EXECUTE ON FUNCTION team.my_google() TO team_app;
GRANT EXECUTE ON FUNCTION team.forget_google() TO team_app;
GRANT EXECUTE ON FUNCTION team.add_meeting(uuid, uuid, text, timestamptz, timestamptz, text, text, text, text) TO team_app;
GRANT EXECUTE ON FUNCTION team.move_meeting(uuid, timestamptz, timestamptz) TO team_app;
GRANT EXECUTE ON FUNCTION team.cancel_meeting(uuid) TO team_app;
GRANT EXECUTE ON FUNCTION team.my_meetings() TO team_app

;

-- TM09 (migrace 203): čísla člověka a novinky pro tým.
GRANT EXECUTE ON FUNCTION team.my_stats() TO team_app;
GRANT EXECUTE ON FUNCTION team.news(integer) TO team_app;

-- TM08b (migrace 206, D-T14): volno pro klienty a Meet ke konzultaci z účtu člověka.
GRANT EXECUTE ON FUNCTION team.set_consultation_meet(uuid, text, text) TO team_app;
GRANT EXECUTE ON FUNCTION team.my_availability(date, date) TO team_app;
GRANT EXECUTE ON FUNCTION team.add_availability(date, time, time, integer, boolean, date) TO team_app;
GRANT EXECUTE ON FUNCTION team.remove_availability(uuid, date) TO team_app;
GRANT EXECUTE ON FUNCTION team.restore_availability(jsonb) TO team_app