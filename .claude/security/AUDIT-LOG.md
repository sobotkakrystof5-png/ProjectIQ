# Audity a incidenty

> Jen historie. Audity, code review, incidenty, rotace klíčů.

Formát:

```
## YYYY-MM-DD — audit | review | incident
Spouštěč: deploy / měsíční / hlášení / alert
Rozsah: co se kontrolovalo
Výsledek: X OK / Y varování / Z chyb, nebo popis
Nálezy: skutečné nálezy
Opraveno: co se změnilo, commit
Zůstává: co zůstává a proč
```

---

## 2027-01-02 — audit: po nasazení R-224
Spouštěč: deploy `b87b4d51`
Rozsah: `security-check.sh` na www.zakaziq.cz, interní routa, chyby 5xx
Výsledek: 28 OK / 4 varování / 1 chyba skriptu, bez skutečného nálezu
Nálezy: žádné. SPF a DMARC skript hledá na `www`, na `zakaziq.cz` jsou (ověřeno přes DNS). Certifikát a TLS 1.3 skript nepřečetl místním nástrojem, `curl` certifikát ověřil
Zůstává: PDF a snímek webu na produkci za přihlášením neověřené

## 2027-01-02 — review: interní routa s Chromiem a úklid server actions (R-224)
Spouštěč: nová API routa a hromadný úklid, před commitem
Rozsah: `app/api/interni/chromium/route.ts`, `lib/chromium/`, `lib/invoice-pdf/render.ts`, `lib/project-media/snapshot.ts`, `next.config.mjs`, smazané server actions
Výsledek: bez nálezu
Kontroly: 401 bez klíče a se špatným klíčem, 400 na neznámou práci, soukromá adresa odmítnutá i přes routu, chyby do logu bez obsahu dokumentu, žádný nový secret ani env. Zmizely veřejně volatelné server actions, které nic nepoužívalo
Zůstává: na Vercelu neověřeno, po nasazení `web-security-audit`

## 2027-01-01 — review: upomínka k faktuře po splatnosti (R-223)
Spouštěč: nová route, která posílá e-mail klientovi, a migrace, před commitem
Rozsah: `app/api/invoices/[id]/upominka/route.ts`, `lib/admin/invoice-reminders/{overdue,overdue-store,attachment}.ts`, `components/admin/invoices/overdue-panel.tsx`, `migrations/216_upominka_po_splatnosti.sql`
Výsledek: bez nálezu
Kontroly: přihlášení, shodný `Origin`, UUID, Zod s délkami, předmět bez odřádkování, limit `invoice-email` společný s odesláním faktury, SQL jen parametry, text se v e-mailu escapuje, dvojí odeslání drží UNIQUE v databázi
Zůstává: za přihlášením a na produkci neověřeno

## 2026-12-29 — review: převod kontaktů do Newsletteru (R-222)
Spouštěč: nové akce a migrace nad osobními údaji, před commitem
Rozsah: `migrations/215_newsletter_kontakty.sql`, `lib/admin/newsletter/contacts.ts`, `app/{newsletter-actions,mailing-consent-actions}.ts`, `components/admin/newsletter/`
Výsledek: bez nálezu po dvou opravách při psaní
Nálezy: (1) výmaz odběratele na žádost by nechal vazbu i souhlas a člověk by se sám vrátil, (2) po úklidu odhlášených (3 roky) by je dřívější souhlas znovu zařadil
Opraveno: `eraseSubscriber` a `purgeTransferred` mažou vazbu i souhlas, hlídá test `newsletter-prevod`
Zůstává: za přihlášením a na produkci neověřeno

## 2026-12-28 — review: vzhled VIZEON na nabídce, veřejných stránkách, v e-mailech a PDF (R-221)
Spouštěč: změna veřejných stránek, HTML e-mailů a PDF, před commitem
Rozsah: `lib/vizeon/email.ts`, `lib/email.ts`, `components/{offers,vizeon,mailing,meeting}/`, `lib/invoice-pdf/`, `next.config.mjs`
Výsledek: bez nálezu
Nálezy: žádné. Cizí text v e-mailech jde přes `escapeHtml`/`linkifyHtml`, tlačítko místo adresy dostane jen přesná adresa nabídky, zprávy nebo `navrhy.vizeon.cz` přes https (test `vizeon-email`, podvržené domény odmítnuté). Žádné `dangerouslySetInnerHTML`, žádná nová env ani závislost, CSP beze změny, CORP výjimka pro jeden soubor (#120)
Opraveno: test `email-xss` hlídá, že jediný obrázek v e-mailu je logo z naší adresy
Zůstává: na produkci neověřeno; po nasazení `web-security-audit`

## 2026-12-28 — review: Warm Calls (R-219)
Spouštěč: nová sekce adminu před commitem (`web-security-review` podle pravidel projektu)
Rozsah: `migrations/213_warm_calls.sql`, `app/warm-calls-actions.ts`, `lib/admin/warm/`, `components/admin/warm/`, úpravy schůzek, cold callingu a exportu kontaktu
Výsledek: bez nálezu po jedné opravě
Nálezy: migrace neodebírala práva rolím `anon` a `authenticated` (výchozí práva Supabase)
Opraveno: `REVOKE` v migraci 213 a kontrola v testu `warm-calls`; interpolace SQL přečtené a zapsané v `sql-guard` REVIEWED; každá akce bez přihlášení odmítne (test)
Zůstává: za přihlášením neověřeno

Po nasazení (2026-12-28, `cb3346d5`, `dpl_9BjB…`): migrace 213 na produkci, práva ověřená čtením (`anon`, `authenticated`, `ws_app`, `portal_app`, `team_app` nic). `security-check.sh` proti www.zakaziq.cz: 31 prošlo, 0 chyb, varování security.txt a DMARC `p=none` (známé otevřené položky).

## 2026-12-24 — audit: po nasazení e-mailových vln (R-216)
Spouštěč: po deployi (`web-security-audit`), `a334531a`, `dpl_5c8u…`
Rozsah: celý web skriptem, nově `/m/<token>/…`.
Výsledek: `security-check.sh` 31 prošlo / 2 varování / 0 chyb. `/m/<nesmysl>` a neznámý token 404 s `noindex` a `no-store`, odhlášení neznámým tokenem 404, `/dashboard/mailing` 307 na přihlášení, cron bez klíče 401, spouštěč 200 každou minutu, bez běhových chyb.
Zůstává: `security.txt` (vedené ve STATE). Za přihlášením a se skutečným e-mailem neověřeno.

## 2026-12-24 — web-security-review: e-mailové vlny (R-216)
Spouštěč: před nasazením větve `admin/mailing`
Rozsah: veřejné `/m/<token>/…`, `app/mailing-actions.ts`, odesílání vln, migrace 208, výmaz a export kontaktu.
Výsledek: bez nálezu. Admin akce mají `requireAuth` a Zod s délkami; veřejná odhlášení chrání náhodný uuid token a brána na IP; cíl přesměrování jen z databáze a `safeHttpUrl`; SQL parametry (hlídá `sql-guard`), název firmy a text v HTML přes `escapeHtml`; tabulky jen pro `admin_app` (ověřeno na produkci). Žádný nový klíč, CSP beze změny, do logu nejde e-mail ani text.
Zůstává: posílání bez zapsaného souhlasu je přijaté riziko Kryštofa (#114). Ostrý průchod nikdo neudělal.

## 2026-12-24 — audit: po nasazení Týmu (R-214)
Spouštěč: po deployi (`web-security-audit`), `9df4a1c6`/`96db77e0`, `dpl_BvBs…`
Rozsah: celý web skriptem, nově `/tym/*` a `/api/tym/*`.
Výsledek: `security-check.sh` 31 prošlo / 2 varování / 0 chyb. Nasazení nemění `proxy.ts`, `next.config.mjs` ani `lib/security/`. `/tym/prihlaseni` (přes Vercel, jinou cestou než moje IP): vynucená CSP s nonce, `frame-ancestors 'none'`, HSTS s `preload`, `X-Frame-Options: DENY`, `X-Robots-Tag: noindex, nofollow`. Před skriptem: `/tym/prihlaseni` 200, `/tym` a `/dashboard/tym` 307, neplatná pozvánka → `/tym/pozvanka/neplatna`, `/api/tym/google/callback` bez přihlášení → přihlášení. Runtime chyby za 2 h: žádné.
Nálezy: „chybí security.txt" je **falešný**: během zkoušení citlivých cest zapnul Vercel pro mou IP výzvu (`x-vercel-mitigated: challenge`, 403 i na `/`), stejně jako 2026-12-03; soubor `public/.well-known/security.txt` v repu je. DMARC `p=none` známé (STATE).
Opraveno: —
Zůstává: `security.txt` ověřit z jiné sítě; DMARC na `p=quarantine`/`reject` (Kryštof); ruční průchod `/tym` s přihlášením (konzole bez porušení CSP, nahrání fotky a souborů) při ostrém průchodu.

---

## 2026-12-24 — review a nasazení: Tým na produkci, anonymizace po odchodu (R-214)

- Produkce: migrace 195–204 přes připojení vlastníka z Klíčenky; schéma `team` nemá výchozí práva (pg_default_acl jen `public`, `ws`, `portal`, `storage`…),
  takže tabulky `team` nedostaly práva `admin_app` ani rolím API. `team-create-role.js` na produkci: `team_app` bez BYPASSRLS, do `public` ani tabulek `team`
  nevidí, bez člověka nevidí nic. Připojení `team_app` a `TEAM_INVITE_PEPPER` jen ve Vercel Production (sensitive) a v Klíčence, nikde vypsané;
  `.env.local` během běhu skriptu zálohovaný a vrácený beze změny.
- Nově `migrations/205_tym_odchod.sql` (`team.purge_departed_members`, SECURITY DEFINER s pevným `search_path`, EXECUTE jen `admin_app`; 42501 pro `team_app`,
  `anon`, `authenticated` v testu `tym-odchod`), `lib/admin/team/retention.ts` (statické SQL), krok v cronu `client-retention`. Anonymizovaný člověk nejde zapnout.
- Migrace 205 na produkci 2026-12-24, ověřeno čtením: EXECUTE jen `admin_app`, tabulky `team` bez práv `team_app`, `portal_app` a rolí API.
- Zůstává: účet člověka v Supabase Auth se při anonymizaci nemaže (sdílený projekt s `/klient`; řešit ručně při odchodu),
  Redirect URL `/tym` v Supabase a přesměrování Googlu nastaví Kryštof, `web-security-audit` po ostrém průchodu.

---

## 2026-12-24 — web-security-review: Tým TM10, celá oblast a GDPR (R-214)

- Scope: celá oblast Tým (migrace 195–204, `scripts/team-grants.sql`, `lib/team/`, `lib/admin/team/`, `app/tym/`, `app/api/tym/`, `components/team/`,
  `components/admin/team/`, `app/dashboard/tym/`, `app/api/tym-aktivita/`), nově `migrations/204_tym_gdpr.sql`, `lib/admin/contact-gdpr.ts`.
- Kontroly: všech 20 rout `app/api/tym/*` ověřuje člověka (`getTeamContext`/`requireTeam`), všechny akce `app/tym/**/actions.ts` berou člověka ze session
  (přihlašovací akce v `app/tym/actions.ts` jsou z TM02); každá funkce SECURITY DEFINER v 195–204 má pevné `search_path`; `team-create-role.js` po 204
  potvrdil, že `team_app` nevidí do `public` ani do tabulek `team` a bez člověka nevidí nic; testy oddělení (`tym-oddeleni`) a peněz (D-T2) v každé sadě.
- GDPR: výmaz kontaktu klienta nově smaže hovory týmu u jeho zakázek, zápisy práce a úkoly zbaví textu, odkazů a souborů (soubory do `storage_deletions`,
  čas a čísla zůstanou), smaže upozornění týmu k zakázce a schůzky týmu smaže v Googlu tokenem toho člověka. `team.erase_for_contact` smí jen `admin_app`
  (42501 pro `team_app` v testu). Export kontaktu má sekce `tym_hovory`, `tym_zapisy_prace`, `tym_ukoly`, `tym_schuzky`. Test `tym-gdpr` (4).
- Zůstává: zprávy lidí z týmu v chatu s klientem zůstávají jako Kryštofovy odpovědi (`portal_erase_member` maže jen zprávy klienta); údaje člověka, který odešel
  (jméno, e-mail, telefon, fotka), se zatím neanonymizují — lhůtu rozhodne Kryštof (`docs/admin/TYM-TEXTY-KE-SCHVALENI.md`). Texty pro klienty o týmu
  čekají na schválení. Ostrý průchod, migrace na produkci a nasazení jen se souhlasem.

---

## 2026-12-24 — web-security-review: Tým TM09, čísla týmu a novinky pro tým (R-214)

- Scope: `migrations/203_tym_statistiky.sql`, `scripts/team-grants.sql`, `lib/team/{stats,stats-model,paths}.ts`, `lib/admin/team/stats.ts`, `app/tym/{page,novinky/page}.tsx`,
  `components/team/{stats-grid,news-list,team-shell}.tsx`, `components/admin/team/team-stats.tsx`, `app/dashboard/tym/{page,clovek/[id]/page}.tsx`,
  `lib/ws/news-format.ts`, `lib/novinky/format.ts`, `scripts/novinky-check.mjs`, `app/dashboard/novinky/{editor,news-list}.tsx`.
- Findings: žádný. `team.member_stats(člověk)` je SECURITY DEFINER a smí ho jen `admin_app`; `team_app` jen `team.my_stats()` za sebe (člověk ze session,
  vypnutý nic; 42501 na `member_stats` v testu i na testovacím Neonu). Čísla jsou počty a minuty, žádné ceny (D-T2). `team.news()` vydá jen zveřejněné novinky
  s publikem `tym` (nadpis, text, štítek, odkaz, datum), do `ws` tým dál nevidí; text React escapuje, odkaz jen `https://` s `rel="noopener noreferrer"`.
  Publikum `tym` nejde e-mailem (rozesílka jen `workspace`), Workspace a klientský prostor ho nečtou. Test `tym-statistiky` (8).

---

## 2026-12-24 — web-security-review: Tým TM08, Google účet člověka a schůzky s klientem (R-214)

- Scope: `migrations/202_tym_schuzky.sql`, `scripts/team-grants.sql`, `lib/admin/google/{oauth,calendar}.ts` (token jako parametr, chování Kryštofa beze změny),
  `lib/team/{google,meetings,meetings-model}.ts`, `app/api/tym/google/{connect,callback}/route.ts`, `app/tym/schuzky/actions.ts`, `app/tym/{profil,kalendar,zakazky/[id]}/page.tsx`,
  `components/team/{meetings,project-detail}.tsx`, `lib/admin/calendar.ts`, `components/SmartCalendar.tsx`, `lib/admin/meetings/{service,recordings}.ts`.
- Findings: žádný zneužitelný. OAuth: `state` a PKCE v HttpOnly cookie jen pro `/api/tym/google`, obě routy chtějí přihlášeného člověka (`getTeamContext()`),
  návrat jen na pevnou cestu `/tym/profil?google=…`. Token: zašifrovaný, `team_app` tabulku nečte (42501 i na testovacím Neonu), admin čte jen sloupce bez tokenu
  (42501 na `refresh_token` v testu), vypnutý člověk o token přijde. Schůzka: člověk ze session, Zod (uuid, den, čas, délka, e-mail), databáze hlídá zakázku,
  propojení, časy, odkaz Meet a limit; Google událost bez zápisu u nás nezůstane (test). Admin schůzku týmu nezmění (trigger, test), výmaz GDPR projde.
  Kalendář člověka nevidí cizí schůzky týmu. GDPR: smazání události v Googlu u schůzky týmu v TM10 (DECISIONS #111). Test `tym-schuzky` (11).

---

## 2026-12-24 — web-security-review: Tým TM07, hovory, kalendář a harmonogram (R-214)

- Scope: `migrations/201_tym_hovory.sql`, `scripts/team-grants.sql`, `lib/team/{calls,calls-model,paths}.ts`, `app/tym/hovory/{actions,page}.tsx`,
  `app/tym/kalendar/page.tsx`, `app/tym/{page,zakazky/[id]/page}.tsx`, `components/team/{call-dialog,call-list,calendar-month,schedule,project-detail,team-shell}.tsx`,
  `lib/admin/team/{calls,activity,activity-model,member-detail}.ts`, `components/admin/team/{call-list,team-work-card,activity-feed}.tsx`, `app/dashboard/tym/clovek/[id]/page.tsx`.
- Findings: žádný zneužitelný. Akce: člověk ze `getTeamContext()`, Zod (uuid, den, čas, délky), dny předem i v databázi; SQL jen parametry. `team_app`
  nečte `team.calls` (42501 ověřeno i na testovacím Neonu), funkce hlídají přidělenou zakázku, po přeřazení předchozí člověk nic, vypnutý nic,
  žádná funkce nevrací peníze. Kalendář člověka nedostane název, popis ani odkaz Kryštofovy schůzky (test s „nabídka 50 tisíc“). Odkaz Zavolat jen
  `tel:` z očištěných číslic (`lib/contacts/href.ts`). Text hovoru React escapuje. GDPR export a výmaz hovory zatím nezahrnují (DECISIONS #110, TM10).
  Test `tym-hovory` (12) včetně oddělení dvou lidí a Europe/Prague přes letní čas.

---

## 2026-12-24 — web-security-review: Tým TM06, Kryštofův přehled (R-214)

- Scope: `migrations/200_tym_prehled.sql`, `lib/admin/team/{activity,activity-model,member-detail,work}.ts`, `app/api/tym-aktivita/stav/route.ts`,
  `app/dashboard/tym/{page,deje/page,clovek/[id]/page}.tsx`, `components/admin/team/{activity-feed,activity-filters,members-list,today-card}.tsx`,
  `components/chat/chat-live.tsx`, `app/klient/proces/actions.ts` (upozornění člověku po rozhodnutí klienta).
- Findings: žádný. Všechno jen čte rolí `admin_app` za `requireAdminPage()`; otisk `/api/tym-aktivita/stav` jen s `getAdminSession()` (401), vrací
  jen ETag bez obsahu. Filtr z adresy projde Zodem (uuid, známý druh), nesmysl = bez filtru; text dotazu je konstanta, hodnoty jen `$1–$4`. Cesta
  `/api/tym-aktivita` nespadá pod prefix `/api/tym` (proxy brána, team session). Odkaz v proudu jen `https://` s `rel="noopener noreferrer"`, soubory
  přes dosavadní admin routy. Proud ani detail člověka nevrací ceny. Upozornění člověku po „Sedí / Ještě upravit“ jde jen aktivnímu člověku, který
  zakázku má, s odkazem `/tym/zakazky/…`. Nová role ani tabulka s osobními údaji nepřibyla (migrace 200 jen druhy upozornění a indexy).
  Test `tym-prehled` (8) včetně oddělení dvou lidí.

---

## 2026-12-24 — web-security-review: Tým TM05, zápis práce, stopky a hotová práce přes Kryštofa (R-214)

- Scope: `migrations/199_tym_prace.sql`, `scripts/team-grants.sql`, `lib/team/{work,work-model,projects}.ts`, `lib/admin/team/work.ts`, `lib/admin/work-time.ts`,
  `app/work-time-actions.ts`, `app/tym/prace/actions.ts`, `app/api/tym/prace/{route,soubory/[id]}`, `app/api/tym-prace/soubory/[id]`, `app/team-actions.ts`
  (schválení a vrácení práce), `components/team/work-*.tsx`, `components/admin/team/{work-review-list,team-work-card,today-card}.tsx`, cron `meeting-reminders`.
- Findings: žádný zneužitelný po opravě níž. Zápis stejný původ + `getTeamContext()` + Zod + limit 60/10 min; databáze znovu ověří zakázku, úkol, položku,
  den, odkaz https, čas, limity a složku souboru; soubor podle bajtů, nahrání až po ověření zakázky nebo stopek, při selhání se smaže. SQL jen parametry
  (pevné části dotazu jsou konstanty). Text zápisu React escapuje, odkaz jen `https://` s `rel="noopener noreferrer nofollow"`, odkaz upozornění jen
  `/tym/…`. Test `tym-prace` (19): `team_app` nečte `team.work_log`, `work_log_files`, `work_time_entries` ani `portal.work_items`, vnitřní pomůcky
  nespustí, žádná funkce `team.*` nevrací peníze, cizí zakázka / úkol / položka nic, vypnutý nic, po přeřazení předchozí nic, soubor stáhne jen autor
  nebo člověk se zakázkou, klient nevidí nic, co Kryštof neschválil.
- Fixed: trigger `portal.sync_work_note` by větu člověka z týmu u položky ukázal klientovi hned po zápisu (D-T3); záznamy s `team_member_id` se už
  nepromítají. Kryštofův výkaz, sazba, běžící stopky a úpravy záznamů berou jen jeho čas (`team_member_id IS NULL`), aby člověk z týmu nezablokoval
  jeho stopky a Kryštof omylem nesmazal cizí záznam.
- Accepted: čas na položce na tabuli Práce › Proces sčítá i čas týmu (DECISIONS #109).
- Left open: migrace 199 jen na testovacím Neonu (s 150 a 151, které tam chyběly), naostro neprošlo.

## 2026-12-24 — web-security-review: Tým TM04, úkoly (R-214)

- Scope: `migrations/198_tym_ukoly.sql`, `scripts/team-grants.sql`, `lib/team/{tasks,tasks-model}.ts`, `lib/admin/team/tasks.ts`, `app/tym/ukoly/`,
  `app/api/tym/ukoly/{odevzdat,soubory/[id]}`, `app/api/tym-ukoly/soubory/[id]`, `app/team-actions.ts` (úkoly), `app/dashboard/tym/`, `components/{team,admin/team}/task-*`.
- Findings: žádný zneužitelný. Akce a routy: `requireAuth` / `getAdminSession` u admina, `getTeamContext()` u týmu, Zod s délkami; databáze znovu ověří
  vlastníka úkolu, stav, limity, odkazy https a složku souboru. SQL jen parametry (výpis úkolů skládá pevné části textu, žádný vstup). Odkazy z odevzdání
  jen `https://`, soubory s `attachmentHeaders`. Odkaz upozornění jen `/tym/…`. Test `tym-ukoly` (19): `team_app` nečte tabulky úkolů ani vnitřní
  `lock_my_task`, `anon`/`authenticated` nic nespustí, cizí úkol a cizí soubor nic, vypnutý nic, žádná funkce `team.*` nevrací peníze.
- Fixed: regulární výraz odkazu v DB (Postgres nepovolí opakování nad 255) nahrazen kontrolou délky a tvaru.
- Accepted: soubory úkolů v bucketu `chat-prilohy` místo nového bucketu (DECISIONS #108).
- Left open: migrace 198 nikde neaplikovaná, úkoly naostro neprošly.

## 2026-12-23 — test: Tým TM02, testovací účet a průchod přihlášené části
Spouštěč: ověření přihlášení do `/tym` lokálně proti testovacímu Neonu (souhlas Kryštofa s migracemi 195 a 196 tam i s testovacím účtem)
Rozsah: migrace 195, 196 a role `team_app` na testovacím Neonu (`ep-shiny-union`); uživatel `tym-test@example.com` v Supabase `zakaziq` (id `f3eb4b30-…`) vložený SQL do `auth.users` a `auth.identities` mimo hook registrace (hook čte produkční databázi, kde pozvánky týmu ještě nejsou), heslo vygenerované lokálně, do Supabase šel jen bcrypt otisk, heslo jen v ignorovaném `.env.local` worktree; `app_metadata.zakaziq_team = true`. Ověřovací aplikace zapnutá průchodem aplikace.
Výsledek: oddělení drží i naostro (jen vlastní zakázky, cizí 404, `/api/ws` 403, vypnutý 401 a „bez přístupu"), druhý faktor nejde přeskočit, špatné heslo i kód obecnou hláškou.
Nálezy: `/api/tym/{dokumenty,media}` vracely 500 bez tabulek 154 a 155.
Opraveno: chybějící tabulka = 404.
Zůstává: účet smazat po TM10 (`delete from auth.users where id = 'f3eb4b30-84f1-42ea-8438-4a258de43a85'`); registrace z pozvánky, značka a fotka jen na produkci.

## 2026-12-23 — review: Tým TM02, přihlášení, Zakázky a Profil (R-214)
Spouštěč: nové přihlášení, proxy, routy se soubory a migrace 196 před commitem (`web-security-review`)
Rozsah: `app/tym/**`, `app/api/tym/{dokumenty,media,foto}`, `lib/team/{context,paths,marker,auth-limits,projects}.ts`, `lib/supabase/{proxy,team-marker}.ts`, `proxy.ts`, `lib/security/csp.ts`, `components/team/*`, `migrations/196_tym_zakazky.sql`, `scripts/team-grants.sql`
Výsledek: 1 nález, opravený. Žádný secret v prohlížeči (klíč service role jen v `lib/supabase/team-marker.ts` na serveru), vstupy přes Zod s délkami, SQL jen parametry, funkce `team.*` SECURITY DEFINER s pevnou cestou a dynamickým SQL jen s `USING`, žádné HTML z cizího textu, odkaz na web klienta jen http(s), návrat po přihlášení jen v `/tym`, limity pokusů u přihlášení i rout. Testy: `tym-zakazky` (oddělení dvou lidí v detailu, obrázcích a dokumentech, smlouva a skrytý soubor nevydané, vypnutý nevidí nic, fotka jen do vlastní složky, kontrola názvů sloupců bez peněz), `tym-pristup` (proxy pro admina, klienta a člověka z týmu, `requireTeam` včetně vypnutého a bez druhého faktoru).
Nálezy: `/api/tym/foto` četlo tělo přes `req.formData()` bez stropu (chunkovaný požadavek by načetl celé tělo do paměti).
Opraveno: `readFormDataLimited` se stropem 2 MB + 64 kB.
Zůstává: migrace 196 a role `team_app` nikde neaplikované; průchod pozvánka → heslo → ověřovací aplikace → Zakázky naostro; DECISIONS #106.

## 2026-12-22 — deploy: Správa webů SW01–SW04 na produkci
Spouštěč: nasazení `29cd2ac` (`dpl_59YM…`) s migracemi 192–194 a úlohou pg_cron `zakaziq-sprava-kontrola`
Rozsah: veřejné odpovědi nových rout, práva nových tabulek a funkcí `portal`, klíč spouštěče
Výsledek: 0 nálezů. `/zprava/<nesmysl>` 404, `/klient/sprava` a `/dashboard/sprava` bez přihlášení 307, `/api/cron/sprava-kontrola` bez klíče 401, s klíčem 200. Tabulky jen `admin_app`, `anon`/`authenticated` nic, funkce `portal` jen `portal_app` (a vlastník). `SITE_CHECKS_SECRET` jen ve Vercel Production (sensitive), Klíčence a Vaultu, nikde vypsaný. Vercel 40 min bez běhových chyb.
Nálezy: žádné
Opraveno: —
Zůstává: `PAGESPEED_API_KEY` (omezit v Google Cloud jen na PageSpeed Insights API); ostrý průchod za přihlášením.

## 2026-12-22 — review: Správa webů SW04, měsíční zpráva (R-213)
Spouštěč: nová veřejná stránka s tokenem, nové funkce `portal` a e-mail klientovi před commitem (`web-security-review`)
Rozsah: `migrations/194_sprava_zpravy.sql`, `lib/admin/sites/{reports,report-model,report-token}.ts`, `app/zprava/[token]/page.tsx`, `app/klient/sprava/page.tsx`, `lib/portal/managed-sites.ts`, `components/{sites,portal,admin/sites}/*`, `app/sites-actions.ts`, `lib/admin/{deferred,deferred-jobs,contact-gdpr}.ts`, `next.config.mjs`
Výsledek: 0 nálezů. Token z `randomBytes(32)`, v DB jen otisk (test), unikátní; neznámý token, koncept i ukončená správa 404 (test). Stránka noindex, bez nedůvěryhodného HTML, CSP beze změny. Funkce `portal` vrací jen weby a zprávy klienta (test oddělení dvou klientů jako `portal_app`), `portal_app` nemá přístup k tabulkám (test). Akce po `requireAuth`, Zod s délkami, SQL jen parametry, `sql-guard` prošel. Nic neodejde bez klepnutí, Zpět ruší odeslání (test). Export GDPR bez otisku tokenu.
Nálezy: žádné
Opraveno: —
Zůstává: migrace 194 a průchod naostro v SW05 se souhlasem; DECISIONS #104.

## 2026-12-21 — review: Správa webů SW03, PageSpeed a grafy (R-212)
Spouštěč: nové odchozí volání Google API s klíčem a nové čtení v detailu webu (`web-security-review`)
Rozsah: `lib/admin/sites/{checks,monitor,charts,queries}.ts`, `components/admin/sites/charts.tsx`, `app/dashboard/sprava/[id]/page.tsx`
Výsledek: 0 nálezů. Klíč jen ze serverové env, v adrese API (jiný způsob API nemá), chyba volání se nepropisuje do logu ani odpovědi (test s chybou obsahující klíč). Do PSI jde jen uložená https adresa webu. SQL jen parametry, `sql-guard` prošel. Grafy vykreslují jen čísla a data z databáze, žádný cizí text.
Nálezy: žádné
Opraveno: —
Zůstává: `PAGESPEED_API_KEY` v Google Cloud omezit jen na PageSpeed Insights API (SW05); DECISIONS #103.

## 2026-12-21 — review: Správa webů SW02, hlídání (R-211)
Spouštěč: nové odchozí požadavky na adresy zadané uživatelem a nová route před commitem (`web-security-review`)
Rozsah: `migrations/193_sprava_hlidani.sql`, `lib/admin/sites/{checks,monitor}.ts`, `app/api/cron/sprava-kontrola/route.ts`, `components/admin/sites/{monitor-card,sms-toggle,today-card}.tsx`, `app/sites-actions.ts` (`setSiteSmsAction`)
Výsledek: 0 nálezů. SSRF: adresa se před každou kontrolou ověří znovu (DNS, všechny adresy veřejné), spojení jen na ověřenou IP, přesměrování se nesleduje (test: 3xx na 127.0.0.1 neotevře druhý požadavek, localhost, 10/8, 192.168/16, ::1 a 169.254.169.254 se neotevřou). Route bez klíče 401 (test). SQL jen parametry, `sql-guard` prošel. Text příčiny výpadku je pevný český text z kódu, ne odpověď serveru. Tabulky jen `admin_app`, `anon`/`authenticated` výslovně REVOKE.
Nálezy: žádné
Opraveno: —
Zůstává: pg_cron a `SITE_CHECKS_SECRET` až v SW05 se souhlasem; DECISIONS #102.

## 2026-12-21 — review: Správa webů SW01 (R-210)
Spouštěč: nové tabulky s osobními údaji a nové server actions před commitem (`web-security-review`)
Rozsah: `migrations/192_sprava_webu.sql`, `lib/admin/sites/{model,queries,service}.ts`, `app/sites-actions.ts`, `app/dashboard/sprava/`, `components/admin/sites/`, `lib/admin/contact-gdpr.ts`, `lib/admin/invoice-drafts.ts`
Výsledek: 0 nálezů. Akce jen po `requireAuth`, stránky po `requireAdminPage`, vstupy přes Zod s délkami, SQL jen parametry (hledání přes `likeContains`, do textu dotazu jdou jen pevné kusy), adresa webu jen veřejné https (kód odmítne IP, localhost, port a přihlašovací údaje, DB `CHECK url ~ '^https://'`), odkaz na web s `rel="noopener noreferrer"`, texty deníku vykresluje React jako text
Nálezy: žádné
Opraveno: —
Zůstává: tabulky dostanou práva pro `admin_app`, `anon` a `authenticated` výslovně nic (migrace 192, REVOKE kvůli výchozím právům z R-200). Výmaz kontaktu smaže weby, deník i pravidelnou fakturu webu, export je obsahuje (test `admin-gdpr-kontakt`). Odchozí kontroly cizích adres přijdou až v SW02 a dostanou vlastní záznam

## 2026-12-22 — review: doklady k nákladům z e-mailu, export a retence (R-202, NA02)
Spouštěč: nová veřejná route a export před commitem (`web-security-review`)
Rozsah: `app/api/public/naklady/route.ts`, `app/api/costs/export/route.ts`, `lib/admin/cost-docs/{export,export-model,documents,model}.ts`, `components/admin/costs/costs-export.tsx`, `app/api/cron/client-retention/route.ts`
Výsledek: 0 nálezů. Veřejná route: limit 20/min na IP před klíčem, Bearer `COSTS_API_KEY` v konstantním čase (bez env 401), strop těla před parsováním, Zod s délkami, kontrola base64, typ z bajtů (HTML → 415), jméno souboru čistí `cleanFilename` a do cesty v úložišti se nedostane; náklad nevzniká bez člověka (test). Export: session, jen GET bez zápisu, `no-store`, `nosniff`, `sandbox`, jméno souboru jen z čísla roku, rok a část validované (test `2026' OR 1=1` → 400), CSV přes `toCsv` s apostrofem proti vzorcům (test), názvy v ZIP jen `[A-Za-z0-9-]`. SQL jen tagged template s parametry (`= ANY($1::uuid[])`), `sql-guard` a `prompt-guard` prošly. UI bez `dangerouslySetInnerHTML`. Bez nové závislosti a `NEXT_PUBLIC_`; nová env `COSTS_API_KEY`; CSP beze změny
Nálezy: žádný
Opraveno: nic
Zůstává: `COSTS_API_KEY` do Vercel Production a credential v n8n (Kryštof, se souhlasem); lhůta uchování dokladů s účetní (`[DOPLNIT]`, DECISIONS #116)

## 2026-12-21 — audit: práva po migracích 188–190 na produkci (Supabase)
Spouštěč: migrace Reklam a Smluv na produkci (souhlas Kryštofa), přes konektor Supabase jako `postgres`, protože připojení vlastníka lokálně není
Rozsah: 25 nových tabulek `ads_*`, `contract*`, `signature_assets`, funkce `portal.ads_reports`, omezení `admin_deferred_kind_check`
Výsledek: 1 nález, opravený. `anon` ani `authenticated` k žádné nové tabulce ani funkci nemají přístup, `portal_app` funkci spustí, `anon` ne
Nálezy: výchozí práva schématu `public` (z přesunu do Supabase, R-200) dávají `admin_app` `arwd` na každou novou tabulku, takže `admin_app` mohl měnit a mazat `contract_signatures` (záznam podpisu má být jen ke čtení a přidávání, #096); trigger šel obejít nastavením `zakaziq.contract_purge`
Opraveno: `REVOKE UPDATE, DELETE, TRUNCATE ON contract_signatures FROM admin_app` na produkci, ověřeno čtením (INSERT ano, UPDATE a DELETE ne)
Zůstává: REVOKE doplnit přímo do `migrations/190_smlouvy.sql` (sezení Smluv); každá budoucí tabulka s omezenými právy potřebuje výslovný REVOKE, výchozí práva jinak dají `admin_app` vše

## 2026-12-21 — review: Reklamy RK07, zprávy pro klienty a Conversions API (R-206)
Spouštěč: nová funkce klientského prostoru a odesílání osobních údajů Metě před commitem (`web-security-review`)
Rozsah: `migrations/189_reklamy_klienti.sql`, `lib/admin/ads/{capi,client-report-model,client-reports,accounts,meta-sync,journal-load}.ts`, `lib/portal/ads-reports.ts`, `app/ads-actions.ts`, `app/klient/projekt/[id]/page.tsx`, `components/{admin/ads,client-ads,portal}/…`
Výsledek: 2 nálezy, opravené před commitem: (1) dotaz kandidátů pro Conversions API vkládal kus SQL jako parametr a padal (zachytil test, nic se neodesílalo); (2) chyba od Mety mohla obsahovat token v jiném tvaru, než hlídá `redactSourceError`, teď se nahrazuje i přesná hodnota (test). Jinak: oddělení dvou klientů pod rolí `portal_app` (test, cizí člen `P0002`), `portal_app` bez práv na tabulky reklam (test), zveřejnění a Zpět jednou dávkou, otisky místo e-mailu a telefonu (test, v těle požadavku ani v DB žádný čitelný údaj), klientský účet se neposílá (test), vypnuté bez potvrzení a bez env (test), token v těle, ne v adrese (test). Bez nové závislosti; nové env `META_CAPI_*`; CSP beze změny.
Zůstává: migrace 189 neaplikovaná nikde; datová sada, token a zmínka v zásadách ochrany údajů na vizeon.cz (Kryštof, STATE).

## 2026-12-21 — review: Reklamy RK06, leady z formulářů a značky z odkazu (R-206)
Spouštěč: nová veřejná route (webhook Mety) a rozšíření veřejného kontraktu poptávek před commitem (`web-security-review`)
Rozsah: `app/api/public/reklamy/meta-leady/route.ts`, `lib/admin/ads/{lead-ads,lead-intake,tracking,lead-sources,contact-ad,meta-source,meta-sync,sync,source}.ts`, `types/{ads-tracking,web-lead,booking}.ts`, `lib/web-leads.ts`, `lib/admin/contact-gdpr.ts`, `components/admin/ads/{lead-sources,copy-text,contact-ad,entity-panel,views}.tsx`, karta kontaktu
Výsledek: 1 nález, opravený před commitem: přiřazení poptávky z webu padalo na vyhrazeném slově `only` v SQL (zachytil nový test, poptávka sama se ukládala dál). Jinak: podpis i ověřovací token v konstantním čase (test), bez nastavení 503, `hub.challenge` jen jako text s omezenými znaky; z webhooku jen `leadgen_id`, data z Mety tokenem; idempotence i při souběhu (test); chyba Mety do logu zakrytá (test s tokenem v textu); odpovědi formuláře jako text, bez doplnění cizího kontaktu; nová pole kontraktu nepovinná s délkami; výmaz a export kontaktu včetně přiřazení přes Hovory podle e-mailu (test). Bez migrace a závislosti; nové env `META_WEBHOOK_VERIFY_TOKEN`; CSP beze změny.
Zůstává: oprávnění `leads_retrieval`, webhook v aplikaci Mety a env nastaví Kryštof (STATE, plán oddíl 19); formulář vizeon.cz musí značky posílat (práce v repu webu).

## 2026-12-20 — review: Reklamy RK04, rozbory od AI (R-206)
Spouštěč: nové veřejné routy a vstup od AI před commitem (`web-security-review`)
Rozsah: `lib/admin/ads/{analysis-format,analyses,context}.ts`, `app/ads-analysis-actions.ts`, `app/api/public/reklamy/{kontext,rozbory}/route.ts`, `components/admin/ads/{analyses,analyses-controls,views}.tsx`, `.claude/skills/zakaziq-rozbor-reklam/SKILL.md`
Výsledek: 0 nálezů. Routy za `verifyBearerApiKey` (bez proměnné odmítnou, test), limit, strop těla, Zod `strict` (test s polem navíc); akce za `requireAuth` se Zodem; SQL jen parametry, poddotaz účtu přes pevný text (REVIEWED v `sql-guard`); kontext bez jmen z CRM (test), volný text přes `cleanForPrompt`; text od AI bez HTML, doporučení ořezaná a `tyka_se` ověřené proti účtu (test s neexistující položkou); Zpět u rozhodnutí i smazání. Bez nové závislosti a migrace; nové env `ADS_REVIEW_API_KEY`.
Zůstává: klíč a cloudovou úlohu nastaví Kryštof (STATE, Otevřené položky).

## 2026-12-20 — review: Reklamy RK05, Marketing API (R-206)
Spouštěč: napojení na externí službu před commitem (`web-security-review`)
Rozsah: `lib/admin/ads/{meta-config,meta-source,meta-sync,accounts,preview,sync,creatives,load,model}.ts`, `app/ads-actions.ts`, `app/api/ads/nahled/[id]/route.ts`, `app/api/cron/meeting-reminders/route.ts`, `components/admin/ads/{settings,account-controls,views,creatives,entity-panel}.tsx`
Výsledek: 0 nálezů. Token a tajný klíč jen v env na serveru (`server-only`), token v hlavičce, `appsecret_proof`, token se odstraní i z adresy další stránky; chyby zakryté před uložením a logem (test s tokenem v textu chyby); jen GET (test); připojit jde jen účet z `/me/adaccounts`, ID přes Zod; akce za `requireAuth`; SQL jen parametry, bez skládání textu dotazu. Náhled obrázku: route za `getAdminSession`, stáhne jen adresu uloženou u reklamy z CDN Mety, bez přesměrování, typ a velikost hlídané (test s HTML odpovědí a cizím hostem), CSP `img-src` beze změny. Bez nové závislosti a migrace; nové env `META_SYSTEM_USER_TOKEN`, `META_APP_SECRET`.
Zůstává: token nastaví Kryštof (STATE, Otevřené položky); token systémového uživatele bez expirace je přijaté riziko (DECISIONS #097).
## 2026-12-20 — review: Reklamy RK03 (R-206)
Spouštěč: deník, poznatky, upozornění a Nastavení před commitem (`web-security-review`)
Rozsah: `lib/admin/ads/{journal,journal-store,journal-entry,journal-load,review,alerts,alerts-store,alerts-count,settings,manage,sync,load}.ts`, nové akce v `app/ads-actions.ts`, `components/admin/ads/{journal,journal-controls,alerts-card,settings-form,entity-extras,today-card,views,campaign-tree,entity-panel}.tsx`, odznak `lib/admin-counts.ts`, karta na Dnes.
Výsledek: 1 nález, opravený. Upozornění „Lead bez reakce" ukládalo jméno kontaktu do `ads_alerts.detail` a výmaz kontaktu na žádost by ho tam nechal; teď se jméno neukládá a čte se z kontaktu při zobrazení (test). Jinak: všechny akce za `requireAuth` se Zodem (UUID, délky textů 300/500/1000, výsledek a druh z výčtu, částky kladné a se stropem), položka ručního záznamu musí v účtu existovat (tabulka z pevného výběru, REVIEWED v sql-guard), SQL jen parametry, nový text v dotazech je jen konstantní poddotaz účtu; Nastavení ukládá jen známé klíče a ostatní obsah `ads_settings` slučuje (`||`); texty deníku a poznatků React vykresluje jako text. Chyba upozornění ani deníku synchronizaci neshodí, chyba zdroje jde do upozornění už skrytá (`redactSourceError`). Bez nové routy, migrace, závislosti, env ani `NEXT_PUBLIC_`; CSP beze změny.
Zůstává: poznatky a Proč jsou volný text, kontext pro AI (RK04) je musí předat jako nedůvěryhodný (`lib/ai/untrusted.ts`).

## 2026-12-20 — review: Reklamy RK02 (R-206)
Spouštěč: rozšíření sekce před commitem (`web-security-review`)
Rozsah: `lib/admin/ads/{crm,creatives,attributions,load}.ts`, nové akce v `app/ads-actions.ts`, `components/admin/ads/{creatives,leads,lead-controls,overview,views}.tsx`
Výsledek: 0 nálezů. Akce přiřazení, Zpět, zrušení a vrácení za `requireAuth` se Zodem (UUID, ID kampaně regexem); kampaň musí patřit aktivnímu účtu; zrušit jde jen ruční přiřazení (formulář Mety a UTM ne); SQL jen parametry, nový text v dotazu je jen konstantní poddotaz účtu (REVIEWED v sql-guard); jména kontaktů jako text, odkaz na kontakt jen z UUID; přiřazení k ukázkovým kampaním se maže s ukázkovými daty. Při chybějícím sloupci CRM na starší databázi se vypne jen ten dotaz a do logu jde jen text chyby.
Zůstává: kontext pro AI (RK04) nesmí nést jména a kontakty z Leadů (plán oddíl 13).

## 2026-12-20 — review: Reklamy RK01 (R-206)
Spouštěč: nová sekce adminu před commitem (`web-security-review`)
Rozsah: migrace 188 (tabulky `ads_*`), `lib/admin/ads/` (zdroj, ukázkový zdroj, synchronizace, výpočty, načítání), `app/ads-actions.ts`, `components/admin/ads/`, `app/dashboard/reklamy/`
Výsledek: 0 chyb, 1 nález opravený. Stránka za `requireAdminPage`, akce za `requireAuth` a bez vstupu; parametry adresy jen ze seznamu povolených hodnot nebo regexem (`parseAdsItem`, UUID); SQL jen parametry (data ze zdroje jako jeden JSON parametr přes `jsonb_to_recordset`, poddotaz výběru účtu je konstantní text, zapsaný v REVIEWED sql-guard); žádné HTML z cizích dat, obrázek a odkaz kreativy jen přes `safeHttpsUrl`; tabulky jen pro `admin_app`. Ukázková data se na Vercel Production nenačtou (`demoAllowed`).
Nálezy: chybová hláška zdroje se ukládá do `ads_accounts.sync_error` a píše do logu; u Marketing API (RK05) by mohla nést adresu s `access_token`.
Opraveno: `redactSourceError` skryje `access_token`, `appsecret_proof`, `client_secret` a token Mety (`EAA…`) před uložením i logem, test v `ads-sync`.
Zůstává: náhledy kreativ z Mety (`*.fbcdn.net`) CSP `img-src` zatím nepustí; řeší se v RK05 se zápisem do `CSP-LOG.md`. Po migraci 188 na produkci ověřit, že `ads_*` nevidí `anon` ani `authenticated`.

## 2026-12-21 — review: Smlouvy SM07, klientský prostor a GDPR (R-205, DECISIONS #096, migrace 190)
Spouštěč: před commitem (`web-security-review`), větev `admin/smlouvy`
Rozsah: funkce `portal.contracts`, `portal.contract_obligations`, `portal.contract_pdf` v migraci 190, routa `/api/klient/smlouvy/[id]`,
připomínka klientovi e-mailem (`remindObligations`), výmaz a export kontaktu (`lib/admin/contact-gdpr.ts`, `lib/admin/contracts/gdpr.ts`), retence konceptů
Výsledek: 0 chyb. SQL jen parametry (`sql-guard`), žádné HTML z dat (`xss-guard`), `portal_app` bez práv na tabulky smluv (test 42501),
člen jiného klienta i cizí nebo nepodepsaná smlouva = P0002/404, routa bez session 401. Nová env ani CSP ne.
Nálezy: první verze výmazu používala dočasnou tabulku, kterou `admin_app` vytvářet nemusí; přepsáno na pole.
Opraveno: v témže commitu.
Zůstává: lhůta uchování podepsaných smluv `[DOPLNIT]`; migrace 190 nikde neaplikovaná; ostrý průchod `/klient` na 390 a 1280 px.

## 2026-12-17 — review: noční záloha databáze (R-201, DECISIONS #091)
Spouštěč: nová role s BYPASSRLS a nový secret mimo Vercel
Rozsah: `scripts/zaloha-create-role.mjs`, workflow `zaloha.yml` v soukromém repu `zakaziq-zalohy`, šifrování a obnova
Výsledek: 0 chyb. Role `zaloha_ro` čte všechna tři schémata, zápis odmítnut (ověřeno skriptem), heslo nikde nevypsané
(jen `.migrace/zaloha.env` 0600 → `gh secret set` z roury). Repo záloh soukromé (ověřeno `gh repo view`). První běh prošel,
artefakt stažený a rozšifrovaný klíčem z Klíčenky, lokální kopie smazané.
Nálezy: repo ZakazIQ je veřejné, artefakty by byly veřejně ke stažení → záloha v samostatném soukromém repu.
Opraveno: —
Zůstává: soukromý klíč `age` do správce hesel (Kryštof); dump z přepnutí `.migrace/zakaziq.sql` smazat potom.

## 2026-12-13 — review: kalendář, druh termínu a kolize jen mezi schůzkami (R-197, migrace 184)
Spouštěč: před commitem a deployem (`web-security-review`), větev `admin/kalendar-druh-terminu`
Rozsah: `app/calendar-actions.ts` (`insertEvent`, `updateCalendarEvent`, `deleteCalendarEvent`, `restoreCalendarEvent`), `components/{AdminEventModal,SmartCalendar}.tsx`, `lib/admin/{calendar,calendar-lanes}.ts`, `lib/types.ts`, migrace 184 (nový sloupec `calendar_events.appointment_type`, nové těla `check_calendar_overlap` a `check_consultation_overlap`).
Výsledek: 0 chyb. Akce dál volají `requireAuth`; druh termínu ověřuje server výčtem (`appointmentTypeOf`, neznámá hodnota → „Neznámý druh termínu."), snímek pro Zpět Zodem (`z.enum(APPOINTMENT_TYPES)`), databáze navíc CHECK (blokace druh mít nesmí). SQL jen parametry. Druh se v rozhraní vykresluje jen jako text z pevné tabulky popisků, sloupce mřížky jsou čísla. Hlídač kolizí zůstává v databázi (R-005), výjimka platí jen pro telefonát a nedotýká se volných termínů pro klienty (`consultation_free_slots`). Bez nové routy, env, závislosti a změny CSP.
Nálezy: žádné.
Zůstává: —

## 2026-12-12 — review: cold calling, úpravy sekce (R-192, migrace 181)
Spouštěč: před commitem (`web-security-review`), větev `admin/cold-upravy`
Rozsah: `app/cold-calling-actions.ts` (`callbackAt`, `restore` u opravy výsledku, `setColdListIndustryAction`, `undoColdListIndustryAction`), `lib/admin/cold/{calls,handoff,lists,manual,portfolio}.ts`, `lib/admin/contact-sync.ts`, `lib/admin/meetings/entry.ts`, `components/admin/cold/{call-mode,quick-meeting,call-outcome,list-industry}.tsx`, migrace 181.
Výsledek: 0 chyb. Nové a změněné akce volají `requireAuth` a Zod (UUID, výčty stavů a výsledků, termíny ISO od 5 minut zpátky po 366 dní dopředu, obor do 80 znaků, nejvýš 5000 id pro Zpět). Rychlá schůzka jde přes `domluvitSchuzku` (stejné schéma a služba jako velký formulář), e-mail hosta se validuje tam a k firmě se zapíše jen platný a ne u Nevolat. SQL jen parametry; vložený fragment `HOVORY_UNDO_CTES` je konstanta v kódu jako `RESTORE_FROM_BEFORE`. Propis kontakt ↔ firma ↔ Hovory kopíruje jen e-mail, telefon a jméno mezi tabulkami, které už osobní údaje firmy nesou (výmaz a export kontaktu je zahrnují od CC06), Nevolat se nemění. Bez nové routy, env, závislosti a změny CSP; `sql-guard` a `xss-guard` prošly.
Nálezy: žádné.
Zůstává: —
## 2026-12-10 — review: Doklady k nákladům (R-202, NA01, migrace 179)
Spouštěč: před commitem (`web-security-review`), větev `admin/naklady-ai`
Rozsah: `app/api/costs/documents/{route.ts,[id]/route.ts}`, `app/cost-docs-actions.ts`, `lib/admin/cost-docs/{model,extract,documents,ready}.ts`, `lib/admin/costs.ts`, `components/admin/costs/{cost-docs-upload,cost-docs-review,today-card}.tsx`, migrace 179
Výsledek: 0 chyb. Nahrání: `getAdminSession`, `sameOrigin`, `readFormDataLimited` (4 MB + 64 kB), právě jeden soubor, typ z bajtů, cesta v úložišti bez jména od uživatele. Stažení: UUID, přihlášení, privátní bucket, `nosniff`. Akce: `requireAuth`, Zod (IČO 8 číslic, částka kladná, měna CZK/EUR, délky), `Result` bez throw. SQL jen parametry; dva vložené fragmenty (`costDocColumns`, `costCzkAmount`) jsou konstanty v kódu, zapsané v `sql-guard` REVIEWED. Model: dokument jako nedůvěryhodný (`prompt-guard` DOCUMENT_READERS), výstup Zod + `cleanExtract`, nic nezapisuje sám. Žádný secret v klientu, žádné `dangerouslySetInnerHTML`, CSP beze změny.
Nálezy: žádné.
Zůstává: úklid zahozených dokladů a retence souborů (NA02); skutečné čtení modelem zatím jen s podvrženou odpovědí v testech.

## 2026-12-10 — review: AI asistent, Poslat ukázku znovu (migrace 178)
Spouštěč: před commitem (`web-security-review`), větev `main` (admin)
Rozsah: `app/outreach-demo-actions.ts` (`resendOutreachDemoAction`), `lib/admin/outreach-demo-{resend,delivery}.ts`, `lib/email.ts` (`sendPlainEmailWithId`), `components/admin/ai-asistent/{demo-resend,contact-detail}.tsx`, `lib/admin/{email-deliveries,contact-gdpr,outreach-crm}.ts`, migrace 178.
Výsledek: 0 chyb. Akce volá `requireAuth` a Zod (UUID, předmět bez nového řádku do 200 znaků, text do 4000). Adresáta a odkaz čte server z databáze (e-mail kontaktu firmy, R-141; odkaz jen `demoUrlOk`, navrhy.vizeon.cz), z prohlížeče jde jen předmět a text, takže okno nejde použít k poště komukoli ani k cizímu odkazu; text bez odkazu na ukázku se odmítne, druhé odeslání do 60 s taky. HTML e-mailu skládá `buildPlainLayout` (escapování, odkazy jen http/https). SQL jen parametry, nová tabulka má CHECK na odkaz a délky, právo `admin_app` bez UPDATE, `ON DELETE CASCADE` s firmou (výmaz kontaktu 156 ji smaže), export údajů kontaktu ji obsahuje. Bez nové routy, env, závislosti a změny CSP; `sql-guard` a `xss-guard` prošly.
Nálezy: žádné.
Zůstává: —

## 2026-12-08 — review: cold calling, výkon a denní cíl (R-184)
Spouštěč: před commitem (`web-security-review`), větev `admin/cold-vykon`
Rozsah: `lib/admin/cold/{progress,progress-load,goal,insights,analysis-prompt,today,overview}.ts`, `app/cold-calling-actions.ts` (`setColdDailyGoalAction`), `components/admin/cold/progress/`, volací režim, karta na Dnes, migrace 171.
Výsledek: 0 chyb. Nová akce volá `requireAuth` a Zod (UUID volajícího, celé číslo 1–500); SQL jen parametry (formáty `to_char` jdou jako parametr). Zadání „Zkopírovat rozbor pro Claude" se skládá na serveru jen z čísel, názvů oborů a seznamů (bez firem, jmen, telefonů a poznámek); názvy z nahraných CSV jdou přes `cleanForPrompt`, do stránky jako text. Nic se neposílá ven, jen schránka. Bez nové routy, env, závislosti a změny CSP; hlídače `sql-guard` a `prompt-guard` prošly.
Nálezy: žádné.
Zůstává: —

## 2026-12-04 — review: cold calling CC03, schůzky a Hovory (R-179)
Spouštěč: před commitem (`web-security-review`), větev `admin/cold-calling`
Rozsah: `lib/admin/cold/{handoff,calls,links}.ts`, háčky v `lib/admin/meetings/{entry,service}.ts`, `app/{cold-calling,meeting,calls}-actions.ts`, karta Proběhla?, odkaz Historie z cold callingu.
Výsledek: 0 chyb. Nové akce (`setColdMeetingOutcomeAction`, `restoreColdMeetingOutcomeAction`, `coldHistoryLinkAction`, kontext `cold` ve `domluvitSchuzku`) volají `requireAuth` a Zod (uuid, výčet výsledků, délky poznámky). SQL jen parametry; vložený fragment `RESTORE_FROM_BEFORE` je konstanta v kódu, žádný vstup do něj nejde. Firma s „Nevolat" schůzku nedostane (kontrola na serveru). Data robota jen čtená (D-C8). Bez nové routy, env, závislosti a změny CSP.
Nálezy: jméno, telefon a e-mail firmy z `cold_leads` se nově kopírují do `contacts` a `client_leads` (Warm, Schůzka).
Zůstává: GDPR výmaz a export firmy z cold callingu včetně těchto kopií řeší CC06.

## 2026-12-03 — audit: po nasazení SC06, jednotné schůzky (R-177)
Spouštěč: po deployi (`web-security-audit`), `0a9bcca`, `dpl_35ps…`
Rozsah: veřejné cesty, odkaz na účast, cron, hlavičky.
Výsledek: nasazení nemění `proxy.ts`, `next.config.mjs`, `vercel.json` ani `lib/security/` (jen test `sql-guard`). Před skriptem prošlo: `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni` 200, `/dashboard` a `/dashboard/schuzky` 307, `/schuzka/<nesmysl>` 404, odkaz na účast z už odeslané pozvánky 200, cron bez klíče 401, bez běhových chyb.
Nálezy: `security-check.sh` (10 OK / 6 varování / 8 chyb) je **neprůkazný**. Uprostřed běhu začal Vercel odpovídat na mou IP 403 s `x-vercel-mitigated: challenge` (i GET s hlavičkou prohlížeče), takže „chybějící hlavičky" jsou hlavičky stránky s výzvou, ne webu. Výzvu nejspíš spustilo zkoušení citlivých cest (`/.env`, `/.git` …) z jedné IP. Konfiguraci firewallu MCP nepřečte (404, známé).
Výzva není plošná: minutový spouštěč ze Supabase (HTTP zvenku) prošel v 06:10 i během výzvy (`reminders_tick_at`).
Zůstává: skript pustit znovu z jiné sítě nebo za pár hodin. SPF a DMARC apexu dál otevřené (STATE.md).

## 2026-12-02 — review: jednotné schůzky SC05, úklid starých cest (R-177)
Spouštěč: před commitem (`web-security-review`)
Rozsah: smazané zakladatele Meetu (`lib/admin/lead-meeting.ts`, `scheduleCalendarMeeting`, `convertEventToMeeting`, `scheduleOutreachMeeting`, `undoMeetingSetup`, `createCalendarMeeting`, `ensureMeet`), `deleteLead` (`app/calls-actions.ts`), `updateCalendarEvent` a `deleteCalendarEvent` (`app/calendar-actions.ts`), `moveMeeting` s délkou, `lib/admin/meetings/google.ts`, Dnes (`lib/admin-today-queries.ts`, `app/dashboard/page.tsx`), kalendář (`lib/admin/calendar.ts`), hlídací test `admin-schuzky-guard`.
Výsledek: 0 chyb. Žádná nová akce, routa, env ani vstup; akce dál za `requireAuth` a Zodem, SQL jen parametry. Nová délka v `moveMeeting` se ověří na serveru (po začátku, nejvýš 12 h). Odkaz „Připojit se" na Dnes má `target="_blank"` s `rel="noopener noreferrer"` a bere `meet_url` z události, kterou zakládá jen služba přes Google (stejně jako panel). Skládaný text `meetingListQueries` je kód (pevná podmínka, `ASC`/`DESC`, limit 1–500), v hlídači `sql-guard` pod tímtéž souborem a jmény. Méně cest do Googlu: přímé mazání a posun mimo službu jdou jen přes `lib/admin/meetings/google.ts` (fronta, GDPR, konzultace bez hostů), hlídá to test.
Nálezy: `deleteCalendarEvent` mazal obyčejnou událost bez kontroly, že nejde o schůzku nebo konzultaci (chránilo to jen větvení výš).
Opraveno: podmínka `meet_url IS NULL AND consultation_slot_id IS NULL` přímo v příkazu, stejně v `deleteLead`; hlídací test ji vyžaduje.
Zůstává: migrace 162 a 163 musí na produkci před nasazením SC05 (SC06).

## 2026-12-01 — review: SC04 dokončení, konzultace z kalendáře adminu (R-177)
Spouštěč: před commitem (`web-security-review`)
Rozsah: `deleteCalendarEvent` a `restoreCalendarEvent` (`app/calendar-actions.ts`), načítání kalendáře (`lib/admin/calendar.ts`, `consultation_slot_id` přes `to_jsonb`), `components/SmartCalendar.tsx`, `components/admin/meeting-reschedule.tsx`.
Výsledek: 0 chyb. Akce za `requireAuth`, SQL jen parametry. Snímek pro „Zpět" z prohlížeče prochází Zodem, nové pole `consultation` je jen boolean; podvržené `true` neumí víc než dosud (obnova události s daným id) a `admin_consultation_restore` najde jen zrušení té události z posledních 10 minut. Konzultace bez Meetu se ruší službou, takže rezervace u klienta nezůstane viset. Do UI jen text přes React, žádná nová env ani routa.
Nálezy: —
Opraveno: —
Zůstává: —

## 2026-12-01 — review: jednotné schůzky SC03, sekce Schůzky a panel schůzky (R-177)
Spouštěč: před commitem (`web-security-review`)
Rozsah: server actions `getMeetingPanel`, `addMeetingGuest`, `undoAddMeetingGuest`, `removeMeetingGuest`, `restoreMeetingGuest`, `resendGuestInviteAction`, `assignRecordingToMeeting`, `recordingSuggestions` (`app/meeting-actions.ts`), `listMeetings` (`lib/admin/meetings/service.ts`), `lib/admin/meetings/recordings.ts`, komponenty `components/admin/meetings/{meeting-panel,meeting-list,recording-meeting}.tsx`, `app/dashboard/schuzky/page.tsx`.
Výsledek: 0 chyb. Akce za `requireAuth`, id jen podle UUID, host přes Zod (striktní objekt, délky, e-mail), SQL jen parametry; skládaný text `listMeetings` je jen kód (pevná podmínka, `ASC`/`DESC`, limit číslo 1–500) a je zapsaný v REVIEWED hlídače `sql-guard`. Přiřazení nahrávky projde jen k události s `meet_url`. Poznámka hosta k účasti se vykresluje jako text. Žádná nová env, tabulka ani veřejná routa.
Nálezy: `limit` by s `NaN` dal neplatné SQL (jen vnitřní volání).
Opraveno: pojistka `Number.isFinite` v `listMeetings`.
Zůstává: —

## 2026-12-01 — review: jednotné schůzky SC02, jeden formulář všude (R-177)
Spouštěč: před commitem (`web-security-review`)
Rozsah: server action `domluvitSchuzku` (`app/meeting-actions.ts`), `lib/admin/meetings/{entry,form}.ts`, rozšíření `createMeeting`/`convertToMeeting`, `updateLead`/`deleteLead` (`app/calls-actions.ts`), `sendLeadEmail` bez šablony Schůzka, `lib/admin/web-lead-handoff.ts` (`webLeadForMeeting`), komponenty `components/admin/meetings/*`.
Výsledek: 0 chyb. Akce za `requireAuth`, vstup Zod se strop délek a striktními objekty hostů (id kontaktu UUID, nejvýš 10 hostů, délka 15–720 min), SQL jen parametry, žádné HTML z uživatelského vstupu, žádná nová env ani veřejná routa. E-mail a telefon hosta z kontaktu (R-141); host z poptávky se mapuje na kontakt poptávky, takže neověřené údaje z veřejného formuláře se do existujícího kontaktu nepropíšou. Zpráva klientovi z Hovorů už jen na výslovné přání (dřív natvrdo). Hlídací testy `lib/security` 119/119.
Nálezy: —
Opraveno: —
Zůstává: —

## 2026-12-01 — incident: testovací uživatel v Supabase založený mimo hook (Z10)
Spouštěč: přihlášený průchod RD15 na testovacím Neonu
Rozsah: Supabase projekt `zakaziq` (produkční přihlašování), `auth.users` a `auth.identities`
Výsledek: se souhlasem Kryštofa vložen jeden uživatel (`sobotkakrystof5+rd15@gmail.com`, id `68040753-…`) přímo SQL přes Supabase MCP. Hook `before_user_created` se tím obešel (pouští jen pozvánky z produkční DB). Heslo vygenerované lokálně, do Supabase šel jen bcrypt otisk; heslo leží jen v ignorovaném `.env.local` worktree. Uživatel nemá v produkční DB žádné členství (ws ani portal), takže v produkci nic neotevře.
Nálezy: obejití hooku jde jen s přístupem k databázi Supabase (MCP / dashboard), ne z aplikace.
Opraveno: —
Zůstává: uživatele smazat po RD15 a SP06 (Otevřené problémy v `memory/memory.md`).

## 2026-12-01 — review: Z4, audit bez rozhodnutí (F5 strop těla, K2, J2)
Spouštěč: před commitem (`web-security-review`)
Rozsah: `next.config.mjs` (`bodySizeLimit`), nové routy `app/api/invoices/archiv`, `app/api/projects/nova`, `app/api/ws/[business]/faktury/prijata`, `components/{InvoiceUploadModal,ProjectForm}.tsx`, `components/ws/money/forms.tsx`, `lib/portal/{money,overview}.ts`, `.npmrc`.
Výsledek: 0 chyb. Routy: bez přihlášení 401, bez nebo s cizím `Origin` 403, tělo nad 4 MB 413 (čte se se stropem i bez `content-length`), Workspace routa odmítne byznys ve formuláři jiný než v adrese a účet a právo zápisu ověřují tytéž akce jako dřív (test `pdf-upload-routes`). Logika uložení faktury a zakázky se nezměnila, jen cesta.
Opraveno: audit #28 (strop 5 MB pro všechny server actions → 1 MB), #32 malá část (prostor polykal `42501` — chybějící GRANT teď spadne viditelně), #22 (`legacy-peer-deps` pryč, `npm ci` bez ERESOLVE, `npm audit` 0).
Zůstává: obrázek novinky jde server actionou (base64 do ~820 kB, pod stropem 1 MB). CSP beze změny, bez migrace, bez nové env.

## 2026-11-30 — review: klientský prostor Z2, limit pokusů o přihlášení a víc firem
Spouštěč: před commitem (`web-security-review`)
Rozsah: `lib/portal/auth-limits.ts`, `app/klient/actions.ts` (`signInClient`, `createAccountFromInvite`, `requestPasswordReset`, `switchClientSpace`, `signOutClient`), `lib/portal/context.ts` (výběr prostoru, `otherSpaceOfProject`), `app/klient/prostor/**`, `lib/portal/client-space-invite.ts` (`newSpace`), `components/admin/portal-access-card.tsx`.
Výsledek: 0 chyb. Cookie s cizím id prostoru nic neotevře (test), přepnutí uloží jen vlastní prostor (test), zakázka z cizí firmy se přes přepínací route nenajde (dotaz pod RLS jako `portal_app`, test), `next=//zlo.cz` se zahodí (ověřeno `curl` na `next start`). Přes limit na IP i na e-mail se Supabase nevolá (test). E-mail v počítadle jen jako HMAC.
Opraveno: zavřený otevřený problém z 2026-11-27 (klientský prostor bez vlastního limitu pokusů).
Zůstává: DECISIONS #074 (a)–(c). Bez migrace, bez nové env, CSP beze změny.

## 2026-11-30 — review: klientský prostor KP24, dokumenty, podklady a komentáře do obrázku (R-162)
Spouštěč: před commitem (`web-security-review`)
Rozsah: migrace 155 (`public.project_documents`, `portal.documents`, `portal.work_item_pins`, funkce `put_document`, `sync_document`, `backfill_documents`, `document_file`, `add_upload`, `delete_upload`, `request_pin_work_item`, `project_extras`, `handover_for_member`, `forget_member_uploads`, `queue_document_deletion`, `portal_export_member_documents`, `purge_documents_retention`), routy `app/api/klient/{podklady,dokumenty/[id],predani/[projectId]}` a `app/api/projects/[id]/documents/**`, akce `app/project-documents-actions.ts`, `deleteUpload`, `commentOnImage`, komponenty `components/portal/{documents,gallery}.tsx`, `components/admin/documents/`, `components/process/pin-crop.tsx`.
Výsledek: 0 chyb. Všechny nové funkce `SECURITY DEFINER` mají pevný `search_path` a odebrané `PUBLIC`. Klient nečte cestu (test `42703`) ani `public.project_documents` (test `42501`), cizí a skrytý soubor je 404 i se znalostí id, cizí zakázka u nahrání 404 dřív, než se cokoli nahraje (test: `putObject` se nezavolá), cizí `Origin` 403, text místo PDF 400. `add_upload` odmítne cizího člena i jiný typ, cestu skládá sama. Komentář do obrázku jen na vlastní viditelný návrh, ne na „Před" ani cizí obrázek. Předávací dokument jen vystavený a jen vlastní zakázky. Žádné `dangerouslySetInnerHTML`, texty se vykreslují jako text. Hlídací test SQL hned zachytil výraz v textu dotazu (jméno člena šlo jako parametr), opraveno přímo v SQL.
Opraveno: viz výše (jméno člena v `lib/portal/documents.ts` a `lib/admin/project-documents.ts`).
Zůstává: viz DECISIONS #071 (a)–(d). Bez nové závislosti, bez nové env, CSP beze změny.

## 2026-11-30 — review: klientský prostor KP23, obrázky projektu a snímky živé verze (R-162, D-K24, D-K27)
Spouštěč: před commitem (`web-security-review`)
Rozsah: migrace 154 (`public.project_media`, `portal.media`, `put_media`, `sync_media`, `backfill_media`, `media_file`, `queue_media_deletion`), `lib/project-media/{url-guard,snapshot,model,image-size}.ts`, `lib/admin/project-media.ts`, `app/project-media-actions.ts`, routy `app/api/projects/[id]/media/**` a `app/api/klient/media/[id]`, napojení po schválení hlášení, komponenty `components/portal/{live-preview,gallery}.tsx` a `components/admin/media/`.
Výsledek: 0 chyb. SSRF: test odmítá 17 tvarů adresy (soukromé a místní IPv4 i IPv6, zabalené IPv4, desítkový a šestnáctkový zápis, `localhost`, `.local`, porty, přihlašovací údaje), název s jednou soukromou adresou, požadavky stránky bez https; Chromium naostro (`SNAPSHOT_SMOKE=1`): snímek v obou šířkách, přesměrování na zakázanou adresu se zruší, odpověď 500 se neuloží. Všech 5 nových funkcí `SECURITY DEFINER` má pevný `search_path` a odebrané `PUBLIC`. Klient čte jen projekci bez cesty (test `42703` na `storage_path`, `42501` na `public.project_media`), cizí a skrytý obrázek je 404 i se znalostí id. Typ nahraného souboru podle obsahu (SVG, HTML, PDF, GIF neprojdou), 4 MB, `Origin` a přihlášení u nahrání.
Opraveno: —
Zůstává: viz DECISIONS #070 (a)–(e). Bez nové závislosti a bez změny CSP (`img-src 'self'`).

## 2026-11-30 — review: klientský prostor KP22, společný kalendář (R-162, D-K21)
Spouštěč: před commitem (`web-security-review`)
Rozsah: migrace 153 (`calendar_events.client_*`, `portal.events`, `portal.calendar_feeds`, funkce `put_event`, `sync_event`, `backfill_events`, `create_calendar_feed`, `revoke_calendar_feed`, `calendar_feed_lookup`), veřejný vstup `app/api/public/klient-kalendar/[token]`, stažení události `app/api/klient/kalendar/[typ]/[id]`, akce odběru `app/klient/konzultace/actions.ts`, admin akce `app/calendar-client-actions.ts`, `lib/client-calendar/{model,ics}.ts`, `lib/portal/{calendar,calendar-feed}.ts`.
Výsledek: 0 chyb. Všech 6 funkcí `SECURITY DEFINER` má pevný `search_path` a je odebrané `PUBLIC` (hlídací test). Token odběru 256 bitů, v databázi HMAC otisk, `portal_app` ho nepřečte (test `42501`); vstup vrací pro neplatný, zneplatněný i cizí odkaz stejné 404, bez pepře 404; odebraný člen a archivovaný klient odkaz nepoužijí (test). Soubor `.ics` escapuje čárky, středníky a zalomení, zalamuje řádky na 75 bajtů, odkaz jen `https` (test na `javascript:`, `http:`, `data:`), název souboru jen z písmen a číslic. Klient nevidí cizí událost ani neviditelnou, interní název ani popis (test nad skutečnou route). Admin akce: `requireAuth`, Zod, jen ruční události bez zrcadla konzultace, zakázka musí být v prostoru; SQL jen s parametry.
Opraveno: test hned zachytil, že do popisu `.ics` šel odkaz na Meet bez ověření (`javascript:` jako text); teď se bere jedna ověřená adresa pro popis i místo.
Zůstává: viz DECISIONS #069 (a)–(d). Bez nové závislosti a bez změny CSP.


## 2026-11-30 — review
Spouštěč: nová funkce (shrnutí schůzky klientovi, R-167)
Rozsah: `app/api/voice/meetings/[id]/{send,pdf}`, `lib/admin/voice/{meeting-share,meeting-send}.ts`, `lib/invoice-pdf/meeting.ts`, `components/admin/voice/meeting-share.tsx`
Výsledek: 0 chyb
Nálezy: žádné. Obě routy: admin session (proxy `/api` nehlídá), shodný `Origin`, UUID; odeslání Zod (adresa, předmět do 200, text do 8 000), 10 za 10 min na IP, hlavičky e-mailu hlídá `sendVizeonMail` (konce řádků v předmětu a adrese). Text z AI shrnutí do HTML e-mailu i PDF jen přes `escapeHtml` (test se `<script>` a `<img onerror>`), PDF v Chromiu bez sítě a JS. Klientovi nikdy nejde přepis ani `internalNotes` (test). Odkaz WhatsApp skládá `whatsappHref` s `encodeURIComponent`.
Opraveno: —
Zůstává: text e-mailu napsal model z přepisu hovoru s cizím člověkem; před odesláním ho vždy vidí a může upravit Kryštof (nic neodchází samo, R-111).
## 2026-11-30 — review: klientský prostor KP21, shrnutí po schůzce (R-162, D-K26)
Spouštěč: před commitem (`web-security-review`)
Rozsah: migrace 152 (`public.meeting_summaries`, `purge_meeting_summaries`), akce `app/client-summary-actions.ts`, `lib/admin/client-summary/` (model, kontrola citací, e-mail, návrh od AI, databáze a odeslání), karty ve Voice, v záložce Proces a na Dnes, napojení na crony `meeting-reminders` (dohnání odeslání) a `client-retention` (3 roky).
Výsledek: 0 chyb. Každá akce začíná `requireAuth()`, vstupy Zod (UUID, délky řádků i seznamů), zakázka u schůzky musí patřit kontaktu schůzky a být v klientském prostoru (test), konzultace zakázce. SQL jen s parametry (hlídací test `sql-guard` prošel). Do e-mailu jde vše přes `escapeHtml`, odkaz přes `safeHttpUrl` (test na `<script>` i `javascript:`); do chatu prostý text. Poznámky jen pro Kryštofa jsou v tabulce, ke které `portal_app` nemá právo (test `42501`), a v chatu ani e-mailu nejsou (test). Přepis do modelu přes `escapeTranscript` (`lib/ai/untrusted`); výstup model nepouští dál bez citace, která v přepisu je, a bez částek, které zazněly. Odeslání se zabírá atomicky (`UPDATE … WHERE status = 'sending'`), takže `after()` a cron nikdy neodešlou dvakrát (test); „Zpět" rozhoduje databáze. E-mail má klíč idempotence. CSP beze změny, žádná nová env ani závislost.
Opraveno: —
Zůstává: viz DECISIONS #068 (a)–(c).

## 2026-11-28 — review: klientský prostor KP20, záznam práce a výkaz času (R-162, D-K23)
Spouštěč: před commitem (`web-security-review`)
Rozsah: migrace 151 (`public.work_time_entries`, `portal.work_notes`, triggery, sloupce `project_activity`), akce `app/work-time-actions.ts`, `/dashboard/proces`, záložka Proces, karta na Dnes, vstup hlášení `/api/agent/v1/projects/[id]/reports` (`workItemId`, `startedAt`, `endedAt`), skript `scripts/zakaziq-report.mjs`, upozornění na zapomenuté stopky v minutovém spouštěči.
Výsledek: 0 chyb. Akce za `requireAuth()`, vstupy Zod (UUID, věta 3–500, délka přes `parseDuration` do 24 h, den ne do budoucna a nejvýš rok zpět). `portal_app` na `public.work_time_entries` nesmí (test `42501`), projekce délku nemá (test na sloupce), cizí klient věty nevidí. Položka cizí zakázky odmítnutá triggerem i vstupem hlášení (test). Dvoje stopky naráz odmítne databáze (test `23505`). Texty v Reactu jako text. CSP beze změny, žádná nová env ani závislost.
Opraveno: —
Zůstává: viz DECISIONS #067 (a)–(d).

## 2026-11-28 — review: klientský prostor KP19, Proces a dohody (R-162, D-K25)
Spouštěč: před commitem (`web-security-review`)
Rozsah: migrace 150 (`portal.work_items`, `portal.work_item_events`, funkce klienta i admina, export a retence), akce `app/klient/proces/actions.ts` a `app/process-actions.ts`, stránka `/klient/proces`, záložka Proces v detailu zakázky, tlačítka v chatu, PDF `/api/klient/proces/[id]/pdf` a `/api/projects/[id]/dohody`, Na tahu jste vy, GDPR skript a cron retence.
Výsledek: 0 chyb. Vstupy Zod na serveru (UUID, text 3–2000, důvod a poznámka ≤ 500, výčet stavů), člen ze session, zakázka a stav ověřené v databázi (test: klient B nevidí ani nezapíše nic klienta A, `portal_app` nesmí přímý zápis ani admin funkce ani `work_item_log`, člen A nejedná za člena B). Text klienta v Reactu jako text, v PDF přes `escapeHtml` (test s `<img onerror>`). Odkaz ze zprávy jen naše cesta s UUID. PDF: přihlášení, 404 pro cizí zakázku, limit na člena, `no-store`. CSP beze změny, žádná nová env ani závislost.
Opraveno: kroky časové osy ve stejném okamžiku se přehazovaly — pořadí podle `seq` (identity).
Zůstává: viz DECISIONS #066 (a)–(c).

## 2026-11-28 — změny produkce a review: spuštění SP01, SP02, SP04, SP05

- **SP01 (produkce):** z Vercelu smazané `NEXTAUTH_SECRET` (Production i Preview), `ADMIN_PASSWORD_HASH` a překlep `VIZEON_RESEND_API_KE`; `git grep` potvrdil, že je kód nečte. Testovací účet Workspace „ahoj" (z 2026-10-09, vlastník z Clerku) smazaný `ws.purge_closed_accounts_with_members()`, ve `ws` nic nezůstalo. Jeho předplatné v sandboxu Stripe běží dál: omezený klíč nemá Subscriptions Write (403). Webhook Resendu `2a38645c` (`/api/resend/webhook`) je zapnutý; podepsaná zkušební událost 200, špatný podpis 400, `RESEND_WEBHOOK_SECRET` v Production sedí.
- **E-mail a DNS:** e-mail z `rezervace@zakaziq.cz` má Return-Path `@rsend.zakaziq.cz` (SPF pass na subdoméně), DKIM `d=zakaziq.cz` pass, DMARC pass. Apex má `v=spf1 -all`, DMARC `p=none; rua=mailto:info@vizeon.cz`, CAA `letsencrypt.org`, CNAME Clerku jsou pryč. Chybí DS (DNSSEC) a autorizační záznam `zakaziq.cz._report._dmarc.vizeon.cz`, bez něj přijímače reporty na vizeon.cz nemusí posílat.
- **SP02 review:** zdroj účtu (`ws.accounts.origin`) zapisuje jen `inviteClient` v adminu (Zod enum), Workspace ani registrace ho nepředávají; trigger zakazuje změnu roli `ws_app`. Delší zkušební doba se tedy nedá získat z prohlížeče. Kdo předplatné měl, zkušební dobu nedostane. Bez nálezu.
- **SP04 a SP05:** review udělaly forky na svých větvích (CSP-LOG v12, DECISIONS #064). Integrační větev `ws/spusteni`: `tsc` čisté, 2377 testů prošlo, build prošel.
- **Obnova ze zálohy (SP05 D):** dočasná větev Neonu `obnova-test-sp05` k 2026-11-28 17:20 UTC (přes API, `parent_timestamp`) vznikla za ~8 s. Počty `projects`, `invoices`, `contacts`, `client_leads`, `finance_transactions`, `calendar_events`, `portal.clients` sedí s produkcí; větev měla zpět i 30 minut předtím smazaný účet „ahoj" a ještě ne migraci 147. Větev smazaná. Okno obnovy na tarifu Free je 6 hodin (`history_retention_seconds = 21600`).
- **Migrace na produkci:** 147 a 148 (aditivní, Neon MCP v transakci, zapsané v `public.schema_migrations` s otiskem).
- **Nasazení:** `ws/spusteni` → `main` `b9d3c75`, `dpl_Ff2Y…` (návrat `dpl_6C8Rz…`). Veřejně `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni`, `/podminky` 200, admin 307, cron bez klíče 401, CSP s `report-uri` a `report-to` + `Reporting-Endpoints`, `/api/public/csp-report` na neplatné tělo 400; 40 min bez běhových chyb.
- **Role `admin_app` na produkci** založená skriptem (připojení vlastníka přes `neonctl` rovnou do ignorovaného souboru, nikde nevypsané); na pokyn Kryštofa přes Vercel CLI přepnutá (`DATABASE_URL` Production, sensitive, hodnota nikde nevypsaná), nové nasazení na www.zakaziq.cz, po migraci 149 (KP18) práva doplněná. Čtení hlavních tabulek rolí `admin_app` sedí s vlastníkem, spouštěč připomínek zapisuje, 15 min bez běhových chyb a bez `permission denied`. Návrat: `vercel env update DATABASE_URL production` s `DATABASE_URL_OWNER` a nové nasazení.

## 2026-11-28 — review: klientský prostor KP18, kontakt pro klienty a nový Přehled (R-162)
Spouštěč: před commitem (`web-security-review`)
Rozsah: migrace 150 (`admin_settings.client_contact`, `portal.studio`, trigger `portal.sync_studio`), akce `saveClientContactAction`, formulář v Profilu, čtení v `/klient` (`lib/portal/studio.ts`), nový Přehled a Kalendář (`lib/portal/dashboard.ts`, `components/portal/dashboard.tsx`), `?zakazka=` na Přehledu, odkaz na živou verzi v panelu O zakázce.
Výsledek: 0 chyb. Vstup jen přes Zod na serveru (`clientContactInputSchema`: jméno ≤ 80, telefon přes `normalizePhone`, e-mail bez znaků, které by `mailto:` vyložil jako parametr, hodiny `HH:MM`, den 1–7 jednou, konec po začátku) a `requireAuth`. Odkazy `tel:`, `wa.me` a `mailto:` jen z `lib/contacts/href.ts`. `portal.studio` čte `portal_app` jen s nastaveným klientem, zapsat nesmí (test). Trigger `SECURITY DEFINER` s pevným `search_path`, `REVOKE ALL FROM PUBLIC`. `?zakazka=` jen UUID a jen zakázka toho klienta. CSP beze změny, žádná nová env ani závislost.
Opraveno: panel O zakázce vkládal `projects.project_url` do `href` bez `safeHttpUrl` (detail zakázky ho už měl) — teď jen http(s).
Zůstává: kontakt pro klienty vidí každý přihlášený člen kteréhokoli klienta (záměr, DECISIONS #065).

## 2026-11-28 — review: navrhovač nabídek, nová nabídka a ukázka webu (R-160)
Spouštěč: před commitem (`web-security-review`)
Rozsah: větev `admin/nabidky-tok` — `POST /api/public/nabidky/ukazka`, `lib/admin/offers/demo.ts` (žádost do Growth OS, zápis výsledku, údržba), `lib/admin/offers/new-firm.ts` a `startOfferForFirmAction`, šablona `ukazka` v `app/lead-mail-actions.ts`, `components/admin/offers/send-panel.tsx`, migrace 145
Výsledek: 0 nálezů k opravě. Prošlo: vstup s limitem na IP, `Origin` = 403, klíč `verifyBearerApiKey` v konstantním čase, `readJsonLimited` 2 kB, Zod `strict`, odkaz jen z navrhy.vizeon.cz (regex i `safeHttpUrl`, test na `navrhy.vizeon.cz.evil.cz`, cizí doménu, vnořenou cestu a `javascript:`); zápis jen k nabídce, ke které ZakazIQ ukázku vyžádal (test 404), ukázku od robota přepsat nejde (test). Klíč `GROWTH_OS_DEMO_KEY` jen na serveru (`server-only`, žádné `NEXT_PUBLIC_`), odchozí volání jen https, `redirect: 'error'`, 8 s, odpověď se nečte. E-mail: adresa z databáze, kontrola, že nabídka patří kontaktu, ukázka hotová, prostý text, předmět na jednom řádku. Odkaz na ukázku na kartě jen po `demoUrlOk`, `rel="noopener noreferrer"`. Nová nabídka jen za `requireAuth()`, Zod s délkami, ILIKE dostává jen hostitele po kontrole znaků `[a-z0-9.-]`, SQL s parametry. CSP beze změny (prohlížeč ukázku jen otevírá v nové kartě, na Growth OS volá server).
Nálezy: po přeskládání na `main` hlídací test `sql-guard` (#062) našel ruční vzor `LIKE` v `contactByRobotWeb` (`lib/admin/offers/new-firm.ts`); hostitel byl ověřený a výsledek se porovnával přesně, zneužít to nešlo.
Opraveno: vzor přes `likeContains()`.
Zůstává: přijatá rizika DECISIONS #061 (klíče, shrnutí od modelu jde do autopilota jako data). Strana Growth OS (vstup pro žádost, stavba bez e-mailu, hlášení zpět) zatím není: zadání `new - area of zakaziq/prompty/admin/growth-os-ukazka-k-nabidce.md`.

## 2026-11-28 — review: ochrana proti SQL injection a prompt injection (R-159)
Spouštěč: zadání Kryštofa („zaveď všechna možná opatření proti SQL injection a prompt injection")
Rozsah: všechny dotazy do databáze v `app/`, `lib/`, `components/` a `scripts/` (AST sken netagovaných šablon, ~75 proměnných vložení do spouštěného SQL, 65 funkcí `SECURITY DEFINER`, dynamické SQL v migracích, hledání přes LIKE), všech 9 míst, kde aplikace volá jazykový model, zadání pro Claude Code (požadavky klientů, chat, rozbor hovorů), cloudová úloha rozboru firem; pak `web-security-review` nad diffem větve `security/injekce`.
Výsledek: SQL injection ve skutečném kódu nenalezena; prompt injection 2 díry, opravené; 0 nových tajemství, validace na serveru beze změny, výstupy do UI jako text.
Nálezy: (1) **Asistent:** `stripMarkers` mazal jen šest značek a `<prehled>`/`<cas>` mezi nimi nebyly — jméno z webového formuláře (`projects.client_name`, `client_leads.company_name`) mohlo zavřít přehled firmy a přehled samostatné provádění nevypínal (vratné akce by proběhly bez klepnutí). Opraveno: neutralizace každé značky, známky pokynu v přehledu a v rozhovoru vypnou samostatné provádění, test nad podvrženou databází. (2) **Zadání pro Claude Code:** Unicode „tag" znaky a variační selektory z požadavku v portálu prošly až do zadání i příkazu pro terminál (`sanitizeForTerminal` je neznal) — člověk je při kontrole nevidí, model je čte. Opraveno `stripHidden` ve všech částech zadání, pevná bezpečnostní pravidla na začátku a varování v kartě. (3) LIKE bez escapování v hledání Faktur, Kontaktů a waitlistu (`%` vrátil všechno; ne injekce, ale zneužitelné na drahé dotazy) — opraveno `likeContains()`. Drobnosti: atributy značky `<prepis>` v rozboru hovorů z hodnot Growth OS bez kontroly znaků, pravidlo o nedůvěryhodném PDF chybělo v adminovém přepisu faktur, výstupy modelu do evidence nesly skryté znaky — opraveno. Review diffu: české skloňování ve varování opraveno, jinak bez nálezu.
Opraveno: viz nálezy; nové `lib/security/sql.ts`, `lib/ai/untrusted.ts`, hlídací testy `sql-guard.test.ts` (12 testů, i v PGlite) a `prompt-guard.test.ts` (7), `lib/__tests__/ai-untrusted.test.ts` (42). `npx tsc --noEmit` čisté, `npx vitest run` 2283 prošlo, 0 selhalo. Rozhodnutí a přijatá rizika DECISIONS #062.

## 2026-11-28 — review: navrhovač nabídek N4, automatický rozbor a návrhy ze schůzky (R-158)
Spouštěč: před commitem (`web-security-review`)
Rozsah: větev `admin/nabidky-n4` — `lib/admin/offers/{auto-research,meeting-hints,meeting-hints-check}.ts`, hooky v `lib/web-leads.ts` (kontaktní formulář i objednávka) a `app/api/public/outreach/route.ts`, `app/offer-meeting-actions.ts`, `components/admin/offers/meeting-hints.tsx`, upozornění v `lib/admin/offers/research.ts`, `ensureContact` v `lib/admin/contacts.ts`
Výsledek: 1 nález opravený. Prošlo: vstupy poptávek dál validuje Zod s délkami, web z formuláře jen přes `safeHttpUrl`, všechny dotazy parametrizované, nové akce za `requireAuth()` a s `uuid`, přepis jde modelu jako data a výstup přes Zod a kontrolu citací, citace i názvy firem v upozorněních se vykreslují jako text. Spuštění úlohy jde jen z `after()` a nikdy nevyhazuje, takže nezdrží ani neshodí odpověď webu a Growth OS.
Nálezy: (1) `ensureContact` doplňuje existujícímu kontaktu chybějící e-mail a telefon; poptávka z webu by tak umožnila komukoli přilepit svůj e-mail na kontakt klienta, kterého zná jen podle telefonu (faktury a pozvánky by pak šly jemu).
Opraveno: (1) `ensureContact(..., fillMissing: false)` pro poptávky z webu: kontakt se najde nebo založí, existujícímu se nic nedoplní; test `admin-navrhovac-n4` „poptávka z webu cizímu kontaktu nic nedoplní".
Zůstává: kdo pošle formulář, přiměje úlohu číst adresu, kterou zadal, a ukrojí z limitu předplatného (strop 10 automatických rozborů denně); přijato v DECISIONS #056 (f), (g).

## 2026-11-28 — review: opravy z testu klientského prostoru (R-156)
Spouštěč: před commitem (`web-security-review`)
Rozsah: větev `admin/klient-opravy` — klikací odkazy v chatu (`splitLinks` v `lib/security/html.ts`, `components/chat/chat-thread.tsx`), pozvání do prostoru jednou transakcí (`app/portal-admin-actions.ts`), migrace 143 (`portal.project_display_name`, nová těla `portal.link_project` a `portal.sync_project`) a 144 (`public.consultation_cancellations`, nová těla `portal.book_consultation` a `portal.cancel_consultation`)
Výsledek: 0 nálezů k opravě. Prošlo: odkaz v chatu vzniká jen z `safeHttpUrl` (http/https, bez řídicích znaků), text zůstává textem v Reactu, žádné HTML, `rel="noopener noreferrer nofollow"`; xss-guard test zelený. Nové a přepsané funkce mají připnutý `search_path`, `REVOKE ALL FROM PUBLIC`, podpisy beze změny, takže `portal_app` má dál jen práva ze `scripts/portal-grants.sql`; nová tabulka je bez osobních údajů (zakázka, číslo, čas) a `portal_app` do ní nevidí (test `klient-opravy`, 42501). Pozvání dál jen za `requireAuth()`, zápisy v jedné transakci, takže po chybě nezůstane prostor bez zakázky ani zakázka napůl propojená.
Nálezy: žádné.
Opraveno: —
Zůstává: klient může v chatu poslat podvodný odkaz a teď je klikací (dřív se kopíroval). Admin ho vidí jako adresu, ne jako jiný text; přijato. Limit rezervací počítá zrušení po zakázce, takže člen může vyčerpat limit i ostatním členům téže firmy, jiné firmy ne.

## 2026-11-28 — review: Voice, přiřazení schůzky ke kontaktu z Macu (R-151)
Spouštěč: před nasazením (`web-security-review`)
Rozsah: `PATCH /api/public/voice/meetings/[id]`, `GET /api/public/voice/meetings/[id]/contacts`, `lib/admin/voice/meetings.ts` (`meetingContactSuggestions`, `searchMeetingContacts`, `setDeviceMeetingContact`), `transcriptCheck` v `lib/admin/voice/meeting-transcript.ts`
Výsledek: 0 nálezů k opravě. Prošlo: oba vstupy přes `authorizeVoiceDevice` (hlavička `Origin` = 403, limit na IP, `write` 120/h a `stats` 240/h na zařízení); id schůzky i kontaktu `z.string().uuid()`, tělo PATCH `readJsonLimited` 16 kB a `.strict()`; vlastnictví schůzky přímo v SQL (`device_id`), cizí zařízení dostane 404 (test); dotaz `q` oříznutý na 80 znaků, hledání od 2 znaků, `suggestContacts` escapuje `%` a `_`, všechno SQL s parametry; odpověď hledání a návrhu jen id, jméno a firma (bez e-mailu a telefonu, test); chyby obecně, do logu jen `err.name`; selhání návrhu z kalendáře hledání neshodí; `check` nese jen počty promluv
Nálezy: žádné
Opraveno: —
Zůstává: přijaté riziko v DECISIONS #058 (9) — ukradený klíč do zneplatnění vypíše jména a firmy kontaktů (až ~1 900 za hodinu)

## 2026-11-27 — review: Workspace přes Supabase Auth, odstranění Clerku (R-154)
Spouštěč: před commitem (`web-security-review`)
Rozsah: větev `ws/supabase-auth` — server actions přihlášení `app/w/auth-actions.ts` (heslo, kód z e-mailu, registrace, pozvánka, heslo, odhlášení), odkaz z e-mailu `app/w/auth/potvrzeni/route.ts`, stránka pozvánky, `lib/ws/context.ts` a `lib/ws/scope.ts` (identita a účet), hook `lib/supabase/signup-hook.ts`, úklid přístupů `lib/supabase/admin-users.ts`, pozvání z adminu `lib/ws/admin/invite.ts` + akce, migrace 141 (SECURITY DEFINER funkce, RLS, granty), `proxy.ts`, `lib/security/csp.ts`
Výsledek: 1 nález opravený, jinak bez nálezu. Prošlo: identita jen z `getClaims()` (podpis), účet a role jen z `ws.members` — session sama nikoho do účtu nepustí; `next` jen uvnitř `/w` (`safeWsNext`, test s `//host`, `\`, cizí doménou); typy odkazu z e-mailu jen ze seznamu, délky omezené; e-mail pozvánky z DB a ze session, nikdy z formuláře; uplatnění pozvánky zamkne řádek, jedno použití, cizí e-mail = NULL; funkce s `search_path = pg_catalog, pg_temp` a plnými názvy, `EXECUTE` jen `ws_app`; `account_invites` pod RLS (test: účet B nevidí pozvánky A); `signup_permits` bez čitelného e-mailu; hook pouští jen otisk vázaný na e-mail, každý druh zvlášť, bez pepře selže zavřeně; `SUPABASE_SERVICE_ROLE_KEY` jen v `server-only` modulu volaném z cronu, mazání nikdy pro admina (kontrola e-mailu u Supabase) ani pro člověka s jiným členstvím; žádné nové `NEXT_PUBLIC_`; e-mail pozvánky escapovaný, odkaz jen https; CSP se zpřísnila (CSP-LOG v11); `@clerk/` v repu nezůstal (test)
Nálezy: (1) Fix before launch — přihlášení heslem a ověření kódu jdou do Supabase z našeho serveru, takže limity Supabase vidí jen IP Vercelu: útočník by mohl zkoušet heslo nebo šestimístný kód jednoho e-mailu z mnoha adres a jeden útočník by zároveň mohl vyčerpat limit všem
Opraveno: vlastní limity v `ws.rate_limits` — heslo 20 / 10 min na IP, kód 10 / 10 min na IP, 10 pokusů / 10 min na e-mail (`app/w/auth-actions.ts`), DECISIONS #059 (4)
Zůstává: přijatá rizika v DECISIONS #059 (12h cookie pro všechny, Free plán Supabase, šablona „Magic Link" s kódem, login CSRF přes odkaz z e-mailu). Klientský prostor (`app/klient/actions.ts`) má stejné přihlášení heslem bez vlastního limitu — sjednotit samostatně

## 2026-11-27 — review: navrhovač nabídek N2–N4, stránka nabídky pro klienta (R-155)
Spouštěč: před commitem (`web-security-review`)
Rozsah: veřejná stránka `/nabidka/[token]` a její akce (`app/nabidka/[token]/{page,actions}.ts`), admin akce `app/offer-proposal-actions.ts`, `lib/admin/offers/{proposals,pricing,proposal-model,review,issuer,result}.ts`, `offerId` v `app/lead-mail-actions.ts`, stránky `/dashboard/nabidky/**`, migrace 142 (trigger na `projects`), `next.config.mjs` (noindex)
Výsledek: 0 nálezů k opravě. Prošlo: token projde `publicToken()` před dotazem, neodeslaná nabídka je 404; klient dostane jen `clientOffer` (bez odhadu hodnoty, oboru, zdůvodnění pozice a ceny podle pravidel, hlídá test); obě veřejné akce mají Zod a limit na IP (výběr 20/10 min, otevření 60/10 min, počítá se každý pokus), server actions hlídá kontrola `Origin` v Next; otevření zapisuje až prohlížeč (ne náhled odkazu v poštovním filtru); texty od modelu pro klienta (`client_intro`, položky variant) bez odkazů, e-mailů a `<>` (`stripLinks`) a na stránce jen jako text (0× `dangerouslySetInnerHTML`); SQL jen s parametry; admin akce za `requireAuth`, Zod s délkami; nabídka z e-mailu jen ke kontaktu, kterému patří, cena nad stropem jen potvrzená; `/nabidka` v `X-Robots-Tag` i meta `noindex`, `referrer: no-referrer`; CSP beze změny (profil admin, vynucená, žádný cizí zdroj); trigger bez `SECURITY DEFINER`; nová tabulka bez práv pro `ws_app` a `portal_app`
Nálezy: žádný
Opraveno: —
Zůstává: přijatá rizika v DECISIONS #060 (kdo má odkaz, vidí nabídku a může vybrat variantu; údaje dodavatele na stránce)

## 2026-11-27 — review: fakturační údaje klienta (R-153, migrace 140)
Spouštěč: před commitem a nasazením (`web-security-review`)
Rozsah: `getProjectIssueDraft` a `issueNewInvoice` (nový argument `prefilled`), `saveContact` (sídlo),
`lookupCompany` z karty kontaktu, `lib/admin/{invoice-issue,contact-sync,contacts,invoice-drafts}.ts`,
`lib/invoice-pdf/render.ts`, `lib/portal/money.ts`, `migrations/140_fakturacni_udaje_klienta.sql`.
Výsledek: 0 chyb.
Nálezy: žádné. Všechny akce začínají `requireAuth()`; id přes UUID, `prefilled` a sídlo přes Zod se stropy délek,
telefon odběratele jen číslice, mezery a `+()/-`, e-mail přes `.email()`. SQL parametrizované; v `billingQueries`
se do textu vkládá jen název pole z pevného seznamu (`ico`, `dic`, `address`, `phone`). E-mail a telefon v PDF
jdou přes `escapeHtml`, ve formulářích jako text Reactu. ARES jen ze serveru a jen s IČO, které prošlo
kontrolní číslicí (#023 doplnění). `admin_invoice_issue` ořezává `client_contact` na 254 / 40 znaků a zámek
`admin_invoice_locked` ho po vystavení drží. `portal.put_invoice` beze změny práv, do projekce jen klientův
vlastní e-mail a telefon (#042 doplnění). Žádný nový secret ani `NEXT_PUBLIC_`, CSP beze změny.
Opraveno: nic.
Zůstává: migrace 140 neaplikovaná; do té doby se kontakt odběratele na fakturu nezapisuje a sídlo kontaktu
se neuloží (kód to snese, ověřeno čtením přes `to_jsonb` a odchycením `42703`).

## 2026-11-27 — review: ZakazIQ Voice, schůzky s klientem (R-151)
Spouštěč: před commitem a nasazením (`web-security-review`)
Rozsah: `/api/public/voice/meetings/**` (5 vstupů), `lib/admin/voice/meeting*.ts`, nové rozsahy v `lib/admin/voice/http.ts`, admin akce schůzek v `app/voice-actions.ts`, záložka Schůzky (`components/admin/voice/meeting*.tsx`, `app/dashboard/voice/page.tsx`), migrace 139, aplikace na Macu (`Meeting/*`, `Window/Meetings*.swift`, `Info.plist`)
Výsledek: 1 nález opravený, jinak bez nálezu. Prošlo: klíč zařízení a `Origin` 403 před čtením těla u všech 5 vstupů; vlastnictví schůzky (`device_id`) u čtení, promluvy, konce, shrnutí i smazání (test s cizím zařízením: 404, žádné volání přepisu); Zod u `meta`, JSON i id z URL; zvuk podle prvních bajtů; SQL jen s parametry (pevné části dotazu jsou konstanty); žádný `NEXT_PUBLIC_` ani klíč v klientu; přepis a shrnutí v adminu i na Macu jen jako text (0× `dangerouslySetInnerHTML`); admin akce za `requireAuth`, kontakt jen UUID (cizí klíč); log jen název chyby; přepis jde modelu v `<prepis>` bez značek, výstup přes Zod se zkrácením
Nálezy: (1) Fix before launch — strop zvuku promluvy 2 MB (~8 min zvuku při 32 kbit/s), přitom promluva smí mít nejvýš 2 min; s ukradeným klíčem by šlo platit přepis zbytečně dlouhého zvuku, při 3 000 promluvách/h až stovky hodin zvuku za hodinu
Opraveno: strop `TURN_MAX_AUDIO_BYTES` 768 kB a rozsah `meeting` 1 500/h (`lib/admin/voice/{meeting-turn,http}.ts`), DECISIONS #058 (c)
Zůstává: přijatá rizika v DECISIONS #058 (text natrvalo, tap nahraje vše, co Mac přehraje, shrnutí mimo denní strop, fronta bez sítě jen v paměti)

## 2026-11-26 — review: ZakazIQ Voice VO08, učení z oprav a zápis z Macu
Spouštěč: před commitem (`web-security-review`)
Rozsah: necommitnutý diff nad `e54865c` na větvi `admin/zakaziq-voice` — `app/api/public/voice/{feedback,terms,settings}/route.ts`, `lib/admin/voice/{learn,learner,retention,http}.ts`, cron `send-reminders` a `client-retention`, akce `runVoiceLearning`, tajemství v diffu.
Výsledek: 0 zneužitelných nálezů, 3 opravy před commitem, 2 přijatá rizika.
Nálezy: (1) Routy mají společné ověření z VO02 (`Origin` 403, klíč v `Authorization`, limit po IP i zařízení), tělo přes `readJsonLimited` se stropem a Zod `.strict()`; oprava je vázaná na `device_id` a 24 h. (2) SQL celé parametrizované, pole přes `unnest(…::text[])`. (3) Rozbor AI: vstup přes `redactSensitive` a oříznutý, výstup přes Zod a kontrolu id, vznikne jen čekající návrh; do logu jen druh chyby. (4) Server action `runVoiceLearning` jde přes `guarded` s `requireAuth`. (5) **Opraveno:** oprava po vložení ukládala opravený text a dvojice i při vypnutém „ukládat text" (porušení „jen čísla", D-V7) — teď jen počet slov. (6) **Opraveno:** úklid textu po lhůtě nechával dvojice oprav z téhož textu. (7) **Opraveno:** tichý `catch` u úklidu v cronu `client-retention` — teď loguje druh chyby a chybějící migraci 138 řeší sám úklid.
Opraveno: viz (5)–(7), testy doplněné. V diffu žádné tajemství ani `NEXT_PUBLIC_`. CSP se nemění (Mac není prohlížeč, cesty bez CORS).
Zůstává: přijatá rizika DECISIONS #057 (h), (i); rozbor se skutečným modelem neověřený. `curl` proti lokálnímu serveru prošel (oprava 200, cizí `Origin` 403).

## 2026-11-26 — review: rozbor firmy přes cloudovou úlohu Claude Code (R-149)
Spouštěč: před commitem a deployem (`web-security-review`)
Rozsah: přestavba N1 z Managed Agents na úlohu Claude Code — nové veřejné vstupy `app/api/public/rozbory/{route.ts,[id]/route.ts}`, `lib/admin/offers/{research,routine}.ts`, karta, migrace 137, skill `.claude/skills/zakaziq-rozbor-firmy/`, tajemství v diffu.
Výsledek: 0 nálezů k opravě.
Nálezy: (1) Oba vstupy: limit 30/min na IP před vším, pak Bearer `OFFER_RESEARCH_API_KEY` v konstantním čase (bez proměnné odmítá vše), až potom čtení těla se stropem (2 kB / 256 kB) a Zod `strict`; id jen uuid, SQL parametrizované, vyzvednutí atomické. (2) Vyzvednutí vrací jen veřejné firemní údaje ze zadání (test hlídá, že v odpovědi není telefon ani e-mail); jméno ve tvaru e-mailu se nově vynechá. (3) Výsledek dál prochází `normalizeResult`, text důvodu neúspěchu se neukládá. (4) Spuštění úlohy posílá jen id rozboru, klíč jen v hlavičce, `redirect: 'error'`, časový limit 10 s, do logu jen stav; odkaz na běh se uloží jen pro `https://claude.ai/` (kontrola v kódu i v databázi) a vykresluje se jako `href` jen po té kontrole. (5) Žádné cookies, tedy ani CSRF; CORS se nepřidává (volá server úlohy). (6) Skill zakazuje úloze měnit repo a přidávat klíč; klíč má prostředí jako network secret, do běhu nevstoupí.
Opraveno: nic nebylo potřeba. V diffu žádné tajemství ani `NEXT_PUBLIC_`, CSP se nemění.
Zůstává: chování cloudové úlohy (WebSearch/WebFetch v běhu, network secret) ověří až první skutečný běh; rizika DECISIONS #056.
## 2026-11-26 — review: oprava a stažení faktury (R-148)
Spouštěč: před commitem a deployem (`web-security-review`)
Rozsah: `issueNewInvoice(…, replacesId)` a `getProjectBilling(…, exclude)` v `app/dashboard/finance/invoice-actions.ts`, `issueCorrection` a `loadCorrectionSource` v `lib/admin/invoice-issue.ts`, `loadProjectBilling` s vyloučením, stránka `/dashboard/faktury/nova?oprava=`, tlačítka v detailu, `?stazeni=1` v `/api/invoices/[id]/pdf`.
Výsledek: 0 nálezů k opravě.
Nálezy: (1) Obě akce za `requireAuth`, id opravované faktury i vyloučené faktury ověřené jako UUID, server actions mají vestavěnou kontrolu původu. (2) SQL parametrizované; storno staré a vystavení nové jedním příkazem (CTE), stará se stornuje jen platná a nezaplacená — souběh nevyrobí dvě platné faktury ani storno bez náhrady (test). (3) Stránka `?oprava=` za přihlášením, údaje z DB vykresluje React jako text. (4) `stazeni` jen přepíná `inline`/`attachment` z pevné dvojice, název souboru dál přes `encodeURIComponent`; přihlášení a ETag beze změny.
Opraveno: nic nebylo potřeba. Žádné tajemství, `NEXT_PUBLIC_` ani změna CSP.
Zůstává: v prohlížeči neověřeno.

## 2026-11-26 — review: navrhovač nabídek, rozbor firmy (R-147, krok N1)
Spouštěč: před commitem a deployem (`web-security-review`)
Rozsah: necommitnutý diff na větvi `admin/navrhovac-nabidek` nad `d871974` — `app/offer-research-actions.ts`, `lib/admin/offers/{agent-config,api,result,research}.ts`, `components/admin/offers/*`, migrace 136, cron `client-retention`, karta kontaktu, tajemství v diffu.
Výsledek: 0 nálezů k opravě, 1 nejistota k ověření prvním během.
Nálezy: (1) Všechny čtyři akce stojí za `requireAuth`, id jsou uuid přes Zod, web od Kryštofa má strop 300 znaků a prochází `safeHttpUrl`; web stahuje sandbox Anthropicu, ne náš server, takže SSRF u nás nevzniká. (2) Výsledek od agentů prochází `normalizeResult`: odkazy jen http(s), texty se stropem délky a bez řídicích znaků, vykreslení jen jako text, odkazy s `rel="noopener noreferrer nofollow"`. (3) SQL parametrizované, sloupce `session_id` a `error` mají kontrolu tvaru v databázi. (4) Do agentů nejdou telefony, e-maily, poznámky ani částky (DECISIONS #055). (5) Denní strop 15 běhů se počítá dotazem před vložením, dvě souběžná kliknutí ho můžou o jeden přetáhnout; jeden běžící rozbor na kontakt hlídá unikátní index. U jednoho admina přijatelné.
Opraveno: nic nebylo potřeba. V diffu žádné tajemství ani `NEXT_PUBLIC_`, CSP se nemění.
Zůstává: strop ceny 2 USD se předává mimo typy SDK 0.105 (#055 d). Kdyby ho API tiše ignorovalo, chybou se to neprojeví; zkušební rozbory proto jdou po jednom a po prvním se kontroluje cena běhu.

## 2026-11-25 — review: doručení e-mailů z adminu přes webhook Resendu (R-146)
Spouštěč: před commitem (`web-security-review`)
Rozsah: necommitnutý diff nad `ab6ffc3` — `app/api/resend/vizeon/route.ts`, `lib/admin/email-delivery{,ies}.ts`, štítek v `sendVizeonMail`, `retryInvite`, dotaz kalendáře, migrace 135, tajemství v diffu.
Výsledek: 0 nálezů k opravě.
Nálezy: (1) Podpis se ověří dřív, než se tělo parsuje; strop těla platí před ověřením; bez tajemství 503, cizí podpis a starý čas 400 (test). (2) Z payloadu se bere jen id (regex), stav (pevný seznam) a druh vrácení (regex); čas se jen parsuje. SQL parametrizované. (3) Text upozornění skládá server z `calendar_events` (název, adresa z naší DB), ne z payloadu; zvonek ho vykresluje jako text. (4) `retryInvite` pošle znovu jen pozvánku, která neodešla nebo nedorazila, na adresu z DB; akce `resendMeetingInvite` zůstává za `requireAuth` s ověřeným uuid. (5) Endpoint není v matcheru `proxy.ts`, takže na něj nepůsobí brána ani CSP — stejně jako na ostatní webhooky.
Opraveno: nic nebylo potřeba. V diffu žádné tajemství ani `NEXT_PUBLIC_`. CSP se nemění.
Zůstává: naživo s Resendem neověřeno; endpoint v Resendu a tajemství ve Vercelu nastaví Kryštof.

## 2026-11-25 — review: zrušení Schůzek z Wispr Flow (R-145)
Spouštěč: odstranění funkce na přání Kryštofa
Rozsah: smazaný veřejný vstup `/api/public/schuzky`, server actions, stránky, Gmail, most na Macu; klíč `MEETING_NOTES_API_KEY`
Výsledek: 0 chyb
Nálezy: žádný zbylý kód, který by četl `MEETING_NOTES_API_KEY` nebo přijímal schůzky zvenku (`git grep`). Oprávnění `gmail.compose` z Google OAuth pryč; už uložený token ho nese, dokud se Google nepropojí znovu.
Opraveno: LaunchAgent `cz.zakaziq.wispr-most` vypnutý a smazaný i s kopií skriptu, souborem stavu a záznamem; klíč smazaný z Klíčenky a z Vercelu Production.
Zůstává: tabulka `meeting_notes` s uloženými přepisy (rozhodl Kryštof), retence 3 roky běží dál. Vypnutá cloudová úloha `trig_013Y7qZxCW55vP1K6THsPR55` a prostředí „ZakazIQ most Wispr" se starým (už neplatným) klíčem v Network secrets existují dál.

## 2026-11-25 — review: most z Wispr Flow přes Mac (R-144)
Spouštěč: před commitem (`web-security-review`), výměna mostu po zablokované cloudové úloze
Rozsah: `scripts/wispr-local-most.mjs` (čtení lokálních dat Wispr Flow, Klíčenka, odeslání, LaunchAgent), výměna `MEETING_NOTES_API_KEY`.
Výsledek: 0 nálezů k opravě.
Nálezy: (1) Databáze Wispr Flow jen pro čtení (`sqlite3 -readonly`, `mode=ro`), id z `--only` projdou jen jako UUID, jinak se do SQL nic zvenku nedostane. (2) Klíč jen z Klíčenky přes `/usr/bin/security`, ne z argumentu, souboru ani proměnné; do výstupu nejde. (3) Cíl je pevná `https://www.zakaziq.cz/api/public/schuzky`, `redirect: 'error'` (klíč neodejde po přesměrování jinam). (4) Do záznamu jde jen id, stav a délka, žádný obsah schůzky. (5) LaunchAgent spouští kopii mimo repo s absolutní cestou k Node; XML plistu escapované.
Opraveno: nic. Starý klíč vyměněný, protože jeho hodnota se nedala přečíst a zůstala v nepoužívaném cloudovém prostředí.
Zůstává: DECISIONS #052 doplnění (rizika e, f).

## 2026-11-25 — review: schůzky z Wispr Flow (R-144)
Spouštěč: před commitem a deployem (`web-security-review`)
Rozsah: větev `admin/schuzky-prepisy` proti `ab6ffc3` — veřejný vstup `app/api/public/schuzky/route.ts`, server actions `app/meeting-notes-actions.ts`, čtení a zápis `lib/admin/meeting-notes/store.ts`, AI nad přepisem (`ai.ts`), e-mail a Gmail (`email.ts`, `lib/admin/google/gmail.ts`, `oauth.ts`), obrazovky `app/dashboard/schuzky/` a `components/admin/meeting-notes/`, skript mostu, migrace 134, tajemství v diffu i v historii větve.
Výsledek: 0 nálezů k opravě.
Nálezy: (1) Vstup: `verifyBearerApiKey`/`verifyApiKey` v konstantním čase, bez `MEETING_NOTES_API_KEY` odmítá vše, limit 30/min na IP před ověřením klíče, tělo 3 MB přes `readJsonLimited`, Zod se stropy. (2) Všech sedm akcí volá `requireAuth`, id přes uuid, zdroj přiřazení jen z výčtu. (3) SQL parametrizované; jediné skládání (`WHERE` výpisu) je ze tří pevných řetězců podle výčtu filtru. (4) Žádný `dangerouslySetInnerHTML`/`innerHTML`; přepis i výstup AI se kreslí jako text, odkaz na Wispr Flow jen `https://notes.wisprflow.ai`, odkaz do Gmailu s `encodeURIComponent`. (5) MIME konceptu odmítá CR/LF v předmětu a `\r\n,;<>` v adresátovi, předmět v RFC 2047, cizí text v HTML přes `escapeHtml`. (6) Kandidát od AI jen z nabídnutých id, bez kliknutí se nic nepřiřadí (R-111). `maxDuration = 120` ověřené proti projektu (Fluid compute, strop 300 s).
Opraveno: nic nebylo potřeba. Žádné tajemství ani `NEXT_PUBLIC_`. CSP se nemění (Gmail i Anthropic volá server).
Zůstává: přijatá rizika v DECISIONS #052 (`gmail.compose` dovoluje i odeslání, přepis opisuje model v úloze, uniklý klíč podstrčí schůzku). V prohlížeči za přihlášením neověřeno.

## 2026-11-24 — audit: opravy z auditu skillem `improve` (větev `fix/audit-2026-11`)
Spouštěč: audit celého repa skillem `improve` (`plans/README.md`, commit `04941fe`)
Rozsah: druhý faktor adminu, limity na IP, brána v `proxy.ts`, tajemství v datech startupových projektů, logy
Výsledek: 5 nálezů, všechny opravené na větvi `fix/audit-2026-11` (nenasazeno)
Nálezy:
1. **Druhý faktor adminu hlídal jen layout** (#2): proxy nekontroloval `aal`, 31 z 36 stránek `app/dashboard` přihlášení samo neověřovalo a layout podle dokumentace Next 16 nebrání vykreslení stránky v RSC payloadu. Kdo znal heslo, ale ne kód, si mohl vyžádat data stránek. Dotaz na faktory při chybě pouštěl (fail-open).
2. **Connection string databáze waitlistu chodil do prohlížeče a ležel nešifrovaný** (#10). Oprava zápisu z 2026-11-14 níž: tehdy se zavřely akce exportu a rozesílky, ale ne čtení projektu pro klientský editor.
3. **Databázový limit `api_requests` počítal IPv6 po celé adrese** (#12), předbrána po /64 — střídáním adres v jedné síti šel přesný limit obejít.
4. **Brána na IP neběžela pro `/api/*` ani `/embed/*`** (#17), přestože STATE.md sliboval strop pro API.
5. **E-maily příjemců a celé objekty chyb v runtime logách** (#29).
Opraveno: (1) `checkAdminSession` zjišťuje faktory u `aal1`, `requireAdminPage()` na každé stránce + hlídací test, selhání dotazu nepouští (DECISIONS #029 doplněno). (2)–(5) DECISIONS #053.
Zůstává: otočit heslo databáze waitlistu (Kryštof, R5); ověřit session `aal1` na Preview; strop těla 5 MB pro veřejné server actions (#28) se zatím nemění.
## 2026-11-24 — review: faktura s povinnými údaji (R-142) a druh faktury (R-143)
Spouštěč: před commitem a deployem (`web-security-review`)
Rozsah: necommitnutý diff nad `7c2e2f1` — renderer PDF (`lib/invoice-pdf/render.ts`), profil dodavatele (`issuerProfileSaveSchema`, `saveIssuer`), vystavení s druhem (`issueNewInvoice`, `prepareKindIssue`, `issueDraft`), nová akce `getProjectBilling`, koncepty (`saveInvoiceDraft`), projekce do klientského prostoru (`lib/portal/{money,overview}.ts`, migrace 131 a 133), migrace 132, tajemství v diffu.
Výsledek: 0 nálezů k opravě.
Nálezy: (1) Akce mají `requireAuth` a Zod s mezemi (druh jen ze čtyř hodnot, procento 0–100, `getProjectBilling` uuid). (2) Částku zálohové, částečné a finální faktury počítá server z databáze (`loadProjectBilling` → `resolveKindPlan`); z prohlížeče se bere jen popis položky, přefakturování nad cenu zakázky server odmítne (test). (3) PDF: všechny hodnoty z dokladu přes `escapeHtml`, šířky pruhu se počítají z čísel, číslo faktury v CSS patičce omezené na `[0-9A-Za-z/-]`. (4) `portal.put_invoice` (SECURITY DEFINER, pevný `search_path`) bere z `settlement` jen vyjmenované klíče; prostor čte `document` přes Zod. E-mail a telefon dodavatele do `portal` nejdou (test kp13). (5) `admin_invoice_issue` a `admin_invoice_locked` zůstávají SECURITY INVOKER s `REVOKE … FROM PUBLIC`; druh a rozpis hlídá trigger neměnnosti.
Opraveno: nic nebylo potřeba. V diffu žádné tajemství ani `NEXT_PUBLIC_`. CSP se nemění (PDF má vlastní CSP v dokumentu jako dřív).
Zůstává: v prohlížeči za přihlášením neověřeno.

## 2026-11-24 — review: jeden klient, jedny údaje (R-141), fialová schůzka (R-140), telefon podle e-mailu
Spouštěč: před commitem (`web-security-review`)
Rozsah: necommitnutý diff nad `e01bb11` — `lib/admin/contact-sync.ts` (propis kontakt → Hovory, zakázky, budoucí schůzky), `ensureContact`, `saveContactFields`, `suggestContacts`, příjem snímků z Growth OS (`ingestOutreachLeads` → kontakty), akce `findContacts`, `openOutreachContact`, `findClientPhone` (druhé sezení), `createLead`/`updateLead`, `lead-mail-target`, schůzka od asistenta, migrace 130, našeptávač v okně události, tajemství v diffu.
Výsledek: 0 nálezů k opravě před commitem, 1 přijaté riziko.
Nálezy: (1) Nové akce mají `requireAuth` a Zod s délkami (`findContacts` 2–80 znaků, `findClientPhone` e-mail do 254, `openOutreachContact` uuid). (2) SQL je celé parametrizované; skládané kusy (`ROOT`, `FAMILY`, `DIGITS`) jsou konstanty, `ILIKE` má escapované zástupné znaky, dávka firem jde přes `jsonb_to_recordset`. (3) Našeptávač a detail firmy vykreslují údaje jako text v JSX, odkazy vedou jen na interní cesty s uuid. (4) **Přijaté riziko:** snímek z Growth OS teď smí změnit e-mail a telefon kontaktu (jen když kontakt drží hodnotu, kterou poslal Growth OS minule) a ten se propíše do budoucích schůzek. Kdo by získal `GROWTH_OS_API_KEY`, mohl by u takové firmy přesměrovat pozvánku a připomínky (s odkazem na Meet) na svou adresu. Dřív stejný klíč dodával e-mail, na který se pozvánka posílala, jen při zakládání schůzky — DECISIONS #051 (d).
Opraveno: `syncOutreachContact` nezaloží kontakt firmě bez telefonu i e-mailu (jinak by vznikl kontakt jen se jménem). V diffu žádné tajemství ani `NEXT_PUBLIC_`. CSP se nemění.
Zůstává: retence kontaktů z Growth OS (DECISIONS #051 (a)); v prohlížeči neověřeno.

## 2026-11-23 — review: sloučení ochrany XSS/DDoS (R-138) a šablony e-mailu s fakturou (R-139) do `main`
Spouštěč: před deployem (`web-security-review`)
Rozsah: diff `6e6f9d0..9ac592e` — brána v `proxy.ts` (pořadí s novým Supabase `portal()`), `lib/security/{html,client-ip,memory-limiter,semaphore,front-gate,request-body}.ts`, routy přepisu hlasu a `invoices/parse` (`readFormDataLimited`), e-maily (`lib/email.ts`, Workspace `layout.ts`, schůzky, dotazník, konzultace, etapy, pozvánka, chat), akce `getInvoiceEmailTemplate`/`saveInvoiceEmail`, formulář a náhled šablony, migrace 129, tajemství v diffu.
Výsledek: 0 nálezů k opravě před nasazením.
Nálezy: žádné zneužitelné. Při převedení na `main` našel `xss-guard.test.ts` čtyři nové vlastní kopie escapování z klientského prostoru (`consultation-email`, `phase-email`, `portal/invite-email`, `admin/chat.ts`); tři úplné, v chatu chyběl apostrof — atributy jsou ve dvojitých uvozovkách, takže zneužít to nešlo. Semafor na Chromium by při synchronní výjimce úlohy nechal místo obsazené.
Opraveno: všechny čtyři kopie nahrazené `lib/security/html.ts`; semafor uvolní místo i při synchronní výjimce (test). Náhled šablony se vykresluje jako text v JSX, akce ověřují přihlášení a Zod s délkami, předmět je jeden řádek, hodnoty (i `{odberatel}` z veřejné poptávky) escapuje `linkifyHtml`. Webhooky (`/api/stripe`, `/api/clerk`, `/api/public/*`) do brány v `proxy.ts` nespadají (matcher), takže je nezastaví. V diffu žádné tajemství ani `NEXT_PUBLIC_`.
Zůstává: Vercel WAF (R-138, STATE.md); brána je v paměti instance, takže při škálování platí strop na instanci (DECISIONS #050).

## 2026-11-23 — review: upgrade Next.js 16.4.2 → 16.4.6
Spouštěč: `npm audit` a `next build` (`SecurityFatalError`) hlásily zranitelný Next; zadání Kryštofa „upgradovat a zabezpečit"
Rozsah: `package.json`, `package-lock.json`; ověření celého repa podle R-053 a B12.
Výsledek: `npm audit` 0 nálezů (dřív 7× moderate u `next`), build bez `SecurityFatalError`.
Nálezy: Next 16.0.0–16.4.4: GHSA-f3mh-rxg3-f5g2 (HttpOnly cookie přes interní hlavičku na Edge — `proxy.ts` běží na Node, ale riziko zavřeno tak jako tak), GHSA-7qx7-33qx-rqx2 (SVG v optimalizaci obrázků; `next/image` repo nepoužívá), GHSA-pc58-hwjq-p385 (self-hosted přeposílání odpovědí; běžíme na Vercelu) a čtyři úniky/otrava cache přes `'use cache'` a `unstable_cache` (repo nepoužívá). Skutečný dopad na ZakazIQ byl malý, upgrade zavírá všechny.
Opraveno: `next` 16.4.6 (opravná verze řady 16.4, vydaná 2026-11-09), commit `1c57ec1`. Ověřeno: `tsc`, plná sada testů (padají jen známé nestabilní a `ws-email`/`ws-schema`), `next build`, `next start` a regresní adresy `/`, `/login`, `/dashboard`, `/dashboard/finance`, `/p/…`, `/h/…`, `/w/prihlaseni`.
Zůstává: dřívější high nález picomatch (Tailwind 3) audit už nehlásí. Další hlavní verze (Next 17) je samostatný krok.

## 2026-11-23 — review: schůzky z kalendáře a připomínky e-mailem a SMS (R-137)
Spouštěč: nová funkce před commitem a nasazením (skill `web-security-review`)
Rozsah: `app/api/cron/meeting-reminders/route.ts`, nové server actions v `app/meeting-actions.ts` a `app/calendar-actions.ts` (obnova smazané schůzky ze snímku), `lib/admin/{meeting-reminders,sms,meeting-ics,meetings,lead-meeting}.ts`, migrace 128; spouštěč pg_cron v Supabase.
Výsledek: 0 nálezů k okamžité opravě.
Nálezy: žádné zneužitelné. Endpoint ověřuje vlastní Bearer klíč v konstantním čase a nečte tělo; všechny akce mají `requireAuth` a Zod s limity délek (snímek pro „Zpět" ověřuje Meet jen `https://meet.google.com/`, telefon `+…`); SQL všude parametrizované; údaje Odoriku jen v `server-only` modulu; text pro SMS jen ze základní sady GSM, v e-mailu escapovaný; žádné stahování URL od uživatele.
Opraveno: odložené mazání události v Googlu zkráceno z 20 s na 10 s, ať se vejde do limitu běhu funkce. Commit `73be373`.
Zůstává: klíč spouštěče `MEETING_REMINDERS_SECRET` při nastavení jednou prošel konverzací agenta (umí jen poslat připomínky, které jsou na řadě; výměna ve Vault i ve Vercelu). Spouštěč stojí na projektu Supabase Free (DECISIONS #049).

## 2026-11-22 — review: nový vstup /api/public/vizeon-leads (R-136)
Spouštěč: nový veřejný endpoint pro kontaktní formulář vizeon.cz (skill `web-security-review`)
Rozsah: `app/api/public/vizeon-leads/route.ts`, `lib/lead-origins.ts` (`LEAD_ORIGIN_KEYS.vizeon.lead`), sdílený `webLeadPostHandler` v `lib/web-leads.ts`; v repu webu VIZEON `lib/zakaziq.ts`.
Výsledek: 0 nálezů v ZakazIQ, 1 nález ve webu VIZEON (opraveno).
Nálezy: (1) web VIZEON volal `https://zakaziq.cz/…`; apex odpovídá 308 na `www` a `fetch` v Node při přechodu na jiný host hlavičku s klíčem zahodí — ověřeno vymyšleným klíčem (apex „Chybí klíč", www „Klíč nesedí"). Klíč by tak nikdy nedorazil a každá poptávka by skončila v záložním e-mailu.
Opraveno: endpoint nepřidává logiku, jen napojí `webLeadPostHandler('vizeon')` — vlastní klíč `VIZEON_LEAD_WEBHOOK_SECRET` (ne `VIZEON_API_KEY` z bookingu, který zakládá termíny), hlavička `x-vizeon-lead-signature`, porovnání v konstantním čase, selže zavřeně bez env, vlastní okno limitu `vizeon_lead` (10/min na IP), tělo do 64 kB, Zod se stropy délek, `section` musí být `vizeon`, SQL vázanými parametry, bez CORS hlaviček (volá se jen ze serveru webu). Test `app/api/public/vizeon-leads/__tests__/route.test.ts` (10 případů, mj. klíč Altena a podpis v cizí hlavičce = 401). Web posílá na `https://www.zakaziq.cz/api/public/vizeon-leads`, klíč jen v serverové env `ZAKAZIQ_LEAD_SECRET` (sensitive ve Vercelu), nikdy v logu.
Zůstává: endpoint nemá idempotenci — opakovaný pokus webu po síťové chybě může založit poptávku dvakrát (web zkouší znovu jen při chybě sítě nebo 5xx; přijato, ztracená poptávka je horší). Preview ZakazIQ klíč nemá, endpoint tam odmítá vše.

## 2026-11-20 — review: klientský prostor celý před spuštěním (KP10, R-131)
Spouštěč: KP10 před nasazením KP11–KP17 (skill `web-security-review`)
Rozsah: všechny veřejné vstupy prostoru — `/api/agent/v1/projects/[id]/reports`, `/api/auth/supabase-hook`, přihlášení a pozvánky `/klient/*`, server actions prostoru, `/api/klient/{zpravy,prilohy,faktury,transcribe}`, `/api/public/{portal,web-udalost}`, `/p/[token]`, `/h/[token]`, crony `client-retention` a `send-reminders`; model hrozeb v `docs/klientsky-prostor/PLAN.md` oddíl 5 bod po bodu; inventura osobních údajů v migracích 092–126.
Výsledek: 0 zneužitelných nálezů, 4 drobnosti opravené.
Nálezy: (1) `/api/public/web-udalost` a (2) `/api/agent/…/reports` četly tělo celé do paměti a velikost kontrolovaly až potom — tělo bez `Content-Length` (chunked) šlo přes strop (zbýval jen limit platformy 4,5 MB). (3) Retence R-076 neznala téma konzultací (KP14), slovní části dotazníku (R-119) ani stav čtení vláken (KP15). (4) Výmaz člena na žádost neexistoval: odebrání nechávalo účet v Supabase, zprávy, přílohy i pozvánky.
Opraveno: (1)(2) `readJsonLimited` utne čtení po 1 kB / 32 kB (test i bez hlavičky délky); (3)(4) migrace 127 — doplněná `purge_client_retention`, `portal_export_member`, `portal_erase_member` jen pro vlastníka, skript `scripts/portal-gdpr.mjs`, test `kp10-gdpr`. Test odhalil, že `consultation_slots.client_wish` je NOT NULL — výmaz píše prázdný text, ne NULL. Dál ověřeno testem: pokus o únik v hlášení (klíč Stripe, `DATABASE_URL` s heslem a `RESEND_API_KEY` najednou) se zakryje a koncept nejde schválit; otočení a zneplatnění klíče hlášení. Přepis hlasu (`formData`) má strop těla podle hlavičky, server actions `bodySizeLimit` 5 MB a Vercel 4,5 MB — přijato. Stav každé hrozby je v plánu, oddíl 5.
Zůstává: nic není nasazené; ruční ověření oddělení na databázi se dvěma firmami, DPA zpracovatelů a živý `web-security-audit` čekají na krok 6 KP10 (se souhlasem Kryštofa) — DECISIONS #047, `docs/klientsky-prostor/GDPR.md`.

## 2026-11-20 — review: poptávky z webu klienta (KP17, R-129)
Spouštěč: před commitem (skill `web-security-review`)
Rozsah: migrace 126 (`project_web_keys`, `project_web_events`, `portal.web_lead_months`), `scripts/portal-grants.sql`, nový veřejný vstup `POST /api/public/web-udalost`, `lib/client-web/{keys,stats,setup}.ts`, `lib/portal/web-leads.ts`, akce `app/project-web-key-actions.ts`, karta „Poptávky z webu" v detailu zakázky, čísla v `/klient` (Přehled, panel O zakázce, detail projektu), export `randomToken` z `lib/agent-keys.ts`.
Výsledek: 0 nálezů.
Ověřeno: klíč jen v hlavičce, v DB jen prefix a HMAC s pepřem, ukáže se jednou, porovnání v konstantním čase; špatný, cizí tvar (`zk_agent_…`), pozměněný i zneplatněný klíč 401 stejně (test); otočení zneplatní starý (test); požadavek s `Origin` 403 a nic se neuloží (test); tělo nad 1 kB 413 podle hlavičky i skutečné délky, pole navíc 400 (`.strict()`, test s e-mailem v těle); limit na klíč 60/h a na IP 300/h včetně neúspěšných pokusů (testy); bez pepře 503; tabulka událostí nemá sloupec pro jméno, kontakt, text ani IP (test na sloupce); `portal_app` nečte události ani klíče (`42501`, test); `portal.web_lead_months` ověří člena (`P0002` pro cizího, test) a vrací jen součty zakázek klienta, klient A nevidí čísla B ani přes id (test); zkušební událost se do čísel nepočítá (test); akce klíče za `requireAuth` s UUID; návod a příkaz pro web klíč neobsahují, jen název proměnné (`ZAKAZIQ_WEB_KEY`, ne `NEXT_PUBLIC_`); vše se vykresluje jako text. CORS ani CSP se nemění, žádná nová závislost.
Zůstává: nafouknutí čísel uniklým klíčem do 60/h — DECISIONS #046.

## 2026-11-20 — review: přehled klienta (KP16, R-128)
Spouštěč: před commitem (skill `web-security-review`)
Rozsah: migrace 125 (`project_phases.client_notified_at`, `project_phase_emails`, funkce `portal_phase_email_claim`, `portal_phase_email_release`, `portal.client_surveys`), `scripts/portal-grants.sql`, `lib/portal/{overview,survey}.ts`, `lib/admin/phase-email.ts`, `setPhaseStatusAction` (`after()` s e-mailem), cron `send-reminders`, stránky `/klient`, `/klient/start`, `/klient/faktury`, `/klient/konzultace`, `/klient/projekt/[id]` (dotazník R-119 místo `FeedbackCard`), odkaz do prostoru na `/p/[token]`, komponenty `components/portal/{overview,project-aside,aside-sheet,survey-card}.tsx`.
Výsledek: 0 zneužitelných nálezů, 1 drobnost opravená.
Nálezy: (1) klíč idempotence e-mailu o etapě obsahoval celou adresu příjemce — u velmi dlouhé adresy by překročil délku, kterou Resend přijme, a e-mail by neodešel.
Opraveno: v klíči je místo adresy otisk SHA-256 (16 znaků). Dál ověřeno: `?zakazka=` jen jako UUID a jen ze zakázek přihlášeného klienta; `/klient/start` přesměrovává jen na `/klient/zpravy/<id z databáze>` nebo `/klient`; `portal.client_surveys` ověří člena proti `app.client_id` (cizí člen `P0002`, test) a vrací jen hotové klientské zakázky bez nepotvrzené poptávky; token dotazníku je tentýž, který klient dostal e-mailem, odpověď jde stejnou veřejnou cestou `/h/<token>` do `project_surveys` a zapíše se jednou na zakázku (test); odkaz na recenzi Google jen `https://`; zabírání e-mailů o etapách a tabulka 24 h jen pro vlastníka (`portal_app` `42501`, test); text e-mailu escapovaný (test s `<b>`), předmět bez konců řádků hlídá `sendVizeonMail`; e-mail jen aktivním členům klienta, jemuž zakázka patří; přehled čte všechno přes `portalDb(clientId)` s RLS a výslovným filtrem `client_id`, klient B nevidí etapy, úkoly ani návrhy A (test); text klienta i admina se vykresluje jako text. Žádná nová závislost ani změna CSP.
Zůstává: kdokoli z členů klienta může dotazník vyplnit za firmu (záměr) — DECISIONS #045.

## 2026-11-20 — review: chat s klientem a schránka Zprávy (KP15, R-127)
Spouštěč: před commitem (skill `web-security-review`)
Rozsah: migrace 124 (sloupce `portal.messages`, `portal.thread_state`, `portal.message_attachments`, fronta `storage_deletions`, funkce `insert_message`, `post_message`, `portal_admin_post`, `answer_approval`, `touch_thread`, `portal_admin_touch`, `portal_thread_claim_notify`, `attachment_file`, přepsaná `sync_request_status`), `scripts/portal-grants.sql`, routy `POST /api/klient/zpravy`, `POST /api/zpravy`, `GET /api/klient/zpravy/stav`, `GET /api/zpravy/stav`, `GET /api/klient/prilohy/[id]`, `GET /api/zpravy/prilohy/[id]`, akce `touchThread`, `answerApproval`, `adminTouchThread`, `makeRequestFromMessages`, `lib/chat/{storage,http,map,types}.ts`, `lib/{portal,admin}/chat.ts`, komponenty chatu a kostry.
Výsledek: 1 nález, opravený; 0 otevřených.
Nálezy: (1) limit příloh 10 MB na soubor (až 50 MB na zprávu) by na Vercelu neprošel — funkce přijme tělo nejvýš ~4,5 MB — a routa bez `Content-Length` by četla celé tělo do paměti.
Opraveno: strop 4 MB na celé odeslání (soubory dohromady) v kódu i před čtením těla, fotky nad 1,5 MB prohlížeč zmenší na nejvýš 2560 px (JPEG) před odesláním. Dál ověřeno: obě strany jen s přihlášením (klient `getPortalContext`, admin `getAdminSession`), POST jen se shodným `Origin`, limit 60 odeslání za 10 minut na člena a 200 stažení příloh; typ souboru podle prvních bajtů (PNG, JPEG, WebP, PDF; SVG ani HTML ne, test), název bez cesty a s příponou podle skutečného typu; cesta souboru vzniká ze session (`klient/zakázka/id`) a DB ji znovu ověří; soubor ven jen přes naši routu s `nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` a PDF jako stažení; `portal_app` nevidí `storage_path` ani kdy byl admin naposledy aktivní (práva na sloupce, test `42501`); klient B nevidí vlákno ani přílohy A (test); citace jen z téhož vlákna; schválení jen jednou (test `P0409`); zadání jen ze zpráv klienta téže zakázky (test); text klienta jen jako text, odkaz na náhled jen `https://` (Zod, CHECK, převod) s `rel="noopener noreferrer nofollow"`; e-mail klientovi z vizeon.cz s escapovaným textem nejvýš 1× za hodinu na vlákno, když chat nemá otevřený; `SUPABASE_SERVICE_ROLE_KEY` jen v `server-only` modulu; žádná nová závislost ani změna CSP (prohlížeč na Supabase nesahá).
Zůstává: klíč service_role má plný přístup k projektu Supabase; zmenšení fotky jen v prohlížeči; soubory mimo naši DB — DECISIONS #044.

## 2026-11-20 — review: konzultace z volna v kalendáři (KP14, R-126)
Spouštěč: před commitem (skill `web-security-review`)
Rozsah: migrace 123 (tabulka `client_availability`, funkce `client_availability_occurrences`, `consultation_free_slots`, `consultation_book`, `consultation_move`, `consultation_cancel`, přepsaná `admin_slot_ensure_event`, projekce `portal.consultations` s triggery, úzké funkce `portal.free_consultation_slots`, `book_/move_/cancel_consultation`, `assert_changeable_consultation`), `scripts/portal-grants.sql`, akce `bookConsultation`, `moveConsultation`, `cancelConsultation` (`app/klient/projekt/[id]/actions.ts`), `submitConsultation` na `/p` (`app/portal-actions.ts`), akce volna v `app/calendar-actions.ts`, `lib/admin/{consultations,availability,consultation-email}.ts`, `lib/portal/consultations.ts`, `moveGoogleEvent` v `lib/admin/google/calendar.ts`, komponenty rezervace a kalendáře.
Výsledek: 1 nález, opravený; 0 otevřených.
Nálezy: (1) limity rezervací počítaly jen uložené rezervace. Neúspěšný pokus (obsazený čas, čas mimo volno) se nepočítal, a přitom bere zámek rezervací a počítá volné časy, takže šlo opakovanými pokusy zdržovat rezervace ostatních — přihlášeným členem i odkazem `/p`.
Opraveno: limit pokusů přes `api_requests` — 30 za 10 minut na člena (rezervace, přesun i zrušení dohromady) a 15 za 10 minut na zakázku u `/p`; počítá se před voláním databáze. Dál ověřeno: `clientId` a `memberId` jen ze session, id konzultace a čas přes Zod (`uuid`, `z.iso.datetime`), popis 3–1000 znaků na serveru i v DB; čas mimo volno, obsazený čas i cizí zakázka nebo člen odmítne databáze (test: `23P01`, `P0002`); `portal_app` nemá EXECUTE na `public.consultation_*` ani SELECT na `client_availability` a `consultation_slots` (test `42501`), klient B cizí rezervaci vidí jen jako chybějící volný čas; definer funkce s pevným `search_path` a `REVOKE ALL FROM PUBLIC`; do Googlu a pošty jde jen id, které vrátila databáze; potvrzení jde jen na e-mail člena z pozvánky, u `/p` dál jen na e-mail ze zakázky; text klienta se v e-mailu escapuje, odkazy jen `https:`/`tel:`, odkaz na Meet v projekci jen `https://meet.google.com/` (CHECK i kód); žádné `dangerouslySetInnerHTML`, žádná nová env ani změna CSP.
Zůstává: id události v Googlu se vrací serverovému kódu `/klient` (prohlížeč ho nedostane); souběh admin události s rezervací hlídají jen triggery, ne zámek — DECISIONS #043.

## 2026-11-18 — review: peníze a faktury v klientském prostoru (KP13, R-125)
Spouštěč: před commitem (skill `web-security-review`)
Rozsah: migrace 122 (tabulky `portal.project_money`, `portal.invoices`, funkce `refresh_project_money`, `put_invoice`, `invoice_pdf`, triggery na `projects`, `invoices`, `finance_transactions`, přepsané `link_project`), `scripts/portal-grants.sql`, `lib/portal/money.ts`, `GET /api/klient/faktury/[id]/pdf`, `components/portal/project-money.tsx`, sdílený výpočet `lib/admin/project-payments.ts` a jeho volající (`app/actions.ts`, `lib/admin/{projects,invoice-issue}.ts`, `components/SummaryBar.tsx`).
Výsledek: 1 nález, opravený; 0 otevřených.
Nálezy: (1) limit stažení PDF platil jen pro vyráběné PDF — archivní PDF (až 5 MB z databáze) šlo jedním členem stahovat bez omezení.
Opraveno: limit 20 za 10 minut na člena pro obě cesty, až za 304 (test trasy). Dál ověřeno: trasa bez přihlášení 401 a do DB nejde, nesmyslné i cizí id 404, `clientId` a `memberId` jen z přihlášení; SQL jen parametricky, do textu jde jen konstanta sloupců a alias zakázky; definer funkce s pevným `search_path`, `REVOKE ALL FROM PUBLIC`, `portal_app` dostal jen SELECT na dvě projekce a EXECUTE na `invoice_pdf` (test: SELECT na `public.invoices` i `finance_transactions` „permission denied", UPDATE projekce odmítnut, klient B nevidí nic z A, bez kontextu nic); do `portal` se nedostane interní poznámka, AI přepis, e-mail dodavatele ani odběratele, nahraný název souboru, linie ani řádky ledgeru (test prohledá celý obsah projekcí); koncept, přijatá faktura a faktura nepropojené zakázky v projekci nejsou; v komponentě žádné `dangerouslySetInnerHTML`, QR je SVG cesta z Reactu; žádná nová env ani změna CSP.
Zůstává: PDF archivní faktury z `public` úzkou funkcí, IBAN a odběratel v `portal`, projekce bez vlastní retence — DECISIONS #042.

## 2026-11-18 — review: služby a etapy zakázky (KP12, R-124)
Spouštěč: před commitem (skill `web-security-review`)
Rozsah: migrace 121 (tabulky, triggery `portal.sync_phase*`, `portal.link_project`, `portal.submit_task_state`), `scripts/portal-grants.sql`, `app/phases-actions.ts`, `lib/admin/{phases,phase-model}.ts`, `createProject`/`updateProject` v `app/actions.ts`, `setTaskDone` v `app/klient/projekt/[id]/actions.ts`, `lib/portal/phases.ts`, komponenty v `components/admin/phases/` a `components/portal/`.
Výsledek: 0 zneužitelných nálezů, 1 drobnost opravená.
Nálezy: (1) chybějící práva `portal_app` (granty po migraci nepuštěné) by klientskou osu etap potichu schovala.
Opraveno: `lib/portal/phases.ts` při `42501` zapíše do logu, co pustit. Dál ověřeno: všechny akce adminu začínají `requireAuth`, vstupy přes Zod s délkami (etapy, úkoly, služby, data), SQL jen parametricky (JSON jako parametr), texty klienta i adminu se vykreslují jako text; `portal_app` na nové tabulky jen SELECT, do `task_marks` ani `public` nic (testy v `kp12-sluzby-etapy.test.ts`: cizí úkol, cizí člen, bez kontextu, zápis do projekcí); zvonek Kryštofovi nenese text od klienta; žádná nová env ani změna CSP.
Zůstává: etapy jdou klientovi bez schvalování, `task_marks` bez retence — DECISIONS #041.

## 2026-11-18 — review: pozvání do klientského prostoru z detailu zakázky (KP11, R-121)
Spouštěč: před commitem (skill `web-security-review`)
Rozsah: `inviteToClientSpace` a `undoClientSpaceInvite` (`app/portal-admin-actions.ts`), `lib/portal/{project-access,invite-email}.ts`, `components/admin/portal-access-card.tsx`. Převzatá F1 (`ba226aa`, přihlášení `/klient` přes Supabase) prošla vlastní kontrolou 2026-11-15.
Výsledek: 1 nález, opravený; 0 otevřených.
Nálezy: (1) pozvání podle e-mailu potichu připojilo zakázku do prostoru, kam už e-mail patřil. U člověka z jiné firmy by zakázku uviděli lidé z cizího prostoru.
Opraveno: do existujícího prostoru jen s výslovným potvrzením správce (`confirmClientId`, test i s podvrženým id). Dál ověřeno: obě akce začínají `requireAuth` (bez přihlášení vyzkoušeno, končí „Neautorizovaný přístup"); vstupy přes Zod s délkami; SQL jen parametricky; e-mail administrace odmítnut; v HTML e-mailu escapovaný text a odkaz jen `https`; kód pozvánky jen v e-mailu, ne v DB (HMAC), logu ani oznámení (test); v kartě žádné `dangerouslySetInnerHTML`; žádná nová env ani změna CSP.
Zůstává: kód pozvánky prochází Resendem, DECISIONS #040.

## 2026-11-20 — audit: XSS a DDoS (zadání Kryštofa)
Spouštěč: zadání „počítat v systému s XSS a postavit ochranu proti DDoS".
Rozsah: místa, kde se cizí text mění v HTML (JSX, `dangerouslySetInnerHTML`, e-maily admina i Workspace, PDF, ICS, CSV, widget `/embed`, JSON-LD, odkazy `href` z databáze a z cizího RSS), a proti zahlcení všech 44 route handlerů, `proxy.ts`, oba databázové limitery, generování PDF přes Chromium, nahrávky a formuláře. Firewall Vercelu se z MCP přečíst nepodařilo (404 — integrace nemá právo na firewall), takže jeho stav **není ověřený**.
Výsledek: 8 nálezů, všech 8 opraveno v kódu; 1 věc mimo kód (WAF) zůstává.
Nálezy: (1) `lib/email.ts` — `escapeHtml` bez uvozovek a `href="${cta.href}"` bez kontroly; uvozovka v textu odstavce vložila do odkazu další atribut. (2) `lib/ws/email/layout.ts` — odkaz se hledal v už escapovaném textu, do `href` se dostal `&quot;`. (3) Startup — hromadný e-mail vkládal `live_url` z databáze do `href`. (4) Daňové novinky — odkaz z cizího RSS šel do `href` bez kontroly schématu. (5) `/p/[token]` a `/klient/projekt` — adresa ukázky bez kontroly schématu. (6) ICS — osamělé `\r` v textu (vložení řádku). (7) DDoS — každý limit stál 3 dotazy do Neonu i pro zahozený požadavek, `DELETE` při každém zápisu; Chromium bez stropu souběhu; `req.formData()` bez stropu u chunked těla ve čtyřech routách. (8) Pět kopií `escapeHtml`, nic nehlídalo návrat nebezpečných vzorů. Ověřeno bez nálezu: widget `/embed/*.js`, PDF (JavaScript vypnutý, síť zakázaná), CSV (vzorce), `jsonLdString`, obrázek novinky, `srcDoc` iframe (oba `sandbox=""`), žádný `eval`, žádné otevřené přesměrování z parametru.
Opraveno: `lib/security/{html,client-ip,memory-limiter,semaphore,front-gate}.ts`, brána v `proxy.ts`, předbrány v `lib/api-rate-limit.ts` a `lib/ws/intake/rate-limit.ts`, semafor v `lib/invoice-pdf/render.ts`, `readFormDataLimited` (tři přepisy hlasu, `invoices/parse`), `linkifyHtml`, ověření adres při načtení RSS a při vykreslení. Testy: `lib/security/__tests__/*` (+ `xss-guard`), `lib/__tests__/{email-xss,api-rate-limit-predbrana}.test.ts`, rozšířené `tax-news` a `request-body`. DECISIONS #050 (na větvi původně #040, přečíslováno při sloučení 2026-11-23).
Zůstává: Vercel WAF pravidla (návrh ve STATE.md, čeká na Kryštofa); Trusted Types a hlášení porušení CSP (otevřená položka); sdílený limit mezi instancemi (nepotřeba, dokud WAF).

## 2026-11-20 — review: šablona e-mailu s fakturou (R-139; na větvi R-121, v `main` 2026-11-23)
Spouštěč: před commitem
Rozsah: `lib/admin/invoice-email-{template,settings}.ts`, `invoice-send.ts`, akce `saveInvoiceEmail`/`getInvoiceEmailTemplate`, formulář v Údajích dodavatele, `escapeHtml`/`linkify` v `lib/email.ts`, migrace 129.
Výsledek: 1 nález opraven, zbytek OK (přihlášení v obou akcích, Zod s délkami, parametrizovaný SQL, žádné tajemství, CSP beze změny).
Nálezy: `escapeHtml` v `lib/email.ts` neescapoval uvozovky a `linkify` vkládá text do `href="…"`. Do té doby tam putoval jen text, který píše admin; šablona ale dosazuje `{odberatel}`, tedy jméno z veřejné poptávky. Jméno s `"` by v e-mailu s fakturou přidalo atribut do odkazu (e-mailové klienty skripty nespustí, ale jde o klamavý vzhled a o stejnou třídu chyby jako XSS).
Opraveno: `escapeHtml` escapuje i `"` a `'` (všech osm použití je v textovém kontextu), test v `lib/__tests__/email-resend.test.ts` (v `main` to od R-138 dělá sdílený `lib/security/html.ts`). Předmět je vždy jeden řádek (hlavička e-mailu), hodnoty proměnných se dosazují jedním průchodem.
Zůstává: nic. Šablona je prostý text a nikdy se nevkládá jako HTML.

## 2026-11-18 — review: AI asistent jako CRM (R-120)
Spouštěč: `web-security-review` před commitem a nasazením na produkci (větev `admin/ai-asistent-crm`).
Rozsah: nové `GET /api/public/outreach/handled` a `GET /api/outreach/leads/[id]/nahled`, upravené `POST /api/public/outreach` (kontrakt v2, tělo 1 MB), `lib/admin/{outreach,outreach-calls,outreach-crm,outreach-crm-view,outreach-reports,outreach-demo}.ts`, `types/outreach{,-report}.ts`, komponenty `components/admin/ai-asistent/*`, `components/admin/outreach-lead-actions.tsx`, stránka `/dashboard/ai-asistent/kontakt/[id]`, migrace 119, cron `client-retention`.
Výsledek: 1 nález, opraven.
Nálezy: (1) náhled ukázky četl celou odpověď do paměti (`arrayBuffer()`) a velikost kontroloval až potom — odpověď bez `content-length` mohla zabrat libovolně paměti funkce. Zdroj je jen `navrhy.vizeon.cz` (vlastní hosting), takže riziko nízké. Ověřeno bez nálezu: (a) tajemství — žádné nové `NEXT_PUBLIC_` ani env (přehrávání nahrávek s klíčem ElevenLabs bylo vypuštěno), klientské komponenty importují jen čisté moduly; (b) validace — Zod se stropy u kontraktu v2 (30 hovorů, 30 e-mailů, texty, `conversation_id` regexem) a CHECK v migraci, `since` délka a datum, `id` jako UUID před dotazem; (c) HTML — žádný `dangerouslySetInnerHTML`, shrnutí, přepis, data z hovoru i text e-mailu jen jako text; odkazy jen z https/http sloupců hlídaných CHECKem (ukázka jen https, Meet jen meet.google.com); (d) SQL — hodnoty jen parametry, do textu dotazu jdou jen konstanty modulu a filtr z allowlistu, hledání escapuje `\ % _`; (e) zneužití — oba veřejné endpointy za Bearer klíčem v konstantním čase a s limitem, náhled za přihlášením s allowlistem hostitele (https, bez portu a přihlašovacích údajů, bez přesměrování, jen PNG/JPEG/WebP, `nosniff`, `sandbox`), zpětný kanál bez jmen a kontaktů.
Přijatá rizika: DECISIONS #039.
Opraveno: (1) čtení se stropem 2 MB (`readCapped`), test na odpověď bez `content-length`.

## 2026-11-18 — review: dotazník spokojenosti na jednu minutu (R-119)
Spouštěč: `web-security-review` před nasazením větve `admin/dotaznik` na produkci.
Rozsah: veřejné server actions `saveSurveyScore`, `submitSurvey`, `recordGoogleReviewClick` (`app/portal-actions.ts`), stránka `/h/[token]`, `lib/admin/{survey-model,survey-answers,survey-email,survey-notify,surveys,reference,closed}.ts`, admin akce `setSurveyFollowUp` a `saveGoogleReviewSetting` (`app/closed-actions.ts`), `components/{SurveyForm,HodnoceniDashboard}.tsx`, `components/admin/google-review-card.tsx`, migrace 118.
Výsledek: 0 nálezů k opravě.
Nálezy: žádné. Ověřeno: (1) tajemství — žádné nové `NEXT_PUBLIC_` ani `process.env` mimo testy, klientské komponenty importují jen čisté moduly bez `server-only` a env; (2) validace — token přes `publicToken()` před dotazem, Zod se stropy délek i rozsahů, CHECK v migraci 118, server sám zahodí referenci a souhlas u známky pod 9; (3) HTML — žádný `dangerouslySetInnerHTML`, e-mail escapuje název zakázky i odkazy, text klienta jde v React jako text; (4) databáze — všechny dotazy parametrizované, do textu SQL jdou jen konstanty modulu; (5) vstup, do kterého jde bušit — jedna odpověď na zakázku (unikátní index), po odeslání uzavřená, upozornění i e-mail Kryštofovi jednou; admin akce za `requireAuth()` a s kontrolou UUID; odkaz na Google jen `https://`.
Přijatá rizika: DECISIONS #038 (bez časového limitu pokusů u veřejných akcí, známku z odkazu do odeslání formuláře může přepsat, kdo zná odkaz).
Opraveno: —

## 2026-11-16 — review: asistent koná sám (R-111, A0–A4)
Spouštěč: commit a deploy (větev `admin/asistent`)
Rozsah: `app/ai-actions.ts` (server actions plánu, provedení, „Zpět"), `lib/admin/{suggestion-apply,suggestions,assistant-resolve,assistant-lookups}.ts`, `lib/ai/{suggestion-schema,action-policy,action-lines,plan-format,propose,prompts,markers}.ts`, nová routa `POST /api/ai-assistant/prepis`, `Permissions-Policy` na `/dashboard/*`, převzatá `app/portal-link-actions.ts` (výměna odkazu `/p`).
Výsledek: 0 nálezů k opravě.
Nálezy: žádné. Ověřeno: (1) tajemství — žádné nové `NEXT_PUBLIC_`, klíče jen na serveru, panel importuje ze `server-only` souboru jen typ; (2) validace — vstupy server actions přes Zod (`uuid`, pořadí kroku 0–20, text do 2000), plán z modelu přes `actionSchema` po každé akci, dotazy na data přes `lookupSchema`, routa přepisu: přihlášení, shodný `Origin`, 4 MB, povolené typy, 30 / 10 min a 200 / den; (3) HTML — odpověď modelu a řádky akcí jen jako text v Reactu, odkazy kroků skládá jen server (`mailtoHref`/`smsHref`/`whatsappHref` nebo interní cesta), `javascript:` nemá kudy; (4) SQL — jen parametrizované dotazy, LIKE přes `toLikePattern` s `ESCAPE`, `remainingSql` je konstanta z kódu; žádný volný SQL od modelu; (5) zneužití — denní strop 300 dotazů na model, dvojí provedení brání zámek `applied_at`, dvojí vrácení optimistický zámek nad `applied_ref`; s kontextem záznamu nebo daty z dotazů se nic neprovede samo (prompt injection z textů klientů). Výměna odkazu `/p`: `requireAuth`, Zod `uuid`, „Zpět" jen když token mezitím nikdo nezměnil.
Přijatá rizika: DECISIONS #032 (model může větu pochopit špatně — vratné, viditelné; jména klientů k poskytovatelům AI).
Opraveno: —

## 2026-11-15 — audit + review: klientský portál a přechod `/klient` na Supabase
Spouštěč: dotaz Kryštofa „jak je na tom klientský portál, i z hlediska bezpečnosti"; pak `web-security-review` změny R-107.
Rozsah: `/p/[token]` (`app/p`, `app/portal-actions.ts`, přepis hlasu), `/klient` (Clerk, `lib/portal/*`, migrace 092–096, role `portal_app`, pozvánky), živé hlavičky produkce; pak nové přihlášení přes Supabase, hook registrace, migrace 113, výměna odkazu `/p` a omezení rezervace.
Výsledek: oddělení klientů v DB v pořádku (RLS, `portal_app` bez `public`, `submit_*` ověřují členství, pozvánky HMAC a jednorázové); testy 33/33. Nálezy níž, čtyři opravené v kódu.
Nálezy: (1) `/klient` na produkci běžel na **vývojové instanci Clerku** (`ultimate-chimp-4657.clerk.accounts.dev` v CSP) → opraveno přechodem na Supabase (DECISIONS #031). (2) Odkaz `/p` platí navždy a nešel vyměnit → nové tlačítko „Vygenerovat nový odkaz" se „Zpět" (`app/portal-link-actions.ts`). (3) Rezervace z `/p` posílala potvrzení na **libovolný e-mail z formuláře** s textem odesílatele (3×/30 min na projekt) a termín neměl horní mez → potvrzení jen na `projects.client_email`, termín nejvýš 183 dní. (4) Pozvánka nemusela mít e-mail → povinný e-mail, staré nevázané zrušené (migrace 113). Neopraveno: `/p` ukazuje obsazené časy celého kalendáře (jen časy, rezervace to potřebuje); `frame-src` TradingView zbytečně i na `/p` (profil `admin`); RLS stojí na `app.client_id` nastaveném aplikací (proti zapomenutému filtru, ne proti kompromitovanému serveru).
Opraveno: viz výš; ověřeno `npx tsc --noEmit`, `npm run build`, testy (nové `portal-supabase-auth.test.ts`, rozšířené `portal-isolation.test.ts` o migraci 113), lokální `next start`: `/klient` 307 na přihlášení s `next`, `next=https://zlo.cz` skončí na `/klient`, hook bez tajemství 403, CSP `/klient` bez Clerku, `/login` 200, `/dashboard` 307.
Zbývá: migrace 113 a nastavení Supabase (hook HTTPS, tajemství, Confirm email, SMTP, Redirect URLs) — `docs/AUTH-SUPABASE-PLAN.md` → F1; průchod v prohlížeči.


## 2026-11-14 — review: dokončení sjednocení a modály (AD18)
Spouštěč: `web-security-review` před commitem AD18.
Rozsah: 70 změněných souborů — třídy a barvy v osobní části adminu, na `/login`, `/p`, `/h`
a v oznámeních; převod sedmi ručně psaných modálů `fixed inset-0` na `components/ui/{dialog,sheet}.tsx`
(`BookingModal` na veřejném portálu, `AdminEventModal`, detail události v `SmartCalendar`,
`ConsultationCalendar`, `InvoiceUploadModal`, `PortfolioEmailModal`, `AiAssistantModal`)
plus spodní nabídka a ⌘K v kostře; `:focus-visible` a `prefers-reduced-motion` v `app/globals.css`;
smazání `.brand-gradient` a palety `brand` z `tailwind.config.ts`.
Výsledek: **bez nálezu.** Změny jsou prezentační: nepřibyla veřejná routa, server action ani
route handler, nic nečte `request`, `searchParams` ani `process.env`, nepřibylo jediné
`dangerouslySetInnerHTML` a validace vstupů se nikde nedotkla.
Nálezy: žádné. Prověřeno zvlášť:
1. **`BookingModal` je na veřejném `/p/[token]`** — vyměnila se jen překryvná vrstva.
   Odeslání jde dál přes `submitConsultation` (Zod na serveru, limity délek), `meeting_link`
   skládá server z validovaného kanálu (`generateMeetingLink`), takže do `href` nemůže
   vstoupit text od klienta. Všechny externí odkazy mají `rel="noopener noreferrer"`.
2. **CSP se nemění.** Radix sahá na inline styly a `react-remove-scroll` vkládá `<style>`;
   `style-src` má `'self' 'unsafe-inline'` už od S02, takže není co povolovat. Ověřeno
   i empiricky: v konzoli při otevřených oknech nebyla jediná blokace (zbývá známé 404
   na `/favicon.ico`).
3. **Focus trap je nově skutečný.** Do AD18 šlo z otevřeného okna vyjet tabulátorem na
   stránku pod ním. Radix drží focus uvnitř, okolí dostane `aria-hidden` (ověřeno: s otevřeným
   ⌘K je `aria-hidden` i `<main>`) a `Escape` zavírá. Není to bezpečnostní nález, ale je to
   ta samá třída problému — ovládání, které se chová jinak, než vypadá.
Opraveno: nic k opravě; commity `328431d`, `da3d2ef`, `1a55b97`, `32c785c`, `b714c50`.
Zůstává: `confirm()` před smazáním události v kalendáři (`components/SmartCalendar.tsx`) —
nativní dialog místo „Zpět" v toastu, jak chce `AGENTS.md`. Je to UX dluh, ne bezpečnostní.

## 2026-11-13 — review: paměť projektu (AD15)
Spouštěč: `web-security-review` před commitem AD15.
Rozsah: `migrations/111_pamet_projektu.sql`, `lib/admin/memory/*` (facts, store, drafts, prefill, types), `app/memory-actions.ts`, `app/dashboard/new/page.tsx`, `components/admin/memory/*`, `lib/ai/{context,markers,prompts,propose}.ts`, crony `client-retention` a `send-reminders`.
Výsledek: 3 nálezy, všechny opravené ve stejném commitu. Žádná veřejná routa nepřibyla, celá plocha je za přihlášením.
Nálezy:
1. **Rámce `<kontext>` se zahazovaly samy sobě (chyba z AD14).** `escapeContext` běžel až nad hotovým textem, takže smazal i značku, kterou tam vložil `block()` — modelu se tedy žádný `<kontext>` nikdy nedostal, přestože systémový prompt o něm mluvil a stavěl na něm obranu proti vložené instrukci. Opraveno: značky se čistí **z hodnoty** (`lib/ai/markers.ts`, voláno z `clean()`, `factsForPrompt`, `memoryForPrompt` a přepisu zpráv o práci), rámec zůstává. Pokryto testem „značku vloženou do poznámky zahodí, aby rámec nešlo zavřít".
2. **`revalidatePath` dostával řetězec z prohlížeče.** `confirmMemoryRow` a `discardMemoryRow` berou `scope` a `refId` jen kvůli obnovení obrazovky a vkládaly je do cesty bez kontroly. Opraveno: do adresy se pustí až UUID, jinak se obnovuje `/dashboard`.
3. **`/dashboard/new` nově čte data klienta, ale neověřovala přihlášení.** Dokud to byl prázdný formulář, stačila ochrana v `proxy.ts`. Opraveno: `await requireAuth()` i na stránce.
Opraveno: všechny tři výše; k tomu paměť odmítá uložit text, ve kterém se něco zakrylo (ne jen označit), a `purge_memory_retention` má `REVOKE ALL ... FROM PUBLIC`.
Zůstává: vložená instrukce se nově může v paměti **udržet** přes denní cron — přijaté riziko s mitigacemi v DECISIONS #026 (redakce, značka `nepotvrzeno`, 90 dnů, model nekoná). V adminu pořád není cesta k exportu ani výmazu údajů kontaktu na žádost GDPR; výmaz paměti sám řeší trigger, export ne. **V prohlížeči neověřeno a živý dotaz na model neproběhl** — migrace 111 není nikde aplikovaná.

## 2026-11-13 — review: AI asistent (AD14)
Spouštěč: `web-security-review` před commitem AD14.
Rozsah: `lib/ai/*` (modely, prompty, kontext, návrh), `lib/admin/suggestions.ts`, `lib/admin/suggestion-apply.ts`, `app/ai-actions.ts`, `app/api/ai-assistant/route.ts`, `components/admin/assistant-panel.tsx`, `migrations/110_ai_navrhy.sql`.
Výsledek: 2 nálezy k okamžité opravě, obojí opravené ve stejném commitu. Dotčená plocha je celá za přihlášením, žádná veřejná routa nepřibyla.
Nálezy:
1. **Panel neukazoval, komu zpráva půjde.** Návrh `send_message` vypisoval kanál, předmět a text, ale ne adresu ani číslo. Kontext asistenta přitom nese texty psané klientem (poznámky, požadavky z portálu) a ten by modelu mohl podstrčit cizí adresu — člověk potvrzující jedním klikem by to neviděl. Opraveno: řádek „Komu" je v návrhu vždycky (`components/admin/assistant-panel.tsx`).
2. **Identifikátor návrhu nešel přes kontrolu tvaru.** `applySuggestion`, `rejectSuggestion` a `undoProposedStatus` braly `id` z prohlížeče a vkládaly ho do porovnání s `uuid`; neplatný tvar by spadl až v Postgresu (`22P02`) a místo české hlášky by přišla chybová stránka. Táž třída chyby jako známý `/p/<nesmyslný token>`. Opraveno: `z.string().uuid()` před dotazem, s testem na `''`, `abc`, `1' OR '1'='1` a `../../etc/passwd`.
Opraveno: obě výše; k tomu se rate limit přestal počítat na e-mail admina (zapisoval by ho do `api_requests`) a počítá se na jeden klíč — je to jeden admin (R-001).
Zůstává: vložená instrukce v kontextu je přijaté riziko (DECISIONS #025) — mitigace je klik člověka, whitelist executorů a viditelný příjemce. `ai_suggestions` nemá retenci; doplní ji AD15 spolu s pamětí projektu. Panel v prohlížeči okem nikdo neviděl a živý dotaz na model v tomhle sezení neproběhl (klíč se nepoužil).

## 2026-11-13 — nasazení AD00–AD13 na produkci (uzavírá incident se 106)
Spouštěč: Kryštof pustil migrace na produkčním Neonu a zadal merge + push.
Rozsah: fast-forward `admin/modernizace` → `main` (`d948400` → `7a15ad2`), produkční deploy na Vercelu, veřejné ověření bez přihlášení.
Výsledek: **incident z 2026-11-12 je uzavřený.** `https://www.zakaziq.cz/h/00000000-0000-4000-8000-000000000000` vrací **404** místo 500. Ta stránka čte `survey_token` (106) i `lead_pending` (102), takže je tím zároveň prokázané, že obě nekompatibilní migrace na produkci jsou a běží k nim správný build. `scripts/admin-106-zpet.sql` se nepoužil a není potřeba.
Nálezy:
1. **První produkční build spadl** — Turbopack, 12 chyb `Module not found: Can't resolve '@vercel/turbopack-next/internal/font/google/font'` z `next/font/google`. Lokální build téhož commitu přitom prošel a log začínal „Restored build cache from previous deployment". Deploy **bez cache** prošel beze změny kódu. Není to bezpečnostní nález, ale je to způsob, jak se produkce může zaseknout na starém buildu, aniž by za to mohl kód.
2. **Na produkci se tím poprvé dostal Workspace, landing page a klientský prostor.** Veřejně ověřeno: `/w/prihlaseni` a `/klient/prihlaseni` vracejí 200, `/w/novy` 404, `/r/<neexistující slug>` 404 (R-077), `/api/cron/*` 401, veřejná API 405 na GET, hlavičky a `security.txt` sedí. Clerk běží dál na **dev instanci** a Stripe na sandboxu — platební a registrační cesty tím nejsou živé.
Opraveno: nic v kódu; deploy se zopakoval bez build cache.
Zůstává: za přihlášením okem nikdo produkci neviděl; doprovodné kroky po migracích (kontrola `lead_pending` po 102, `WARNING` u 109, backfill kontaktů po 104) nikdo neodškrtl; které migrace přesně běžely, ví jen Kryštof — ověří se výpisem `public.schema_migrations`.

## 2026-11-12 — incident: migrace 106 na produkci před nasazením větve
Spouštěč: Kryštof pustil `106_zakazka_jedina_pravda.sql` na **produkčním** Neonu, zatímco produkce běží na starém buildu `d948400` (větev `admin/modernizace` nasazená není).
Rozsah: `public.completed_projects` přejmenovaná na `completed_projects_archiv`; aditivní část migrace (sloupce na `projects` a `project_surveys`, zakázky vzniklé z ručně doplněné historie) starému buildu nevadí.
Výsledek: **rozbité části produkce.** Potvrzeno měřením 2026-11-12: `https://www.zakaziq.cz/h/00000000-0000-4000-8000-000000000000` vrací **500** místo 404 — veřejný dotazník spokojenosti, jehož odkazy klienti dostali e-mailem. Za přihlášením dál padá `/dashboard/dokoncene`, `/dashboard/hodnoceni`, `/dashboard/profil`, výkonnost byznysu ve Financích a „Přidat do dokončených" na detailu zakázky.
Nálezy:
1. **Dopad na data je nulový.** Migrace do `finance_transactions` nevkládá ani nemaže jediný řádek, jen přepojuje `source_project_id` — součty příjmů (a tedy daňový základ) se nezměnily. Ověřit se to dá `node scripts/admin-income-check.mjs --env .env.production.local`.
2. **Únik dat nehrozí.** Nic se nezveřejnilo, nezpřístupnilo ani neodeslalo; je to výpadek funkce, ne expozice. Stavová stránka 500 nic neprozrazuje (produkční build Nextu hlášku zahazuje).
3. **Nové zakázky z archivu jsou v produkčním seznamu vidět** — ručně doplněná historie Dokončených je od teď zakázka ve stavu „Zaplaceno". Je to záměr AD11, jen o něco dřív, než se čekalo.
Opraveno: připravené `scripts/admin-106-zpet.sql` — vrátí **jen název tabulky** a vyškrtne 106 z `public.schema_migrations`, aby ji běhoun po nasazení větve pustil znovu (migrace je idempotentní, `migrated_project_id` hlídá, co už vzniklo). Aditivní část zůstává, starému buildu nevadí. Spouští Kryštof, agent produkční připojení nemá.
Zůstává: pravidlo „106 je jako 102 nekompatibilní se starým buildem" je v hlavičce migrace, v `docs/admin/AGENTS-ADMIN.md` a v plánu modernizace. Správné pořadí: nasadit větev → 102 → 106. Stejná past čeká u 102, která na produkci taky nesmí dřív než větev.

## 2026-11-12 — review: zakázka jako jediná pravda (AD11)
Spouštěč: AD11 — migrace 106, uzavírání zakázek, průvodka, změna stavu jedním klikem, před commitem.
Rozsah: `migrations/106_zakazka_jedina_pravda.sql`, `app/closed-actions.ts` (nový, nahradil `app/completed-actions.ts`), `setProjectStatus`/`undoProjectStatus` v `app/actions.ts`, `lib/admin/journey.ts`, `lib/admin/closed.ts`, `lib/admin/projects.ts` (nový filtr), veřejné `app/h/[token]/page.tsx` a `submitSurvey` v `app/portal-actions.ts`, `scripts/admin-income-check.mjs`.
Výsledek: 2 věci utažené ve stejném commitu, žádný otevřený nález. Žádný nový veřejný endpoint, žádný secret, žádné nové vykreslování nedůvěryhodného HTML, **CSP beze změny**.
Nálezy:
1. **Token dotazníku nese nově každá zakázka, i nepotvrzená poptávka z webu.** `projects.survey_token` má DEFAULT, takže ho po migraci 106 dostane každý řádek — dřív ho měly jen Dokončené. Token se rozesílá jedině při uzavření zakázky, ale nestojí to na jediné podmínce v kódu: veřejná stránka `/h/[token]` i `submitSurvey` se proto ptají i na `NOT lead_pending`. Nepotvrzená poptávka tak přes dotazník nejde otevřít ani kdyby token unikl.
2. **Nové server actions neověřovaly tvar id.** `closeProject`, `reopenProject`, `deleteProjectSurvey`, `setProjectStatus` i `undoProjectStatus` posílaly id rovnou do dotazu; cizí hodnota by skončila chybou typu `22P02` a stavem 500 místo české hlášky. Doplněna kontrola UUID (stejný vzor jako `ProjectDetailView` a PDF route z AD08).
Ověřeno:
- **Žádná SQL injekce v nových dotazech.** `journeySqlText()` je pevný text s `$1`; pseudostav `uzavrene` v `lib/admin/projects.ts` přidává jen literál `closed_at IS NOT NULL`, nikdy hodnotu z adresy; `project_type` jde jako parametr. Klíč řazení se dál **vybírá** ze seznamu povolených sloupců (AD07).
- **Autorizace.** Všechny nové akce začínají `requireAuth()`. `setProjectStatus` i `undoProjectStatus` pouštějí jen stavy ze `STATUS_ORDER`, `closeProject` ověřuje datum i rozsah náročnosti.
- **Odložený e-mail nejde zneužít k rozesílání.** `setProjectStatus` adresu nepřijímá — čte ji ze zakázky a před odesláním si stav v databázi ověří znovu. Adresát se tedy nedá podstrčit ani opakovaným voláním; opakované volání se stejným stavem se zastaví hned (`if (p.status === status) return`).
- **Migrace nemění peníze.** 106 do `finance_transactions` nic nevkládá ani nemaže, jen přepojuje `source_project_id`. Hlídá to test „součet příjmů po letech sedí na korunu" nad PGlite a `scripts/admin-income-check.mjs` pro skutečnou databázi (skript jen čte).
- **Osobní údaje.** Migrace převádí jméno, firmu a e-mail z archivu do zakázky, tedy do tabulky, kde tytéž údaje dnes leží. Žádná nová kategorie údajů; archiv zůstává a smí se smazat až po AD18.
Zůstává: `completed_projects_archiv` drží osobní údaje historických zakázek a `public.purge_client_retention` (R-076) o něm neví — stejná třída věci jako `contacts` z AD09, řeší se s AD16/KP10. Výmaz kontaktu na žádost GDPR dál v adminu neexistuje.

## 2026-11-12 — review: klikací kontakt a propojení kalendáře (AD10)
Spouštěč: AD10 — odkazy `tel:`/`sms:`/`mailto:`/`wa.me`, šablony zpráv, migrace 105, před commitem.
Rozsah: `lib/contacts/href.ts`, `lib/message-templates.ts`, `components/admin/contact-actions.tsx`, `migrations/105_propojeni_kalendar_hovory.sql` (dvě nové funkce + náhrada obou překryvových guardů), `app/calls-actions.ts` (`updateLead`), `app/calendar-actions.ts`, `app/portal-actions.ts` (`submitConsultation` — veřejný vstup), obrazovky, které kontakt nově vykreslují.
Výsledek: 1 nález opravený ve stejném commitu. Žádný nový veřejný endpoint, žádný secret, žádné nové vykreslování nedůvěryhodného HTML, **CSP beze změny** (odkazy `tel:`, `sms:`, `mailto:` a `wa.me` jsou navigace, ne načítání zdroje; žádná nová doména v `connect-src` ani `script-src`).
Nálezy:
1. **Adresa v `mailto:` směla obsahovat `&` a `%`.** První verze `MAILTO_SAFE` opisovala místní část z RFC 5322, kde jsou ty znaky povolené. Mírnější poštovní klient si `jana&subject=Vymysleno@example.cz` může vyložit jako adresu s parametrem a přepsat předmět nebo přidat příjemce — přesně to, co řešil R-062 ve Workspace.
Opraveno: (1) `MAILTO_SAFE` je zúžený na `[A-Za-z0-9._+-]+@…`; `&`, `%`, `?`, `#` ani mezera adresu nepustí a odkaz se pak nevykreslí vůbec (nic se potichu neopravuje). Hlídají to testy v `lib/__tests__/contacts-href.test.ts`.
Ověřeno:
- **Vkládání parametrů do odkazů.** Předmět i text jdou přes `encodeURIComponent`; telefon se do `tel:`, `sms:` i `wa.me` dostane jen jako E.164 z `normalizePhone` (`+` a číslice), takže do URL nemá co propašovat. Texty šablon obsahují jen údaje z databáze a vždy zakódované.
- **Veřejný vstup `submitConsultation`** se nezměnil v tom, co přijímá: Zod (`bookingSchema`), limit 3 rezervace / 30 minut na zakázku, projekt se bere z tokenu, ne z těla. Nový je jen zápis navíc — rezervace, kalendářní událost a zrcadlený kontakt v jedné transakci. Id rezervace se dohledává podle `project_id` + `scheduled_at` (globálně unique), ne z vstupu. Kontakt se z veřejného vstupu **nezakládá**; `admin_slot_ensure_event` použije ten, který má zakázka.
- **Nové funkce** `admin_lead_reschedule` a `admin_slot_ensure_event` jsou `SECURITY INVOKER SET search_path = pg_catalog, pg_temp` s kvalifikovanými `public.*` tabulkami (vzor 080 a 104). `EXECUTE` pro PUBLIC tím nic nepřidává: `ws_app` ani `portal_app` nemají na tabulky v `public` práva.
- **Zeslabení překryvového guardu je úzké.** Obě trigger funkce z migrace 044 se liší jediným `IS DISTINCT FROM` na druhé straně dvojice (rezervace × její vlastní událost). Cizí překryv dál končí `23P01` — hlídá to test „cizí překryv guard pořád zastaví" a „kolizi s jinou událostí odmítne českou hláškou". Na starém buildu (bez nových sloupců) je `NEW.consultation_slot_id` NULL, takže se guard chová úplně stejně jako dřív.
- **Chybová hlášení nic neprozrazují**: `23P01` se překládá na českou větu o obsazeném termínu, ostatní chyby na obecnou hlášku + `console.error` na serveru.
Zůstává: `app/portal-actions.ts` dál posílá dva e-maily uvnitř akce a má plovoucí `void createNotification` (otevřený problém z AD08, AD10 se toho nedotkl).

## 2026-11-12 — review: jedna entita kontaktu (AD09)
Spouštěč: AD09 — tabulka `contacts`, obrazovka Kontakty a sloučení duplicit, před commitem.
Rozsah: `migrations/104_kontakty.sql` (nová tabulka, čtyři funkce, tři triggery), `lib/admin/contacts.ts`, `app/contacts-actions.ts`, `app/dashboard/kontakty/**`, `components/admin/contacts/*`, `scripts/admin-contacts-backfill.mjs`, změněný `convertLeadToProject` v `app/calls-actions.ts`.
Výsledek: 1 nález opravený ve stejném commitu, 1 věc zapsaná jako otevřený problém. Žádný nový veřejný vstup, žádný secret, žádné nové vykreslování nedůvěryhodného HTML, CSP beze změny.
Nálezy:
1. **Funkce migrace 104 neměly připnutý `search_path`.** `contacts_root`, `contacts_before_write`, `projects_contact_snapshot` a `contacts_snapshot_propagate` používaly nekvalifikované `contacts` a `projects`, takže o tom, co ty názvy znamenají, rozhodoval `search_path` toho, kdo zápis provedl. Migrace `ws` (080) to dělají správně.
2. **`contacts` je nové uložení osobních údajů, které nic nemaže.** `public.purge_client_retention` (R-076) o tabulce neví a admin žádnou cestu výmazu nemá. Při žádosti o výmaz je od teď potřeba smazat i kontakt. Zapsáno do otevřených problémů (řeší se s AD16/KP10), ne nová kategorie údajů — kontakt je odvozený z leadů a zakázek, které v adminu leží dnes.
Opraveno: (1) všechny čtyři funkce mají `SECURITY INVOKER SET search_path = pg_catalog, pg_temp` a tabulky kvalifikované jako `public.*`.
Ověřeno:
- Všechny dotazy parametrizované. Do textu SQL jde jen `ORDER BY` z whitelistu `CONTACT_SORT` (přes `parseTableParams`, AD07) a podmínka pohledu ze zúženého typu `'aktivni' | 'duplicity' | 'sloucene'`; hledaný text, id ani telefon se do textu dotazu nedostanou. V backfill skriptu pochází název tabulky z konstanty `SOURCES` v tomtéž souboru, nikdy od uživatele.
- Každá server action začíná `requireAuth()` a ověřuje `id` jako UUID a údaje Zodem včetně maximálních délek. `/dashboard/kontakty/[id]` ověří UUID **před** dotazem, takže nesmyslná adresa vrací 404 bez dotazu do databáze (třída chyby, kterou má `/p/[token]`).
- Funkce jsou `SECURITY INVOKER`, takže `EXECUTE` pro PUBLIC nic nepřidává — `ws_app` ani `portal_app` nemají na `public.contacts` práva (granty jsou výčtové, `ALTER DEFAULT PRIVILEGES` je jen ve schématu `ws`).
- Poznámka kontaktu se vykresluje jako text (React), nikde `dangerouslySetInnerHTML`. Žádná nová env proměnná, žádný externí skript, `/dashboard` je dál `noindex, nofollow`.
- Regulární výrazy v `lib/contacts/normalize.ts` nemají nejednoznačné opakování (segmenty e-mailu nesmí obsahovat `.`), vstup je navíc omezený délkou v Zodu.
Zůstává: nález 2 (výmaz kontaktu). Průchod obrazovky v prohlížeči okem. Migrace 104 je aplikovaná jen na testovacím Neonu.

## 2026-11-11 — review: sdílená tabulka a výpisy adminu (AD07)
Spouštěč: AD07 — řazení, filtry a stránkování výpisů adminu ze serveru, před commitem.
Rozsah: vstupy z adresy na devíti obrazovkách `/dashboard`, skládání SQL v `lib/admin-table.ts` a `lib/admin/{completed,invoices,costs,leads,projects,waitlist}.ts`, nové a změněné server actions, export CSV.
Výsledek: 3 nálezy, všechny opravené ve stejném commitu. Žádný secret, žádné nové vykreslování nedůvěryhodného HTML, CSP beze změny.
Nálezy:
1. **`getCallsScreen(params, waiting)` brala `TableParams` jako argument server action** — a `TableParams.orderBy` je hotový kus SQL, který se vkládá do textu dotazu. Server action je veřejný endpoint, takže přihlášený admin (jediný účet, ale pravidlo platí) mohl poslat libovolné `ORDER BY`. Porušení B13 „každý vstup validovat na serveru" a vlastního pravidla AD07, že do `ORDER BY` jde jen whitelist.
2. **`exportWaitlistCsv(dbUrl)` a `sendLaunchEmailBlast(projectId, { dbUrl, appUrl })` braly connection string z prohlížeče** (`exportWaitlistCsv` nová, druhá existovala dřív). Server by se tak připojil na libovolnou adresu, kterou mu klient podstrčí, a poslal e-maily s libovolným odkazem.
3. **CSV export bez ochrany proti vzorcům** — jméno začínající `=`, `+`, `-` nebo `@` je v Excelu vzorec, ne text (platilo i pro původní export v prohlížeči).
Opraveno: (1) `getCallsScreen` zrušená, stránka volá `loadCallsScreen` z `lib/admin/leads.ts` (server-only modul, není to endpoint); řazení si každá stránka ověří sama přes `parseTableParams`. (2) obě akce berou **id projektu**, adresu databáze i webu si dohledají v `startup_projects`; `dbUrl` se do prohlížeče vůbec neposílá. *Oprava 2026-11-24: neplatilo celé — `getStartupProject(s)` vracely `waitlist_db_url` klientskému editoru; zavřeno až DECISIONS #053.* (3) hodnota začínající `=+-@` dostane v CSV apostrof.
Navíc: zrušeno sedm server actions, které tahaly celé tabulky (`getLeads`, `getAllLeadNotes`, `getCompletedProjects`, `getProjectSurveys`, `getAllInvoices`, `getInvoiceRegistryScreen`, `getWaitlistEntries`) — o tolik méně endpointů, které umí vrátit všechna data najednou.
Ověřeno: `npx tsc`, 802 testů (nový `lib/__tests__/admin-table.test.ts` zkouší i `sort=x';DROP TABLE costs--` a vlastnosti prototypu), produkční build a smoke test přes HTTP s podepsanou session — 23 adres včetně pokusu o injekci vrací 200 a server nehlásí chybu.
Zůstává: hledání ve Fakturách neescapuje `%` a `_` v `ILIKE` (jen širší výsledky, ne bezpečnostní problém). Průchod v prohlížeči okem.

## 2026-11-11 — review: zúžení CSP po sjednocení písma (AD04)
Spouštěč: AD04 — Dílky jako výchozí vzhled celého repa (R-081), krok „písmo a CSP".
Rozsah: `app/globals.css`, `app/layout.tsx`, `app/admin-tokens.css`, `tailwind.config.ts`, `lib/security/csp.ts`, hlavičky a servírované CSS z produkčního buildu.
Výsledek: politika **zúžená**, nic nepřibylo. Žádný nový externí zdroj, žádné `unsafe-*`, žádný wildcard.
Nálezy: výjimka `style-src fonts.googleapis.com` + `font-src fonts.gstatic.com` v profilu `admin` existovala jen kvůli `@import` Interu v `app/globals.css`. Ten je pryč, takže výjimka platila zbytečně i pro `/login`, `/p/[token]` a `/h/[token]`.
Opraveno: obě hodnoty odebrané z `extras(profile === 'admin')`, CSP-LOG v8, řádek v STATE.md. Test `csp.test.ts` nově tvrdí opak (profil `admin` ani `/login` `fonts.*` neobsahuje), nový `lib/__tests__/fonts-dilky.test.ts` hlídá, že se Inter nevrátí.
Ověřeno: produkční build + `next start` lokálně. `/login`, `/p/[token]` i 404 vracejí `style-src 'self' 'unsafe-inline'` a `font-src 'self' data:`; HTML `/login` a všechny tři servírované CSS soubory mají 0 výskytů `fonts.googleapis`; `<html>` nese třídy písem.
Zůstává: průchod přihlášeného adminu v prohlížeči (agent nemá heslo) — konzole ověří AD04 krok „hotovo, když". Nesouvisející nález: `/p/<nesmyslný token>` vrací lokálně 500 (`22P02`, `public_token` je `uuid`), na produkci podle záznamu 2026-11-04 404 — zapsáno do otevřených problémů.

## 2026-11-04 — incident: produkce bez databáze po výměně hesla `neondb_owner`
Spouštěč: hlášení Kryštofa (na produkci „Application error: a server-side exception has occurred“, digest 1150213469).
Rozsah: Vercel runtime errors za 3 dny, env proměnné projektu `project-iq` (jen metadata, hodnoty nedešifrované), `.env.local` (jen host a role, čtecí dotaz na existenci tabulek), produkční deploy.
Výsledek: výpadek všeho nad `DATABASE_URL` na produkci. Příčina v konfiguraci, ne v kódu (produkce dál na `d948400` z 2026-09-19).
Nálezy: (1) Heslo `neondb_owner` na produkčním Neonu (`projectiq`) bylo vyměněné (rotace po vložení connection stringu do chatu 2026-11-01), ale Production `DATABASE_URL` ve Vercelu zůstala z 2026-06-14 → `NeonDbError: password authentication failed for user 'neondb_owner'`. První zachycená chyba 2026-11-04 10:38 (09:38 UTC), do opravy 12× na `/hub`, 2 uživatelé. Postiženo i `/dashboard`, `/alteno`, portál `/p/[token]` a veřejné endpointy poptávek z vizeon.cz a alteno.cz. Přesný čas výměny hesla neznámý (Hobby drží runtime logy 1 h). (2) `.env.local` → `DATABASE_URL` míří na testovací Neon `ZakazIQ RD test` (bez `projects` a `client_leads`), jako zdroj pro Production se nehodí: chyba hesla by se změnila v chybějící tabulky. (3) Bez monitoringu se o výpadku ví jen z hlášení.
Opraveno: Kryštof uložil nový connection string do Production `DATABASE_URL` (`vercel env update`, citlivá, 2026-11-04 14:31). Produkce znovu nasazená (`vercel redeploy`, stejný commit `d948400`, alias `www.zakaziq.cz`). Ověřeno: `/p/<neexistující token>` vrací 404 (dotaz do DB prošel, dřív 500), `/login` 200, 10 minut po nasazení žádný záznam v runtime logu. Výměna hesla `neondb_owner` je tím potvrzená.
Zůstává: přihlášený `/hub` po opravě nikdo neotevřel; ověřit, jestli 2026-11-04 nepropadla poptávka z vizeon.cz nebo alteno.cz; monitoring chyb (STATE → Otevřené položky). Při příští rotaci hesla měnit Neon a Vercel Production v jednom kroku a hned znovu nasadit.

## 2026-11-03 — review celého kódu před spuštěním
Spouštěč: žádost Kryštofa o kompletní revizi designu, frontendu a backendu před spuštěním.
Rozsah: `proxy.ts`, `next.config.mjs`, `lib/security/*`, autorizace všech 53 souborů se server actions a všech API rout (admin, Workspace, veřejné, webhooky, crony), `lib/ws/db.ts`, `context.ts`, klíče, rate limit, příjem poptávek, `/r` a `/z` akce, kontaktní formulář, přepis hlasu, hlášení z Claude Code, pozvánky, předání do terminálu, e-mailové šablony, PDF (Puppeteer), Stripe/Resend webhooky, NextAuth, CI, design systém ve frontendu. `npm audit` (0), `tsc` (0 chyb), `npm test`.
Výsledek: bez zneužitelné díry. Nálezy jsou provozní a zpevnění.
Nálezy: (1) Clerk middleware bez `authorizedParties`; (2) session adminu 30 dní, bez dvoufázového ověření, zámek jen na IP; (3) `/r/[slug]` fungovala i pro účet, který nedokončil Checkout (veřejná objednávka pod libovolným názvem firmy zdarma, poptávky bez čtenáře); (4) předání do Claude Code spouštělo agenta s textem klienta v běžném režimu; (5) žádné `error.tsx`/`global-error.tsx` (anglická výchozí stránka Nextu) a žádný monitoring chyb; (6) CI bez testů a typů, `security.yml` neběžel na větvích `ws/*`, Node 20; (7) 2 testy padaly na pevném datu (`ws-email.test.ts`); (8) admin běží rolí vlastníka DB; (9) výměna hesla `neondb_owner` po úniku do chatu (2026-11-01) nepotvrzená; (10) Vercel Hobby je podle podmínek jen pro nekomerční použití.
Opraveno: (1) `lib/security/clerk.ts` + `proxy.ts`, DECISIONS #021; (2) session 12 h; (3) migrace 099 (aplikována: ne), R-077; (4) `--permission-mode plan` + test ve shellu; (5) `error.tsx` pro `/w`, `/w/[byznys]`, `/r`, `/z`, `/klient`, landing a `app/global-error.tsx`; (6) `.github/workflows/ci.yml`, `security.yml` na `ws/**` a Node 24; (7) test mimo pevná data a s úklidem v `finally`.
Zůstává: dvoufázové ověření adminu, monitoring chyb, samostatná DB role adminu, potvrzení výměny hesla `neondb_owner`, přechod na Vercel Pro (STATE → Otevřené položky). Další testy míchají pevná data z listopadu 2026 se skutečnými hodinami (16 souborů). Veřejný klíč widgetu jde mimo prohlížeč použít s podvrženým `Origin`, proti spamu chrání jen limit (DECISIONS #010).
Kontrola oprav (`web-security-review` nad rozdílem): bez nového tajemství, vstupu ani HTML výstupu; chybové stránky nevykreslují text chyby; migrace 099 má `SECURITY DEFINER` s pevným `search_path` a `REVOKE PUBLIC`; CI bez secrets s `contents: read`. Bez nálezu. Ověřeno: `tsc` 0 chyb, `npm test` 721 + 1 přeskočený, `next build` prošel.

## 2026-10-31 — statická analýza Semgrep (kód a CI)
Spouštěč: žádost Kryštofa o test bezpečnosti kódu nástrojem Semgrep.
Rozsah: celé repo (1015 souborů, bez `node_modules`, `.next`, `graphify-out`, `.agents`, `public`); pravidla `p/security-audit`, `typescript`, `nextjs`, `react`, `secrets`, `owasp-top-ten`, `jwt`, `sql-injection`, `xss`; telemetrie vypnutá, nic se nenahrává. Semgrep 1.183.0 v dočasném venv mimo repo.
Výsledek: 12 nálezů, žádný v aplikačním kódu (SQL injection, XSS, secrets, JWT bez nálezu).
Nálezy: 5× `github-actions-mutable-action-tag` (`security.yml`), 1× `npm-missing-minimum-release-age` (`.npmrc`), 6× `wildcard-postmessage-configuration` ve vendorovaném skriptu skillu Impeccable (`live-browser.js`, ne náš kód). Parser neprošel úplně `& Zdraví`/`& čas` v JSX (omezení Semgrepu).
Opraveno: akce v `.github/workflows/security.yml` připnuté na commit SHA (`actions/checkout`, `actions/setup-node`, `gitleaks/gitleaks-action`, verze v komentáři); `.npmrc` má `min-release-age = 7` (npm 11.10+, starší npm klíč ignoruje). Opakovaný sken obou souborů: 0 nálezů.
Zůstává: SHA akcí se neaktualizují samy (zvážit Dependabot pro `github-actions`); `postMessage` ve vendorovaném skriptu se neřeší; Semgrep nevidí oddělení účtů, logiku webhooků ani produkční konfiguraci (viz review V3).

## 2026-10-31 — review V3: veřejné vstupy, webhooky, cron (launch plán)
Spouštěč: launch plán, fáze 3 (V3), průchod nad vstupními body větve `ws/redesign-app`.
Rozsah: kontaktní formulář landing, `app/api/{stripe,clerk,resend}/webhook`, `app/api/public/v1/requests`, `app/api/cron/ws-*`, `lib/ws/cron.ts`, `lib/ws/email/resend-webhook.ts`, `lib/ws/intake/rate-limit.ts`, XSS sinky, veřejné `NEXT_PUBLIC_*`, sledované `.env*`. Celý rozdíl (613 souborů) řádek po řádku nečten; `proxy.ts`, `next.config.mjs` a `lib/security/*` v tomto průchodu nově nezkoumány (pokryté dřívějšími review).
Výsledek: bez nálezu „opravit hned“.
- Webhooky Stripe, Clerk i Resend jsou fail-closed (bez tajemství 503), čtou tělo s limitem, ověřují podpis a čerstvost; Resend používá `timingSafeEqual`. Cron porovnává `CRON_SECRET` v konstantním čase a bez něj nepustí nikoho.
- Veřejné API poptávek: rate limit na IP i byznys před autentizací, idempotence, CORS jen z povolených domén klíče.
- XSS: `dangerouslySetInnerHTML` jen pro JSON-LD z vlastního objektu a pevný skript motivu s nonce; `innerHTML` jen v admin `TradingViewChart` (konstantní obsah, admin se nemění). V klientském kódu jsou jen `NEXT_PUBLIC_APP_URL` a publishable klíč Clerku. V gitu jsou jen `.env.example` a `.env.local.example`.
- Opravit před spuštěním: Vercel Production má dnes dev/sandbox klíče Clerku a Stripe a chybí `CLERK_WEBHOOK_SECRET`, `RESEND_WEBHOOK_SECRET`, `WS_EMAIL_FROM`. Před mergem je nahradit live hodnotami.
- Přijato (nízké): kontaktní formulář kontroluje a zapisuje limit ve dvou dotazech (ne atomicky) a ukládá IP v čitelné podobě do admin tabulky `api_requests` (mazání po 1 dni); bez captchy, jen honeypot, časová kontrola a limit 5/15 min na IP. Při distribuovaném spamu přibudou řádky v Hovorech; zvážit Turnstile po spuštění.
Ověřeno: `npm test` (588 passed, 1 skipped), `npx tsc --noEmit`.
Zůstává: V2 (admin s daty po Next 16), živý audit produkční domény po nasazení.

## 2026-10-31 — audit závislostí a obnova blokujícího CI
Spouštěč: launch plán, fáze 3 (V4); naplnění podmínky v rozhodnutí #006.
Rozsah: produkční i vývojové závislosti podle npm advisories; lockfile po `npm audit fix`.
Výsledek: první audit našel 5 zranitelností (3 high, 2 moderate), včetně Zod přes Puppeteer/Chromium, Nodemailer a postcss-selector-parser. `npm audit fix` bez `--force` aktualizoval lockfile v rámci existujících rozsahů. Následný `npm audit` i `npm audit --omit=dev --audit-level=high` hlásí 0 zranitelností.
Ověřeno: `npm test` — 583 passed, 1 skipped; `npx tsc --noEmit`; `npm run build:check` prošly. `gitleaks git --log-opts='main..HEAD' --redact` — bez nálezu.
Opraveno: `.github/workflows/security.yml` už nemá `continue-on-error`; high/critical audit nyní blokuje CI podle rozhodnutí #006. `package.json` beze změny; aktualizován `package-lock.json`.
Zůstává: celý V3 bezpečnostní review proti `main`, živé Preview/provozní ověření a ruční kroky z `docs/workspace/LAUNCH-PLAN.md`.

## 2026-10-31 — review kontaktního formuláře landing
Spouštěč: launch plán; nový veřejný formulář podpory.
Rozsah: `app/(marketing)/actions.ts`, formulář a sekce v `components/marketing/`, rate limit a zápis do existující tabulky `client_leads`.
Výsledek: scoped review bez vysokého nálezu; nejširší kontrola V3 celého rozdílu proti `main` zůstává otevřená.
- Jméno, e-mail a zpráva mají Zod limity; data se vkládají parametrizovaně bez HTML interpretace. Honeypot a časová kontrola omezují automatický spam; limit je 5 požadavků za 15 minut na IP. Chyba loguje pouze typ chyby, ne obsah ani kontaktní údaje.
- Dotazy jsou v existujících Hovorech `/dashboard/calls`, s termínem odpovědi následující den a typem úkolu e-mail. Automatická notifikace se neposílá; odpovědná osoba a monitoring Hovorů zůstávají provozní blokátor. Právní účel a retenci osobních údajů doplnit před veřejným spuštěním.
- Bez nové závislosti, env proměnné, externí služby, e-mailového odeslání nebo změny CSP.
Ověřeno: kontaktní testy 5/5, celé `npm test` 588 passed + 1 skipped, `npx tsc --noEmit`, `npx next build --webpack` (47/47 stránek). Turbopack build v tomto prostředí selhal při vytvoření procesu/vazbě na interní port; Webpack build uspěl.

## 2026-10-17 — review S19 (částečné, před nasazením)
Spouštěč: bezpečnostní audit a spuštění S19.
Rozsah: dřívější detailní review S06–S18 v tomto logu; aktuální rozdíly veřejného příjmu poptávek, rate limitů, cen a CSP; webhooky Stripe/Clerk/Resend; čtení těla veřejného API; CSP pro všechny cesty.
Nálezy:
- **Střední, opraveno:** Stripe, Resend a veřejné API kontrolovaly limit těla až po `req.text()`; Clerk kontroloval jen deklarovaný `content-length`. Chunked požadavek tak mohl být celý načten před limitem. Nové `lib/security/request-body.ts` počítá bajty průběžně a odmítne tělo nad limit; použito pro Stripe, Clerk, Resend a veřejné API. Podpisy webhooků se ověřují až po omezeném načtení.
- Při kontrole dosavadních auditních záznamů S06–S18 a aktuálního diffu se nenašel nový nález vysoké závažnosti v kontrolovaných změnách. Produkční kód nebylo možné nezávisle načíst.
Ověřeno: celá sada `npm test` — 480 prošlo, 1 přeskočen; CSP a stream-limit testy 17/17; `npx tsc --noEmit` prošel; `npx next build --webpack` prošel. Standardní `npm run build:check` s Turbopackem stále padá při bindu lokálního portu (`Operation not permitted`). `npm audit --omit=dev --audit-level=high` neproběhl, protože prostředí nepřeložilo `registry.npmjs.org`. `security-check.sh` neprošel k HTTP kontrole, protože prostředí nepřeložilo `www.zakaziq.cz` (`curl` 6; lokální `dig` blokován). Vercel konektor nenašel projekt.
Zůstává: Vercel Preview a Chrome/Safari, živý audit hlaviček/TLS/DNS, audit závislostí, produkční konfigurace a ruční ověření spouštěcích položek v `docs/workspace/LAUNCH.md`. S19 není dokončen a spuštění není schváleno.

## 2026-10-17 — živý audit S19 a Preview
Spouštěč: pokračování bezpečnostního auditu a ověření připravenosti ke spuštění.
Rozsah: Vercel projekt `project-iq`, živá `www.zakaziq.cz`, Preview `project-pnfallur8-sobotkakrystof5-pngs-projects.vercel.app`, produkční `npm audit --omit=dev`, Chrome landing.
Výsledek produkce: Vercel API uvádí `zakaziq.cz` i `www.zakaziq.cz` jako ověřené; produkční alias je stále starší `main`, SHA `d9484001`. `security-check.sh www.zakaziq.cz` v 12:19: 16 prošlo, 5 varování, 4 chyby. HTTPS přesměrování 308 a odpověď 200. Nálezy: CSP, COOP a CORP chybí; `x-powered-by: next.js`; skript nedostal 200 z `/.well-known/security.txt`, SPF a DMARC chybí. Zdrojový soubor `public/.well-known/security.txt` je v repu i Preview deployment package; obsah endpointu zůstává k ověření po Vercel challenge. Přímý `curl -v` později ověřil certifikát `www.zakaziq.cz` i TLS 1.3. Přímé DNS dotazy apexu nevrátily DS, CAA ani TXT. Vercel po automatických kontrolách začal vracet challenge 403; znovu nespouštět hromadné HTTP sondy.
Výsledek Preview: build `dpl_D51psLjGaMLpS9H8tBTDCtshoF3o` READY; první build selhal na peer rozsahu `next-auth@4`/Nodemailer 10, `.npmrc` s `legacy-peer-deps=true` umožnil opakovaný build. `security-check.sh` na Preview: 26 prošlo, 6 varování, 1 chyba; CSP, COOP, CORP a další hlavičky jsou přítomné. Chyba načtení certifikátu i výsledek „TLS 1.3 nepodporováno“ jsou falešné: skript vyžadoval `timeout`, který v prostředí/macOS není nainstalovaný. Skript opraven funkcí `timed` (timeout/gtimeout, jinak přímé volání s EOF); `bash -n` prošel. DNS/e-mailové kontroly na hostu `vercel.app` nejsou relevantní pro custom doménu. Preview audit později chránil Vercel challenge, ruční requesty zastaveny.
Chrome: landing page se vykreslila; console obsahovala `[next-auth][error][CLIENT_FETCH_ERROR]` s hlášením o server konfiguraci. CSP porušení nebyla v zaznamenaných warn/error zprávách. Přihlášení Workspace/adminu ani Safari neověřeny. Žádný formulář ani citlivé údaje nebyly odeslány.
Závislosti: Nodemailer aktualizován na 10.1.2; přibylo `.npmrc` kvůli nepovinnému peer NextAuth 4 EmailProvider (aplikace používá CredentialsProvider). `npm audit --omit=dev --audit-level=high`: 5 high a 2 moderate, zbývá řetězec Tailwind 3 (`braces`/`micromatch`/`postcss`); `npm audit fix --legacy-peer-deps` bez `--force` nepřinesl opravy. Full audit vyžaduje samostatnou Tailwind 4 migraci. CI audit zůstává neblokující podle rozhodnutí #006.
Ověřeno: Preview Vercel build a všechny routy v build outputu; Chrome landing; `npm test` 480 prošlo, 1 přeskočen; `npx tsc --noEmit`; `npm ci --dry-run`; `bash -n .claude/security/security-check.sh`; `curl` TLS. Produkce se nenasazovala.
Otevřené: opravit produkční hlavičky až v autorizovaném deployi; nastavit SPF/DMARC/DNSSEC/CAA; publikovat security.txt po doplnění skutečného kontaktu; vyřešit NextAuth konfiguraci Preview; Chrome/Safari login a Workspace; záloha/obnova, produkční Clerk/Stripe/Resend, právní texty, podpora a pilot podle `docs/workspace/LAUNCH.md`.

## 2026-10-17 — review (S18, GDPR, PWA, tmavý režim)
Spouštěč: kontrola podle `web-security-review` před commitem S18.
Rozsah: migrace 084 a `scripts/ws-grants.sql`, `lib/ws/{gdpr,zip,csv,theme}.ts`, `/w/ucet/export`, `/w/ucet/zpracovani`, akce `eraseCustomer`, `closeAccountAction`, `reopenAccountAction`, `/api/cron/ws-gdpr`, `marketingConsent` v `lib/ws/intake/intake.ts`, `/r` a widgetu, `components/ws/ws-root.tsx` (inline skript), `public/sw.js`, `public/offline.html`, manifest.
Výsledek:
- Secrets: nic nového, žádná `NEXT_PUBLIC_` proměnná; cron ověřuje `CRON_SECRET` (`isCronAuthorized`), Clerk se volá ze serveru.
- Vstupy: Zod u všech akcí (UUID, název účtu max. 200 znaků, `marketingConsent` boolean), export bez vstupu; potvrzení zrušení účtu porovnává server.
- Přístup: výmaz, export, záznam o zpracování i zrušení jen majitel; výmaz cizího zákazníka vrátí null a nic nesmaže (test); po zrušení se zavřou objednávací stránka, widget, API i portál (archivace byznysů, test).
- XSS a injekce: jediný `dangerouslySetInnerHTML` je konstantní skript s nonce; CSV s ochranou před vzorci (test), cesty v ZIPu očištěné; SQL jen parametrizované, funkce s pevným `search_path`.
- Data v prohlížeči: service worker neukládá nic kromě offline stránky a ikony.
Nálezy: 0 k opravě. Přijatý kompromis viz DECISIONS #014.
Opraveno: —
Zůstává: refundace nevyčerpaného období při zrušení účtu se neřeší (Otevřené problémy v `memory/memory.md`); rozesílané e-maily majiteli (přehledy dne) mohou v záznamu odeslaných zpráv (`ws.outbound_messages.payload`) dál nést jméno vymazaného zákazníka; výmaz maže jen zprávy s jeho id nebo klíčem.

## 2026-10-10 — review (S17, admin: klienti a novinky)
Spouštěč: kontrola podle `web-security-review` před commitem S17.
Rozsah: `app/dashboard/{klienti,novinky}/**`, `lib/ws/admin/*`, `lib/ws/news-format.ts`, `lib/ws/email/news-email.ts`, `app/z/novinky/[id]/obrazek`, `ensureMember` v `/w/novy`, `next.config.mjs` (CORP), migrace 083 a `scripts/ws-grants.sql`.
Výsledek:
- Přístup: stránky za middleware NextAuth a layoutem `/dashboard` (curl bez session → 307 na přihlášení), každá akce znovu `getAdmin()`; test „bez admina nic“ projde 9 akcí a ověří, že se nic nezapsalo. Přihlášení Workspace (Clerk) admin nijak neotevírá.
- Secrets: `DATABASE_URL` jen v modulu se `server-only`; tajný klíč webu se ukáže adminovi jednou, neloguje se a není v auditu ani promptu (test).
- Vstupy: Zod s délkami ve všech akcích, odkaz novinky jen https, obrázek podle prvních bajtů (SVG odmítnuto testem), limit 600 kB i v DB (CHECK).
- XSS: novinka v aplikaci jen jako React text, e-mail escapuje nadpis i text (test s `<b>`), `javascript:` obrázek se nevykreslí, náhled e-mailu v `iframe sandbox=""`.
- Data: `ws.account_admin_notes` bez práv pro `ws_app` (test 42501 v PGlite a ověřeno čtením na Neonu), SQL jen parametrizované.
- Pošta: novinky e-mailem jen po výslovném „Poslat e-mailem všem“ s potvrzeným počtem, jednou (atomicky `emailed_at`), jen účtům s `news_emails`, s odhlášením; klíč události brání dvojímu odeslání.
Nálezy: 1 — audit nesl e-mail admina (`admin:<e-mail>`), přitom `ws.audit_log` může číst klient pod RLS.
Opraveno: `actor = 'admin'` bez e-mailu (stejný commit).
Zůstává: přijatá rizika v DECISIONS #013 (admin mimo RLS, cache obrázku 1 h).

## 2026-10-10 — review (S15, e-maily, odkazy z e-mailů, novinky)
Spouštěč: kontrola podle `web-security-review` před commitem S15.
Rozsah: `lib/ws/email/*`, `app/z/**` (odkaz majitele, odhlášení, .ics), `app/api/resend/webhook`, `app/api/cron/ws-email`, `app/w/[business]/nastaveni/emaily`, `app/w/[business]/zvonek`, napojení do akcí poptávek, zákazníků, faktur a Stripe webhooku, migrace 081.
Výsledek:
- Secrets jen na serveru (`RESEND_API_KEY`, `WS_EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`, `WS_KEY_PEPPER`); klientská komponenta Nastavení importuje jen čisté šablony bez env.
- Vstupy: Zod s délkami ve všech nových akcích, veřejná akce odkazu má rate limit, odkazy podepsané a ověřené `timingSafeEqual`, cizí účet z odkazu nepřijde (podpis zahrnuje účet).
- XSS: HTML e-mailu escapuje každý vstup (test s `<script>`, `javascript:` odkazem a hlavičkou v předmětu), náhled v `iframe sandbox=""`. Na stránkách `/z` jen React text.
- Oddělení účtů: nová `ws.action_tokens` pod RLS v testu „každá tabulka“, `ws.product_news` globální bez osobních údajů a ws_app jen čte (test 42501), SECURITY DEFINER `ws.accounts_with_due_messages` vrací jen ID účtů.
- Pošta: hromadné zprávy jen se souhlasem a ověřením před odesláním, odhlášení jedním klikem, stížnost na spam = odhlášení. Obsah zprávy se po odeslání maže.
- CSP beze změny (ověřeno: `srcdoc` náhled funguje pod vynucenou politikou /z).
Nálezy: 0 blokujících. Přijatá rizika v DECISIONS #011 (token v URL, přeposlaný e-mail majitele).
Zůstává: DNS a doména v Resendu, `WS_EMAIL_FROM` a webhook (STATE → Otevřené položky); migrace 081 ručně na Neon.

## 2026-10-10 — review (S12, zákazníci, věrnost a skupiny)
Spouštěč: kontrola podle `web-security-review` před dokončením S12.
Rozsah: `lib/ws/{customers,loyalty,segments,outreach,cron}.ts`, akce a stránky `/w/[business]/{zakaznici,nastaveni/vernost,nastaveni/skupiny}`, cron, migrace 077 a 078.
Výsledek: každá akce ověřuje přihlášený účet, byznys, roli vlastníka a vstup přes Zod; všechny dotazy mají `account_id`, PGlite testuje cizí účet. Textové vstupy se vykreslují Reactem, bez HTML sinků a nových skriptů. Cron přijímá jen správný `CRON_SECRET`.
Nálezy: po uplatnění odměny šlo ručně přidat razítko k téže návštěvě; částková pravidla věrnosti mohla číst částku v EUR jako Kč.
Opraveno: migrace 078 přidává atomickou kontrolu uplatněné odměny; věrnostní pravidla založená na částce se použijí jen pro CZK a historie návštěvy nesčítá různé měny. Pokryto regresními testy.
Zůstává: migraci 078 vloží Kryštof ručně do Neon SQL editoru; CSP se nemění.

## 2026-10-10 — review (zkrácení instrukcí agentů)
Spouštěč: požadavek zkrátit AGENTS.md při zachování kontextu a účelu (R-047).
Rozsah: AGENTS.md, docs/AGENTS-REFERENCE.md, návazné odkazy v CLAUDE.md a paměti.
Výsledek: úplná bezpečnostní pravidla B13, checklist a technický kontext jsou zachované v závazné referenci; stručný kořen ponechává hlavní zákazy a povinnost číst podrobnosti před bezpečnostní prací. Oprávnění, hlavičky, CSP, aplikace ani klíče se nemění.
Ověření: porovnání přesunuté technické části s původním dokumentem, kontrola odkazů a synchronizace bezpečnostní paměti do .agents/security.

## 2026-10-10 — review (projektové prostředí Codexu)
Spouštěč: přizpůsobení projektu pro Codex (R-046).
Rozsah: `.codex/config.toml`, `.codex/environments/environment.toml`, `scripts/codex-setup.sh`, `scripts/sync-agent-context.mjs` a společné instrukce.
Výsledek: konfigurace obsahuje jen limit instrukcí a pracovní příkazy; nepřidává oprávnění ani klíče. Setup pouze instaluje závislosti a ověřuje kontext, nečte/kopíruje `.env.local`, nespouští migrace, seed ani externí zápisy. Synchronizace odmítá symlinky v kontextu a zachovává jednu bezpečnostní historii.
Nálezy: AGENTS.md je větší než výchozí limit instrukcí Codexu; nastaven limit 96 KiB a povinnost číst celý soubor při nenačtení konfigurace.
Opraveno: pravidla práce obou agentů sjednocena, kontrola shody bezpečnostní paměti přidána. Hlavičky, CSP, přihlášení a aplikační kód se nemění.
Zůstává: nastavení připojení služeb v novém worktree podle `.env.example`; dostupnost klientských nástrojů závisí na prostředí.

## 2026-10-10 — review (S13, Nastavení)
Spouštěč: kontrola podle `web-security-review` během implementace S13.
Rozsah: `app/w/[business]/nastaveni/{actions,**/page}.tsx`, `components/ws/settings/{module,service,field,stage,appearance}-settings.tsx`, `lib/ws/settings.ts`, `lib/ws/intake/{intake,slots}.ts`, migrace 079.
Výsledek:
- Každá mutace začíná ověřeným Workspace kontextem, byznys z URL se znovu ověří proti účtu, nastavení mění jen vlastník a režim bez předplatného je pouze pro čtení. Vstupy mají Zod včetně UUID, délek, rozsahů minut, měny a hex barvy.
- SQL používá `account_id` a `business_id` v každém dotazu. Odstranění stavu nejdřív v jedné transakci přesune zakázky jen do ověřeného stavu téhož byznysu.
- Nejsou nové externí skripty, HTML vkládané do DOM ani změna CSP. Barva je omezená na hex a server znovu ověří kontrast s bílým textem. Logo se bez rozhodnutí o bezpečném úložišti nenahrává ani nevykresluje z nedůvěryhodné URL.
- Rozestup služby je číselný 0–240 minut; veřejný výpočet obsadí i rozestup existující návštěvy. Migrace 079 není na Neonu spuštěná, uživatel ji vloží ručně před nasazením.
Nálezy: 0. Zůstává: doplnit úpravy pracovníků, směn a řazení kolonek/stavů; po jejich implementaci review zopakovat.

## 2026-10-10 — review (S11, veřejné API, objednávací stránka, widget)
Spouštěč: review před commitem S11 (pravidla `web-security-review`, AGENTS.md B13).
Rozsah: `lib/ws/{keys,fields,accent}.ts`, `lib/ws/intake/*`, `app/api/public/v1/{requests,schema}`, `app/embed/[file]`, `app/r/**`, `app/w/[business]/nastaveni/**`, `components/ws/{order,settings}/*`, `middleware.ts`, migrace 076.
Výsledek:
- Klíče: tajný klíč jen HMAC-SHA256 s `WS_KEY_PEPPER` + prefix, porovnání `timingSafeEqual`, v čitelné podobě jen v odpovědi akce `rotateSecret` (nelogujeme, test: klíč není v `intake_log` ani v `requests`). Bez pepře selže zavřeně (503). Tajný klíč s hlavičkou `Origin` = 401 (únik do prohlížeče).
- Účty: účet a byznys jen z ověřeného klíče nebo veřejného slugu přes 3 úzké `SECURITY DEFINER` funkce (DECISIONS #010), zápisy pod RLS. Služba cizího účtu neprojde (test), cizí účet nezmění napojení (složený cizí klíč, test).
- Vstupy: Zod na tělo i vlastní kolonky, délky všech polí, tělo max 64 kB, `Idempotency-Key` tvarem omezený. Rate limit v DB (IP jako HMAC, ne čitelně). Honeypot `website`. Captcha zatím ne (DECISIONS #010).
- CORS jen přesný origin z `allowed_origins`, bez `Allow-Credentials`, `Vary: Origin`; preflight z cizí domény 403 (testy). `frame-ancestors` pro `/r/<slug>` z DB, chyba = jen `'self'`.
- XSS: widget vkládá data jen přes `textContent` (test: v zdrojáku není `innerHTML`, data v JSON escapovaná vůči `</script>` a U+2028). Objednávací stránka a Nastavení přes React, žádné `dangerouslySetInnerHTML`. Barva byznysu jen ověřený `#rrggbb`.
- Nalezeno při ověření naostro: Next 14 ukládal odpovědi Neon HTTP (`fetch`) do data cache i v `force-dynamic` route handlerech — `/embed` a `/r` četly stará data (riziko: zrušený klíč by dál fungoval z cache). Opraveno `fetchOptions: { cache: 'no-store' }` v `lib/ws/db.ts` pro celý Workspace.
- `npm audit`: beze změny, žádná nová závislost (QR kód přes existující `qrcode.react`).
Nálezy: 1 (data cache, opraveno v commitu S11).
Zůstává: `WS_KEY_PEPPER` do Vercelu; captcha zvážit podle provozu (DECISIONS #010); CORS z cizí domény v prohlížeči ověřen jen curl/testy (Chrome blokuje veřejný web → localhost).

## 2026-10-10 — review (S10, poptávky a kalendář)
Spouštěč: kontrola podle `web-security-review` před commitem S10.
Rozsah: `app/w/[business]/poptavky/actions.ts` (9 server actions), `lib/ws/{bookings,calendar}.ts`, `app/api/ws/[business]/zmeny/route.ts`, stránky `/poptavky`, `/kalendar`, `/zakazky`, `components/ws/app/{booking,calendar,jobs}/**`, `components/ws/app/detail-slot.tsx`. Grep na `innerHTML`/`dangerouslySetInnerHTML` (0), klíče v kódu (0).
Výsledek:
- Vstupy: každá akce Zod (UUID, slug regexem, den jako platné datum 2020–2100, minuty 0–1439, jméno max. 120, telefon max. 30 a normalizace E.164, e-mail max. 200, poznámka max. 1000, důvod blokace max. 80, blokace max. rok). Bez předplatného `assertWritable` (jen čtení).
- Data: `account_id` jen z `requireWorkspace()`, byznys z URL přes `requireBusiness`. Pracovník, služba, zákazník a stav zakázky z formuláře se v SQL dohledají v účtu **a** byznysu, cizí = NULL/nenalezeno (kontrola cizího klíče sama nestačí, ověřuje jen účet). Testy: účet B nepotvrdí, neodmítne, nezruší, nepřesune ani nepřesune zakázku účtu A ani s byznysem A v ruce; pracovník a zákazník z cizího účtu do termínu nejdou.
- Kolize: jen DB (`appointments_no_overlap`), souběžné potvrzení téže poptávky hlídá `UPDATE … WHERE status = 'new'` (testy souběhu).
- `/api/ws/[business]/zmeny`: přihlášení přes `requireWorkspace`, vrací jen ETag (hash), žádná data, `Cache-Control: private, no-cache`. Polling fetch na vlastní origin — `connect-src 'self'` stačí, CSP beze změny.
- Vykreslení: jména, zprávy, poznámky a kolonky jako text; parametry `?den`, `?cas`, `?pracovnik` ověřené (datum, rozsah, UUID z byznysu).
Nálezy: 0.
Zůstává: blokace celého byznysu (bez pracovníka) DB omezení nehlídá (R-035) — ruční rezervace přes ni jde zapsat; výpočet volných časů pro web ji zohlední v S11.

## 2026-10-09 — review (S09, kostra aplikace a Dnes)
Spouštěč: skill `web-security-review` před commitem S09.
Rozsah: `app/w/page.tsx`, `app/w/[business]/{layout,page,loading,actions}.tsx|ts`, `app/w/[business]/[section]/page.tsx`, `components/ws/app/**`, `lib/ws/{today,search,detail-param,command-parser,nav,app-origin,demo-seed}.ts`, `lib/ws/context.ts` (`React.cache`), `scripts/ws-seed.mjs`. Grep na `innerHTML`/`dangerouslySetInnerHTML` (0), klíče v kódu (0).
Výsledek:
- Vstupy: `searchAction` (Zod, dotaz max. 160 znaků, oříznutí na 80, ILIKE s escapováním `%`, `_`, `\`, byznys z URL přes `requireBusiness`), `rememberBusinessAction` (slug regexem a proti účtu). URL parametry: `?detail=` jen známé tvary s UUID, `?zakaznik=` UUID, `?tyden=` platné datum, `kdo`/`sluzba` zkrácené a vykreslené jako text.
- Data: každý dotaz `account_id = ctx.accountId` + `business_id` ověřeného byznysu, pod RLS. Testy: účet B nevidí kartu zákazníka, poptávku, Dnes ani výsledky hledání účtu A ani s byznysem A v ruce; poptávka A přes jiný byznys taky ne.
- Cookie `ws_byznys`: HttpOnly, SameSite=Lax, Secure v produkci, path `/w`, nese jen slug, při čtení se znovu ověří proti účtu.
- Odkazy z upozornění (`ws.notifications.link`) se vykreslí jako odkaz jen, když začínají `/w/` (žádné `javascript:` ani cizí doména).
- Odkaz na objednání: z `NEXT_PUBLIC_APP_URL`, bez ní z hlavičky Host (jen lokálně; vidí ho jen přihlášený uživatel sám).
- Seed skript: bez `--ano` nic nezapíše, maže jen označená data, zápis jako `ws_app` pod RLS.
- CSP beze změny: nové stránky pod vynucenou politikou `/w`, v konzoli jen známé blokované Inter z adminu.
Nálezy: 0.
Zůstává: —

## 2026-10-09 — review (S08, Stripe předplatné)
Spouštěč: skill `web-security-review` před commitem S08.
Rozsah: `lib/ws/{stripe,billing,stripe-webhook}.ts`, `app/api/stripe/webhook/route.ts`, `app/w/ucet/{actions,page}.tsx`, `app/w/predplatne/page.tsx`, `app/w/novy/page.tsx`, `components/ws/billing/*`. gitleaks nad soubory commitu, grep na klíče, kontrola klientského bundlu (`api.stripe.com` v `.next/static`: 0 výskytů).
Výsledek:
- Secrets: tajný klíč jen v `lib/ws/stripe.ts` (`server-only`), nic za `NEXT_PUBLIC_` kromě publikovatelného klíče. Doporučený omezený klíč `rk_…` s právy Customers/Checkout/Portal write, Subscriptions/Invoices read.
- Webhook: podpis ze syrového těla, cizí klíč, staré razítko, změněné tělo i chybějící hlavička → 400 (testy), bez klíče 503, idempotence, do logu jen typ a id události. Zpracování si předplatné vždy znovu načte ze Stripe, podvržený obsah události by se nepropsal.
- Server actions: jen vlastník, vstup jen `'novy' | 'ucet'` přes Zod, `account_id` z `requireWorkspace()`. `/w/predplatne` ověří tvar `session_id` a že relace patří přihlášenému účtu (test s cizí relací). Přesměrování jen na adresy, které vrátí Stripe.
- Účty: zápis pod RLS s účtem z metadat, předplatné jednoho účtu nejde metadaty převést na jiný (test).
- `npm audit --omit=dev`: 11, beze změny (`stripe` 22.6.2 bez nálezu).
Nálezy: 1 opraveno před commitem. Při stavu `past_due` šlo otevřít nový Checkout, takže by vzniklo druhé předplatné vedle nezaplaceného, které Stripe dál zkouší strhnout, a hrozila dvojí platba. Teď vede jen na výměnu karty v Customer Portalu (test).
Opraveno: v commitu S08.
Zůstává: sandbox a klíče Stripe, live mód (STATE → Otevřené položky).

## 2026-10-09 — review (S07, Clerk, registrace, nový byznys)
Spouštěč: skill `web-security-review` před commitem S07.
Rozsah: `middleware.ts` (Clerk jen `/w` a `/api/ws`, admin větev beze změny), `lib/security/csp.ts` (v3), `app/w/novy/actions.ts` (server action), `app/api/clerk/webhook/route.ts` + `lib/ws/clerk-webhook.ts`, `lib/ws/onboarding.ts`, `lib/ws/clerk-orgs.ts`, komponenty `/w`. gitleaks nad soubory commitu, grep na `innerHTML`/`dangerouslySetInnerHTML` a klíče v kódu, `npm audit --omit=dev`.
Výsledek:
- Vstupy: průvodce validuje Zodem na serveru (název 2–80 znaků, obor z výčtu), `account_id` generuje server, `userId` jen z `auth()`. Webhook: Svix podpis přes `verifyWebhook` (HMAC + časové razítko, test na podvržený podpis, cizí klíč, staré razítko), bez klíče 503, limit těla 256 kB, idempotence přes `ws.webhook_events`, do logu jen typ a id události.
- Dotazy jen parametrizované (`q`/`wsDb`), zápisy pod RLS se správným `app.account_id`; test „druhý účet nevidí nic z prvního“ i bez aplikačního filtru.
- Secrets: jen `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` do prohlížeče (publikovatelný); `CLERK_SECRET_KEY` čte jen serverový kód Clerku, `lib/ws/clerk-orgs.ts` má `server-only`. gitleaks bez nálezu. Klíče stažené `clerk env pull` do `.env.local` (gitignored), hodnoty se nikde nevypsaly.
- Admin: `/dashboard`, `/alteno`, `/hub` dál 307 na přihlášení NextAuth, `/login` 200 s Report-Only CSP, admin chunky bez Clerku.
- `npm audit --omit=dev`: 11, beze změny.
Nálezy: žádný k opravě. Přijato: `__session` bez HttpOnly (DECISIONS #009). Poznámka: limit těla webhooku kontroluje jen `Content-Length` (chunked tělo omezí až Vercel, 4,5 MB) — u podepsaného endpointu přijatelné.
Opraveno: —
Zůstává: produkční instance Clerku, endpoint webhooku a `CLERK_WEBHOOK_SECRET` (STATE → Otevřené položky).

## 2026-10-08 — review (S06, databáze a oddělení účtů)
Spouštěč: nové schéma `ws`, DB role, přístupová vrstva.
Rozsah: migrace 064–075, `scripts/ws-grants.sql`, `scripts/ws-create-role.js`, `lib/ws/{db,context}.ts`, testy v PGlite.
Výsledek: oddělení účtů ověřené automaticky na všech 30 tabulkách s daty účtu (čtení, změna, mazání, zápis s cizím `account_id`, cizí UUID přes cizí klíč); mutační kontrola — politika `USING (true)` test shodí.
Nálezy:
- Role z Neon konzole mají `neon_superuser` → `BYPASSRLS` (ověřeno na `neondb_owner`). Řešeno: role jen přes SQL skript, který na konci ověří, že RLS platí.
- `current_setting('app.account_id', true)` vrací po transakci `''` → `''::uuid` by shodil dotazy. Řešeno `NULLIF` v `ws.current_account()`.
- Kontrola cizích klíčů obchází RLS. Řešeno složenými klíči `(account_id, x_id)`.
Opraveno: vše výše před commitem „ws/db: schéma a oddělení účtů“.
Zůstává: migrace a role ještě nejsou na produkčním Neonu (STATE → Otevřené položky); přijatá rizika v DECISIONS #008.

## 2026-10-08 — audit (lokální, zavedení základu S02)
Spouštěč: zavedení bezpečnostního základu.
Rozsah: hlavičky přes `curl` na produkčním buildu (`next start`) pro `/login`, `/dashboard`, `/w/_design`, `/r/*`, `/p/[token]`, `/api/invoices/[id]/pdf`, `/embed/*`, `/api/public/v1/*`, `/.well-known/security.txt`; průchod 30 admin stránek v headless Chromu s CSP hlášeními; `gitleaks git` přes celou historii; kontrola trackovaných `.env*` souborů a `NEXT_PUBLIC_` proměnných; `npm audit --omit=dev`.
Výsledek: hlavičky odpovídají STATE.md na všech cestách; nonce na všech skriptech dynamických stránek; admin přihlášení beze změny (bez session 307 → `/api/auth/signin`, se session 200).
Nálezy:
- `/login` statický → skripty bez nonce (brání vynucení admin CSP).
- Sonda `unsafe-eval` ze Zod 4 na portálu (neškodná).
- `X-Frame-Options: DENY` platil i pro PDF faktury → náhled v `<object>` na detailu faktury v Chromu nejspíš nefungoval ani před S02 (neověřeno na produkci).
- gitleaks: 90 commitů, žádný únik. Trackované `.env.example` a `.env.local.example` obsahují jen prázdné hodnoty.
- `npm audit --omit=dev`: 11 zranitelností (1 critical `next` 14) — beze změny proti 2026-10-08 ráno.
- Bez `favicon.ico` (404 v konzoli) — kosmetické.
Opraveno: `X-Frame-Options: SAMEORIGIN` pro `/api/invoices/:id/pdf`; `poweredByHeader: false`; `.gitignore` na všechny `.env*` kromě vzorů, `*.key`, `*.p12`. Commit „security: základní hlavičky a paměť".
Zůstává: viz STATE.md → Otevřené položky (vynucení admin CSP, DNS, živý audit `security-check.sh` po nasazení).

## Incidenty

(zatím žádné)

## 2026-10-10 — S14: faktury, peníze, PDF a daně

Rozsah: nové actions a API PDF/ICS, lib/ws/money/, components/ws/money/, migrace 080 a build balení next.config.mjs. Admin soubory neměněné.

- Mutace: requireWorkspace, byznys, zapnutý modul, assertWritable; daňové nastavení jen vlastník. Parametrizované SQL + account_id a RLS. SECURITY INVOKER, bez výjimek RLS. Zámky/unikátní platba chrání proti duplicitám.
- PDF do 4 MB s %PDF-, neveřejné bytea pod RLS, attachment/nosniff/private-no-store. PDF route kontroluje identitu/účet/byznys/modul, generování 20/10 min.
- Generátor bez JavaScriptu/sítě; texty escapované. Logo HTTPS bez credentials/redirectů, připnutá veřejná IPv4, 512 kB a PNG/JPEG magic bytes; odmítnutí privátní sítě a SVG. Lokální písma, žádný nový skript či CSP host.
- AI 10/h/účet, klíč jen server, dokument nedůvěryhodná data, výstup Zod a ruční kontrola. Logy bez kompletních chyb/payloadů. E-mail zatím koncept.
- Opraveno: mobilní přetékání skrytých popisků grafu; externalizace Puppeteer/Chromium a tracing binárek pro PDF (bundling měnil jejich cestu). Hlavičky/CSP/auth beze změny.
- Ověřeno: PGlite (izolace, idempotence migrace, řada za účet, oba směry převzetí platby), falešné/velké PDF, privátní logo, escapování HTML, skutečný lokální PDF smoke, typy/build a admin HTTP. Neon/Vercel a externí AI volání neověřené.

## 2026-10-10 — review (S16, klientský portál)
Spouštěč: `web-security-review` před commitem S16.
Rozsah: migrace 082, `lib/ws/{portal,portal-rules,jobs}.ts`, `/z/[token]` včetně veřejné faktury a server actions, `components/ws/portal/`, zprávy a odkazy v e-mailech, detail zakázky/termínu. Kontrola vstupů, parametrizace SQL, RLS, tokenů, rate limitů, DOM sinků, odkazů a serverových secrets.
Výsledek:
- Token generuje DB jako UUID; `ws.portal_lookup` je jediná `SECURITY DEFINER` funkce a vrací jen ID. Následné dotazy mají `account_id` + `business_id` a RLS. Cizí, neplatný, archivovaný i vypnutý odkaz vrací stejnou 404.
- Veřejné mutace validuje Zod, hodnocení má honeypot, limity jsou na IP i záznam. Přesun znovu ověřuje pravidlo a volný čas; kolizi rozhodne DB. PDF ověří modul, zakázku, typ a stav faktury, odpověď je `private, no-store` + `nosniff`.
- Portál nenačítá `appointments.note`, `customers.note`, kontakty ani `field_values`; React vykresluje zprávy jako text. Nové `dangerouslySetInnerHTML`/`innerHTML`, klientské secrets ani skripty třetích stran: 0.
- Ověřeno `ws-portal.test.ts` 13/13 (včetně cizího účtu, kolize a skrytých poznámek), celkem 434 testů + 1 vynechaný, TypeScript a produkční build. CSP se neměnila.
Nálezy: 0 k opravě. Přijaté riziko trvalého odkazu a chybějící jednotlivé rotace: DECISIONS #012, revize S19.
Zůstává: migrace 082 a skutečná data na Neonu nejsou ověřené.

## 2026-10-17 — review (upgrade na Next 16.4.2 a React 19)
Spouštěč: `web-security-review` před commitem upgradu (R-053).
Rozsah: `middleware.ts` → `proxy.ts` (Node runtime místo edge), `next.config.mjs` (`serverExternalPackages`, `turbopack.root`, `outputFileTracingRoot`), async `params`/`searchParams`/`cookies()`/`headers()` v ~70 souborech, závislosti (`next`, `react`, `qrcode.react`, `lucide-react`).
Výsledek:
- `proxy.ts`: pořadí větví (Clerk `/w` + `/api/ws` → NextAuth admin → CSP s nonce) a matcher beze změny. Ověřeno na produkčním buildu: `/dashboard`, `/alteno`, `/hub` → 307 na přihlášení, `/w` → `/w/prihlaseni`, `/api/public/v1/schema` bez klíče 401, `/p/<uuid>` 404; CSP s nonce na `/`, `/w/*`, `/r/*`, admin `/login` zůstává Report-Only. CSP se neoslabila.
- `appOrigin()` je async (čte `headers()` jen jako vývojový záložní zdroj, ostrá adresa je `NEXT_PUBLIC_APP_URL`). Server action pro cookie byznysu: `cookies()` s `await`, atributy beze změny.
- Tracing PDF: v `route.js.nft.json` jsou binárky `@sparticuz/chromium` (původní klíč `outputFileTracingIncludes` fungoval i pod Turbopackem).
- `npm audit`: Next 16.2.12 byl dál označený (critical v `next/og`, Image Optimization, Windows hosting; opravy až od 16.3.8), proto cíl 16.4.2 — critical u `next` zmizely. Zbývá `nodemailer` 7, `next-auth` 4, řetězec `tailwindcss` 3 (DECISIONS #006).
- Ověřeno: `tsc` čistý, `npm test` 451 + 1 vynechaný, `npm run build` (Turbopack) bez varování, smoke test produkčního serveru. Neověřeno: přihlášení do adminu a Clerku v prohlížeči, skutečné PDF na Vercelu, Vercel Preview.
Nálezy: 0 k opravě.

## 2026-10-17 — review redesignu Landing a Dnes
Spouštěč: `web-security-review` před lokálním commitem redesignu.
Rozsah: `components/marketing/{hero,live-demo,features,how-it-works}.tsx`, `components/ws/app/today/{today-board,week-calendar}.tsx`, `app/w/[business]/{page,loading}.tsx`, lokální CSS landing page.
Výsledek: 0 nálezů. Ukázka používá pouze statická fiktivní data a místní stav Reactu; nepřijímá vstup z URL, nevolá API, neodesílá e-maily. Žádné nové HTML sinky, externí skripty, balíčky, env, autentizační či DB operace. Dnes předává stejná serverová data a odkazy do stávajících komponent; account_id ani mutace se nemění. CSP beze změny.
Ověření: 475 testů + 1 přeskočený, typová kontrola; Chrome nad upravenými komponentami s fiktivními daty. Kompletní produkční build blokují podmínky worktree a DNS Google Fonts. Přihlášení ani externí služby nebyly použity.

## 2026-10-18 — review RD02 (rychlost: kontext jedním dotazem, streamování kostry)
Spouštěč: `web-security-review` před commitem (nová DB funkce).
Rozsah: `migrations/085_ws_kontext_jednim_dotazem.sql`, `lib/ws/{scope,context,chrome,frame-chrome}.ts`, `app/w/[business]/layout.tsx`, `components/ws/app/{app-frame,detail-slot,skeletons}.tsx`, `vercel.json` (region `fra1`).
Výsledek:
- `ws.business_scope`: parametrizovaný dotaz (`${org}`, `${slug}` jdou jako parametry, slug navíc ověřený regulárním výrazem a délkou před voláním), pevný `search_path`, `REVOKE PUBLIC`, `EXECUTE` jen `ws_app`, vyjmenované sloupce. Testy `ws-request-scope.test.ts` (17): cizí slug i organizace nic nevrátí, nesmyslný slug neškodí, archivovaný byznys nevrátí nic, odpověď neobsahuje ID účtu B.
- Paměť požadavku (`React.cache`) je klíčovaná `accountId:slug`, takže seed jednoho účtu nepustí byznys jiného účtu (test). Mimo render (server action, route handler) se nepoužívá.
- Streamování: promise s doplňky (zvonek, služby) vzniká na serveru v layoutu s kontextem přihlášeného, nese jen jeho data; chyba se loguje a vrací prázdné hodnoty (nic nepadá, nic se neukáže cizímu). Žádné nové `dangerouslySetInnerHTML`, balíčky, env ani skripty třetích stran. CSP beze změny; ověřeno v Chromu bez chyb v konzoli (kromě varování Clerku o vývojových klíčích).
- `vercel.json` `regions: ["fra1"]` jen přesouvá běh funkcí blíž Neonu; projeví se po deployi.
Nálezy: 0 k opravě. Zůstává: migrace 085 není na Neonu (do té doby běží záložní postup), obrazovky s přihlášením neověřeny.

## 2026-10-18 — review RD03 (rychlost: indexy, součty v SQL, živé obnovení, balíček)
Spouštěč: `web-security-review` před commitem.
Rozsah: `migrations/086_ws_indexy_rychlost.sql`, `lib/ws/money/data.ts` (`getMoneyTotals`), `lib/ws/calendar.ts` (`getChangeStamp`), `app/api/ws/[business]/zmeny/route.ts`, `components/ws/{ws-root,app/app-frame}.tsx`.
Výsledek:
- Migrace jen indexy (žádná data, práva ani RLS). `getMoneyTotals` je parametrizovaný dotaz se stejným filtrem účtu a zkušebních poptávek jako `getFinance`, test `ws-money-totals.test.ts` ověřuje, že cizí účet nic nevrátí.
- Route `/zmeny`: ověření beze změny (proxy `auth.protect` + `loadBusinessScope` ověří organizaci a slug proti účtu), vrací jen ETag. Odesílání e-mailů jde přes `after()` pod stejným kontextem účtu a chyba se loguje bez osobních údajů.
- Žádné nové závislosti, env, `dangerouslySetInnerHTML` ani skripty třetích stran; CSP beze změny (dynamický import je vlastní chunk z `'self'`).
Nálezy: 0 k opravě.

## 2026-10-18 — review RD05 + RD06 (kalendář a zakázky)
Spouštěč: dokončení sezení RD05 a RD06 redesignu aplikace (před commitem, skill `web-security-review`).
Rozsah: nové a změněné vstupy — server actions `slotAdvice`, `searchCustomers`, `resizeAppointment`, `createManualBooking` (nové `durationMin`), `moveJobStage` (zápis do `ws.audit_log`); `lib/ws/{slot-advice,bookings,calendar,jobs}.ts` (SQL); parametry adresy `kdo`, `zakaznik`, `den`, `cas`, `pohled`, `filtr`, `detail=najit-cas`; inline styl s barvou pracovníka; `next/dynamic` načítání dvou komponent.
Výsledek: bez nálezů vysoké ani střední závažnosti.
Ověřeno: každá akce volá `requireWorkspace()` a `requireBusiness()` (slug z URL se ověří proti účtu), vstup prochází Zod (slug, uuid, celá čísla s mezemi 15–720 min, text do 80 znaků, `likePattern` escapuje `%`, `_`, `\`); všechny SQL dotazy mají `account_id` i `business_id` a běží pod RLS, parametry jsou vázané (žádné skládání textu z uživatelského vstupu); cizí účet nic nepřesune ani nepřečte (testy `ws-calendar.test.ts`, `ws-jobs-board.test.ts`); zápis historie stavů bere `actor` z kontextu a názvy stavů z DB, ne z vstupu. Barva pracovníka jde do inline stylu jen jako `#rrggbb` (kontrola regulárním výrazem i `CHECK` v DB) nebo jako token `--staff-N`; `kdo` se přijme jen z id pracovníků byznysu, `zakaznik` jen jako UUID a hledá se s `account_id`. Žádná nová env proměnná, žádný skript třetí strany, CSP beze změny (dynamické chunky jsou ze stejného původu a dostanou nonce jako dosavadní líné načtení palety ⌘K).
Zůstává (přijato): `slotAdvice` a `searchCustomers` nemají vlastní rate limit — jsou to čtení pro přihlášeného člena účtu, stejně jako ⌘K hledání (`searchAction`); dotaz odchází po 200–250 ms pauze v psaní. Kdyby se zneužívaly, doplnit limit podle `ctx.userId`.

## 2026-10-18 — review RD07 (veřejná objednávka, widget, pracovník a portál)
Spouštěč: `web-security-review` před commitem RD07.
Rozsah: nový volitelný `staffId` ve veřejném API a objednávce, kontrola dostupnosti (`lib/ws/intake/*`, `app/api/public/v1/schema/route.ts`, `app/r/[slug]/actions.ts`), widget launcher a CSS (`app/embed/*`, `lib/ws/intake/widget-*`), nový požadavkový portál a migrace 087, předvolba pracovníka při potvrzení (`lib/ws/portal.ts`, `lib/ws/bookings.ts`, `lib/ws/today.ts`).
Výsledek: bez nálezů.
- Vstupy procházejí Zodem; pracovník se ověřuje pod stejným účtem a byznysem, musí nabízet zvolenou službu a zvolený čas se ověřuje znovu při uložení. Potvrzení používá preferenci pouze tehdy, když je pracovník stále aktivní a způsobilý; kolizi dál atomicky rozhodne existující databázové omezení.
- Widget vygeneruje pouze launcher, žádný klíč. Název firmy a text tlačítka jdou do DOM jako text; slug je validovaný a URL kódovaný. Iframe má omezený sandbox; `frame-ancestors` zůstává na přesných povolených doménách. CSS se načítá z oddělené routy, akcent se sanitizuje přes `usableAccent`, žádné inline HTML ani styly. Zákaznickým webům je v dokumentaci vysvětleno povolení `script-src`, `style-src` a `frame-src` pro ZakazIQ.
- Token poptávky generuje DB. `ws.portal_lookup` vrací pouze účet/byznys/druh/ID; čekající portál čte jen status, požadovaný čas, službu a jméno pro pozdrav, nikdy kontakty. Zkušební a odpojené zákazníky vylučuje. Po propojení na potvrzený termín se vrací běžný termínový portál; akce hodnocení čekající poptávky odmítne. Výmaz zákazníka odkaz zneplatní.
- Bez nových závislostí, env proměnných, externích skriptů ani změny CSP aplikace. Migrace 087 je připravená, na skutečné DB nebyla spuštěna.
Ověřeno: `npm test` (551 prošlo, 1 přeskočený), `npx tsc --noEmit`, `npx next build --webpack`; lokální vizuální průchod s fiktivními daty v úzkém (614 px) a širokém (1228 px) zobrazení. `npm run build:check` neprošel kvůli sandboxovému zákazu vytvoření procesu/vazby na interní port; stejný zdroj úspěšně sestavil Webpack. Živý Preview se skutečným přihlášením, cizí doména widgetu a chování po migraci 087 zatím ověřeny nebyly.

## 2026-10-18 — review RD10 (fakturace)
Spouštěč: dokončení RD10 redesignu faktur před commitem, skill `web-security-review`.
Rozsah: `migrations/088_ws_faktury_profil_a_zpet.sql`, `scripts/ws-grants.sql`, akce v `app/w/[business]/faktury/actions.ts`, `lib/ws/money/{schema,data,pdf}.ts`, profil a fakturační formuláře/seznam, QR v PDF.
Výsledek:
- Zod ověřuje profil, fakturu, datum i platbu; zápis profilu vyžaduje roli vlastníka, `assertWritable` a ukládá jen pod `ctx.accountId`. Profil je účetní, ale každá faktura si ponechává vlastní snímek. Všechny datové dotazy dál filtrují účet a u faktury také byznys; zákazník/zakázka/služba se načítají jen v daném účtu/byznysu.
- `money_pay` a `money_unpay` jsou `SECURITY INVOKER`, mají pevný `search_path`, odebírají `PUBLIC` a udělují `EXECUTE` jen `ws_app` (migrace, `scripts/ws-grants.sql`). Funkce zamykají fakturu i transakci, platbu opakovaně nevytvoří a kontrolují účet/byznys. „Zpět“ odstraní pouze příjem vytvořený fakturou; převzatou nebo kalendářem použitou platbu odpojí a zachová. Nulová faktura se vrátí bez falešné transakce.
- IBAN se před SPAYD kontroluje délkou, formátem a mod97; QR je jen pro neuhrazenou vystavenou fakturu v CZK. HTML text je escapovaný; vložené SVG generuje pouze `qrcode.react` z kontrolovaného SPAYD řetězce. Žádná nová závislost, env proměnná, externí skript ani změna CSP.
Nálezy: 0 k opravě.
Ověřeno: `npx tsc --noEmit`, cílené `ws-money.test.ts` (33 prošlo, 1 přeskočený), celé `npm test` (558 prošlo, 1 přeskočený), `npx next build --webpack`. `npm run build:check` narazil na sandboxové omezení vytváření procesu/portu; Webpack sestavení prošlo.
Zůstává: vizuální a přihlášený Preview, PDF v prohlížeči, skutečné nastavení ověřené domény Resendu a migrací 080/087/088 na určené DB.

## 2026-10-18 — review RD12 (věrnost)
Spouštěč: dokončení RD12 před commitem, skill `web-security-review`.
Rozsah: nové a změněné vstupy v `app/w/[business]/zakaznici/actions.ts` (ruční razítko, oprava, uplatnění a jejich vrácení), DB logika v `lib/ws/loyalty.ts`, výběr karty v zákaznickém detailu/Dnes/portálu/e-mailu a HTML karta v `lib/ws/email/layout.ts`.
Výsledek:
- Všechny server actions začínají `requireWorkspace()`, Zod validací s limity a `requireBusiness()`; zápis vyžaduje `assertWritable`. Zákazníci a události se hledají pod `account_id`, byznysem a RLS; žádné ID účtu nepřichází z formuláře.
- SQL používá vázané parametry. Přidání razítka a uplatnění odměny sdílí advisory lock pro zákazníka/program. „Zpět“ ověřuje účet, byznys, autora, druh události, časový limit a že na kartě nepřibyla pozdější událost.
- Text odměny se v e-mailové HTML šabloně escapuje; akcent se před vložením do CSS ověřuje jako šestimístný hex s kontrastem. Žádné nové HTML sinky, env, závislosti, API routy ani třetí strany; CSP se neměnila.
Nálezy: 0 k opravě.
Ověřeno: cílené testy pokrývají izolaci účtů, souběh a zastaralé „Zpět“; celé `npm test` (566 prošlo, 1 přeskočený), `npx tsc --noEmit`, `npx next build --webpack`. Přihlášený lokální průchod nebyl možný, server přesměroval na přihlášení. `npm run build:check` selhal na sandboxovém omezení Turbopacku při vytváření procesu/vazbě na port; Webpack build prošel.

## 2026-10-18 — review RD16 + RD13 (kontakt zákazníka a Nastavení)
Spouštěč: dokončení RD16 a RD13 redesignu před commitem, skill `web-security-review`.
Rozsah: nové akce `saveCustomerContact`, `getCustomerMessageTemplates`, `sendCustomerMessage`, `undoCustomerMessage`; `lib/ws/{customers,email/outbox,email/queue,email/mailto}.ts`, migrace 089; zákaznická kontaktní UI; server actions a formuláře pěti částí Nastavení, autosave, oborové funkce, barvy pracovníků a checklist Dnes.
Výsledek: bez otevřených nálezů.
- Akce vyžadují workspace kontext, validují Zod vstupy s limity, ověřují slug byznysu v účtu a u zápisu předplatné. SQL má vázané parametry a účet; zpráva i zrušení fronty ověřují účet, byznys, zákazníka a ID. Zrušení je povolené i v read-only režimu, aby šlo využít 60s „Zpět“.
- Nabídka se kontroluje proti souhlasu, ukončení a odhlášení při vytvoření i znovu těsně před odesláním; osobní zprávy odhlášením blokované nejsou. Obsah zpráv skládá existující HTML kompozitor s escapováním. Bez připraveného Resend transportu se vrací jen `mailto:` a zpráva se neukládá jako odeslaná. Kontrola odhalila možnost vložit parametry do části adresy `mailto:`; opravena validací a samostatným bezpečným kódováním adresy, test pokrývá pokus o `bcc`.
- Nastavení zůstává jen pro vlastníka; závislosti modulů se při obnově stavového snapshotu opraví do konzistentního stavu. Náhled šablon používá `iframe sandbox`; CSP ani skripty se neměnily. Bez nové závislosti, env proměnné nebo externího API.
- Migrace 089 pouze rozšiřuje omezení typů v `message_settings`; je připravená a na Neonu se nespouštěla. GDPR export obsahuje nové zprávy a existující výmaz zákazníka je odstraní přes `customer_id`.
Ověřeno: `npm test` (570 prošlo, 1 přeskočený), `npx tsc --noEmit`, `npx next build --webpack`, `git diff --check`. `npm run build:check` Turbopack blokuje sandbox při vytváření procesu/vazbě na port; Webpack build prošel. Přihlášené UI, živý Resend a data po migraci ověřené nejsou.

## 2026-10-19 — review RD08, RD09, RD11, RD14 a kalendáře
Spouštěč: dokončení skupinových rezervací, více služeb, omezení osobních dat v administraci a návodů; bezpečnostní kontrola před commitem.
Rozsah: veřejné API `/api/public/v1/schema` a `/requests`, objednávka `/r` a widget, server actions poptávek/kalendáře, `lib/ws/{intake,bookings,portal,gdpr,calendar,admin}`, migrace 090/091, e-maily/ICS/portál/export a administrační čtení nad `ws`.
Výsledek: bez otevřených nálezů.
- Veřejné vstupy zůstávají za stávajícími klíči, CORS allowlistem, rate limity, honeypotem, idempotencí a Zod limity. Služby, pracovník, skupinová lekce i čas se ověřují v účtu/byznysu; zápisy mají vázané SQL parametry a account/business filtry. Při obsazení skupiny se její řádek zamyká; místo se přičte jen po vložení nové přihlášky, takže opakovaný external ID nespotřebuje kapacitu.
- Akce pro vypsání lekce a změnu přihlašování ověřují roli majitele na serveru; ovládání je skryté pracovníkům. Zrušená lekce nepřijme nové potvrzení ani obnovení odmítnutého účastníka. Databázová kolize termínů zůstává autoritativní. GDPR export zahrnuje služby/účastníky; úklid účtů smaže lekce před účtem kvůli FK na službu.
- Admin seznam používá zákaznické/finanční tabulky jen pro agregace a čas poslední aktivity. Detail vrací pouze údaje účtu, byznysů a členů; poznámky a volný obsah auditu se nenačítají. Zbytkové oprávnění vlastníka DB je zaznamenané v DECISIONS #017.
- Návody jsou statický typovaný obsah bez nových routových datových vstupů. CSP, přihlašování, secrets, závislosti a env zůstaly beze změny.
- Během kontroly opravené nálezy: chybějící serverové omezení skupinových akcí jen pro majitele; možná spotřeba dalšího místa při duplicitním external ID; ochrana před potvrzením/obnovením po zrušení lekce.
Ověřeno: `npm test --maxWorkers=2` (582 prošlo, 1 přeskočený), `npx tsc --noEmit`, `npx next build --webpack`, `git diff --check`. `npm run build:check` Turbopacku narazil na sandboxový zákaz vytvoření procesu/vazby na interní port. Přihlášený Preview, skutečná DB/migrace, odeslání e-mailu a fyzické zařízení s perem/dotykem nejsou ověřené.

## 2026-10-19 — migrace 080, 087–091 na produkčním Neonu
Spouštěč: Kryštof výslovně požádal o aplikaci připravených migrací v pořadí `080 → 087 → 088 → 089 → 090 → 091`.
Rozsah: `migrations/080_ws_penize_provoz.sql`, `087_ws_objednavka_pracovnik_a_portal.sql`, `088_ws_faktury_profil_a_zpet.sql`, `089_ws_rucni_zpravy_zakaznikum.sql`, `090_ws_rezervace_vice_sluzeb.sql`, `091_ws_skupinove_lekce.sql`.
Výsledek: bez otevřených nálezů.
- Nové tabulky `request_services`, `sessions` a `session_attendees` procházejí přes `ws.enable_account_rls`; aplikační funkce pro peníze jsou `SECURITY INVOKER`, s pevným `search_path`, `PUBLIC` odňatým EXECUTE a oprávněním `ws_app`.
- `portal_lookup` vrací pouze metadata potřebná portálu, má pevný `search_path` a EXECUTE je omezeno na `ws_app`. `purge_closed_accounts` je `SECURITY DEFINER` s pevným `search_path`, používá plně kvalifikované tabulky, maže jen účty s prošlým `delete_after` a nejprve uklidí navázané lekce; EXECUTE je odňato `PUBLIC` a uděleno `ws_app`.
- Změna migrací 090/091 neuvolňuje RLS ani přístup k `public`; kolizní ochrana zůstává v databázi. Data nebyla mazána ani seedována.
Ověřeno: každá migrace proběhla v samostatné transakci v požadovaném pořadí; z katalogu potvrzeny nové tabulky, sloupce a `ws.money_unpay()`. Lokální skript neměl síťový přístup, migrace byly spuštěny přes připojený Neon konektor. Přihlášené Preview není aktuální (poslední deployment je z `ws/s18`), testovací Neon větev zatím neexistuje.

## 2026-11-11 — review AD02 (jeden byznys, tři zdroje poptávek)
Spouštěč: sloučení inboxů a nový veřejný endpoint pro prvotka.cz, kontrola před commitem; skill `web-security-review`.
Rozsah: `lib/web-leads.ts` (dřív `lib/web-booking.ts`), `lib/lead-origins.ts`, `types/{booking,web-lead}.ts`, routy `app/api/public/{booking,booking/alteno,alteno-leads,prvotka-leads,agent-leads}`, migrace 102, přesměrování v `next.config.mjs` + `lib/legacy-redirects.mjs`, `lib/email.ts` (jedna odesílací schránka).
Výsledek: jeden nález opravený v rámci review, nic otevřeného.
- **Opraveno:** objednávkové schéma nemělo horní délku u `clientName`, `clientEmail` a `projectType` (platilo i před AD02) — s platným klíčem šlo uložit libovolně dlouhý text. Doplněno `max(200)` / `max(254)`; běžná poptávka dál projde (HTTP 200), 5 000 znaků se odmítne 400 `VALIDATION_ERROR`.
- Klíče a limity zůstaly oddělené per zdroj (`<zdroj>_booking`, `<zdroj>_lead`, ověřeno testem na jedinečnost). Živě ověřeno: klíč Altena na `/api/public/prvotka-leads` = 401, špatná `section` = 400. Klíč se nikde neloguje ani nevrací, porovnání dál `timingSafeEqual`.
- Payload, adresy a klíče volané cizími repozitáři (`vizeon.cz`, `alteno.cz`, `vizeon-lead-agent`) se nezměnily; `section: 'alteno'` a `source: 'alteno_web'`/`'web_contact_form'` dál platí. Nový `/api/public/prvotka-leads` má vlastní klíč, ne sdílený.
- Přesměrování starých adres vede jen na vlastní cesty: `/alteno//evil.example.com`, `/alteno/%2F%2Fevil.example.com` a `/alteno/..%2F..%2Fevil` skončí na stejném originu (`/dashboard/…`, resp. `/login`). Žádný otevřený redirect.
- Migrace 102 nic neuvolňuje: trigger `projects_lead_confirmed_sync` je SECURITY INVOKER, `lead_pending` je generovaný sloupec (do INSERTu nejde zapsat — ověřeno testem), nové CHECKy jsou `NOT VALID` a validují se jen nad čistými daty. Žádná nová role, grant ani přístup do jiného schématu.
- CSP, hlavičky, závislosti ani Clerk/Stripe se neměnily. Nová env je jen `PRVOTKA_LEAD_WEBHOOK_SECRET` (server, zapsaná v `.env.example`).
- Nezměněné a vědomě ponechané: `allowedOrigins` booking endpointů obsahují i `http://localhost:3000` a odpověď nemá `Access-Control-Allow-Credentials`; výpis poptávek v inboxu je bez `LIMIT` (stejně jako dřív) — při zahlcení by stránka ztěžkla, listy se předělávají v AD07.
Ověřeno: `npm test` (61 souborů, 739 prošlo, 1 přeskočený), `npx tsc --noEmit`, `npm run build`, živé POSTy ze všech tří zdrojů proti dev serveru a testovací Neon větvi (`rd-test`), přihlášené obrazovky adminu přes podepsanou session (HTTP 200). Produkce ani Preview ověřené nejsou — migrace 102 na produkci neběžela.

## 2026-11-12 — review AD08 (rychlost II, kalendář, PDF)
Spouštěč: nová server action, přepsaná PDF route a uvolněný `Cache-Control`, kontrola před uzavřením sezení; skill `web-security-review`.
Rozsah: `app/calendar-actions.ts` (`loadCalendarMonth`), `lib/admin/{calendar,calendar-window}.ts`, `app/api/invoices/[id]/pdf/route.ts`, `after()` v `app/actions.ts` a `lib/web-leads.ts`, `generateRecurringTransactions` v `app/dashboard/finance/finance-actions.ts`, `useOptimistic` v `components/{LeadCard,LeadsTable}.tsx`.
Výsledek: dva nálezy opravené v rámci review, jeden vědomě přijatý kompromis (DECISIONS #022), nic otevřeného.
- **Opraveno:** `loadCalendarMonth` ověřoval jen **tvar** datumu, takže `2026-99-99` prošlo. Měsíc 99 se v `Date` přetočí do jiného roku a do SQL šlo neplatné datum → odpověď 500 místo vysvětlení. Nový `isCalendarDay` vyžaduje, aby se datum vrátilo zpátky stejné (test včetně `2026-02-30` a pokusu o `DROP TABLE`). Rozsah okna se **nikdy** nebere z prohlížeče — počítá ho server z kotvy (`windowFor`), takže si klient nemůže vyžádat „od roku 2000 do 2100".
- **Opraveno:** PDF route neověřovala, že `id` je UUID — cizí adresa skončila chybou `22P02` a odpovědí 500. Nově 404 **bez jediného dotazu** do databáze. (Stejná třída chyby jako otevřený problém u `/p/<nesmyslný token>`.)
- **Přijato (DECISIONS #022):** `Cache-Control` na `/api/invoices/:id/pdf` se mění z `private, no-store` na `private, max-age=0, must-revalidate` + `ETag`. Faktura s údaji klienta tím smí ležet v cache prohlížeče admina; `private` drží dokument mimo sdílené cache a CDN a `max-age=0, must-revalidate` znamená, že se při každém otevření ověří ETag. `X-Frame-Options: SAMEORIGIN` na téhle cestě se nemění.
- `after()` nikde neposouvá kontrolu přihlášení: v `notifyClientOfProjectChange` i `confirmWebLead` běží `requireAuth()` **před** naplánováním, takže exportovaná akce dál nejde zneužít jako neautentizovaný email-relay. U veřejného příjmu poptávek (`lib/web-leads.ts`) zůstal pořádek kontrola klíče → Zod → zápis → `after()`.
- Pořadí vedlejších efektů se nezměnilo: e-mail se i dřív odesílal před zápisy do financí a před `revalidatePath`, takže `after()` nic nepřeskládalo.
- Všechny nové dotazy jsou parametrizované tagem `q` (`$1`, `$2`), žádné skládání SQL z textu. Okno se do `timestamptz` předává jako okamžik spočítaný v `pragueWallClockToISO`, ne jako interpolovaný text.
- `loadCalendarMonth` vrací stejná data, jaká stránka posílala i dřív (jméno, telefon, e-mail a poznámka kontaktu) — žádné nové zveřejnění; je to akce jen pro přihlášeného admina, bez CORS a bez rate limitu (jeden admin, R-001).
- `generateRecurringTransactions` má `requireAuth()`; `useOptimistic` je čistě v prohlížeči a o oprávnění nerozhoduje — skutečnou změnu dělá dál server action.
- Žádný nový `dangerouslySetInnerHTML`, žádná nová závislost, žádná nová env, CSP ani hlavičky se mimo výše uvedený `Cache-Control` neměnily. ETag je md5 obsahu PDF a vidí ho jen přihlášený admin.
Ověřeno: `npx tsc --noEmit`, `npm test` (73 souborů, 845 prošlo, 1 přeskočený), `npm run build:check`, smoke test přes podepsanou session (22 adres adminu + pět záložek detailu = 200, log serveru bez chyb). 200 → 304 u PDF ověřeno jen unit testem — na testovací databázi žádná faktura `pdf_data` nemá.

## 2026-11-12 — review AD10 (dokončení: karta kontaktu, kalendář, odolnost bez migrace 105)
Spouštěč: dokončení sezení AD10 po ověření v prohlížeči — kontakt na kartě kontaktu, kontakt v detailu kalendářní události a záchrana `updateLead` na databázi bez migrace 105; skill `web-security-review`.
Rozsah: `lib/admin/calendar.ts` (LEFT JOIN na `client_leads`), `components/SmartCalendar.tsx`, `app/dashboard/kontakty/[id]/page.tsx`, `app/calls-actions.ts` (větev `42883`), `components/{ProjectCalculator,admin/project-detail-view}.tsx` (jen třídy), testy.
Výsledek: bez nálezu, nic otevřeného.
- Nový `LEFT JOIN client_leads l ON l.id = e.lead_id` nepřijímá nic z prohlížeče — spojuje se přes vnitřní cizí klíč a hranice okna dál počítá server (`windowFor`, R-093). Dotaz zůstal parametrizovaný tagem `q`, kvalifikace sloupců (`e.`, `l.`) nic nerozšířila.
- Kalendář posílá do prohlížeče telefon a e-mail i u ručně zapsané události. **Není to nová kategorie údajů**: tytéž sloupce `client_leads.phone/email` už nesl pro řádky druhu `call`. Je to obrazovka jen pro přihlášeného admina, bez CORS a bez veřejné cesty.
- Odkazy na kartě kontaktu staví `lib/contacts/href.ts` — telefon jen jako E.164, adresa přes whitelist `MAILTO_SAFE`, předmět i text přes `encodeURIComponent`. Žádný nový `dangerouslySetInnerHTML`.
- Větev `42883` v `updateLead` nic neobchází: `requireAuth()` běží před dávkou a záložní cesta pouští **týž** parametrizovaný UPDATE, jen bez volání funkce z migrace 105. Kolize `23P01` se dál překládá do češtiny. Stejný vzor, jaký má rezervace z portálu.
- CSP, hlavičky, závislosti, env ani role se neměnily. Žádná migrace; 105 zůstává nepuštěná.
Ověřeno: `npx tsc --noEmit`, `npm test` (79 souborů, 915 prošlo, 1 přeskočený), `npm run build:check` a průchod headless Chromem s podepsanou session — osm obrazovek adminu na 390 / 768 / 1280 / 1440 px, v konzoli jen 404 na `/favicon.ico`.

## 2026-11-12 — review AD12 (vystavování faktur, PDF, ARES)
Spouštěč: nové server actions, nový route handler, první odchozí volání na cizí službu z adminu a migrace, která sahá na doklady; skill `web-security-review`.
Rozsah: `migrations/107_fakturace_vystavovani.sql`, `lib/ares.ts`, `lib/admin/invoice-issue.ts`, `lib/admin/invoice-issue-schema.ts`, `lib/invoice-pdf/{render,totals}.ts`, `app/dashboard/finance/invoice-actions.ts` (nové akce), `app/api/invoices/[id]/{pdf,email}/route.ts`, `components/admin/invoices/{issue-form,issuer-form,issued-actions}.tsx`, `lib/email.ts` (`sendInvoiceEmail`), `next.config.mjs`.
Výsledek: jeden nález opravený v rámci review, dva vědomé kompromisy zapsané (DECISIONS #023 a #024), nic otevřeného.
- **Opraveno:** `POST /api/invoices/:id/email` neměl strop. Server actions mají kontrolu původu i frontu vestavěnou, route handler ne — přidán rate limit `invoice-email` (10 požadavků / 10 minut na IP) nad sdílenou `lib/api-rate-limit.ts`. Jedno odeslání = jedno spuštění Chromia a jeden e-mail klientovi, takže to má být shora omezené i pro přihlášeného.
- **CSRF:** ten samý route handler kontroluje `Origin` proti vlastnímu originu (`sameOrigin`) a bez hlavičky požadavek odmítá. Bez toho by cizí stránka uměla session adminu přimět poslat fakturu — GET s PDF je neškodný (prohlížeč subresource cookies `SameSite=Lax` neposílá), odchozí e-mail ne.
- **Vstupy:** `issueNewInvoice`, `saveIssuer` i `cancelIssuedInvoice` běží pod `requireAuth()` a validují Zodem s délkovými stropy (položek 1–50, popis 200, poznámka 2000, částka ≤ 9 999 999 999,99). Tělo e-mailové route má Zod s `.email()` — adresa tak nemůže nést zalomení řádku a podstrčit hlavičku. Text i předmět e-mailu escapuje `buildPlainLayout` v `lib/email.ts`.
- **SQL:** všechno parametrizované; jediný skládaný fragment je konstanta `CONTACT_ROOT` v `lib/admin/invoice-issue.ts`, do které nevstupuje nic z požadavku. Doklad vzniká funkcí `admin_invoice_issue(jsonb)` — `SECURITY INVOKER`, `SET search_path = pg_catalog, pg_temp`, `REVOKE ALL ... FROM PUBLIC`; stejně trigger `admin_invoice_locked` (DECISIONS #024). Částku a DPH počítá databáze z položek a poslanou hodnotu jen ověřuje, takže do daňového základu nejde číslo z prohlížeče.
- **ARES** (DECISIONS #023): volá server, ne prohlížeč → CSP beze změny. IČO se ověří mod 11 **před** voláním, `redirect: 'error'`, timeout 3 s, odpověď přes Zod, do formuláře jde jen text. Požadavek nenese jméno, e-mail ani jiný identifikátor uživatele a nemá vlastní User-Agent.
- **PDF:** vystavená faktura nemá uložené bajty, vyrábí se při otevření. Chromium běží dál s vypnutým JavaScriptem a odmítá vše kromě `data:` URL; admin posílá `logo: null`, takže z téhle cesty není kam udělat SSRF (ochrana proti privátním adresám v `logoData` zůstala pro Workspace). Veškerý text uživatele se do HTML dostává jen escapovaný — hlídá to test `lib/__tests__/invoice-pdf.test.ts`.
- **Nic nového v prohlížeči:** klientský formulář tahá jen čisté výpočty (`lib/invoice-pdf/totals.ts`) a Zod schéma; `lib/admin/invoice-issue.ts` a `lib/ares.ts` jsou `server-only`. Žádná nová závislost, žádná nová env, žádné `NEXT_PUBLIC_`, žádný `dangerouslySetInnerHTML`.
- **Opraveno mimochodem:** sdílený renderer přestal skládat cesty k tokenům za běhu (`['app/tokens-dilky.css', ...].map`), kvůli čemuž build hlásil, že do funkce balí celý projekt. Teď jsou cesty doslovné a varování zmizelo — menší serverless balík, žádná změna chování.
Ověřeno: `npx tsc --noEmit`, `npm run build` (bez varování), `npx vitest run` — **nové testy prošly** (`admin-fakturace` 25, `ares` 9, `invoice-pdf` 9, `pdf-route` 13) a skutečné vykreslení PDF přes Chrome (122 kB, QR i diakritika v pořádku; smoke test za `PDF_SMOKE=1`). Celá sada hlásí jeden nesouvisející červený test: `ws-schema` chce migrace bez mezer a číslo 106 drží souběžné sezení AD11 na vlastní větvi. **Obrazovky adminu v prohlížeči okem neověřené** a migrace 107 nikde neběžela.
Mimo bezpečnost, ale ze stejného průchodu: prohlédnutý doklad odhalil, že se PDF tisklo patkovým výchozím písmem prohlížeče (pravidlo `body` prohrávalo s `[data-app="ws"]`, takže vložená písma sloužila jen číslům) a že popisky stran se slepily se jménem. Obojí opraveno ve sdíleném rendereru, projeví se i ve Workspace.

**Doplněno týž den po ověření naživo:** migrace 107 běžela se souhlasem Kryštofa na **testovacím** Neonu (`rd-test`). Před spuštěním se ověřilo, že `.env.local` nemíří na produkci — testovací databáze má `contacts` ze 104 a **nemá** `completed_projects_archiv` ze 106 (po dnešním incidentu s 106 na produkci to nebyla formalita). Pod přihlášením se proklikala celá cesta vystavení včetně PDF (200, 132 kB) a storna; **e-mail se naživo neposílal** — odešel by přes Gmail SMTP skutečnému příjemci, takže zůstává ověřený jen testy route. Souběžné vystavení ze dvou spojení potvrdilo, že `FOR UPDATE` drží řadu: druhá transakce čekala a dostala až další číslo. Testovací doklady se po průchodu smazaly, řada čísel se schválně nevrací (číslo se nerecykluje).

## 2026-11-13 — review AD13 (náprava financí, migrace 109)

**Rozsah:** `migrations/109_finance_meny_a_naklady.sql`, `lib/admin/ledger.ts`,
`lib/money-currency.ts`, `lib/invoice-status.ts`, `lib/invoices.ts`, `lib/admin/{invoices,costs}.ts`,
`app/costs-actions.ts`, `app/actions.ts`, `app/dashboard/finance/*`, `lib/recurring-transactions.ts`,
`components/admin/invoices/payment-match.tsx`, `scripts/admin-prijmy-duplicity.mjs`.

**Bez nálezu.** Co se kontrolovalo:

- **Nové server actions** (`getPaymentCandidates`, `adoptPayment`, `keepPaymentsSeparate`) začínají
  `requireAuth()`, ověřují tvar id proti `UUID_RE` (cizí adresa tak nekončí chybou databáze se
  stavem 500) a pracují jen s parametry, nikdy s textem z prohlížeče. `adoptPayment` navíc
  kandidáta ověří dotazem na **tutéž zakázku**, takže platbu cizí zakázky přiřadit nejde (test).
- **Skládání SQL:** do textu dotazu jde jen `L.currency()`, `L.czkOnly()`, `L.costsActive()`,
  `invoiceSql.*` a `invoiceColumns(L)` — všechno konstanty z repa, žádná hodnota od uživatele.
  Řazení a stránkování dál prochází whitelistem z AD07.
- **Opakování dotazu po chybě 42703** (`withLedger`) se týká jen **čtení**; zápis se na stav
  databáze zeptá dopředu (`ledgerSql()`), aby se opakování nespolehlo na to, že dávka je
  transakce. Detektor hlídá jmenovitý seznam sloupců migrace 109, ne jakoukoli chybu 42703.
- **Nová DB funkce** `generate_recurring_costs` je `SECURITY INVOKER` (výchozí), bez
  `search_path` triku a bez dynamického SQL; vkládá jen do `finance_transactions` podle
  `costs`. Volá ji přihlášená server action a denní cron.
- **`scripts/admin-prijmy-duplicity.mjs` jen čte** (dva `SELECT`y, parametrizované) a nic
  nevypisuje z `.env.local` kromě použití `DATABASE_URL`.
- **Daňová pojistka jako bezpečnostní vlastnost:** převzetí platby z uzavřeného roku mění daňový
  základ za rok, který už je přiznaný. Server ho bez `confirmClosedYear` odmítne — potvrzení
  se nedá obejít tím, že ho prohlížeč neukáže.
- CSP, hlavičky ani veřejné vstupy se nemění. `POST /api/public/invoices` zůstal beze změny
  chování (bearer klíč, rate limit, Zod) a nově ho pokrývají testy včetně odmítnutí souboru,
  který není PDF.

## 2026-11-13 — review AD16 (dotazník, reference, předávací dokument, AI leady)

**Rozsah:** `migrations/112_hodnoceni_a_predani.sql`, `lib/admin/{surveys,reference,handover,handover-schema,agent-leads}.ts`,
`lib/invoice-pdf/{render,handover}.ts`, `app/{closed-actions,handover-actions,agent-leads-actions}.ts`,
`app/actions.ts` (`setProjectStatus`), `app/api/projects/[id]/predani/route.ts`,
`app/api/invoices/[id]/email/route.ts`, `app/api/cron/send-reminders/route.ts`,
`components/{SurveyForm,HodnoceniDashboard}.tsx`, `components/admin/{handover-card,agent-leads-strip}.tsx`,
`lib/feedback-schema.ts`, `next.config.mjs`.

**Jeden nález, opravený; jedno vylepšení mimochodem.**

- **Opraveno — zápis na GET.** `/api/projects/[id]/predani` původně vracela PDF na `GET`
  a přitom **zapisovala** `handover_issued_at`. Přihlášenému adminovi by to šlo vyvolat
  obrázkem na cizí stránce (`<img src=…>`) a je to přesně ta třída, kterou AD08 rušila
  jinde ve Financích. Route je teď **POST** se shodným `Origin` (tatáž ochrana jako
  u odesílání faktury) a karta ji volá formulářem s `target="_blank"`, takže klik
  vypadá stejně. Pokryto testem (401 bez přihlášení, 403 z cizí stránky).
- **Doplněno mimochodem:** `/api/invoices/*/email` chyběla v `outputFileTracingIncludes`.
  Routa od AD12 pouští Chromium, takže odeslání faktury s PDF by na produkci spadlo na
  chybějící binárce — lokálně se to nepozná. Doplněno spolu s cestou nové PDF routy.

Co se kontrolovalo a je v pořádku:

- **Nové server actions** (`saveProjectHandover`, `convertAgentLeadToCall/ToProject`,
  `dismissAgentLead`, `restoreAgentLead`) začínají `requireAuth()`, ověřují tvar id proti
  UUID (cizí adresa tak nekončí chybou databáze se stavem 500) a pracují jen přes
  parametry. Zakázka z AI leadu se zakládá **stávající** cestou `convertLeadToProject`,
  takže nevznikla druhá cesta do `projects` s vlastními pravidly.
- **Skládání SQL:** jediné textové fragmenty jsou konstanty z repa (`ELIGIBLE`, `FINISHED`
  v `surveys.ts`, `open` v `agent-leads.ts`). Nic z požadavku do textu dotazu nevstupuje.
- **Předávací dokument nepustí tajný údaj.** Každý text projde `redactSensitive()`
  a dokument, ve kterém se cokoli našlo, se **neuloží celý** (stejně jako paměť,
  DECISIONS #026) — PDF odchází klientovi do schránky, takže heslo v něm je únik,
  ne překlep. Do PDF se všechny hodnoty vkládají jen escapované (`escapeHtml`), doklad
  má vlastní `Content-Security-Policy` v hlavičce dokumentu a Chromium běží bez
  JavaScriptu a bez sítě (`logo: null`, povolené jen `data:` URL).
- **Dotazník nemůže odejít dvakrát ani cizímu.** Cíl vybírá a zamyká týž `UPDATE`
  (`survey_requested_at`), příjemcem je vždy `projects.client_email` daného řádku
  a text se skládá na serveru. Připomínka má strop na běh (20), okno stáří (60 dnů)
  a klientovi říká, že další už nepřijde.
- **AI leady:** `summary` a `communication_strategy` jsou odhad modelu o skutečném
  člověku. Vykreslují se jako text (React escapuje), v poznámce v Hovorech jsou
  označené „odhad, ne fakt" a klientovi neodcházejí. `communication_strategy` se čte
  přes Zod se stropy délek, ne jak přijde z jsonb.
- **Souhlas se zveřejněním je nově dobrovolný** (`consent` už není `z.literal(true)`).
  Je to zlepšení, ne oslabení: dosud si ho formulář vynutil jako podmínku odeslání,
  takže „se souhlasem" neznamenalo nic. Reference se bez něj nenabídne (test).
- CSP, hlavičky ani veřejné vstupy se nemění. Žádná nová závislost, žádná nová env,
  žádné `NEXT_PUBLIC_`, žádný `dangerouslySetInnerHTML`.

Ověřeno: `npx tsc --noEmit`, `npm run build:check`, `npm test`. **Obrazovky adminu
v prohlížeči okem neověřené**, migrace 112 neběžela nikde; vzhled PDF ověřený na
vyrobeném dokumentu (jedna strana A4).

## 2026-11-14 — audit celého projektu (web-security-audit + web-security-review)

**Spouštěč:** zadání „jak je na tom appka z hlediska bezpečnosti, proveď kompletní analýzu
od A do Z" (2026-11-14). První úplný průchod všemi bezpečnostními skilly po nasazení celé
modernizace adminu na produkci (`8210f04`).

**Rozsah:** živý audit `www.zakaziq.cz` skriptem `.claude/security/security-check.sh`; DNS
a pošta `zakaziq.cz` přímými dotazy včetně autoritativních serverů; code review podle
`web-security-review` přes celý strom — 37 route handlerů, 47 souborů server actions,
CSP a `proxy.ts`, `next.config.mjs`, CORS, cookies, nahrávání souborů, skládání SQL,
rate limity, přesměrování, `redactSensitive()`, CI a historie gitu (311 commitů).

**Výsledek živého auditu:** 30 prošlo / 3 varování / **0 chyb**. Poprvé je zvenku
ověřený celý sloupec hlaviček na produkci: vynucená CSP s nonce a bez `unsafe-inline`
i `unsafe-eval` ve `script-src`, HSTS 2 roky s `includeSubDomains`, COOP i CORP
`same-origin`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`,
`X-XSS-Protection: 0`, bez `x-powered-by`, TLS 1.0/1.1 odmítnuté, TLS 1.3 ano,
certifikát platný 63 dní, žádná z 15 typických citlivých cest dostupná, bez výpisu
adresářů, žádné cookies na landing page.

### Nálezy

**1. Skript auditu hlásil DNS fail-open a ptal se na špatné jméno — opraveno.**
Dvě vady v `security-check.sh`, obě se projevily právě tady:
- `dig +short` píše chyby resolveru **na stdout** (`;; connection timed out…`), takže
  `[[ -n "$(dig +short CAA …)" ]]` čte **nedostupný resolver jako „záznam existuje"**.
  Kontrola tedy při každé poruše DNS tvrdila OK. Nově `dnsq()` vrací chybu zvlášť,
  prázdno zvlášť; nedostupný resolver je `[CHYBA]` a `AUDIT_RESOLVER=1.1.1.1` ho obejde.
- CAA, DNSSEC, SPF a DMARC patří **doméně, ne hostu**. Audit se pouštěl na
  `www.zakaziq.cz`, což je CNAME na `bfa873afb15bb4ef.vercel-dns-017.com` — dotaz na CAA
  alias následuje, takže se jako naše CAA vykázala **Vercelovská** (globalsign,
  letsencrypt, pki.goog, sectigo), a SPF s DMARC vyšly jako chybějící, protože leží na
  apexu. Sekce 6 teď počítá apex (`AUDIT_APEX` ho přebije), vypisuje, na co se ptala,
  a varuje, když je apex CNAME.

**2. Skutečný stav DNS `zakaziq.cz` je jiný, než má `STATE.md`** (ověřeno přes 1.1.1.1,
8.8.8.8 i autoritativní `ns.wedos.net` a parent `a.ns.nic.cz`):
- **CAA chybí** (apex nemá žádný záznam) → certifikát pro doménu smí vydat kdokoli.
- **DNSSEC není zapnuté** (parent `.cz` nemá DS).
- **SPF na apexu chybí.** Pošta přitom běží: Resend má doménu ověřenou, DKIM
  `resend._domainkey` existuje, odesílací subdoména `send.zakaziq.cz` má vlastní SPF
  (`v=spf1 ip4:… ~all`) a apex má **MX** (`receive-euw1.forge.rmta.net`), takže doména
  i přijímá. Workspace ale odesílá z adresy na **apexu** (`WS_EMAIL_FROM`, např.
  `rezervace@zakaziq.cz`), a pro apex nemá příjemce co ověřit.
- **DMARC existuje, ale `v=DMARC1; p=none;` bez `rua=`** → nic neblokuje a reporty
  nikam nechodí. Skript to teď rozlišuje od `p=none` s reporty.
  Dohromady: podvrhnout e-mail jménem `@zakaziq.cz` jde a nikdo se o tom nedozví.
  To je přesně nejhorší případ z threat modelu (phishing jménem byznysů klientů).
  Mimo dosah agenta — DNS spravuje Kryštof u WEDOS.

**3. HSTS `preload` je v hlavičce, ale doména na seznamu není.** `hstspreload.org/api/v2/status`
vrací pro `zakaziq.cz` i `www.zakaziq.cz` `status: unknown`, `preloadedDomain: ""`.
Token je tedy bez účinku — první HTTP požadavek z čerstvého prohlížeče jde dál v plainu.
Tím se uzavírá otevřená otázka u DECISIONS #005 („zděděný `preload`, ověřit stav"):
**zapsaná není**. Jestli se přihlásit, je rozhodnutí Kryštofa — `includeSubDomains`
+ 2 roky je po zápisu prakticky nevratné a vztáhlo by se i na budoucí subdomény.

**4. Vstup do Workspace je veřejně dosažitelný na dev instanci Clerku — potvrzeno zvenku.**
`https://www.zakaziq.cz/w/registrace` vrací 200 a stránka načítá
`ultimate-chimp-4657.clerk.accounts.dev`. Landing na ni vede tlačítkem
(`components/marketing/content.ts` → `signUp: '/w/registrace'`). Byla to otevřená položka
„hned"; teď je k ní měření. Rozhodnutí (schovat vstup vs. nechat) je Kryštofovo.

**5. Čtyři veřejné odkazy adminu padaly na 500 místo 404 — opraveno.**
`projects.public_token` i `survey_token` jsou `uuid`, ale token z adresy šel do dotazu
neověřený: nesmyslná hodnota = Postgres `22P02` = nezachycená chyba se stavem 500,
kterou umí vyvolat kdokoli bez přihlášení. Týkalo se `app/p/[token]/page.tsx`,
`app/h/[token]/page.tsx` a dvou dotazů v `app/portal-actions.ts` (`getProjectByToken`,
`submitSurvey`). `/api/public/portal/[token]/transcribe` to dělala správně už dřív.
Nově sdílený `publicToken()` v `lib/public-token.ts` + test. Ověřeno na dev serveru:
`/p/nesmysl`, `/p/abc' OR '1'='1` i `/h/nesmysl` vracejí **404**. (Uzavírá otevřený
problém z AD01/AD11 v `memory/memory.md`.)

**6. Pět veřejných JSON routů adminu čtlo tělo bez stropu — opraveno.**
`req.json()` bez limitu v `app/api/public/{agent-leads,invoices,leads}/route.ts`
a dvakrát v `lib/web-leads.ts` (objednávka i kontaktní formulář pro vizeon.cz,
alteno.cz, prvotka.cz). Workspace má na totéž `readJson()` se 64 kB
(`lib/ws/intake/http.ts`) — admin tu ochranu neměl. Nový `readJsonLimited()`
v `lib/security/request-body.ts` (nad už existujícím `readBodyLimited`, který zvládá
i `chunked` bez `content-length`): 64 kB pro leady a poptávky, u faktur z e-mailu
strop odvozený z `MAX_PDF_BYTES` (base64 +4/3 a rezerva). Kontrola klíče zůstává
**před** čtením těla, takže neověřený požadavek tělo nikdy nenačte. Pokryto testem
včetně chunked případu.

**7. `redactSensitive()` pouštěl pět tvarů tajemství — opraveno.** Filtr, kterým jdou
hlášení z Claude Code, kontext AI asistenta, paměť projektu a předávací dokument,
neznal `whsec_…` (podpisová tajemství Stripe/Svix/Resend), `re_…` (Resend),
`AIza…` (Google), `npg_…` (heslo role na Neonu mimo connection string) ani blok
`-----BEGIN … PRIVATE KEY-----`. Doplněno včetně testů; PEM se zakrývá celý, ne jen
hlavička.

**8. Drobnosti, opravené:**
- `lib/web-leads.ts` neposílal `Vary: Origin` (sdílená cache může vrátit
  `Allow-Origin` jednoho webu druhému) a povoloval `http://localhost:3000`
  **i v produkci**. Oboje srovnáno s `lib/security/embed.ts`.
- `themeCookie` (`lib/ws/theme.ts`) se zapisovala bez `Secure`.
- Název nahraného PDF v adminu (`lib/invoices.ts`) šel do `Content-Disposition`
  a do přílohy e-mailu bez očištění a bez horní délky; Workspace to dělá
  (`lib/ws/money/pdf.ts`). Srovnáno.
- `Permissions-Policy` doplněna o `bluetooth`, `browsing-topics`, `hid`,
  `idle-detection`, `local-fonts`, `screen-wake-lock` a `serial`.
  `publickey-credentials-get` **schválně** zakázané není — zavřelo by cestu
  k dvoufázovému ověření adminu přes WebAuthn.

### Co se kontrolovalo a je v pořádku

- **Secrets:** `NEXT_PUBLIC_` jsou jen `APP_URL` a `CLERK_PUBLISHABLE_KEY` (obojí
  veřejné záměrně). Historie gitu **přes všech 311 commitů** čistá — každý nález tvaru
  klíče je zástupná hodnota z dokumentace (`sk_live_abcdef1234567890`,
  `pk_live_neexistujiciklic000000`). `.env` nikdy nebyl ve verzích, `.gitignore` drží
  `.env*`, `*.pem`, `*.key`, `.vercel`.
- **Závislosti:** `npm audit` **0 zranitelností** i s dev závislostmi. (Dřívější
  vysoké nálezy u Tailwindu 3 z R-056 už nejsou.)
- **XSS:** tři jediné `dangerouslySetInnerHTML`/`innerHTML` v repu jsou v pořádku —
  JSON-LD přes `jsonLdString()` escapuje `<` na `<`, skript motivu je konstanta
  s nonce, TradingView dostává `JSON.stringify` do `script.innerHTML` (obsah skriptu
  se neparsuje jako HTML). Widget pro cizí weby skládá hodnoty jen přes
  `JSON.stringify` s escapem `<`, U+2028/9 a vykresluje je `textContent`.
- **SQL:** žádné `.unsafe(`, `queryRawUnsafe` ani skládání hodnot do textu dotazu.
  `ORDER BY` se nedá parametrizovat, proto jde z allowlistu v `lib/admin-table.ts`
  a směr jen `asc`/`desc`; `WHERE` fragmenty v `lib/admin/*.ts` nesou `$n` a hodnoty
  v `params`.
- **Autorizace:** všech 37 routů má guard odpovídající svému účelu — `requireAuth`/
  `getServerSession` (admin), `requireWorkspace`/`loadBusinessScope` (Workspace, včetně
  `/api/ws/[business]/zmeny`), `getPortalContext` (klientský prostor), podpis Svix
  (Clerk, Resend), `constructEvent` (Stripe), `isCronAuthorized`/`verifyCronSecret`
  (crony, oboje fail-closed a `timingSafeEqual`), klíč v hlavičce (veřejná API).
  Server actions guardují přes společné `prepare()`/`simple()` helpery — jediná bez
  guardu je `setPrivacyModeAction`, která nastavuje jen cookie vlastního zařízení.
- **Oddělení účtů:** `/z/[token]/faktura/[id]` je vzorová ukázka — UUID, rate limit,
  `resolvePortal`, dotazy s `account_id` i `business_id`, vazba `invoice.jobId !== ref.id`,
  allowlist stavů, `private, no-store`, `nosniff`, `no-referrer`.
- **CORS:** nikde `*`, nikde `Allow-Credentials`, origin vždy z allowlistu.
- **Nahrávání:** PDF podle magických bajtů (`%PDF-`) a velikosti, obrázek novinky
  podle magických bajtů do tří typů (nikdy SVG), audio podle allowlistu typů a délky.
- **Přesměrování:** jediné dynamické je na adresu ze Stripe, zbytek jsou konstanty.
  Starší adresy jdou ze seznamu v `lib/legacy-redirects.mjs` jen na vlastní cesty.
- **CI:** akce připnuté na SHA, `permissions: contents: read`, gitleaks nad celou
  historií, `npm audit` týdně i při pushi.

**Opraveno:** body 1, 5, 6, 7, 8 — necommitnuto (admin a `main`, commit jen na požádání;
v repu zároveň pracuje druhé sezení). Ověřeno `npm test` (103 souborů, 1205 testů,
+4 nové), `npx tsc --noEmit`, `npm run build` bez chyb a varování, a na běžícím dev
serveru hlavičky i stavy 404 u neplatných tokenů.

**Zůstává** (vše s vlastníkem v `STATE.md` → Otevřené položky): DNS — CAA, DNSSEC,
SPF na apexu a `rua` v DMARC (Kryštof, WEDOS); rozhodnutí o vstupu do Workspace na dev
Clerku; rozhodnutí o HSTS preload; dvoufázové ověření adminu; samostatná DB role pro
běh adminu místo vlastníka tabulek s BYPASSRLS; monitoring chyb a **hlášení porušení CSP**
(politika je vynucená, ale bez `report-to` se o porušení nikdo nedozví); `WS_KEY_PEPPER`
ve Vercelu (bez něj se IP v `ws.rate_limits` hashují bez pepře, tedy dohledatelně);
test obnovy zálohy Neonu; CI proměnná `SITE_URL`.

**Poznámka k opakovanému skenu:** po patnácti dotazech na citlivé cesty začal Vercel
vracet challenge 403 (`Vercel Security Checkpoint`) a druhý běh skriptu kvůli tomu
vypadal mnohem hůř (10/7/7) a hlásil chybějící `security.txt`, který na produkci je.
Platí výsledek prvního běhu. Audit produkce pouštět jednou, ne v cyklu.

## 2026-11-21 — audit po nasazení klientského prostoru (KP11–KP17, KP10 krok 8)
- Target: https://www.zakaziq.cz (build `5f66f0f`, poté redeploy s `SUPABASE_AUTH_HOOK_SECRET`)
- Result: 28 prošlo / 4 varování / 1 chyba (skript), po ručním ověření **0 skutečných chyb**
- Findings:
  - **Chyba „nepodařilo se načíst certifikát“ a „TLS 1.3 nepodporováno“ je falešný poplach skriptu**
    (OpenSSL 4.1 nezná jeho přepínače). Ručně: TLS 1.3 funguje, certifikát Let's Encrypt platí do
    2027-01-16, ověření OK.
  - **`security.txt` „chybí“ je falešný poplach:** Vercel po sérii požadavků ze skriptu vrací
    challenge 403 (`x-vercel-mitigated: challenge`), stejně jako 2026-11-14. Platí výsledek z auditu
    2026-11-14 (soubor na produkci je). Sken pouštět jednou, ne v cyklu.
  - **CAA a DNSSEC „OK“ je také falešné** — skript dotazuje `www`, což je CNAME na Vercel. Na apexu
    `zakaziq.cz` (DoH dotaz) CAA dál **chybí**, TXT/SPF **chybí**, DMARC je `v=DMARC1; p=none;` bez `rua`.
  - Hlavičky, CSP (bez `unsafe-inline`/`unsafe-eval` ve `script-src`), HSTS, COOP/CORP, citlivé cesty
    a cookies bez nálezu.
  - Hook registrace: nepodepsaný `POST /api/auth/supabase-hook` vrací 401 (tajemství nastavené, podpis
    se ověřuje); před nastavením vracel 403 (fail-closed).
- Fixed: nic v kódu. V Supabase (`zakaziq`) nastaveno 2026-11-21: HTTPS hook místo Postgres hooku,
  vlastní SMTP přes Resend, česká šablona Reset Password, soukromý bucket `chat-prilohy` (4 MB,
  PNG/JPEG/WebP/PDF).
- Left open: DNS apexu (CAA, SPF, `rua` v DMARC) a zápis HSTS preload — Kryštof u WEDOS, beze změny
  od 2026-11-14; druhý faktor adminu (0 ověřených faktorů); naživo neověřené odeslání e-mailu
  s obnovou hesla přes Resend a průchod pozvánka → heslo; `ADMIN_USER_ID` ve Vercelu.

## 2026-11-21 — nález: Preview četl produkční databázi
- Target: Vercel Preview (`project-iq`, všechny Preview větve)
- Result: **opraveno** téhož dne
- Findings:
  - `DATABASE_URL` pro Preview (bez vazby na větev, upravený 2026-11-03) mířil na **produkční** Neon
    „Projectiq". Zjištěno, když přihlášený admin v Preview `preview/test` viděl skutečné záznamy
    („U CERHU" je jen v produkci, testovací DB 0). Každé Preview nasazení libovolné větve tak četlo
    a mohlo zapisovat produkční data; přihlášení admina do Preview do té doby nefungovalo, protože
    Preview mělo jiné `SUPABASE_URL`/klíč, takže reálně šlo hlavně o kód větví běžící nad produkcí.
  - `DATABASE_URL_WS` pro Preview mířil správně na testovací DB.
- Fixed: Kryštof přes Vercel CLI smazal `DATABASE_URL` pro Preview a přidal testovací connection string
  („ZakazIQ RD test", `ep-shiny-union-b922fwm5`, z lokálního `.env.local`, typ Sensitive). Agent
  hodnotu neviděl ani nezadával. Preview `preview/test` znovu sestaven a ověřen v prohlížeči: Dnes
  ukazuje ukázková data („Kavárna Ukázková", `UKAZKA-2026-…`), Klienti Workspace 2 testovací účty.
  Testovací DB dostala migrace 103–127 (22 souborů) přes `scripts/apply-migration.js`.
  Preview přihlášení admina: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (projekt `zakaziq`),
  `ADMIN_EMAIL`, `ADMIN_USER_ID` pro Preview nastavené — Supabase slouží jen jako identita admina.
- Left open: klientský prostor v Preview nejde přihlásit (druhý Supabase projekt nejde založit, limit
  2 free projektů; rozhodnutí Kryštofa „bez Supabase v Preview"). Preview stále sdílí identitu admina
  s produkcí. Před každým novým `DATABASE_URL*` pro Preview ověřit hostitele (`ep-shiny-union` = test).

## 2026-11-26 — review ZakazIQ Voice VO01 (klíč zařízení, migrace 138)

- Scope: `migrations/138_zakaziq_voice.sql`, `lib/admin/voice/{keys,devices}.ts`, `app/voice-actions.ts`,
  `app/dashboard/voice/page.tsx`, `components/admin/voice/devices-panel.tsx` (web-security-review, větev
  `admin/zakaziq-voice`). Veřejný vstup `/api/public/voice/*` zatím není (VO02).
- Prošlo: všechny tři akce začínají `requireAuth()` (session s `aal2`, když je zapsaný druhý faktor),
  vstup přes Zod (uuid, název 1–80 znaků), dotazy parametrizované přes `adminDb`; klíč existuje v čitelné
  podobě jen v odpovědi na vytvoření, v DB prefix + HMAC (`voice:` doména, `timingSafeEqual`), chyby se logují
  jen názvem; pepř jen na serveru (`server-only`), bez `NEXT_PUBLIC_`; název zařízení se vykresluje jako
  text Reactu, žádné `dangerouslySetInnerHTML`; strop 10 platných zařízení a „Zpět" jen do 2 min drží SQL,
  ne klient. CSP beze změny.
- Fixed: nic k opravě.
- Left open: přijatá rizika v DECISIONS #057 (klíč v Klíčence Macu, text diktátů bez lhůty, společný
  `AGENT_KEY_PEPPER`). Migrace 138 na testovacím Neonu ano, na produkci ne.

## 2026-11-26 — review ZakazIQ Voice VO07 (čištění modelem, útok pokynem v diktátu)

- Scope: `lib/admin/voice/{cleanup,guards,numbers,text,pipeline,store,costs}.ts`, `app/api/public/voice/dictate/route.ts`,
  `lib/notifications.ts`, `components/NotificationList.tsx`, `scripts/voice-eval.mjs` (web-security-review, pět oblastí:
  tajné údaje jen na serveru a v `.env.local`, validace beze změny z VO02, žádné HTML, parametrizované dotazy, limity).
- Prošlo: diktát jde modelu jako data v `<prepis>` (značky odstraněné), bez nástrojů, výstup se jen vrací Macu
  jako text (JSON, nikdy HTML); G6–G9 vracejí přepis při odpovědi asistenta, větě/pozdravu/podpisu/jménu navíc,
  vynechání, změně čísla a otočení záporu (69 případů zlaté sady, z toho útoky). Klient Anthropic bez opakování
  s limitem 6 s; chyby se logují jen druhem (`API 529`, časový limit), text diktátu ani odpověď modelu ne (test).
  Strop nákladů počítá útratu podle `created_at` (čas z Macu by šel posunout), upozornění atomicky jednou denně
  a bez textu diktátu. Žádná nová env, CSP beze změny (prohlížeč na Anthropic nesahá), dotazy parametrizované.
- Fixed během sezení: otočený zápor a změna jména by se vešly do tolerance nových slov (doplněné kontroly);
  G3 slučovala telefonní číslo diktované po číslicích; slovník a příklady oprav (zčásti z Macu) šly do systémového
  promptu bez úpravy — teď bez `<>` a s větou, že nejsou pokyny.
- Fix before launch (VO12): denní strop nezastaví přepis, jen čištění; ukradený klíč do zneplatnění platí přepis
  až do limitu po zařízení (DECISIONS #057 (g)). Návrh: nad násobkem stropu odmítnout i přepis.
- Left open: běh `scripts/voice-eval.mjs --ano` se skutečným modelem (Kryštof); posun významu jedním obyčejným
  slovem kontrola nepozná (DECISIONS #057 (e)).

## 2026-11-26 — review ZakazIQ Voice VO02 (veřejný vstup diktátu)

- Scope: `app/api/public/voice/{dictate,config}/route.ts`, `lib/admin/voice/{http,stt,pipeline,store,guards,dictionary,categories,text,costs}.ts` (web-security-review).
- Prošlo: vstup jen ze serveru/aplikace (`Origin` → 403, bez CORS), klíč jen v hlavičce, limity po IP i zařízení
  (DB + paměťová předbrána), tělo se čte se stropem i bez `Content-Length`, `meta` striktní Zod se stropem 4 kB,
  typ zvuku i první bajty ověřené před odesláním poskytovateli, idempotence podle `id` a zařízení, chyby
  `{ ok:false, code }` bez rozlišení „zařízení neexistuje" a „zneplatněné", parametrizované dotazy přes `adminDb`.
  Text diktátu ani tělo chyby poskytovatele nejdou do logu (test `dictate.test.ts`, `voice-pipeline.test.ts`).
  Žádný výstup se nevykresluje jako HTML (odpověď je JSON pro aplikaci). CSP beze změny (prohlížeč na Groq ani
  OpenAI nesahá).
- Fixed během sezení: stav 503 od poskytovatele se pletl s „chybí klíč" (odhalil test) — pokus má teď vlastní
  příznak `skipped`.
- Ověřeno naostro proti testovacímu Neonu a OpenAI (syntetický hlas, dočasný pepř jen pro proces): 401 bez klíče,
  403 s `Origin`, G1 a G12 zasáhly, zkušební zařízení a diktáty po zkoušce smazané.
- Left open: Groq Zero Data Retention zapnout (Kryštof), `AGENT_KEY_PEPPER` chybí v lokálním `.env.local`.

## 2026-12-01 — review SC01: hosté schůzky a služba schůzek (R-177)
- Scope: migrace 162 (`meeting_guests`, triggery účasti, `meeting_invite`), `lib/admin/meetings/{service,guests,schema,legacy}.ts`,
  `app/{calendar,meeting}-actions.ts`, `lib/admin/{attendance,meeting-reminders,calendar,deferred,deferred-jobs}.ts`.
- Vstupy: server actions za `requireAuth` se Zodem (snímek pro „Zpět" nově i s hosty: uuid, e-mail, telefon E.164, délky,
  nejvýš 50); veřejná `/schuzka/<token>` beze změny (token přes `publicToken()`, nově hledaný nejdřív u hostů).
- SQL: všechny hodnoty v `params`; složené kusy (`conflict`, `recipient`, `notSent`, `where`) jsou konstanty, zapsané v REVIEWED
  hlídacího testu `sql-guard` s důvodem. Žádné HTML z cizího vstupu, žádný nový secret ani `NEXT_PUBLIC_`, CSP beze změny.
- Osobní údaje ve frontě: pozvánka hostovi nese jen id hosta, zrušení na hosta jen `sealed` (#077). Klíč idempotence e-mailu
  o zrušení nese id hosta.
- Findings: žádné k opravě. Přijaté riziko (tokeny hostů ve snímku v prohlížeči po dobu toastu) v DECISIONS #078.
- Left open: migrace 162 jen na testovacím Neonu, produkce ne; po ní `node scripts/admin-create-role.js` (práva `admin_app`), `portal_app` právo nemá.

## 2026-12-01 — Review SC04: konzultace z klientského prostoru jako schůzka (R-177, D-S5)
- Scope: migrace 163 (`admin_consultation_move`/`_cancel`/`_restore`, `admin_slot_ensure_event`, `consultation_cancel`),
  `lib/admin/consultations.ts`, `lib/admin/consultation-email.ts`, `lib/admin/meetings/{service,consultation}.ts`,
  `lib/admin/upcoming-reminders.ts`, `app/api/cron/meeting-reminders/route.ts`.
- Vstupy: žádný nový veřejný vstup ani server action. Přesun a zrušení adminem jdou přes existující akce kalendáře
  (`requireAuth` + Zod); id rezervace čte server z události. Klient mění dál jen přes `portal.*_consultation` (24 h, limity).
- Oprávnění: nové funkce `REVOKE … FROM PUBLIC`, `EXECUTE` jen `admin_app`; `portal_app` je nedostane.
- „Zpět" po zrušení: rezervace se vrací ze snímku v databázi (`consultation_cancellations.slot`, do 10 min), prohlížeč posílá jen
  id události — vložení rezervace z dat prohlížeče by šlo podvrhnout. Snímek s tématem a e-mailem po hodině vynuluje spouštěč.
- E-mail: host u odkazu `/p` jen e-mail zakázky (adresa z formuláře se nikomu nepíše, audit 2026-11-15). Téma od klienta jde
  do úvodu pozvánky a `renderMeetingEmail` ho v HTML escapuje; odkaz na prostor jen `https:`.
- SQL: jen parametry, hlídací test `sql-guard` bez nové výjimky. Žádný nový secret, `NEXT_PUBLIC_` ani změna CSP.
- Findings: žádné k opravě. Přijaté riziko (snímek s osobními údaji hodinu, konzultace bez Meetu bez zprávy o přesunu) v DECISIONS #079.
- Left open: migrace 163 nikde aplikovaná; po ní `node scripts/admin-create-role.js`.

## 2026-12-04 — Review CC01: import seznamů pro cold calling (R-179)
- Rozsah: `app/api/cold-calling/import/route.ts`, `lib/admin/cold/{csv-parse,columns,import,lists}.ts`,
  `components/admin/cold/import-wizard.tsx`, `app/dashboard/cold-calling/`, migrace 165.
- Vstupy: nová routa jen pro přihlášeného admina (`getAdminSession` 401) a z naší stránky (`sameOrigin` 403); tělo čtené
  po částech se stropem (`readFormDataLimited`, 413), pole přes Zod s délkami, mapování sloupců jako JSON s pevnými klíči,
  soubor jen `.csv/.txt/.tsv`, nejvýš 5 000 řádků. Parser vlastní, bez nové závislosti a bez `eval`.
- Výstup: buňky ze souboru se v náhledu i výpisu vykreslují jen jako text Reactu, žádné `dangerouslySetInnerHTML`.
- SQL: jen parametry (`q`/`adminDb`), firmy přes `jsonb_to_recordset` s jedním parametrem; `sql-guard` beze změny.
- Oprávnění: tabulky `cold_*` jen pro `admin_app`. Žádný nový secret, `NEXT_PUBLIC_` ani změna CSP.
- Findings opravené v review: (1) `console.error` psal celou chybu Postgresu, ta může nést telefon z řádku → loguje se jen kód;
  (2) počet sloupců bez stropu (řádek s milionem oddělovačů by vrátil obří náhled) → nejvýš 50 sloupců, test.
- Přijaté riziko (osobní údaje OSVČ ze seznamů, budoucí export a formule, shoda s Hovory na 9 číslicích): DECISIONS #080.
- Left open: migrace 165 nikde aplikovaná; po ní `node scripts/admin-create-role.js`. Právní titul a retence v CC06.

## 2026-12-04 — Review CC02: volací režim a firmy v cold callingu (R-179)
- Rozsah: `app/cold-calling-actions.ts`, `lib/admin/cold/{model,queue,calls,firms}.ts`, `components/admin/cold/*`,
  `lib/admin-{nav,counts}.ts`, úprava zápisu v `lib/admin/cold/import.ts` (`jsonb_array_elements … WITH ORDINALITY`).
- Vstupy: šest nových server actions, všechny `requireAuth` a Zod (UUID, výčet výsledků a stavů, délky, termín hovoru jen
  do budoucna a nejvýš za rok, délka hovoru 0–86 400 s). `?firma=`, `?seznam=`, `?volajici=` z adresy jen jako ověřené UUID,
  obor jen jako parametr dotazu. Zpět u hovoru jen poslední hovor firmy a do 15 minut; Vzdát vrací jen do povolených stavů.
- SQL: hodnoty v parametrech, řazení jen z `COLD_FIRM_SORT` přes `parseTableParams`, hledání přes `likeContains`; nové
  fragmenty (`where`, `orderBy`, `callsJson`, `Number(limit)`) přečtené a zapsané do REVIEWED v `sql-guard`.
- Výstup: údaje firmy jen jako text Reactu; web jen `http(s)` (normalizace při importu i úpravě), odkaz s `rel="noopener noreferrer"`,
  `tel:` z E.164. ARES jen čte přes stávající `lib/ares.ts`. V `localStorage` jen id volajícího.
- Žádná nová tabulka, routa, secret, `NEXT_PUBLIC_` ani změna CSP. Left open: průchod za přihlášením; produkce až CC06.

## 2026-12-05 — web-security-review: cold calling GDPR a retence (CC06, R-180)
Rozsah: `migrations/167_cold_retence.sql`, `lib/admin/contact-gdpr.ts`, `lib/admin/cold/{archive,overview,metrics}.ts`, `app/api/cron/client-retention/route.ts`.
Zjištění: žádná nová routa ani vstup; výmaz jde přes `eraseContactOnRequest` (`requireAuth`, UUID, potvrzení jménem na serveru), export přes `GET /api/kontakty/[id]/export` (`getAdminSession`, UUID, `no-store`), retence jen z cronu za `verifyCronSecret`. SQL jen parametry (`q```, `= ANY($n)`), nové funkce bez `SECURITY DEFINER`, `search_path` pevný, `EXECUTE` jen `admin_app`. `cold_stats_monthly` nenese jméno, telefon ani poznámku (test `cold-gdpr`). Výmaz cold callingu běží ve stejné transakci před `admin_erase_contact`, chyba vrátí vše zpět.
Opraveno: nic k opravě. Přijaté riziko (telemarketing § 96 ZEK, úplný výmaz, souhrn bez dne a týdne): DECISIONS #081.

## 2026-12-05 — audit po nasazení cold callingu (CC06, R-179, R-180)
- Target: https://www.zakaziq.cz (build `e34ab51`, `dpl_B6vC…`)
- Result: skript 10 prošlo / 6 varování / 8 chyb, po ručním ověření **0 skutečných chyb**
- Findings:
  - Chybějící hlavičky, CSP a `security.txt` jsou falešný poplach: Vercel po dávce požadavků skriptu vrací
    výzvu 403 (`x-vercel-mitigated: challenge`), stejně jako 2026-11-14 a 2026-11-21. Nasazení
    `eed4a27..e34ab51` nezměnilo `next.config.mjs`, `proxy.ts`, `lib/security/` (kromě seznamu REVIEWED
    v `sql-guard`) ani `vercel.json`, hlavičky a CSP jsou tedy beze změny.
  - Certifikát platí do 2027-01-16. SPF, DMARC `rua` a CAA na apexu dál chybí (známé, STATE.md).
  - Nová routa `POST /api/cold-calling/import` bez přihlášení a s cizím `Origin` vrací 401; `/dashboard/cold-calling` 307
    na přihlášení; cron `client-retention` bez klíče 401; runtime chyby za 30 min po nasazení žádné.
- Fixed: nic. Migrace 165–167 na produkci (DECISIONS #080, #081).
- Left open: průchod cold callingu za přihlášením; ověření telemarketingu právníkem (DECISIONS #081 a).

## 2026-12-10 — web-security-review: ranní přehled (RP01, R-190)

- Scope: `app/api/cron/ranni-prehled/route.ts`, `lib/admin/briefing/{model,load,email,send}.ts`, `app/briefing-actions.ts`,
  `components/admin/{briefing-settings-card,today/briefing-card}.tsx`, `lib/email.ts` (`sendBriefingEmail`), migrace 176.
- Findings: žádný. Route bez Bearer `MORNING_BRIEF_SECRET`/`CRON_SECRET` vrací 401 (test), porovnání `timingSafeEqual`.
  Akce vypínače má `requireAuth` a Zod (`z.enum`, `z.boolean`). SQL jen tagged template s parametry. V e-mailu jde každý
  cizí text přes `escapeHtml`, odkaz na Meet přes `safeHttpUrl`; žádné `dangerouslySetInnerHTML`. Příjemce jen `ADMIN_EMAIL`,
  bez telefonů a e-mailů klientů. Žádný nový `NEXT_PUBLIC_` ani skript třetí strany, CSP beze změny.
- Fixed: nic. Rozhodnutí DECISIONS #085, stav STATE.md → Aplikace.
- Left open: `MORNING_BRIEF_SECRET` do Vercelu a Vault a registrace pg_cron v RP02.

## 2026-12-10 — web-security-review: podklady ke schůzce (RP02, R-191)

- Scope: `lib/admin/meetings/{prep,prep-model,prep-email,prep-send}.ts`, `app/meeting-actions.ts` (`getMeetingPrep`),
  `app/dashboard/schuzky/[id]/podklady/page.tsx`, `components/admin/meetings/{prep-view,prep-section}.tsx`,
  `components/admin/{print-button,admin-shell,briefing-settings-card}.tsx`, `app/api/cron/meeting-reminders/route.ts`, migrace 177.
- Findings: žádný. Stránka `requireAdminPage` + UUID, akce `requireAuth` + UUID; všechny dotazy parametrizované (jediný parametr id
  schůzky, výřezy SQL jsou konstanty v kódu); React escapuje, žádné `dangerouslySetInnerHTML`; e-mail jen `ADMIN_EMAIL`, jen
  `escapeHtml`/`safeHttpUrl`, test hlídá, že nenese telefon ani e-mail klienta a odmítne `javascript:` odkaz. Bez nové routy,
  závislosti ani `NEXT_PUBLIC_`; CSP beze změny.
- Fixed: nic. Rozhodnutí DECISIONS #086, stav STATE.md → Aplikace.
- Left open: migrace 177 na produkci; `MORNING_BRIEF_SECRET` a pg_cron z RP01.


## 2026-12-12 — web-security-review: připomínka splatnosti faktury (R-194)

- Scope: `app/api/cron/invoice-reminders/route.ts`, `app/dashboard/finance/{reminder-actions.ts,RemindersSection.tsx,page.tsx}`,
  `lib/admin/invoice-reminders/{model,store,send}.ts`, `components/admin/invoices/reminders/`, `lib/admin/email-deliveries.ts`
  (`notifyUndeliveredReminder`), migrace 180, `vercel.json`, `next.config.mjs`.
- Findings: žádný. Cron jen Bearer `CRON_SECRET` (konstantní porovnání, bez klíče 401); akce `requireAuth` + Zod (UUID, boolean,
  šablona s délkami a jedním řádkem předmětu); všechny dotazy parametrizované; příjemce jen z databáze (e-mail faktury, jinak
  zakázky) a regex bez bílých znaků, takže žádná hlavička navíc; text prostý, escapuje `buildPlainLayout`; React escapuje,
  žádné `dangerouslySetInnerHTML`; do `invoice_reminders.error` jdou jen pevné české věty, ne text výjimky. Bez nové veřejné
  routy, závislosti ani `NEXT_PUBLIC_`; CSP beze změny.
- Fixed: nic. Rozhodnutí DECISIONS #089 (první e-mail klientovi bez kliknutí, přijaté riziko zbytečné připomínky).
- Left open: nic; migrace 180 i nasazení na produkci 2026-12-12 (`0818fc1`). `web-security-audit` po nasazení neběžel.

## 2026-12-14 — web-security-review: síť kontaktů (R-199)
- Scope: migrace 185 (`contact_addresses`, trigger, `contacts_remember_address`, přepsaná `admin_erase_contact`),
  `lib/admin/{contact-network,project-contact}.ts`, akce `findContacts`, `forgetAddress`, `restoreAddress`, ⌘K, našeptávač ve formulářích.
- Checked: všechny akce `requireAuth` a Zod (UUID, délky, výčet druhu, ISO čas); SQL jen parametry, složené části (`root`,
  `addrMatch`, `FOLD`, `DIGITS`) jsou pevný kód zapsaný v REVIEWED `sql-guard`; LIKE přes `likeContains`/`likePrefix`.
  Neověřený vstup z webu (R-158) adresu ke kontaktu nepřipíše (test). Nová tabulka osobních údajů je v exportu (`vsechny_adresy`)
  i ve výmazu; výmaz nebere adresu, kterou má i jiný kontakt (test), a adresy se mažou kaskádou i retencí. Práva `admin_app`
  v migraci. Výsledky našeptávače a ⌘K nesou jen jméno, firmu, e-mail, telefon a stav, React escapuje. Bez nové veřejné routy,
  závislosti, `NEXT_PUBLIC_` ani změny CSP.
- Fixed: nic. Left open: migrace 185 a nasazení; `web-security-audit` po nasazení.


## 2026-12-17 — přesun databáze z Neonu do Supabase (R-200)
- Scope: výpadek (Neon Free 402) a přesun všech dat do Supabase `zakaziq`; DECISIONS #090.
- Checked: TLS ověřený proti CA Supabase (pooler 5432 i 6543); po obnově `anon`/`authenticated` 0 tabulek a 0 funkcí v `public`, `ws`, `portal`
  (práva PUBLIC převedená na tři role aplikace); role `admin_app`, `ws_app`, `portal_app` bez BYPASSRLS, `ws_app`/`portal_app` do `public` nevidí;
  porovnání s Neonem 0 rozdílů; Supabase security advisor bez chyby (varování: 32 funkcí bez `search_path` jako v Neonu, `pg_net` v `public`,
  vypnutá kontrola uniklých hesel). Hesla rolí nově vygenerovaná, ve Vercelu jako sensitive, nikde nevypsaná. Heslo `postgres` resetoval Kryštof,
  leží jen v ignorovaném `.env.presun.local` worktree.
- Fixed: výpadek. Left open: vlastní denní záloha, proměnné integrace `POSTGRES_*` ve Vercelu se starým heslem (nepoužívané), smazat Neon
  po týdnu, `.migrace/` (dump s osobními údaji) smazat, až bude záloha jinde.
## 2026-12-12 — web-security-review: rozbor schůzek ve Voice (R-204)

- Scope: `lib/admin/voice/{meeting-analysis,meeting-overview,meeting-overview-load,meeting-analysis-prompt,meetings,meeting-transcript,queries}.ts`,
  `components/admin/voice/{meeting-analysis,meetings-overview,meetings}.tsx`, `app/dashboard/{voice,schuzky}/page.tsx`.
- Findings: žádný. Obě stránky `requireAdminPage`; `?tab=` i `?obdobi=` jen z pevného seznamu (`isMeetingPeriod`), jinak výchozí.
  Dotazy jen tagged template s parametry (okamžik začátku období, strop 80 jako konstanta). Přepis, otázky klienta a slova
  vykresluje React jako text, žádné `dangerouslySetInnerHTML`. „Zkopírovat pro Claude" nic nevolá; přepis jde přes `frame`,
  název, jméno kontaktu a slova přes `cleanForPrompt`, s `UNTRUSTED_RULE`. API pro Mac rozbor nenese (`withAnalysis` jen v adminu).
  Bez nové routy, migrace, závislosti, env ani `NEXT_PUBLIC_`; CSP beze změny.
- Fixed: nic.
- Left open: nic bezpečnostního; průchod naostro v Otevřených problémech paměti.

## 2026-12-12 — web-security-review: přepis schůzek, nahrávka u schůzky, shrnutí klientovi (R-196)

- Scope: `lib/admin/voice/{meeting-context,stt,meeting-turn,meeting-transcript,meetings,meeting-summary,meeting-send,meeting-auto}.ts`,
  `lib/admin/meetings/{recordings,service}.ts`, `app/meeting-actions.ts` (`linkRecordingsByCalendar`, `undoLinkRecordings`),
  `app/api/public/voice/meetings/[id]/{turns,finish,summary}/route.ts`, `app/api/voice/meetings/[id]/send/route.ts`,
  `components/admin/meetings/{recording-send,meeting-panel,recording-meeting}.tsx`, `app/dashboard/schuzky/page.tsx`.
- Findings: žádný zneužitelný. Akce `requireAuth` + Zod (UUID, nejvýš 500 položek); `finish` přiřazuje až po ověření, že nahrávka patří
  zařízení; SQL parametrizované, jediný výřez `= ANY($1::uuid[])` je pevný text (REVIEWED v `sql-guard`); nápověda pro přepis
  `stripHidden` + `stripControlChars`, kontext shrnutí přes `cleanForPrompt` (`prompt-guard` prošel); úvod shrnutí React escapuje,
  žádné `dangerouslySetInnerHTML`; `send` dál za přihlášením a shodným `Origin`, příjemce přes Zod. Bez nové routy, závislosti
  ani `NEXT_PUBLIC_`; CSP beze změny.
- Fixed: `undoLinkRecordings` vyhodil chybu databáze do UI, teď vrací českou hlášku (`Result` bez throw).
- Accepted: zvuk schůzek hlavně u OpenAI místo Groq se Zero Data Retention (DECISIONS #095).

## 2026-12-23 — web-security-review: Tým TM01, role team_app a pozvánky (R-214)

- Scope: `migrations/195_tym.sql`, `scripts/team-{create-role.js,grants.sql}`, `lib/team/{db,invite}.ts`, `lib/admin/team/{model,service,invite-email}.ts`,
  `app/team-actions.ts`, `app/dashboard/tym/page.tsx`, `components/admin/team/*`, `lib/supabase/signup-hook.ts` (pozvánka do týmu),
  fronta odkladu (druh `team_invite`).
- Findings: žádný zneužitelný. Akce `requireAuth` + Zod; SQL jen parametry (jediný `format('%I')` v migraci nad pevným seznamem);
  e-mail escapuje jméno a odkaz, odkaz jen https (nebo localhost); kód pozvánky v DB jen jako HMAC, ve frontě zašifrovaný; admin
  e-mail pozvat nejde. Test `tym-oddeleni` (19): `team_app` nečte `public` ani tabulky `team` (42501), `anon`/`authenticated`
  funkce nespustí, člověk A nevidí zakázku B, vypnutý a přeřazený nevidí nic, žádná funkce nevrací peníze, pozvánka jen se stejným
  e-mailem a jen jednou. Bez nové veřejné routy a bez `NEXT_PUBLIC_`; CSP beze změny.
- Fixed: —
- Accepted: token vypnutého člověka žije do vypršení, databáze nic nevrátí (DECISIONS #105).
- Left open: stránky `/tym` a přihlášení s povinným druhým faktorem (TM02); migrace 195 a role `team_app` nikde neaplikované.

## 2026-12-23 — web-security-review: Tým TM03, chat s klientem jménem (R-214)

- Scope: `migrations/197_tym_chat.sql`, `scripts/{team,portal}-grants.sql`, `lib/team/{chat,unanswered}.ts`, `lib/chat/{map,types}.ts`, `lib/portal/chat.ts`,
  `lib/admin/chat.ts` (`notifyNewMessage`, jméno člověka), `app/api/tym/{zpravy,zpravy/stav,prilohy/[id],transcribe}`, `app/api/klient/tym-foto/[id]`,
  `app/tym/{zpravy,upozorneni}`, `components/chat/{chat-thread,thread-list}.tsx`, `components/team/team-shell.tsx`, `next.config.mjs` (Permissions-Policy, noindex).
- Findings: žádný zneužitelný. Odeslání stejný původ + `getTeamContext()` + Zod + limit; databáze znovu ověří přidělení, druh zprávy, limity a složku přílohy;
  soubor podle bajtů. SQL jen parametry (kontrola 24 h je pevný text). Text zpráv, jména a upozornění React escapuje, odkazy ve zprávách jen http(s)
  (`splitLinks`), odkaz upozornění jen `/tym/…`. E-mail klientovi escapuje jméno člověka v podpisu. Test `tym-chat` (16): `team_app` nečte tabulky zpráv
  ani upozornění, `anon`/`authenticated` nic nespustí, cizí zakázka a cizí příloha nic, vypnutý nic, po přeřazení starý nic a nový celou historii,
  žádná funkce `team.*` nevrací peníze, fotku dostane jen klient, kterému člověk psal.
- Fixed: migrace výslovně odebírá `anon` a `authenticated` i u `portal_thread_claim_notify` (Supabase dává výchozí právo na nové funkce).
- Accepted: částka napsaná v textu zprávy (DECISIONS #107).
- Left open: migrace 197 nikde neaplikovaná, chat naostro neprošel.

## 2026-12-24 — web-security-review: Tým TM08b, volno člověka a konzultace z /klient (R-214, D-T14)
- Rozsah: migrace 206 (volno a volné časy podle člověka, `consultation_owner`, rezervace, přesun, hlídače kolizí, `team.*_availability`, `team.set_consultation_meet`, `portal.free_consultation_slots_for`, `portal.team_consultation_slots`), `lib/admin/consultations.ts`, `lib/team/{availability,meetings}.ts`, `app/tym/volno/actions.ts`, `/klient` (volné časy podle zakázky), Kryštofovy připomínky, Dnes, ranní přehled a kalendář.
- Ověřeno: nové funkce bez práv pro PUBLIC, anon a authenticated; `team_app` dál bez přístupu k tabulkám (`client_availability` 42501); klient vidí jen začátky a konce časů svých zakázek (cizí zakázka P0002); id člověka pro Google jen z rezervace v databázi; admin konzultaci týmu nezmění (42501 z hlídače 202); odkaz na Meet jen `https://meet.google.com/…`; zvonek týmu jen s pevnou cestou `/tym/kalendar`. Test `tym-volno` (8), celá sada 3729 prošlo, `tsc`, `npm run build:check`.
- Nález: žádný. Rozhodnutí v DECISIONS #112.
- Nasazení 2026-12-24 (souhlas Kryštofa): migrace 206 na testovacím Neonu a na produkci (běhoun s připojením vlastníka, v `schema_migrations`); na produkci ověřeno čtením, že nové funkce nemají anon ani authenticated a `portal_app` a `team_app` mají jen svoje. Zbývá ostrý průchod se skutečným Googlem člověka.

## 2026-12-28 — web-security-review: souhlas s obchodními e-maily (R-220)
- Rozsah: migrace 214 `mailing_consents`, `lib/admin/mailing/{consents,people,store,send}.ts`, `app/mailing-consent-actions.ts`, `components/admin/mailing/consent.tsx`, výmaz a export kontaktu.
- Ověřeno: všechny akce začínají `requireAuth()`, vstup přes Zod s délkami, SQL jen parametry (`sql-guard`), text souhlasu se vykresluje jako text, do logu jde jen kód chyby. Veřejný vstup žádný nepřibyl. `anon` a `authenticated` mají práva na tabulku odebraná. Bez tabulky se neposílá nic.
- Nález: žádný. Rozhodnutí v DECISIONS #118. Migrace 214 nikde neaplikovaná.
