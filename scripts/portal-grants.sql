-- Práva role portal_app na schéma portal (KP05). Idempotentní, pouští se po
-- migracích 095+ rolí, která migrace pouští (vlastník tabulek):
--   node scripts/portal-create-role.js
--
-- portal_app nedostává NIC ve schématu public. Projekce zakázek a zpráv jen čte,
-- členy čte, pozvánky nevidí vůbec (uplatní je jen funkce redeem_invite).
-- Tenhle soubor nemá bloky DO $$, skript ho dělí podle středníků.

GRANT USAGE ON SCHEMA portal TO portal_app;

GRANT SELECT ON portal.clients, portal.members, portal.projects, portal.activity TO portal_app;
REVOKE ALL ON portal.invites FROM portal_app;

GRANT EXECUTE ON FUNCTION portal.current_client() TO portal_app;
GRANT EXECUTE ON FUNCTION portal.member_lookup(text) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.redeem_invite(text, text, text, text) TO portal_app;

-- Požadavky, zprávy a hodnocení (migrace 096, KP07). Zapisuje se jen funkcemi
-- (limity, kontrola členství), tabulky portal_app jen čte.
GRANT SELECT ON portal.requests, portal.messages, portal.feedback TO portal_app;
GRANT EXECUTE ON FUNCTION portal.submit_request(uuid, uuid, text, text) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.submit_message(uuid, uuid, text) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.submit_feedback(uuid, uuid, integer, text) TO portal_app;

-- Etapy a úkoly zakázky (migrace 121, KP12). Klient je jen čte a úkol označí
-- funkcí submit_task_state; záznam o označení (task_marks) nevidí.
GRANT SELECT ON portal.phases, portal.phase_tasks TO portal_app;
REVOKE ALL ON portal.task_marks FROM portal_app;
GRANT EXECUTE ON FUNCTION portal.submit_task_state(uuid, uuid, boolean) TO portal_app;

-- Peníze a faktury zakázky (migrace 122, KP13). Klient je jen čte; nahrané PDF
-- archivní faktury vydá jen funkce invoice_pdf (členství, jedna faktura).
GRANT SELECT ON portal.project_money, portal.invoices TO portal_app;
GRANT EXECUTE ON FUNCTION portal.invoice_pdf(uuid, uuid) TO portal_app;

-- Konzultace z volna (migrace 123, KP14). Klient čte jen své konzultace
-- a volné časy (bez toho, čím je zbytek obsazený); rezervuje, přesouvá
-- a ruší jen funkcemi (členství, lhůta 24 h, limity).
GRANT SELECT ON portal.consultations TO portal_app;
GRANT EXECUTE ON FUNCTION portal.free_consultation_slots(timestamptz, timestamptz) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.book_consultation(uuid, uuid, timestamptz, text) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.move_consultation(uuid, uuid, timestamptz) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.cancel_consultation(uuid, uuid) TO portal_app;

-- Chat s klientem (migrace 124, KP15). Zprávy klient píše jen funkcemi
-- (limity, příloha jen do vlastní složky). Ze stavu vlákna smí číst jen
-- „přečteno" — kdy byl admin naposledy aktivní, klient nevidí (D-K19).
-- Cestu k souboru přílohy nevidí; soubor vydá jen attachment_file.
GRANT SELECT (project_id, client_id, side, last_read_at, last_read_member) ON portal.thread_state TO portal_app;
GRANT SELECT (id, client_id, project_id, message_id, mime, size_bytes, filename, created_at) ON portal.message_attachments TO portal_app;
GRANT EXECUTE ON FUNCTION portal.post_message(uuid, uuid, text, text, uuid, jsonb) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.answer_approval(uuid, uuid, text, text) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.touch_thread(uuid, uuid, boolean) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.attachment_file(uuid, uuid) TO portal_app;

-- Přehled klienta (migrace 125, KP16). Hodnocení jde přes dotazník R-119:
-- funkce vrátí členovi token dotazníku jeho hotových zakázek a stav odpovědi.
GRANT EXECUTE ON FUNCTION portal.client_surveys(uuid) TO portal_app;

-- Poptávky z webu klienta (migrace 126, KP17). Klient čte jen měsíční součty
-- svých zakázek; k událostem ani klíčům webu přístup nemá.
GRANT EXECUTE ON FUNCTION portal.web_lead_months(uuid) TO portal_app;

-- Člen jen s e-mailem z pozvánky (migrace 146, R-161). Stará varianta
-- member_lookup(text) výš zůstává pro kód nasazený před migrací.
GRANT EXECUTE ON FUNCTION portal.member_lookup(text, text) TO portal_app;

-- Kontakt na Kryštofa (migrace 149, KP18). Jeden řádek, jen čtení a jen
-- s nastaveným klientem (RLS); zapisuje ho trigger z admin_settings.
GRANT SELECT ON portal.studio TO portal_app;

-- Proces (migrace 150, KP19). Klient čte položky a časovou osu svého klienta
-- (RLS), zapisuje jen třemi funkcemi.
GRANT SELECT ON portal.work_items, portal.work_item_events TO portal_app;
GRANT EXECUTE ON FUNCTION portal.request_work_item(uuid, uuid) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.confirm_work_item(uuid, uuid) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.review_work_item(uuid, uuid, text, text) TO portal_app;

-- Záznam práce (migrace 151, KP20). Klient vidí jen větu a den u položky,
-- délky a minuty zůstávají v public.work_time_entries, kam portal_app nesmí (D-K23).
GRANT SELECT ON portal.work_notes TO portal_app;

-- Společný kalendář (migrace 153, KP22). Klient čte jen události, které
-- Kryštof označil „Vidí klient" (RLS), a o svém odkazu na odběr jen to, že
-- existuje — otisk tokenu nevidí. Odkaz zakládá a ruší úzkými funkcemi;
-- veřejný vstup odběru najde klienta podle otisku funkcí calendar_feed_lookup.
GRANT SELECT ON portal.events TO portal_app;
GRANT SELECT (id, client_id, member_id, created_at, last_read_at) ON portal.calendar_feeds TO portal_app;
GRANT EXECUTE ON FUNCTION portal.create_calendar_feed(uuid, text) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.revoke_calendar_feed(uuid) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.calendar_feed_lookup(text) TO portal_app;

-- Obrázky projektu a snímky živé verze (KP23, migrace 154). Projekce portal.media
-- nemá cestu v úložišti ani adresu snímaného webu; soubor vydá jen funkce
-- portal.media_file po kontrole klienta a člena.
GRANT SELECT ON portal.media TO portal_app;
GRANT EXECUTE ON FUNCTION portal.media_file(uuid, uuid) TO portal_app;

-- Dokumenty, podklady a komentáře do obrázku (KP24, migrace 155). Projekce
-- portal.documents nemá cestu v úložišti; soubor vydá jen portal.document_file.
-- Podklad klient přidá a smaže jen funkcemi, cestu skládá databáze.
GRANT SELECT ON portal.documents, portal.work_item_pins TO portal_app;
GRANT EXECUTE ON FUNCTION portal.document_file(uuid, uuid) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.add_upload(uuid, uuid, uuid, text, integer, text, text) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.delete_upload(uuid, uuid) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.request_pin_work_item(uuid, uuid, real, real, text) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.project_extras(uuid, uuid) TO portal_app;
GRANT EXECUTE ON FUNCTION portal.handover_for_member(uuid, uuid) TO portal_app;
-- Fotka v kartě Kryštofa (KP24, migrace 155): cestu vydá jen funkce, portal.studio nese jen čas.
GRANT EXECUTE ON FUNCTION portal.studio_photo() TO portal_app;

-- Novinky ZakazIQ pro klientský prostor (R-195, migrace 183). Do schématu ws
-- portal_app nevidí; zveřejněné novinky pro prostor vydá jen funkce.
GRANT EXECUTE ON FUNCTION portal.product_news(integer) TO portal_app;

-- Zprávy o reklamách pro klienta (R-206, RK07, migrace 189): právo na
-- portal.ads_reports(uuid) dává sama migrace 189 (funkce existuje jen vedle
-- tabulek reklam z migrace 188). Po novém založení role ji pusťte znovu, nebo:
-- GRANT EXECUTE ON FUNCTION portal.ads_reports(uuid) TO portal_app

-- Fotka člověka z týmu u jeho zpráv (R-214, TM03, migrace 197): právo na
-- portal.team_photo(uuid) dává sama migrace 197 (funkce čte schéma team).
-- Po novém založení role ji pusťte znovu, nebo:
-- GRANT EXECUTE ON FUNCTION portal.team_photo(uuid) TO portal_app

-- Volné časy u zakázky člověka z týmu (R-214, D-T14, migrace 206): práva na
-- portal.free_consultation_slots_for(uuid, timestamptz, timestamptz)
-- a portal.team_consultation_slots(timestamptz, timestamptz) dává sama migrace 206
-- (funkce čtou schéma team). Po novém založení role ji pusťte znovu, nebo:
-- GRANT EXECUTE ON FUNCTION portal.free_consultation_slots_for(uuid, timestamptz, timestamptz) TO portal_app
-- GRANT EXECUTE ON FUNCTION portal.team_consultation_slots(timestamptz, timestamptz) TO portal_app
