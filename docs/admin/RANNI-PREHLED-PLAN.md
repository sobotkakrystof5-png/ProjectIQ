# Ranní přehled a podklady ke schůzce — plán

> Oblast RP z [ROZVOJ-PLAN.md](ROZVOJ-PLAN.md). Sezení RP01–RP02, prompty `new - area of zakaziq/prompty/rozvoj/RP0x-*.md`.
> Větev `admin/ranni-prehled`, worktree `.claude/worktrees/ranni-prehled`.

## 1. Co stavíme a co bude vidět

1. **Ranní přehled.** V 7:00 přijde Kryštofovi e-mail „Dnes“ a tentýž obsah je nahoře na `/dashboard`. Obsahuje:
   schůzky dne, komu dnes volat, horké nabídky, peníze (po splatnosti, dnes splatné, koncepty ke schválení),
   čekající požadavky klientů a včerejší výkon v cold callingu. Každý řádek je odkaz rovnou na věc.
2. **Podklady ke schůzce.** V panelu schůzky nová sekce **Podklady**: kdo to je, odkud přišel, co jsme si řekli dřív,
   rozbor firmy, nabídky a kolikrát je otevřel, zakázky a peníze, otevřené požadavky, minulé schůzky a jejich shrnutí,
   a „na co se zeptat“. Hodinu před schůzkou přijde e-mail s odkazem na podklady.

**Bez AI.** Všechno se skládá z dat v databázi (levné, rychlé, nic si nevymýšlí; vzor R-052). Ranní e-mail
je oddělený od technického souhrnu `ops-summary` (ten zůstává, jak je).

## 2. Rozhodnutí (D-RP1, 2, 3 a 7 potvrdil Kryštof 2026-12-10 → R-190; D-RP4–6 potvrdil 2026-12-10 → R-191)

| # | Návrh | Proč |
|---|---|---|
| D-RP1 | Čas ranního e-mailu **7:00 Praha**, každý den včetně víkendu, jen když je co hlásit (prázdný den = žádný e-mail) | Hobby cron je v 7:00 UTC = 8/9 h, pozdě. Proto `pg_cron` (R-137) |
| D-RP2 | Horká nabídka = otevřená za posledních 48 h a bez výběru; „bez reakce“ = odeslaná před 3 / 7 dny a nikdy neotevřená nebo bez výběru | Data `open_count`, `last_opened_at` už jsou |
| D-RP3 | Komu volat = cold calling „Zavolat znovu“ na dnešek a zmeškané + Hovory s dnešní příští akcí + horké nabídky | Jeden seznam místo tří obrazovek |
| D-RP4 | Podklady jsou sekce v `MeetingPanel` a samostatná tisknutelná stránka `/dashboard/schuzky/[id]/podklady` | Jde to otevřít z e-mailu na telefonu |
| D-RP5 | E-mail s podklady **60 min před** schůzkou, jen schůzky s kontaktem; vypínač v nastavení | Minutový spouštěč připomínek už běží |
| D-RP6 | „Na co se zeptat“ = pravidla nad chybějícími údaji (není rozbor, není rozpočet, není web, nabídka neotevřená, nezaplacená faktura) | Bez AI, ale užitečné |
| D-RP7 | Vypínač obou e-mailů v Profilu (`admin_settings`), výchozí zapnuto | Kryštof je může vypnout bez nasazení |

## 3. Dnešní stav (průzkum 2026-12-09)

- **Denní e-mail dnes:** `send-reminders` (`vercel.json` `0 7 * * *` UTC) → `sendDailyOpsSummary(sendOpsSummaryEmail)`
  (`app/api/cron/send-reminders/route.ts:128`, `lib/admin/ops-summary.ts:355`): po 7:00 Praha, jednou denně přes `claimToday()` v `cron_runs`,
  příjemce `ADMIN_EMAIL`. Obsah je technický (Workspace, Stripe, Resend, chyby příjmu, crony, CSP).
- **Dnes:** `app/dashboard/page.tsx` → `loadTodayScreen` (`lib/admin-today-queries.ts:274`) = `todayQueries`, `moneyQueries`, `voiceTodayQuery`,
  `TodayData` (`lib/admin-today.ts:89`), `pickFocus` `:125`. Karta cold callingu `components/admin/cold/today-card.tsx` (`lib/admin/cold/today.ts`).
- **Nabídky:** `offer_proposals.opened_at`, `last_opened_at`, `open_count` (`markOpened` `lib/admin/offers/proposals.ts:353`).
- **Schůzky:** `listMeetings` / `meetingListQueries` (`lib/admin/meetings/service.ts:1303`, `:1314`), `MeetingListItem` `:1264`
  (`contactId`, `contactName`, `projectId`, `note`, `guests`, `recordings`). Panel `components/admin/meetings/meeting-panel.tsx:338`
  (`MeetingPanelBody`, sekce Hosté :383, Nahrávka :432).
- **Připomínky:** `meeting_reminders` (128:44), kroky `REMINDER_STEPS` (`lib/admin/meeting-reminders.ts:39`), spouštěč
  `app/api/cron/meeting-reminders` každou minutu z Supabase `pg_cron` (`verifyBearerApiKey(req,'MEETING_REMINDERS_SECRET')`).
- **Rozbor firmy:** `offer_research` (136:16), `listResearchForContact` (`lib/admin/offers/research.ts:296`), `readStoredResult` (`result.ts:597`).
- **Shrnutí schůzek:** `meeting_summaries`, `voice_meetings` (KP21, R-169). Hovory a poznámky `client_leads`, `lead_notes`; cold `cold_calls`.
- **E-mail:** `sendBrandedEmail({to,subject,heading,intro,fields,ctas})` (`lib/email.ts:105`), Resend z vizeon.cz.
- **Web push** neexistuje (`public/sw.js` bez push) — mimo rozsah.

## 4. Model

Bez nových tabulek, pokud to jde:
- Ranní přehled: `claimToday('morning_brief')` v `cron_runs` (ověř, že `claimToday` bere klíč).
- E-mail s podklady: nový krok `prep_h1` pro **admina** v `meeting_reminders` (ověř tvar tabulky; když je vázaná na hosta,
  migrace přidá řádek „admin“ nebo samostatný sloupec `admin_prep_sent_at` u `calendar_events`). Rozhodne RP02 podle kódu.
- Nastavení D-RP7 v `admin_settings` (klíč `briefing`).

## 5. Služby

- `lib/admin/briefing/load.ts` — `briefingQueries(today)` jednou dávkou (R-092): schůzky dne, komu volat (D-RP3), horké nabídky
  a bez reakce (D-RP2), faktury po splatnosti a dnes splatné, koncepty faktur, požadavky klientů, včerejší cold výkon.
- `lib/admin/briefing/model.ts` — čisté funkce: z řádků sestaví sekce, prázdné sekce vynechá, `isEmpty`.
- `lib/admin/briefing/email.ts` — text e-mailu (`sendBrandedEmail`), odkazy absolutní z `NEXT_PUBLIC_APP_URL`.
- `lib/admin/meetings/prep.ts` — `loadMeetingPrep(eventId)` dávkou: kontakt (+ firma, IČO, zdroj), historie (poznámky, cold hovory,
  odeslané e-maily z `email_deliveries`), rozbor (krátké shrnutí z výsledku), nabídky (varianty, stav, otevření), zakázky a faktury
  (obrat, nezaplaceno), požadavky, minulé schůzky se shrnutím; `prepQuestions()` podle D-RP6.
- Route `app/api/cron/ranni-prehled/route.ts` — GET/POST, `verifyBearerApiKey(req,'MORNING_BRIEF_SECRET') || verifyCronSecret(req)`,
  odešle jen jednou denně a jen po 7:00 Praha. Spouští ji `pg_cron` (registrace v Supabase = externí služba, jen se souhlasem).

## 6. Rozhraní

- **Dnes:** blok „Ranní přehled“ nad dnešním obsahem (stejná data jako e-mail), sbalitelný; nesmí zdvojit kartu cold callingu
  ani seznam schůzek — sjednotit, ne přidat třetí kopii.
- **Panel schůzky:** sekce Podklady (sbalená, otevře se jedním klepnutím), odkaz „Otevřít celé podklady“.
- **Stránka podkladů:** `app/dashboard/schuzky/[id]/podklady/page.tsx`, čitelná na telefonu, `print` styl.
- **Profil:** dva vypínače (ranní e-mail, podklady před schůzkou).

## 7. Sezení

### RP01 — ranní přehled
**Skilly:** `zakaziq-memory`, `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`.
**Rozsah:** potvrdit D-RP1–D-RP3 a D-RP7 → R-xxx; `lib/admin/briefing/*`, route, blok na Dnes, vypínač v Profilu, env
`MORNING_BRIEF_SECRET` do `.env.example` a reference.
**Testy:** model (prázdný den = žádný e-mail, pořadí sekcí, horká vs. bez reakce, letní čas a půlnoc Praha), dávka nad PGlite
v jednom kole (`admin-db-rounds`), route 401 bez klíče, druhé volání týž den nic neodešle (podvržený Resend).
**Ověření:** e-mail vykreslený do HTML souboru a otevřený v prohlížeči; Dnes na dočasné stránce 390 a 1280 px.
**Hotovo, když:** testy, `tsc`, `npm test`, `npm run build:check` prošly; registrace `pg_cron` je popsaná krok za krokem v plánu
(provede se v RP02 se souhlasem).

### RP02 — podklady ke schůzce a nasazení
**Skilly:** `zakaziq-memory`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`, `web-security-audit`.
**Rozsah:** potvrdit D-RP4–D-RP6 → R-xxx; `lib/admin/meetings/prep.ts`, sekce v panelu, stránka podkladů, e-mail 60 min předem
přes minutový spouštěč; se souhlasem: případná migrace na produkci, env do Vercelu, registrace `pg_cron` pro ranní přehled,
push a ostrý průchod (zítřejší ranní e-mail, zkušební schůzka za 70 min s vlastním kontaktem → e-mail s podklady za 10 min).
**Testy:** `prep.ts` nad PGlite (kontakt bez historie, s cold hovory, s nabídkou a fakturou), otázky D-RP6, e-mail jen jednou
na schůzku, posunutá schůzka pošle podklady k novému času, zrušená žádné; hlídací test `admin-schuzky-guard` dál prochází.
**Hotovo, když:** oddíl 10 splněný a zapsaný v oddílu 9.

## 8. Rizika

| Riziko | Pojistka |
|---|---|
| Ranní e-mail chodí dvakrát (pg_cron + Hobby cron) | `claimToday('morning_brief')`, Hobby cron ho nevolá |
| Dnes zpomalí | jedna dávka, strop v `admin-db-rounds` |
| Podklady ukážou údaje smazaného kontaktu (GDPR) | čte se jen přes živé tabulky, nic se nekopíruje do e-mailu kromě jména a odkazu |
| E-mail s podklady nese osobní údaje do schránky | v e-mailu jen jméno, čas a odkaz za přihlášením, obsah až v adminu |

## 9. Stav sezení

| # | Stav | Datum | Poznámka |
|---|---|---|---|
| plán | hotovo | 2026-12-09 | tento dokument |
| RP01 | v kódu | 2026-12-10 | větev `admin/ranni-prehled`: `lib/admin/briefing/` (model, načtení jedním kolem, e-mail, odeslání), `/api/cron/ranni-prehled`, blok na Dnes, vypínač v Profilu, migrace 176 (na produkci 2026-12-10). Odchylky viz oddíl 13. Ověřeno testy (18 + kola), e-mail v prohlížeči 390 a 800 px, blok na dočasné stránce 390 a 1280 px. Migrace 176 na produkci 2026-12-10; `MORNING_BRIEF_SECRET`, pg_cron a push v RP02 |
| RP02 | v kódu | 2026-12-10 | `lib/admin/meetings/prep{,-model,-email,-send}.ts`, sekce Podklady v panelu, stránka `/dashboard/schuzky/[id]/podklady` s tiskem, e-mail hodinu předem v minutovém spouštěči, druhý vypínač v Profilu, migrace 177 (sloupce `prep_sent_for`, `prep_sent_at` u `calendar_events`, varianta podle kódu: `meeting_reminders` je od 162 vázaná na hosta). Ověřeno testy (18 + hlídací test schůzek), stránka a panel na dočasné stránce 390 a 1280 px, e-mail v Chromu. Odchylky v oddílu 13. Na produkci 2026-12-10 (`c93e696`, migrace 176 a 177, `MORNING_BRIEF_SECRET` ve Vercelu); zbývá Vault a pg_cron v Supabase (oddíl 12, kroky 4–6) a ostrý průchod |

## 10. Hotovo celé, když

- V 7:00 přijde e-mail s dnešními schůzkami, komu volat, horkými nabídkami a penězi; v prázdný den nepřijde nic.
- Tentýž přehled je na Dnes a nic se tam neopakuje dvakrát.
- Hodinu před schůzkou přijde e-mail s odkazem, podklady jdou otevřít na telefonu a mají „na co se zeptat“.

## 11. Mimo rozsah

AI shrnutí přehledu, web push, hlasové čtení přehledu, přehled pro klienty.

## 12. Spouštěč v 7:00 — registrace (provede se v RP02, se souhlasem Kryštofa)

Hobby cron ve `vercel.json` běží jen jednou denně v UTC, proto přehled spouští pg_cron v Supabase stejně jako připomínky schůzek (`zakaziq-meeting-reminders`, R-137). Route si sama hlídá, že je v Praze aspoň 7:00 a že dnes ještě nic neodešlo, takže úloha smí běžet víckrát.

1. ~~Vygenerovat klíč~~ (2026-12-10, v Klíčence `zakaziq-morning-brief-secret`; zkopírovat: `security find-generic-password -s zakaziq-morning-brief-secret -w | pbcopy`).
2. ~~Vercel › Production › `MORNING_BRIEF_SECRET`~~ (2026-12-10, nasazení `c93e696`).
3. ~~Migrace 176 na produkci~~ (hotovo 2026-12-10; `node scripts/apply-migration.js --env <soubor s DATABASE_URL_OWNER> migrations/176_ranni_prehled.sql`), ověřit čtením sloupce `admin_settings.briefing`.
4. ~~Supabase (projekt zakaziq) › Vault › nový secret `zakaziq_morning_brief_secret` = tentýž klíč~~ (2026-12-21).
5. ~~SQL editor v Supabase~~ (2026-12-21, úloha běží):

   ```sql
   select cron.schedule(
     'zakaziq-ranni-prehled',
     '0 5,6 * * *',  -- UTC: 6:00 a 7:00 v zimě, 7:00 a 8:00 v létě; route pustí jen první běh od 7:00 Praha
     $$
     select net.http_post(
       url := 'https://www.zakaziq.cz/api/cron/ranni-prehled',
       headers := jsonb_build_object(
         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'zakaziq_morning_brief_secret'),
         'Content-Type', 'application/json'
       ),
       body := '{}'::jsonb,
       timeout_milliseconds := 30000
     );
     $$
   );
   ```

6. Ověřit: `select * from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'zakaziq-ranni-prehled') order by start_time desc limit 5;` a v `net._http_response` stav 200. Ručně jde route vyzkoušet `curl -X POST -H "Authorization: Bearer <klíč>" https://www.zakaziq.cz/api/cron/ranni-prehled`. Odpověď `{"sent":false,"reason":"too_early"}` před 7:00, `already_sent` po druhém volání.
7. Návrat: `select cron.unschedule('zakaziq-ranni-prehled');` nebo vypínač v Profilu.

## 13. Odchylky od plánu

**RP02:**
- E-mail s podklady je mimo `meeting_reminders`: dva sloupce u `calendar_events` (migrace 177), protože připomínky jsou od migrace 162 vázané na hosta a jeho doručení.
- Historie odeslaných e-mailů: obecný záznam neexistuje, ukazují se jen e-maily faktur se stavem doručení (`email_deliveries`).
- K otázkám z pravidel se přidávají otevřené body z minulé schůzky (shrnutí Voice) a otázky `ask_client` z hotového rozboru firmy; bez volání AI.
- Zdroj kontaktu se v podkladech neukazuje (nemá české názvy nikde v adminu).

**RP01:**

- Zábor dne v `cron_runs` má název `morning-brief`: omezení názvu povoluje jen `[a-z0-9-]`.
- E-mail má vlastní jednoduché HTML ve stylu e-mailů adminu (systémové písmo), ne `sendBrandedEmail`, protože je to seznam odkazů a ne dopis.
- Hovory berou i zmeškané příští akce, nejvýš 14 dní zpět („zmeškané, mělo být …“).
- „Bez reakce“ hlásí nabídku jen ve 3. a 7. den od odeslání, ne každý den mezi tím.
- Vypínač je nový sloupec `admin_settings.briefing` (`{"morning":bool,"prep":bool}`, prázdný = zapnuto), migrace 176. Klíč `prep` připravený pro RP02.
- Na Dnes blok neopakuje, co Dnes už má (schůzky, Hovory, cold calling, faktury po splatnosti, požadavky): ukáže jen počty s odkazy a nabídky, koncepty, dnes splatné a včerejší cold calling.
