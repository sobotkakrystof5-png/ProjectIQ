# Správa webů — plán

> Oblast SW z [ROZVOJ-PLAN.md](ROZVOJ-PLAN.md). Sezení SW01–SW05, prompty `new - area of zakaziq/prompty/rozvoj/SW0x-*.md`.
> Větev `admin/sprava-webu`, worktree `.claude/worktrees/sprava-webu`.

## 1. Co stavíme a co bude vidět

V menu pod **Zakázky** nová položka **Správa** (mezi Zakázky a Dokončené). Jsou v ní **weby, o které se starám**, oddělené
od rozpracovaných i dokončených zakázek:

- **Výpis:** karta na web — klient, adresa webu, tarif (999 Kč/měsíc), stav webu (běží / nedostupný), SSL do, doména do,
  PageSpeed mobil, práce tento měsíc proti tarifu (např. „1 ze 2 článků“), poslední zpráva klientovi, zaplaceno za měsíc.
  Filtr podle stavu a hledání podle klienta.
- **Detail webu** `/dashboard/sprava/[id]`: hlavička s klientem (odkaz na kontakt, klientský prostor, zakázku, ze které web vznikl),
  záložky **Přehled** (stav, grafy), **Deník prací** (co jsem udělal, s časem a typem), **Zprávy** (měsíční zprávy), **Platby** (faktury správy).
- **Kontakt:** na kartě kontaktu sekce „Weby ve správě“, takže klienta najdu z obou stran.
- **Hlídání:** web se kontroluje každých 15 minut; když dvakrát po sobě neodpoví, přijde upozornění a SMS. SSL a doména se kontrolují
  denně, varování 30 a 7 dní předem. PageSpeed jednou týdně.
- **Měsíční zpráva pro klienta:** 1. den v měsíci se připraví koncept (dostupnost, výpadky, rychlost, poptávky z webu, co jsme udělali).
  Kryštof ho zkontroluje, doplní a pošle jedním klepnutím. Klient ho vidí v klientském prostoru nebo přes odkaz.

Správa tak ukazuje, za co klient platí, a podporuje prodej tarifu 999 Kč (NABIDKY-PLAN.md:125).

## 2. Rozhodnutí (potvrzeno 2026-12-21 → R-210; D-SW6 a D-SW7 → R-211; D-SW8 → R-212; D-SW9 a D-SW11 → R-213)

| # | Návrh | Proč |
|---|---|---|
| D-SW1 | Web ve správě je **vlastní záznam** `managed_sites`, ne stav zakázky. Vazba na zakázku je volitelná (i web, který jsem nestavěl) a na kontakt povinná | Správa běží roky po zakázce; jedna zakázka může mít víc webů |
| D-SW2 | Položka menu **Správa** v Zakázkách mezi Zakázky a Dokončené; na kontaktu sekce Weby ve správě | Přesně podle zadání |
| D-SW3 | Web do správy přijde: (a) tlačítkem **Převést do správy** u zakázky (předvyplní adresu `project_url`, kontakt, cenu), (b) ručně, (c) z nabídky se správou (NZ, stav „čeká na spuštění“) | Tři cesty, žádná se nepíše dvakrát |
| D-SW4 | Stavy webu: `pending` (čeká na spuštění), `active`, `paused`, `ended`. Hlídání a zprávy jen u `active` | Jednoduché a čitelné |
| D-SW5 | Platba: web ve správě má vazbu na `invoice_recurring` (999 Kč, den v měsíci). Převod do správy ji nabídne vytvořit. U webu volba **měsíčně, nebo ročně předem** (roční = jednou za rok 12 × cena, v měsíci začátku správy; migrace 192 přidala `every_months`, `month_of_year`) | Opakované faktury už jsou (R-117), koncepty ke schválení |
| D-SW6 | Hlídání dostupnosti každých **15 min** přes `pg_cron` (Hobby cron jen 1× denně), upozornění po **2 neúspěších po sobě**, SMS max **1 na web za den**, zpráva o obnovení | Méně falešných poplachů, nízká cena SMS |
| D-SW7 | SSL přes TLS spojení, doména přes **RDAP** (`.cz` z rdap.nic.cz, ostatní přes IANA bootstrap), denně | Zdarma, bez nové služby |
| D-SW8 | PageSpeed jednou týdně mobil + počítač, klíč `PAGESPEED_API_KEY` (D-Z7 z `plans/zbyvajici-funkce.md`) | Navazuje na plánované Z8 |
| D-SW9 | Měsíční zpráva = **koncept**, nic neodchází samo (R-169). Odeslání e-mailem s odkazem; klient s prostorem ji vidí v `/klient/sprava`, bez prostoru přes odkaz s tokenem `/zprava/<token>` (noindex) | Nic klientovi samo; funguje i bez prostoru |
| D-SW10 | Deník prací: typ (úprava, článek, aktualizace, záloha, jiné), věta, minuty, datum, viditelné klientovi ano/ne. Tarif podle R-207: **hodina úprav** (minuty všeho kromě článků) a **až 4 články** měsíčně, obojí jde u webu změnit | Zpráva má „co jsme udělali“ a hlídá se rozsah tarifu |
| D-SW11 | SW pokrývá admin část Z8/KP25 (dostupnost a PageSpeed). Karta „Web běží“ v klientském prostoru jde v SW04. Web push z Z8 zůstává mimo | Jedna věc se nestaví dvakrát |
| D-SW12 | Retence: výsledky kontrol 13 měsíců (kvůli ročnímu srovnání), zprávy a deník jako zakázka (R-076) | Data o dostupnosti nejsou osobní, ale nemají růst donekonečna |

## 3. Dnešní stav (průzkum 2026-12-09)

- **Menu:** `lib/admin-nav.ts` skupina Práce: Zakázky `:43` (`also`, `patterns`), Dokončené `:45`; typ položky `:19-25`, mobilní záložky `:108`.
- **Výpisy:** `app/dashboard/zakazky/page.tsx` → `<ProjectsList scope="active">`, `dokoncene/page.tsx` → `scope="finished"`;
  `components/admin/projects-list.tsx:52` (`SCREENS[scope]`, `loadProjectsScreen` `:68`), `lib/admin/projects.ts:20-37`
  (`ProjectScope`, `SCOPE_SQL`, `SCOPE_STATUSES`). Správa ale **nebude třetí scope zakázek** (D-SW1), jen převezme vzhled výpisu.
- **Zakázka:** `projects.project_url` (005:4), stavy `new|in_progress|review|done|paid` (102:127), `closed_at`. Správa na zakázce není;
  na nabídce `offer_proposals.chosen_management`, `management_monthly` (142:47,68).
- **Poptávky z webu klienta:** `project_web_keys`, `project_web_events` (126:16,50), měsíční počty `portal.web_lead_months()`
  (`lib/portal/web-leads.ts:10`) — vstup do měsíční zprávy.
- **Snímek webu:** `lib/project-media/snapshot.ts` (puppeteer, SSRF stráž `./url-guard`: `assertPublicHttpsUrl`, pinning IP) — stráž použít i pro kontroly.
- **Opakované faktury:** `invoice_recurring` (117:24, `project_id`, `items`, `day_of_month`, `active`), `prepareRecurringDrafts()`
  (`lib/admin/invoice-drafts.ts:348`, z cronu `send-reminders:94`), `saveRecurring` `:426`, `setRecurringActive` `:464`.
- **Klientský prostor:** vzor stránky `app/klient/faktury/page.tsx` (`requireClient`, `portalDb({clientId}).batch`, úzké funkce `portal.*`),
  `ClientShell`, `ClientPageHeader`.
- **Minutový spouštěč:** `app/api/cron/meeting-reminders/route.ts:11-25` (pg_cron + pg_net, `verifyBearerApiKey`, secret i ve Vault). SQL jobu
  není v migracích, popis `docs/admin/AGENTS-ADMIN.md:497`.
- **SMS:** `lib/admin/sms.ts` (Odorik). **Upozornění:** `createNotification`.
- **Z8/KP25:** `plans/zbyvajici-funkce.md:243-257`, `docs/klientsky-prostor/TRETI-VLNA-FAZE.md:240-253` — nezačato.

## 4. Datový model (migrace číslo ověř; SW01, SW02, SW04)

**SW01**
- `managed_sites`: `id`, `contact_id` (NOT NULL, FK `contacts`), `project_id` NULL (FK `projects` ON DELETE SET NULL), `name`, `url` (https),
  `domain` (odvozená, uložená), `status` (D-SW4), `monthly_price numeric(12,2)` (výchozí 999), `billing` (`monthly`|`yearly`), `included_minutes int` (výchozí 60), `included_articles int` (výchozí 4),
  `started_on`, `ended_on`, `invoice_recurring_id` NULL, `offer_proposal_id` NULL, `note`, `report_email` NULL (jinak e-mail kontaktu), `created_at`, `updated_at`.
  UNIQUE (`domain`) kde `status <> 'ended'`.
- `site_work_log`: `id`, `site_id`, `done_on`, `kind` (D-SW10), `text`, `minutes`, `visible_to_client bool`, `created_at`.

**SW02**
- `site_checks`: `id`, `site_id`, `checked_at`, `kind` (`uptime`|`ssl`|`domain`|`pagespeed`), `ok bool`, `status_code`, `ms`, `detail jsonb`
  (SSL do, doména do, skóre). Index (`site_id`, `kind`, `checked_at desc`).
- `site_incidents`: `id`, `site_id`, `started_at`, `ended_at`, `cause`, `notified_at`, `sms_sent_at`.
- Na `managed_sites`: `last_ok_at`, `last_fail_at`, `consecutive_fails int`, `ssl_valid_to`, `domain_valid_to`, `last_pagespeed jsonb`.

**SW04**
- `site_reports`: `id`, `site_id`, `period` (`YYYY-MM`), `status` (`draft`|`sent`), `data jsonb` (zmrazená čísla), `intro text` (Kryštofův text),
  `token_hash` (pro `/zprava/<token>`), `sent_at`, `sent_to`. UNIQUE (`site_id`, `period`).
- Funkce `portal.site_reports_for(member)` pro klientský prostor (vzor `portal.web_lead_months`), práva `portal_app`.

Všechno: práva `admin_app`, katalog tabulek v `docs/admin/AGENTS-ADMIN.md`, retence D-SW12 v `client-retention`, výmaz kontaktu
(`lib/admin/contact-gdpr.ts`) zahrne weby, deník a zprávy.

## 5. Služby

- `lib/admin/sites/` — `model.ts` (stavy, odvození domény, tarif), `queries.ts` (výpis a detail jednou dávkou), `service.ts`
  (založit, převést ze zakázky, změnit stav, deník, vazba na `invoice_recurring`), `checks.ts` (SW02–SW03), `reports.ts` (SW04).
- Kontroly: `fetch` s `redirect: 'manual'` a časovým limitem 10 s přes SSRF stráž; HEAD a při 405 GET; za „běží“ se považuje 2xx/3xx.
  TLS přes `node:tls` (`getPeerCertificate().valid_to`), RDAP `fetch` JSON (`events[eventAction=expiration]`).
- Route `app/api/cron/sprava-kontrola/route.ts` — každých 15 min z `pg_cron`, `verifyBearerApiKey(req,'SITE_CHECKS_SECRET')`; v jednom běhu
  dostupnost všech `active` webů (souběžně max 5), jednou denně SSL a doména, jednou týdně PageSpeed. Musí se vejít do `maxDuration` (60 s);
  při víc webech dávky po částech podle `last_checked`.

## 6. Rozhraní

- `app/dashboard/sprava/page.tsx` (výpis), `app/dashboard/sprava/[id]/page.tsx` (detail se záložkami), `app/dashboard/sprava/novy/page.tsx`.
- `components/admin/sites/` — karta webu, stavový štítek (tón podle R-091/R-103: výpadek `danger`, SSL < 7 dní `signal`), graf dostupnosti
  a PageSpeed jednoduchým SVG (bez nové knihovny), deník prací, editor zprávy s náhledem.
- Detail zakázky: tlačítko **Převést do správy** (u dokončených i rozpracovaných se zadaným `project_url`).
- Karta kontaktu: sekce **Weby ve správě**.
- Dnes: řádek jen při problému („Web X nedostupný 40 min“, „SSL u Y končí za 5 dní“, „3 zprávy čekají na odeslání“).
- Klientský prostor (SW04): `app/klient/sprava/page.tsx` — „Web běží“, dostupnost za měsíc, zprávy. Veřejná `app/zprava/[token]/page.tsx`.

## 7. Sezení

### SW01 — model, sekce Správa a detail klienta
**Skilly:** `zakaziq-memory`, `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`.
**Rozsah:** potvrdit D-SW1–D-SW5, D-SW10, D-SW12 → R-xxx; migrace SW01; `lib/admin/sites/{model,queries,service}.ts`; menu; výpis, detail
(Přehled bez grafů, Deník prací, Platby), nový web, Převést do správy, sekce na kontaktu, vazba na `invoice_recurring`; napojení NZ
(nabídka se správou → `pending`), pokud je NZ01 sloučené, jinak bod do Otevřených problémů.
**Testy:** převod ze zakázky (předvyplnění, unikát domény), ruční založení, stavy, deník a počítání článků v tarifu, opakovaná faktura vznikne
a vypne se s ukončením správy, výpis jedním kolem, GDPR výmaz kontaktu smaže web a deník; migrace dvakrát.
**Ověření:** dočasná stránka 390/768/1280/1440 px.
**Hotovo, když:** testy, `tsc`, `npm test`, `npm run build:check` prošly.

### SW02 — hlídání dostupnosti, SSL a domény
**Skilly:** `zakaziq-memory`, `zakaziq-workspace-backend`, `web-security-review`.
**Rozsah:** potvrdit D-SW6, D-SW7 → R-xxx; migrace SW02; `checks.ts` (uptime, SSL, RDAP); route a postup registrace `pg_cron` (registrace sama až v SW05
se souhlasem); incidenty, upozornění a SMS podle D-SW6; štítky ve výpisu a v detailu; řádek na Dnes.
**Testy:** podvržený `fetch`/TLS/RDAP: 2 neúspěchy → 1 incident, 1 upozornění, 1 SMS; třetí neúspěch nic dalšího; obnovení uzavře incident;
SSRF (localhost, privátní IP, přesměrování na privátní adresu) odmítnuto; časový limit; route 401; dávky se vejdou do limitu.
**Hotovo, když:** testy, `tsc`, `npm test`, `npm run build:check` prošly; zápis do `.claude/security/` (nové odchozí požadavky na cizí adresy).

### SW03 — PageSpeed, poptávky z webu a grafy
**Skilly:** `zakaziq-memory`, `zakaziq-design-dilky`, `web-security-review`.
**Rozsah:** potvrdit D-SW8; PageSpeed jednou týdně (mobil + počítač, skóre a LCP/CLS/INP), `PAGESPEED_API_KEY` do `.env.example` a reference;
poptávky z webu (`project_web_events` přes zakázku webu) do Přehledu; grafy dostupnosti (30/90 dní) a PageSpeed (12 týdnů) v detailu.
**Testy:** zpracování odpovědi PSI (podvržená), týdenní rytmus, bez klíče se PageSpeed přeskočí bez chyby, výpočet dostupnosti v % z kontrol.
**Hotovo, když:** testy a build prošly; grafy ověřené na dočasné stránce v obou tématech.

### SW04 — měsíční zpráva pro klienta
**Skilly:** `zakaziq-memory`, `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `humanize-text-cs`, `web-security-review`.
**Rozsah:** potvrdit D-SW9, D-SW11 → R-xxx; migrace SW04; `reports.ts` (koncept 1. den v měsíci ze `send-reminders`, zmrazená čísla);
editor a náhled v detailu (Zprávy), **Poslat** (e-mail `sendBrandedEmail` s odkazem, Zpět 15 s), hromadně „Poslat všechny připravené“;
`/zprava/<token>` (hash tokenu, noindex, CSP beze změny); `/klient/sprava` + `portal.site_reports_for`; e-mailový text přes `humanize-text-cs`.
**Testy:** koncept vznikne jednou za měsíc, čísla se po odeslání nemění, token neuhodnutelný a po ukončení správy 404, klient vidí jen své weby
(test oddělení klientů nad PGlite), nic neodejde bez klepnutí.
**Hotovo, když:** testy a build prošly; zápis do `.claude/security/` (nová veřejná stránka s tokenem, nová funkce `portal`).

### SW05 — nasazení a ostrý průchod
**Skilly:** `zakaziq-memory`, `web-security-review`, `web-security-audit`.
**Rozsah (se souhlasem Kryštofa):** migrace SW01–SW04 na produkci, práva `admin_app` a `portal_app`, env `SITE_CHECKS_SECRET` a `PAGESPEED_API_KEY`
do Vercelu, registrace `pg_cron` jobu `zakaziq-sprava-kontrola` (*/15), push; průchod: převést jednu skutečnou zakázku do správy, vypnout
zkušební web (nebo neexistující subdoména) → upozornění a SMS, obnovit, vygenerovat zprávu ručně, poslat na vlastní e-mail, otevřít odkaz
a `/klient/sprava`; 390 a 1280 px.
**Hotovo, když:** oddíl 10 splněný a zapsaný v oddílu 9.

## 8. Rizika

| Riziko | Pojistka |
|---|---|
| Falešné poplachy (krátký výpadek, pomalý hosting) | 2 neúspěchy po sobě, limit 10 s, SMS max 1/den |
| Kontrola jako SSRF | `assertPublicHttpsUrl` + pinning IP, žádné přesměrování na privátní adresy |
| Běh přes 60 s při víc webech | dávky podle `last_checked`, souběh 5 |
| Cena SMS (Odorik) | strop 1/web/den, vypínač u webu |
| Zpráva s chybnými čísly | koncept, Kryštof kontroluje, čísla se zmrazí při odeslání |
| `pg_cron` přestane volat | denní ranní přehled (RP) ukáže „kontrola webů neběžela X hodin“, pokud je RP hotové |

## 9. Stav sezení

| # | Stav | Datum | Poznámka |
|---|---|---|---|
| plán | hotovo | 2026-12-09 | tento dokument |
| SW01 | v kódu | 2026-12-21 | migrace 192 (neaplikovaná), Správa v menu, výpis, detail (Přehled, Deník prací, Platby), nový web a Převést do správy, karty u kontaktu a zakázky, roční pravidelná faktura, web z nabídky se správou (NZ) čeká na spuštění, GDPR; testy `sprava-webu` (16) a `admin-gdpr-kontakt` (+1), vzhled na dočasné stránce 390–1440 px. Adresa může chybět jen u čekajícího webu. Za přihlášením neověřeno |
| SW02 | v kódu | 2026-12-21 | migrace 193 (neaplikovaná), `checks.ts` (dostupnost s pinningem IP, SSL z TLS, doména z RDAP), `monitor.ts` (výpadek po 2 neúspěších, zvonek, SMS 1× za den, obnovení, varování 30 a 7 dní), route `/api/cron/sprava-kontrola` (`SITE_CHECKS_SECRET`), karta Hlídání se SMS přepínačem, štítky ve výpisu, karta na Dnes, retence 13 měsíců; test `sprava-hlidani` (12); pg_cron až v SW05 |
| SW03 | v kódu | 2026-12-21 | bez migrace; PageSpeed jednou týdně v hlídacím běhu (nejvýš 1 web, po chybě za den, bez klíče nic), karty Dostupnost 30/90 dní, Rychlost s grafem 12 týdnů a Poptávky z webu přes zakázku; test `sprava-pagespeed` (12); admin bez tmavého režimu, grafy ověřené ve světlém |
| SW04 | v kódu | 2026-12-22 | migrace 194 (neaplikovaná), koncept zprávy 1. den v měsíci ze `send-reminders` se zmrazenými čísly, detail › Zprávy (úvod, náhled, Poslat se Zpět 15 s přes frontu odkladu), Poslat všechny připravené, počet na Dnes, odkaz `/zprava/<token>` (otisk tokenu, noindex), `/klient/sprava` s kartou Web běží a zprávami, `portal.managed_sites_for` a `portal.site_reports_for`, GDPR export; odchylka: e-mail osobním dopisem `sendPlainEmailWithId` místo `sendBrandedEmail`; test `sprava-zpravy` (10); vzhled na dočasné stránce 390 a 1280 px, za přihlášením neověřené |
| SW05 | rozpracované | 2026-12-22 | migrace 192–194 na produkci, `SITE_CHECKS_SECRET` (Vercel, Klíčenka, Vault), pg_cron `zakaziq-sprava-kontrola` běží (první běh 200), kód na produkci (`29cd2ac`); zbývá `PAGESPEED_API_KEY` a ostrý průchod za přihlášením |

## 10. Hotovo celé, když

- V Zakázkách je Správa se všemi weby, u každého klient, stav, SSL, doména, PageSpeed a práce v měsíci.
- Z detailu webu se proklikám na kontakt a zpět; na kontaktu vidím jeho weby.
- Vypnutý web do 30 min ohlásí upozornění a SMS, po obnovení přijde zpráva.
- 1. den v měsíci čekají koncepty zpráv, pošlu je jedním klepnutím a klient je vidí v prostoru nebo přes odkaz.
- Opakovaná faktura 999 Kč chodí jako koncept ke schválení.

## 11. Mimo rozsah

Web push, správa obsahu webů z adminu (WordPress, CMS), automatické zálohy webů, hosting webů, SEO pozice (vyhledávací dotazy),
Google Business Profile, správa více tarifů než jednoho.
