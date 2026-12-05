# Cold calling — celý plán včetně sezení

> Souhrnná kopie z větve `admin/cold-calling` (worktree `.claude/worktrees/cold-calling`), 2026-12-04.
> Zdroj pravdy je `docs/admin/COLDCALLING-PLAN.md` a prompty `new - area of zakaziq/prompty/cold-calling/` na té větvi. Rozhodnutí R-179.

---


> Zdroj pravdy pro sezení **CC01–CC06** (prompty `new - area of zakaziq/prompty/cold-calling/`).
> Rozhodnutí **R-179** (`memory/rozhodnuti.md`). Vznikl 2026-12-04 z průzkumu kódu a odpovědí Kryštofa.
> Stav sezení se zapisuje do oddílu 12 po každém sezení. Oddíl 13 jsou otázky, o kterých se ještě bavíme.

---

## 1. Co stavíme jednou větou a co bude vidět

**Jednou větou:** v adminu je nová sekce **Cold calling**, kam nahraju seznam firem, obvolám je jednu po druhé,
každý hovor zapíšu jedním klikem, schůzku domluvím přes náš kalendář s Google Meet a v přehledu vidím,
kolik hovorů vede ke schůzce, ke klientovi a které obory fungují.

Co Kryštof uvidí:

- **Přehled** (výchozí pohled): čísla za 7 / 30 / 90 dní, trychtýř od hovoru ke klientovi, tabulka oborů
  se značkou *funguje / nefunguje*, nejlepší čas na volání, vývoj po týdnech, srovnání s AI asistentem.
- **Volat:** jedna firma na obrazovce, velké tlačítko Zavolat (`tel:`), výsledek jedním klikem, poznámka,
  příští termín, „Domluvit schůzku" a hned další firma. Klávesové zkratky, Zpět u každého výsledku.
- **Firmy:** výpis všech obvolávaných firem s filtry (obor, seznam, stav, volající), detail v pravém panelu
  s historií hovorů a doplněním údajů (ARES podle IČO).
- **Importy:** nahrané seznamy a nový import (CSV nebo vložení tabulky z Excelu / Google Sheets).
- Kdo je **warm** nebo má **schůzku**, objeví se v Hovorech a v Kontaktech. Ostatní tam nejsou.

---

## 2. Rozhodnutí (Kryštof 2026-12-04, zapsáno jako R-179)

| # | Rozhodnutí |
|---|---|
| D-C1 | **Samostatná sekce, oddělená od Hovorů.** Hovory jsou teplé kontakty, kterým má Kryštof zavolat. Obvolávaná firma se do Hovorů a do Kontaktů dostane až ve chvíli, kdy je *warm* nebo má domluvenou schůzku. |
| D-C2 | **Import:** CSV (středník, čárka, tabulátor; UTF-8 i Windows-1250) a vložení tabulky zkopírované z Excelu nebo Google Sheets. Soubor `.xlsx` ne: znamenal by novou závislost. |
| D-C3 | **Volající:** zatím volá jen Kryštof, model je připravený na další obchodníky. Tabulka volajících, každý hovor nese, kdo volal, přehled jde filtrovat po lidech. Admin má dál jednoho přihlášeného uživatele (R-001), volající je jen štítek, ne účet. |
| D-C4 | **První verze má:** volací režim, celý trychtýř včetně proběhlých schůzek a klientů, nejlepší čas na volání a srovnání s AI asistentem. |
| D-C5 | **Jeden řádek na každý pokus o hovor** (`cold_calls`) je zdroj všech čísel. Stav firmy je jen odvozený snímek pro frontu. |
| D-C6 | **Schůzka jen přes službu `lib/admin/meetings/`** (R-177): Meet, pozvánka se Zpět, `.ics`, připomínky, potvrzení účasti. Nový zdroj `cold` a kontext `cold{leadId}`. |
| D-C7 | **Výsledek schůzky drží cold lead, ne kalendář.** Zrušení schůzky řádek v kalendáři smaže, takže čísla by zmizela. Domluvení, termín a výsledek (proběhla / nepřišel / zrušena) se zapisují ke cold leadu. |
| D-C8 | **Data robota se jen čtou.** `outreach_leads` a `outreach_calls` patří Growth OS (snímky podle `external_id`). Lidské hovory se do nich nikdy nepíšou, srovnání s AI je jen čtení. |

Navazuje na R-176 (poptávka do Hovorů), R-177 (jednotné schůzky), R-141 (kontakt je zdroj e-mailu a telefonu),
R-112, R-118, R-120 (AI asistent), R-092 (dávky), R-081 a R-103 (Dílky v adminu).

---

## 3. Dnešní stav (průzkum 2026-12-04, `origin/main` po `eed4a27`)

- **Hovory** = `client_leads` (migrace 010, 017, 024, 051, 104): stav `cold|warm|hot|converted|lost|waiting`
  bez CHECK v DB, příští akce, `call_answered`, poznámky v `lead_notes`. **Není tam historie pokusů ani obor.**
  Akce `app/calls-actions.ts`, načítání `lib/admin/leads.ts` (`loadCallsScreen`), UI `components/LeadsTable.tsx`.
- **Kontakty** = `contacts` (104, 140): jeden člověk, jeden řádek, telefon E.164, unikátní telefon a e-mail.
  `ensureContact` (`lib/admin/contacts.ts`), `normalizePhone/normalizeEmail/nameKey` (`lib/contacts/normalize.ts`).
  **Obor nikde.**
- **AI asistent** = `outreach_leads` (114, 119: `industry`, `segment`, `source_batch`, `attempts`, `status` …)
  a `outreach_calls` (116: `result`, `industry`, `segment`, `called_at`, `duration_s`). Analýza po oborech
  `analyze()` v `lib/admin/outreach-analysis.ts`, přehled `loadOverview()` v `lib/admin/outreach-crm.ts`.
  Výsledky robota: `SOUHLAS, zavolat jindy, neslyšel, odmítl, položil, mlčky položil, NEVOLAT, nezvedl,
  záznamník, chyba, čeká`; „dovoláno" = vše kromě `nezvedl, záznamník, chyba, čeká`.
- **Schůzky** (R-177, na produkci od 2026-12-03): `lib/admin/meetings/` — `createMeeting`, `scheduleFromContext`
  (`entry.ts`, `MeetingContext`), `MeetingForm`, `MeetingButton`, `meeting_guests`. Zdroj
  `MEETING_SOURCES` + CHECK `calendar_events_source_check` (162, zakládá se jen když chybí).
  `cancelMeeting` maže řádek `calendar_events`. „Proběhla / nepřišel" nikde není, `attendance` je jen potvrzení předem.
- **Předání do Hovorů:** vzor `moveWebLeadToCalls` (`lib/admin/web-lead-handoff.ts`), `outreach_leads.client_lead_id`.
- **Import CSV v repu není.** Jen export `toCsv` (`lib/ws/csv.ts`, středník, BOM, ochrana proti vzorcům).
- **Grafy:** žádná knihovna; ruční `Stat` a `Bar` v `components/admin/ai-asistent/overview-view.tsx`,
  `RatioBar` ve Financích. Sdílená komponenta dlaždice chybí.
- **Navigace:** `lib/admin-nav.ts` (skupina Práce, za Hovory), ikony `components/admin/admin-icons.tsx`.
- **Výmaz kontaktu:** `lib/admin/contact-gdpr.ts` (`eraseContact`, `exportContactData`, `purgeContactRetention`), migrace 156.
- Server actions mají strop těla **1 MB** (Z4 F5); větší soubory jdou přes route handler.

---

## 4. Datový model (migrace 165+, číslo ověř `ls migrations`; 161 drží R-178, 162–164 jsou obsazené)

```
cold_callers   id, name, active, created_at                      -- seed „Kryštof"
cold_lists     id, name, default_industry, file_name, row_count, imported_count,
               skipped_count, caller_id, created_at
cold_leads     id, list_id, company, contact_name, phone (E.164), email, website, ico, city,
               industry (jak přišel), industry_key (normalizovaný), note,
               status, attempts, last_call_at, last_outcome, next_call_at,
               owner_caller_id, contact_id → contacts, client_lead_id → client_leads,
               meeting_booked_at, meeting_at, meeting_event_id, meeting_outcome, meeting_outcome_at,
               won_project_id → projects, created_at, updated_at
cold_calls     id, lead_id → cold_leads ON DELETE CASCADE, caller_id, called_at, outcome,
               note, industry_key (v době hovoru), duration_s NULL, calendar_event_id NULL,
               lead_before jsonb (pro Zpět), created_at
```

- **Stav firmy** (`cold_leads.status`, CHECK): `new` Nová · `no_answer` Nedovoláno · `callback` Zavolat znovu ·
  `warm` Warm · `meeting` Schůzka · `won` Klient · `not_interested` Nezájem · `bad_number` Špatné číslo ·
  `do_not_call` Nevolat · `gave_up` Vzdáno.
- **Výsledek hovoru** (`cold_calls.outcome`, CHECK): `no_answer` Nezvedl · `bad_number` Špatné číslo ·
  `not_interested` Nezájem · `callback` Zavolat znovu · `warm` Warm · `meeting` Schůzka · `do_not_call` Nevolat.
- **Výsledek schůzky** (`meeting_outcome`, CHECK): `held` Proběhla · `no_show` Nepřišel · `cancelled` Zrušena.
- Unikátní `phone` mezi firmami (partial index, `phone IS NOT NULL`); duplicity se při importu přeskočí.
- Indexy: `cold_leads (status, next_call_at)` pro frontu, `(industry_key)`, `(list_id)`;
  `cold_calls (called_at)`, `(lead_id, called_at DESC)`, `(caller_id, called_at)`.
- `calendar_events_source_check` **DROP + ADD** s hodnotou `cold` (idempotentně), `MEETING_SOURCES` + `'cold'`.
- `admin_app`: GRANT na nové tabulky (`scripts/admin-create-role.js` po migraci), RLS jako u ostatních tabulek adminu.
- Migrace aditivní, test v PGlite dvakrát po sobě.

### Přechody stavu po výsledku hovoru

| Výsledek | Nový stav | Příští hovor | Co se stane navíc |
|---|---|---|---|
| Nezvedl | `no_answer` | +2 pracovní dny (změnitelné) | po 5 pokusech nabídne „Vzdát" |
| Špatné číslo | `bad_number` | — | z fronty pryč |
| Nezájem | `not_interested` | — | z fronty pryč |
| Zavolat znovu | `callback` | povinný termín | — |
| Warm | `warm` | — | kontakt (`ensureContact`) + řádek v Hovorech (`warm`, příští akce zavolat, poznámka z hovorů) |
| Schůzka | `meeting` | — | `MeetingForm` s kontextem `cold`; služba založí kontakt, lead v Hovorech a Meet; ke cold leadu `meeting_*` |
| Nevolat | `do_not_call` | — | telefon se nikdy znovu neimportuje |

**Zpět** (toast 10 s): smaže řádek `cold_calls`, vrátí firmu podle `lead_before`. Lead v Hovorech, který tenhle
hovor založil, smaže taky; schůzku vrací `undoMeeting` služby.

### Přisouzení schůzky a klienta

- Schůzka domluvená v cold callingu se zapíše přímo (`meeting_booked_at`, `meeting_at`, `meeting_event_id`).
- Schůzka domluvená **později v Hovorech** u leadu, který přišel z cold callingu, se počítá taky: služba schůzek
  po `createMeeting` zavolá `noteColdMeeting(leadId, eventId, startsAt)` (jedno místo, ne trigger). Do čísel jde
  jen **první** domluvená schůzka firmy.
- Přesun schůzky aktualizuje `meeting_at`; zrušení zapíše `meeting_outcome = 'cancelled'`, čísla zůstanou.
- **Proběhla?** Po termínu schůzky karta v Cold callingu i na Dnes: Proběhla · Nepřišel · Zrušena (se Zpět).
  Nahrávka Voice u schůzky (`voice_meetings.calendar_event_id`) nabídne „Proběhla" předvyplněně.
- **Klient:** převod leadu na zakázku (`convertLeadToProject`) zapíše `won_project_id` a stav `won`.
  V CC03 ověř, jestli `projects` drží vazbu na lead; když ne, zapisuje se v `convertLeadToProject` přes `client_lead_id`.

---

## 5. Import

1. **Vstup:** soubor `.csv` / `.txt` (max 2 MB, 5 000 řádků) nebo text vložený do pole (zkopírovaná tabulka
   z Excelu nebo Sheets = tabulátory). Soubor jde přes route handler `POST /api/cold-calling/import`
   (`requireAuth`, strop těla), protože server action má strop 1 MB.
2. **Čtení** (`lib/admin/cold/csv-parse.ts`, vlastní parser bez závislosti): BOM, UTF-8, jinak `windows-1250`
   (`TextDecoder`), oddělovač podle prvních řádků (`;` `,` `\t`), uvozovky a zalomení v buňce podle RFC 4180,
   prázdné řádky pryč, ořez mezer.
3. **Sloupce:** automatické přiřazení podle hlaviček (firma / název / společnost, jméno / kontakt, telefon / tel /
   mobil, e-mail, web / www, obor / kategorie / segment, město / obec, IČO, poznámka), Kryštof to v náhledu změní.
   Výchozí obor celého seznamu, když sloupec chybí. Přiřazení se pamatuje pro příští import (`localStorage`).
4. **Náhled:** kolik firem přibude, kolik je duplicit (v souboru, mezi firmami cold callingu, v Kontaktech,
   v Hovorech, u AI asistenta, na seznamu Nevolat) a kolik nemá čitelný telefon. Prvních 20 řádků
   v tabulce. Duplicity z Kontaktů a Hovorů se ve výchozím stavu **přeskočí** (už je znám).
5. **Importovat:** stejný požadavek bez `?nahled=1` (prohlížeč pošle soubor znovu, nic se mezi kroky neukládá).
   Jedna dávka, `cold_lists` + `cold_leads`, toast „Přidáno 312 firem, 41 přeskočeno".

Bezpečnost: buňky se nikdy nevykreslí jako HTML, délky polí limitované Zodem, telefon a e-mail normalizované,
web jen `http(s)`, export zpět do CSV přes `toCsv` (ochrana proti vzorcům). Zápis do `.claude/security/`.

---

## 6. Čísla (Přehled)

Období 7 / 30 / 90 dní / vše, filtr volající a seznam. Vše z `cold_calls` a `cold_leads`, čas Europe/Prague
(`lib/ws/time.ts`). Výpočty v čisté funkci `lib/admin/cold/metrics.ts` (testovatelné bez DB), data jednou dávkou.

| Číslo | Výpočet |
|---|---|
| Hovory | počet řádků `cold_calls` v období |
| Obvolané firmy | počet různých `lead_id` |
| **Dovoláno** | hovory s výsledkem jiným než Nezvedl a Špatné číslo (mluvil jsem s člověkem) |
| Dovolatelnost | dovoláno / hovory; navíc dovolané firmy / obvolané firmy |
| Warm | firmy, jejichž hovor v období skončil Warm nebo Schůzka |
| **Domluvené schůzky** | firmy s `meeting_booked_at` v období |
| **Book rate** | domluvené schůzky / dovolané firmy (hlavní); vedle schůzky / obvolané firmy |
| Hovorů na schůzku | hovory / domluvené schůzky |
| **Proběhlé schůzky** | `meeting_outcome = held` u schůzek s termínem v období |
| Show rate | proběhlé / (proběhlé + nepřišel + zrušena) |
| **Klienti** | firmy se stavem `won`; hodnota = součet ceny zakázek `won_project_id` |

- **Trychtýř:** obvolané → dovolané → warm → schůzka → proběhla → klient, u každého kroku procento z předchozího.
- **Obory:** řádek na `industry_key` — firmy, hovory, dovolatelnost, schůzky, book rate, proběhlé, klienti.
  Značka **funguje**, když má obor aspoň 20 hovorů a book rate ≥ 1,25× průměru; **nefunguje**, když má aspoň
  20 hovorů a book rate ≤ 0,5× průměru; jinak „málo dat". Prahy v jedné konstantě.
- **Nejlepší čas:** mřížka den v týdnu × hodina (8–18), hodnota dovolatelnost, buňka s méně než 5 hovory šedá.
- **Vývoj:** po týdnech hovory, dovoláno, schůzky.
- **Po seznamech a po volajících:** stejné sloupce jako obory.
- **Srovnání s AI asistentem** (jen čtení `outreach_calls`, `outreach_leads`): hovory, dovolatelnost, souhlas /
  schůzka, po oborech vedle sebe. Robotův „souhlas" není schůzka — popisek to řekne. Obory se párují přes
  `industry_key` (`nameKey` + tabulka shodných názvů v `lib/admin/cold/industry.ts`, ručně doplnitelná).

Vzhled: sdílené `Stat`, `Bar` a mřížka vytažené z `overview-view.tsx` do `components/admin/stats/`; Dílky, barva jen
s významem (R-103), žádná knihovna grafů.

---

## 7. Volací režim

- Fronta: dnešní a zmeškané **Zavolat znovu** → **Nové** (podle seznamu a pořadí v něm) → **Nedovoláno**
  po uplynutí `next_call_at`. Filtr obor / seznam. Vynechá `do_not_call`, `bad_number`, `not_interested`, `gave_up`,
  `warm`, `meeting`, `won`.
- Obrazovka: firma, obor, město, web (odkaz), jméno, poznámka, minulé pokusy. **Zavolat** (`tel:`, 44 px+).
  Výsledky jako sedm tlačítek (zkratky 1–7), poznámka, u Zavolat znovu výběr termínu (zítra, za týden, vlastní),
  u Schůzky `MeetingForm` (kontext `cold`, předvyplněné jméno, e-mail, telefon).
- Po výsledku hned další firma, toast se Zpět. Volající se vybírá nahoře (pamatuje se), výchozí Kryštof.
- Délka hovoru volitelně: od klepnutí na Zavolat po výsledek (přibližná, jen pro statistiku).
- Doplnění údajů v panelu (e-mail, jméno, web, IČO → ARES), uložení bez opuštění režimu.
- Telefon i počítač: na telefonu tlačítka pod sebou, Zavolat nahoře.

---

## 8. Rozhraní a navigace

- `lib/admin-nav.ts`, skupina Práce, hned za Hovory: **Cold calling**, ikona `PhoneOutgoing`, cesta
  `/dashboard/cold-calling`. Odznak = dnešní Zavolat znovu (nový `CountKey`).
- Pohledy přes `PillNav` (`?pohled=`): Přehled · Volat · Firmy · Importy. Hlavní akce v hlavičce **Začít volat**.
- Firmy: `DataTable` + `parseTableParams`, detail v pravém panelu (`components/ui/sheet.tsx`).
- Prázdný stav: „Nahrajte první seznam firem" s tlačítkem Importovat a ukázkou hlaviček CSV.
- Karta kontaktu a rozbalený řádek v Hovorech: odkaz „Historie z cold callingu (5 hovorů)".
- Dnes: karta „Proběhla schůzka?" a počet dnešních Zavolat znovu.
- Texty podle `zakaziq-ux-texty-cs`; „warm", „book rate" a „cold calling" zůstávají, protože je Kryštof sám používá.

---

## 9. Sezení

| # | Sezení | Obsah |
|---|---|---|
| CC01 | Model a import | migrace, `lib/admin/cold/` (parser, mapování, duplicity, zápis), route importu, obrazovka Importy, navigace, testy |
| CC02 | Firmy a volací režim | výpis Firmy s panelem, fronta, volací režim, výsledky, Zpět, doplnění údajů, ARES |
| CC03 | Schůzky a Hovory | kontext `cold`, předání do Hovorů a Kontaktů, `noteColdMeeting`, Proběhla?, klient, odkazy z kontaktu a Hovorů |
| CC04 | Přehled | `metrics.ts`, trychtýř, obory, nejlepší čas, vývoj, seznamy, volající, sdílené dlaždice |
| CC05 | Srovnání s AI a obory | čtení `outreach_*`, `industry.ts`, tabulka shodných oborů, karta na Dnes |
| CC06 | GDPR a nasazení | výmaz a export, retence, bezpečnostní záznam, průchod 390/1280 px, migrace na produkci a deploy se souhlasem |

Nejkratší cesta k volání: CC01 → CC02. CC03 a CC04 jdou souběžně (jiné soubory), CC05 po CC04.

---

## 10. GDPR

- Obvolávané firmy jsou většinou firmy, ale u OSVČ jde o osobní údaje (jméno, telefon). `eraseContact`
  a `exportContactData` (`lib/admin/contact-gdpr.ts`) doplnit o `cold_leads` a `cold_calls` podle telefonu a e-mailu.
- **Retence:** firma bez zájmu nebo vzdaná se po 12 měsících od posledního hovoru smaže i s hovory; ze stavu
  `do_not_call` zůstane jen telefon (aby se znovu nevolalo). Agregovaná čísla zůstanou (počítají se z hovorů,
  proto se před smazáním přičtou do měsíčního souhrnu `cold_stats_monthly`, nebo se smíříme s tím, že
  staré měsíce v přehledu zmizí — rozhodnout v CC06).
- Cron: přidat do existujícího denního (R-006), ne nový.

---

## 11. Rizika

| Riziko | Co s tím |
|---|---|
| **Pravidla pro telemarketing.** Volání fyzickým osobám (i OSVČ) s nabídkou může podléhat souhlasu podle zákona o elektronických komunikacích. | Neověřeno, `[DOPLNIT]` ověřit (právník nebo zdroj). Do té doby: stav Nevolat se nikdy znovu neimportuje a sloupec „zdroj seznamu" u importu. |
| Dvojí volání stejné firmě (člověk i robot) | Import přeskočí telefony z `outreach_leads`; volací režim ukáže, že firmu má AI asistent. |
| Zavádějící čísla na malém vzorku | Značky jen nad prahem, „málo dat" jinak, u procent vždy i počet. |
| Zrušená schůzka zmizí z čísel | D-C7: stav na cold leadu. |
| Velký soubor přes server action | route handler se stropem 2 MB. |
| Špatné kódování z Excelu (ěščř rozbité) | detekce UTF-8, jinak Windows-1250, náhled ukáže prvních 20 řádků před importem. |
| Hovory a Kontakty se zaplní | D-C1: do nich jen warm a schůzka. |
| Časová pásma v mřížce hodin | vše přes `lib/ws/time.ts`, Europe/Prague. |

---

## 12. Stav sezení

| Sezení | Stav | Datum | Poznámka |
|---|---|---|---|
| CC00 | hotovo | 2026-12-04 | plán, R-179, prompty |
| CC01 | čeká | | |
| CC02 | čeká | | |
| CC03 | čeká | | |
| CC04 | čeká | | |
| CC05 | čeká | | |
| CC06 | čeká | | |

---

## 13. Otázky k dalšímu rozvoji (bavíme se o nich, nestavět bez rozhodnutí)

1. **Skript a námitky:** mít ve volacím režimu text hovoru a zaškrtávat námitky („nemáme čas", „web máme",
   „drahé")? Pak by šlo měřit, která námitka padá nejčastěji v kterém oboru (robot to už měří).
2. **Denní cíl:** např. 50 hovorů denně, ukazatel na Dnes a v hlavičce volacího režimu.
3. **Nahrávka hovoru přes ZakazIQ Voice** (R-151, R-152) a AI návrh výsledku a poznámky z přepisu.
4. **Po warm hovoru jedním klikem e-mail** s portfoliem nebo nabídkou (šablony R-132) nebo ukázka webu
   od Growth OS (R-160).
5. **Čas a peníze:** kolik hodin volání stojí jedna schůzka a jeden klient, a kolik Kč přinese hodina volání.
6. **Odkud seznamy:** zdroj u importu (koupený seznam, vlastní hledání, ARES) a čísla po zdrojích.
7. **Předat firmu robotovi:** nedovolané po 5 pokusech poslat AI asistentovi, nebo naopak.
8. **Oprávnění pro další obchodníky:** až bude volat někdo další, vlastní přihlášení jen do Cold callingu
   (dnes R-001 jeden admin) — samostatné rozhodnutí.

---

## 14. Hotovo celé, když

- Seznam 300 firem z CSV i ze Sheets jde nahrát za minutu, duplicity a Nevolat se přeskočí.
- Ve volacím režimu zapíšu hovor jedním klikem a schůzku s Meetem bez opuštění obrazovky.
- Warm a schůzka jsou v Hovorech a Kontaktech, ostatní ne.
- Přehled ukazuje hovory, dovolatelnost, schůzky, book rate, proběhlé, klienty, obory, nejlepší čas a srovnání s AI
  a čísla sedí s ručním přepočtem na zkušebních datech.
- Výmaz kontaktu maže i cold calling, retence běží v denním cronu.

---

## Příloha A — R-179 (plné znění)

### R-179 · Cold calling jako samostatná sekce adminu s měřením (2026-12-04)
**Rozhodnutí:** (1) Nová sekce Cold calling, oddělená od Hovorů: Hovory jsou teplé kontakty, kterým má Kryštof zavolat; obvolávaná firma se do Hovorů a Kontaktů dostane až jako warm nebo se schůzkou. (2) Seznamy se nahrávají jako CSV (středník, čárka, tabulátor; UTF-8 i Windows-1250) nebo vložením tabulky z Excelu či Google Sheets; `.xlsx` ne, kvůli nové závislosti. (3) Každý pokus o hovor je jeden řádek (`cold_calls`) a je zdrojem všech čísel; výsledky Nezvedl, Špatné číslo, Nezájem, Zavolat znovu, Warm, Schůzka, Nevolat. (4) Schůzka jen přes službu `lib/admin/meetings/` (R-177) s novým zdrojem `cold`; domluvení, termín a výsledek schůzky (proběhla, nepřišel, zrušena) drží cold lead, protože zrušení v kalendáři řádek maže. (5) Model je připravený na další obchodníky (tabulka volajících, každý hovor nese volajícího), volá zatím jen Kryštof a admin má dál jednoho přihlášeného uživatele (R-001). (6) První verze: volací režim, trychtýř až po klienta, obory s značkou funguje / nefunguje, nejlepší čas na volání a srovnání s AI asistentem, kde se data Growth OS jen čtou.
**Proč:** Kryštof 2026-12-04: chce si nahrávat kontakty z CSV, zapisovat vyšlo / nevyšlo / warm / schůzka / příští termín, bookovat schůzky s Meetem jako jinde a hlavně měřit schůzky, počet hovorů, proběhlé schůzky, book rate a které obory fungují. Hovory nemají historii pokusů ani obor, `outreach_leads` je snímek Growth OS a lidské hovory by v něm přepsal.
**Důsledek:** plán `docs/admin/COLDCALLING-PLAN.md`, sezení CC01–CC06 (`new - area of zakaziq/prompty/cold-calling/`), větev `admin/cold-calling`. Nové tabulky `cold_callers`, `cold_lists`, `cold_leads`, `cold_calls` (migrace od 165), rozšíření `calendar_events_source_check` a `MEETING_SOURCES` o `cold`. Navazuje na R-176 a R-177.

---

## Příloha — 00-README.md

## Prompty pro Claude Code — cold calling

Šest sezení (CC01–CC06). **Jedno sezení = jedna nová konverzace v Claude Code** v kořeni repa
ZakazIQ. Pracuje se ve worktree `.claude/worktrees/cold-calling` na větvi `admin/cold-calling`
(vznikla 2026-12-04 z `origin/main`). Každé sezení začíná přečtením paměti a končí jejím zápisem.
Zdroj pravdy je plán `docs/admin/COLDCALLING-PLAN.md` (rozhodnutí v oddílu 2, stav v oddílu 12,
otázky k rozvoji v oddílu 13) a rozhodnutí R-179.

### Jak spustit sezení

1. Otevři Claude Code v repu ZakazIQ, nová konverzace (`/clear`).
2. Zkopíruj celý obsah souboru `CCxx-….md` jako první zprávu.
3. Na otázky odpovídej hned, Claude je klade jen tam, kde by odhad stál za přepracování.
4. Na konci zkontroluj body „Hotovo, když", paměť (`memory/memory.md`) a stav v plánu (oddíl 12).
5. Teprve pak další sezení.

Kdyby sezení nestihlo vše: napiš „ukonči sezení podle zakaziq-memory" a v novém sezení dej
stejný prompt znovu.

### Pořadí a závislosti

| # | Sezení | Hlavní skilly | Potřebuje |
|---|---|---|---|
| CC01 | Model a import: migrace, parser CSV, mapování sloupců, duplicity, obrazovka Importy, navigace | zakaziq-workspace-backend, web-security-review | — |
| CC02 | Firmy a volací režim: výpis s panelem, fronta, výsledky jedním klikem, Zpět, doplnění údajů | zakaziq-design-dilky, zakaziq-ux-texty-cs | CC01 |
| CC03 | Schůzky a Hovory: kontext `cold`, předání do Hovorů a Kontaktů, Proběhla?, klient | zakaziq-workspace-backend, zakaziq-design-dilky | CC02 |
| CC04 | Přehled: čísla, trychtýř, obory, nejlepší čas, vývoj, volající | zakaziq-design-dilky, dataviz | CC02 |
| CC05 | Srovnání s AI asistentem a jednotné obory, karta na Dnes | zakaziq-design-dilky | CC04 |
| CC06 | GDPR, retence, průchod a nasazení | web-security-review, web-security-audit | vše |

**Nejkratší cesta k volání:** CC01 → CC02. **Souběžně jde:** CC03 s CC04 (jiné soubory).

### Společná pravidla (platí v každém sezení)

- Česky, stručně. Na začátku řekni záměr, na konci výsledek, skutečné ověření a co zbývá.
- **Tohle je výslovné zadání změny adminu** (R-179). Mění se jen to, co sezení jmenuje. Hovory, Kontakty,
  služba schůzek a Dnes jen v místech, která sezení jmenuje. Workspace, landing a klientský prostor beze změny.
- Worktree `.claude/worktrees/cold-calling`, větev `admin/cold-calling`. Worktree má vlastní `node_modules`
  (kopie, ne odkaz) a `.env.local` se nekopíruje sám. **Commit na téhle větvi po uceleném kroku Kryštof povoluje
  tímto promptem**, zpráva česky `feat: cold calling …` / `fix: cold calling …` / `docs: cold calling …`.
  Push, merge do `main` a deploy jen s výslovným souhlasem v konverzaci.
- Stageuj jen konkrétní soubory, nikdy `git add -A`. Cizí neuložené změny nepřepisuj, nevracej ani nestaguj
  (v hlavní složce na `main` běží jiná sezení, např. R-178).
- **Migrace jen připravit**: idempotentní, aditivní, test v PGlite dvakrát po sobě, číslo ověř `ls migrations`
  i v hlavní složce (161 drží R-178, 162–164 obsazené). Na testovací Neon jen se souhlasem, na produkci až v CC06.
- **Žádný nový npm balíček** (ani pro CSV, ani pro grafy). E-mail přes Resend, schůzky jen přes
  `lib/admin/meetings/`, odklady přes `admin_deferred`.
- Data adminu přes `adminDb` a dávky (R-092, `lib/admin/batch-parts.ts`), server actions se Zodem a `requireAuth`,
  výsledek `Result`, žádné `any` ani tiché catch. Telefon a e-mail přes `lib/contacts/normalize.ts`, kontakt přes
  `ensureContact` (R-141). Čas přes `lib/ws/time.ts` (Europe/Prague).
- Data robota (`outreach_leads`, `outreach_calls`) **jen číst** (D-C8).
- Jen Dílky (R-081, R-103), schůzka fialová (R-140), modál a panel přes `components/ui/{dialog,sheet}.tsx` (R-104),
  plochy ≥ 44 px, jedna hlavní akce na obrazovce, Zpět místo potvrzování. Texty podle `zakaziq-ux-texty-cs`.
  Žádné vymyšlené údaje ani čísla.
- Po sezení: `npx tsc --noEmit`, `npm test`, `npm run build:check` (při běžícím dev), jinak `npm run build`.
  Co jsi neověřil (v prohlížeči, s přihlášením, naostro), napiš. Neoznačuj neověřené za hotové.
- Bezpečnostní změna (nová tabulka s telefony a e-maily, nahrávání souborů, nová route) = zápis do
  `.claude/security/` ve stejném commitu, pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- Technická fakta do `docs/admin/AGENTS-ADMIN.md` (nový oddíl „Cold calling"), katalog tabulek tamtéž.

### Skilly

- `zakaziq-memory` — začátek a konec každého sezení.
- `zakaziq-workspace-backend` — vzory dotazů, migrací a testů (admin je ve schématu `public`, vzory platí).
- `zakaziq-design-dilky`, `zakaziq-ux-texty-cs` — každá obrazovka a text.
- `dataviz` — přehled v CC04 a CC05 (barvy, dlaždice, mřížka).
- `web-security-review` před commitem, `web-security-memory` při zápisu, `web-security-audit` po nasazení.

---

## Příloha — CC01-model-a-import.md

## CC01 — Model a import

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

### Cíl jednou větou

Připravit tabulky cold callingu a import seznamu firem z CSV nebo z tabulky vložené z Excelu,
s náhledem, duplicitami a sekcí v menu.

### Než začneš

1. Skill `zakaziq-memory` (začátek), pak `zakaziq-workspace-backend`.
2. Ve worktree `.claude/worktrees/cold-calling`: `git fetch` a `git merge origin/main` (jen když nic nekoliduje),
   zkopíruj `node_modules` z hlavní složky (ne odkaz) a `.env.local`.
3. Přečti `docs/admin/COLDCALLING-PLAN.md` oddíly 2–5, 8, 11 a R-179, R-141, R-177 v `memory/rozhodnuti.md`.
4. Projdi kód: `lib/contacts/normalize.ts`, `lib/admin/contacts.ts` (`ensureContact`, `findContact`), `lib/ws/csv.ts`,
   `lib/admin/db.ts`, `lib/admin/batch-parts.ts`, `lib/admin-nav.ts`, `components/admin/admin-icons.tsx`,
   `lib/admin-counts.ts`, `app/dashboard/calls/page.tsx` (vzor stránky), `app/api/invoices/archiv/` (vzor route
   pro soubor), migrace 104, 114, 162, `lib/__tests__/helpers/admin-pglite.ts`, `scripts/admin-create-role.js`.

### Rozsah

- **Migrace** podle plánu oddíl 4: `cold_callers` (seed „Kryštof"), `cold_lists`, `cold_leads`, `cold_calls`
  s CHECK stavů a výsledků, indexy, unikátní telefon; `calendar_events_source_check` DROP + ADD s `cold`
  a `MEETING_SOURCES` + `'cold'` (jen konstanta, kontext schůzky je CC03). Práva `admin_app` do skriptu role.
- `lib/admin/cold/csv-parse.ts`: kódování (BOM, UTF-8, jinak Windows-1250), oddělovač, uvozovky, zalomení v buňce.
- `lib/admin/cold/import.ts`: automatické přiřazení sloupců podle hlaviček, normalizace (telefon, e-mail, web, IČO,
  `industry_key` přes `nameKey`), kontrola duplicit v souboru a proti `cold_leads`, `contacts`, `client_leads`,
  `outreach_leads` a Nevolat, náhled (počty + prvních 20 řádků), zápis jednou dávkou.
- Route `POST /api/cold-calling/import` (`?nahled=1` jen náhled), `requireAuth`, strop 2 MB a 5 000 řádků, Zod.
  Vložený text jde stejnou route.
- Stránka `/dashboard/cold-calling` s `PillNav` (Přehled · Volat · Firmy · Importy); hotové jen **Importy**
  (seznam importů, nový import ve třech krocích), ostatní pohledy zatím schované (R-043, nehotové se neukazují),
  výchozí pohled je zatím Importy. Prázdný stav s ukázkou hlaviček.
- Položka menu **Cold calling** za Hovory, ikona `PhoneOutgoing`.

### Mimo rozsah

Volací režim a výpis firem (CC02), schůzky a Hovory (CC03), čísla (CC04).

### Testy

- `lib/__tests__/cold-csv-parse.test.ts`: středník, čárka, tabulátor, BOM, Windows-1250 (ěščřžýáíé), uvozovky,
  středník v uvozovkách, zalomení v buňce, prázdné řádky, jen hlavička, chybějící sloupce.
- `lib/__tests__/cold-import.test.ts` (PGlite): migrace dvakrát; přiřazení hlaviček (česky, bez diakritiky,
  anglicky); duplicita v souboru, v kontaktech, v Hovorech, u robota, Nevolat; nečitelný telefon; import zapíše seznam
  i firmy; druhý import téhož souboru přidá 0.

### Migrace na testovací Neon

Zeptej se Kryštofa. Bez souhlasu ať stránka na databázi bez migrace nespadne (chyba schématu → prázdný stav
s větou, že sekce čeká na nastavení) a zapiš to do Otevřených problémů.

### Ověření v prohlížeči

Dočasná stránka nebo přihlášený admin: import 20 řádků ze souboru i vložením ze Sheets, náhled, Importovat,
390 a 1280 px, konzole bez chyby CSP.

### Hotovo, když

- Migrace v repu, test v PGlite prochází dvakrát po sobě.
- Import CSV i vložené tabulky funguje s náhledem a duplicitami; testy parseru a importu prochází.
- Menu má Cold calling, stránka Importy funguje.
- `npx tsc --noEmit`, `npm test`, build prošly.
- `.claude/security/DECISIONS.md` nový záznam (číslo ověř): nahrávání seznamů, osobní údaje OSVČ, limity, ochrana
  proti vzorcům; řádek v `STATE.md`; sync `--write` a `--check`.
- `docs/admin/AGENTS-ADMIN.md` oddíl „Cold calling" (tabulky, route, import).

### Konec sezení

`web-security-review` na změnu. Skill `zakaziq-memory` (changelog: migrace aplikovaná: ne / testovací Neon ano-ne).
Stav CC01 v plánu oddíl 12. Commit `feat: cold calling model a import`.

---

## Příloha — CC02-firmy-a-volani.md

## CC02 — Firmy a volací režim

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

### Cíl jednou větou

Obvolávat firmy jednu po druhé: výsledek jedním klikem, Zpět, příští termín a hned další firma;
plus výpis všech firem s detailem a doplněním údajů.

### Než začneš

1. Skill `zakaziq-memory` (začátek), pak `zakaziq-design-dilky` a `zakaziq-ux-texty-cs`.
2. Přečti plán oddíly 4 (přechody stavů, Zpět), 7, 8 a stav CC01 v oddílu 12.
3. Projdi kód z CC01 (`lib/admin/cold/`), `components/admin/data-table.tsx`, `lib/admin-table.ts`,
   `components/ui/{sheet,toast}.tsx`, `lib/ares.ts`, `components/LeadsTable.tsx` (jak se dnes zapisuje hovor),
   `lib/admin/batch-parts.ts`.

### Rozsah

- `lib/admin/cold/queue.ts`: fronta podle plánu oddíl 7 (Zavolat znovu → Nové → Nedovoláno po termínu), filtr obor
  a seznam, vynechané stavy.
- `app/cold-calling-actions.ts`: `recordColdCall` (výsledek, poznámka, příští termín, volající, délka) zapíše
  `cold_calls` s `lead_before` a přepne stav firmy podle tabulky přechodů v jedné dávce; `undoColdCall`;
  `saveColdLead` (doplnění údajů); `giveUpColdLead`; `lookupColdLeadAres`.
- Pohled **Volat**: firma, minulé pokusy, Zavolat (`tel:`), sedm výsledků (zkratky 1–7), poznámka, termín u Zavolat
  znovu, toast se Zpět 10 s, hned další firma, výběr volajícího (pamatuje se). Warm a Schůzka zatím jen zapíší stav,
  předání do Hovorů a formulář schůzky dodá CC03 (tlačítko Schůzka do té doby skryté, R-043).
- Pohled **Firmy**: `DataTable` s filtry (obor, seznam, stav, volající) a řazením, pravý panel s historií hovorů,
  úpravou údajů a ARES podle IČO.
- Hlavní akce v hlavičce **Začít volat**, odznak v menu = dnešní Zavolat znovu (`lib/admin-counts.ts`).

### Mimo rozsah

Schůzky, Hovory, Kontakty (CC03), čísla (CC04).

### Testy

- `lib/__tests__/cold-calls.test.ts` (PGlite): každý výsledek → správný stav a `next_call_at`; Zpět vrátí stav
  i počet pokusů; po 5 × Nezvedl návrh Vzdát; pořadí fronty; vynechané stavy; Nevolat se už neobjeví.

### Ověření v prohlížeči

Volací režim a Firmy na 390 a 1280 px: klávesnice (zkratky, viditelný focus), Zpět, panel, ARES. Bez přihlášení
přes dočasnou stránku s vymyšlenými daty; jinak napiš, co nešlo.

### Hotovo, když

- Volání od začátku fronty do konce funguje bez myši i na telefonu.
- Testy prochází, `tsc`, `npm test`, build prošly.
- `docs/admin/AGENTS-ADMIN.md` doplněný (akce, fronta).

### Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav CC02 v plánu. Commit `feat: cold calling volací režim a firmy`.

---

## Příloha — CC03-schuzky-a-hovory.md

## CC03 — Schůzky a Hovory

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

### Cíl jednou větou

Warm a schůzka z cold callingu se propíšou do Hovorů a Kontaktů, schůzka vznikne přes službu schůzek
s Meetem a u firmy se drží, jestli proběhla a jestli z ní je klient.

### Než začneš

1. Skill `zakaziq-memory`, pak `zakaziq-workspace-backend` a `zakaziq-design-dilky`.
2. Přečti plán oddíl 4 (přisouzení schůzky a klienta), R-177 a `docs/admin/SCHUZKY-PLAN.md` oddíly 4–5.
3. Projdi kód: `lib/admin/meetings/{service,entry}.ts`, `components/admin/meetings/{meeting-form,meeting-button}.tsx`,
   `app/meeting-actions.ts`, `lib/admin/web-lead-handoff.ts` (vzor předání), `app/calls-actions.ts`
   (`convertLeadToProject`), `lib/admin/contacts.ts`, testy `admin-schuzky-jednotne`, `admin-schuzky-guard`.

### Rozsah

- Kontext schůzky `{ kind: 'cold'; leadId }` v `entry.ts`: předvyplní jméno, e-mail a telefon z cold leadu,
  `source = 'cold'`; po `createMeeting` zapíše ke cold leadu `meeting_booked_at`, `meeting_at`, `meeting_event_id`,
  `client_lead_id`, `contact_id` a k hovoru `calendar_event_id`. Zpět schůzky vrátí i tohle.
- `noteColdMeeting(leadId, eventId, startsAt)` volané ze služby po každé nové schůzce: když lead v Hovorech pochází
  z cold callingu a firma ještě schůzku nemá, zapíše ji. Přesun aktualizuje `meeting_at`, zrušení zapíše
  `meeting_outcome = 'cancelled'`.
- Warm: `ensureContact` (source `cold`) + `client_leads` (`warm`, příští akce zavolat, poznámka se všemi hovory),
  vazba `client_lead_id`. Zpět ji smaže.
- **Proběhla?**: karta v Cold callingu po termínu schůzky (Proběhla · Nepřišel · Zrušena, Zpět); Voice nahrávka
  u schůzky předvyplní Proběhla.
- Klient: `convertLeadToProject` zapíše `won_project_id` a stav `won` (ověř, jestli `projects` drží vazbu na lead).
- Karta kontaktu a rozbalený řádek v Hovorech: odkaz „Historie z cold callingu".
- Hlídací test schůzek (`admin-schuzky-guard`) musí projít: Meet jen ve službě.

### Testy

- `lib/__tests__/cold-schuzky.test.ts` (PGlite, podstrčený Google a Resend): Schůzka z volacího režimu → událost
  se `source = cold`, lead v Hovorech, kontakt, `meeting_*` u firmy; Zpět vrátí vše; schůzka domluvená později
  v Hovorech se přičte jen jednou; zrušení nechá čísla; Warm → Hovory a Zpět; převod na zakázku → `won`.

### Ověření v prohlížeči

Volací režim → Schůzka → formulář → pozvánka (podstrčená) → panel schůzky; Hovory ukazují firmu; 390 a 1280 px.

### Hotovo, když

- Schůzka i warm jdou z volacího režimu do Hovorů a Kontaktů a zpět přes Zpět.
- Proběhla? a klient se zapisují. Testy schůzek z R-177 dál prochází.
- `tsc`, `npm test`, build prošly; `AGENTS-ADMIN.md` doplněný.

### Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav CC03 v plánu. Commit `feat: cold calling schůzky a Hovory`.

---

## Příloha — CC04-prehled.md

## CC04 — Přehled a čísla

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

### Cíl jednou větou

Přehled, který na jedné obrazovce řekne, kolik hovorů vede ke schůzce a ke klientovi, které obory fungují
a kdy se vyplatí volat.

### Než začneš

1. Skill `zakaziq-memory`, pak `zakaziq-design-dilky` a `dataviz`.
2. Přečti plán oddíl 6 (každé číslo a jeho výpočet) a stav CC01–CC03.
3. Projdi kód: `components/admin/ai-asistent/overview-view.tsx` (`Stat`, `Bar`), `lib/admin/outreach-analysis.ts`
   (`analyze`, segmenty), `app/dashboard/finance/FinanceHealthSection.tsx` (`RatioBar`), `lib/ws/time.ts`.

### Rozsah

- `lib/admin/cold/metrics.ts`: čistá funkce nad řádky hovorů a firem → dlaždice, trychtýř, obory se značkou
  (prahy v jedné konstantě), mřížka den × hodina, vývoj po týdnech, po seznamech a volajících.
- Načtení jednou dávkou za období (7 / 30 / 90 dní / vše) a filtry volající a seznam v URL.
- Sdílené `components/admin/stats/` (`Stat`, `Bar`, `Heatmap`), `overview-view.tsx` je převezme beze změny vzhledu.
- Pohled **Přehled** jako výchozí pohled sekce; u každého procenta i počet; „málo dat" pod prahem.

### Testy

- `lib/__tests__/cold-metrics.test.ts`: známá data → známá čísla pro každý řádek tabulky v plánu oddíl 6
  (dovolatelnost, book rate, show rate, hovorů na schůzku), značky oborů na hranách prahů, hodina v Europe/Prague
  přes přechod letního času, prázdné období.

### Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty (300 hovorů, 6 oborů): 390, 768, 1280 a 1440 px, tmavé písmo na světlém,
čitelné bez barvy, konzole bez chyby.

### Hotovo, když

- Čísla sedí s ručním přepočtem na zkušebních datech, testy prochází.
- AI asistent vypadá stejně jako před sezením.
- `tsc`, `npm test`, build prošly; `AGENTS-ADMIN.md` doplněný.

### Konec sezení

Skill `zakaziq-memory`. Stav CC04 v plánu. Commit `feat: cold calling přehled`.

---

## Příloha — CC05-srovnani-s-ai.md

## CC05 — Srovnání s AI asistentem a jednotné obory

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

### Cíl jednou větou

Vedle sebe vidět lidské hovory a hovory robota z Growth OS po stejných číslech a oborech, a mít na Dnes,
co v cold callingu čeká.

### Než začneš

1. Skill `zakaziq-memory`, pak `zakaziq-design-dilky` a `dataviz`.
2. Přečti plán oddíly 2 (D-C8), 6 (srovnání) a stav CC04.
3. Projdi kód: `lib/admin/outreach-crm.ts` (`loadOverview`), `lib/admin/outreach-analysis.ts` (výsledky robota,
   co je „dovoláno"), migrace 114, 116, 119, `lib/contacts/normalize.ts` (`nameKey`), karty Dnes v `app/dashboard/page.tsx`.

### Rozsah

- `lib/admin/cold/industry.ts`: `industryKey(raw)` (nameKey + tabulka shodných názvů), použité i pro `industry_key`
  při importu; úprava tabulky shodných názvů v Importech (jednoduchý seznam „tenhle obor = tamten").
- Čtení `outreach_calls` a `outreach_leads` za stejné období (jen SELECT) a stejné metriky; popisek, že robotův
  „souhlas" není schůzka.
- Blok **Člověk vs. AI asistent** v Přehledu: dlaždice vedle sebe a tabulka oborů se dvěma sloupci book rate.
- Karta na Dnes: dnešní Zavolat znovu a „Proběhla schůzka?" (odkaz do sekce).

### Testy

- `lib/__tests__/cold-industry.test.ts`: různé zápisy téhož oboru → stejný klíč; srovnání nad podstrčenými řádky robota.

### Hotovo, když

- Srovnání ukazuje stejné obory pod jedním názvem, data robota se nemění.
- `tsc`, `npm test`, build prošly; `AGENTS-ADMIN.md` doplněný.

### Konec sezení

Skill `zakaziq-memory`. Stav CC05 v plánu. Commit `feat: cold calling srovnání s AI asistentem`.

---

## Příloha — CC06-gdpr-a-nasazeni.md

## CC06 — GDPR, retence a nasazení

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

### Cíl jednou větou

Výmaz, export a retence pokrývají cold calling, a celá sekce je na produkci a prošlá naostro.

### Než začneš

1. Skill `zakaziq-memory`, pak `web-security-review`.
2. Přečti plán oddíly 10, 11, 14 a stav CC01–CC05; `.claude/security/STATE.md`.
3. Projdi `lib/admin/contact-gdpr.ts`, migraci 156, denní cron s retencí, `scripts/admin-create-role.js`.

### Rozsah

- `eraseContact` a `exportContactData` zahrnou `cold_leads` a `cold_calls` (podle kontaktu, telefonu a e-mailu).
- Retence v denním cronu (R-006): nezájem a vzdané po 12 měsících pryč, z Nevolat jen telefon. Rozhodni
  s Kryštofem, jestli se staré měsíce přičtou do souhrnu, nebo z přehledu zmizí (plán oddíl 10).
- Zeptej se Kryštofa na právní rámec telemarketingu (plán oddíl 11); nic nevymýšlej, chybějící údaj `[DOPLNIT]`.
- Sloučení `origin/main` do větve, celé testy a build, `web-security-review`.
- **Se souhlasem:** migrace na produkci (připojení vlastníka nebo Neon MCP), práva `admin_app`, merge do `main`,
  push, kontrola nasazení a runtime chyb. Pak `web-security-audit`.

### Ověření naostro

Import 20 řádků (CSV i ze Sheets) → volací režim → Nezvedl, Warm, Schůzka na vlastní e-mail → Hovory a Kontakty →
Proběhla → Přehled ukazuje čísla; Zpět u každého kroku; 390 a 1280 px.

### Hotovo, když

- Plán oddíl 14 splněný, Otevřené problémy obsahují jen to, co naostro neprošlo.
- Bezpečnostní záznam a `STATE.md` aktuální, sync `--write` a `--check`.

### Konec sezení

Skill `zakaziq-memory`. Stav CC06 v plánu. Commit `feat: cold calling GDPR a nasazení`.
