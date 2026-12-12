# Cold calling — plán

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

### Ruční práce bez hovoru (2026-12-05, `lib/admin/cold/manual.ts`)

- **Přidat firmu** (Firmy, Importy, prázdný stav): jedna firma bez seznamu (`list_id` NULL), rovnou do fronty jako `new`.
  Duplicity stejně jako import (cold calling, Nevolat, Kontakty, Hovory, AI asistent) skončí hláškou. Zpět smaže firmu,
  dokud se jí nevolalo (15 min).
- **Změnit stav bez hovoru** v panelu firmy (dřív Nastavit stav; ve Firmách a v Historii pod rozbalovacím tlačítkem pod
  Výsledkem hovoru, ve volacím režimu rovnou): Zpátky do fronty, Zavolat v termínu, Zavolat jindy, Nezájem, Nemá cenu
  volat, Nevolat, Vzdáno; Nezvedl jen jako výsledek hovoru. Hovor se nezapisuje, takže čísla se nemění. Ze stavu Warm,
  Schůzka a Klient ručně nejde (vazby do Hovorů); Warm a Schůzka jdou jen přes výsledek hovoru. Nevolat jde od R-192
  zrušit na Nová, panel se nejdřív zeptá. Zpět vrátí stav i termín, jen když se mezitím nezměnil. Výsledek hovoru
  z panelu, který se počítá, popisuje oddíl 16 (Panel firmy).

### Přisouzení schůzky a klienta

- Schůzka domluvená v cold callingu se zapíše přímo (`meeting_booked_at`, `meeting_at`, `meeting_event_id`).
- Schůzka domluvená **později v Hovorech** u leadu, který přišel z cold callingu, se počítá taky: služba schůzek
  po `createMeeting` zavolá `noteColdMeeting(leadId, eventId, startsAt)` (jedno místo, ne trigger). Do čísel jde
  jen **první** domluvená schůzka firmy.
- Přesun schůzky aktualizuje `meeting_at`; zrušení zapíše `meeting_outcome = 'cancelled'`, čísla zůstanou.
- **Proběhla?** Po termínu schůzky karta v Cold callingu i na Dnes: Proběhla · Nepřišel · Zrušena (se Zpět).
  Nahrávka Voice u schůzky (`voice_meetings.calendar_event_id`) nabídne „Proběhla" předvyplněně.
- **Klient:** převod leadu na zakázku (`convertLeadToProject`) zapíše `won_project_id` a stav `won`.
  `projects` vazbu na lead nedrží (ověřeno v CC03), proto `convertLeadToProject` zapisuje přes `client_lead_id`.
- Schůzka přičtená z Hovorů přepne stav jen u firmy ve stavu Warm; jiný stav nechá (čísla jdou podle `meeting_booked_at`).
  Čas, událost a výsledek drží poslední schůzka z volacího režimu, `meeting_booked_at` ta první.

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

- **Ruční úpravy (2026-12-09, migrace 173):** Přehled › Ruční úpravy přičte nebo odečte domluvené schůzky a warm
  cally za den (schůzka mimo volací režim, špatně zapsané číslo). Počítají se do souhrnu, trychtýře, volajících, týdnů
  a Výkonu, ne do oborů a seznamů. Výsledek jednoho hovoru jde opravit v panelu firmy (jen statistika, stav firmy zůstává).

Vzhled: sdílené `Stat`, `Bar` a mřížka vytažené z `overview-view.tsx` do `components/admin/stats/`; Dílky, barva jen
s významem (R-103), žádná knihovna grafů.

---

## 7. Volací režim

- Fronta: **Zavolat znovu**, kterým nastal domluvený čas (i zmeškané) → **Nové** (podle seznamu a pořadí v něm)
  → **Nedovoláno** po uplynutí `next_call_at`. *Upřesněno v CC02:* Zavolat znovu na později dnes ve frontě ještě
  není (firma by jinak vyskočila hned po zavěšení), do odznaku v menu se ale počítá. Filtr obor / seznam. Vynechá `do_not_call`, `bad_number`, `not_interested`, `gave_up`,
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
- Pohledy přes `PillNav` (`?pohled=`): Přehled · Volat · Firmy · Historie · Importy. Hlavní akce v hlavičce **Začít volat**.
- Historie (R-185, 2026-12-08): složky po dnech volání → seznamy (soubory) → hovory; proklik na hovor otevře panel
  firmy se zvýrazněným hovorem, poznámkou k doplnění a Zavolat znovu (firma první ve volacím režimu).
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
- **Retence (R-180, CC06):** firma ve stavu Nezájem, Vzdáno nebo Špatné číslo se 12 měsíců po posledním hovoru smaže i s hovory;
  ze stavu `do_not_call` zůstane jen telefon (`anonymized_at`), aby se znovu nevolalo. Hovory a firmy se předtím přičtou do
  měsíčního souhrnu `cold_stats_monthly` (bez osobních údajů) a Přehled za „Vše" je přičte, čísla se tedy nezmění.
- **Výmaz na žádost (R-180):** Kontakty › Smazat na žádost smaže i firmu z cold callingu celou, včetně telefonu a Nevolat;
  čísla jdou předtím do souhrnu. Export údajů ji obsahuje i s hovory.
- **Smazání firmy (R-186):** panel firmy › Smazat firmu smaže firmu z cold callingu natrvalo i s hovory (s potvrzením,
  bez Zpět); čísla jdou předtím do souhrnu jako u retence. Kontakt, Hovory a schůzka, které z firmy vznikly, zůstanou.
- Cron: přidat do existujícího denního (R-006), ne nový.

---

## 11. Rizika

| Riziko | Co s tím |
|---|---|
| **Pravidla pro telemarketing.** Podle ÚOOU a odborných zdrojů platí od 1. 1. 2022 (novela ZEK č. 374/2021 Sb., § 96) pro nabídkové hovory předchozí souhlas, i vůči právnickým osobám; výjimka je kontakt od vlastního zákazníka. Zdroje: [výkladové stanovisko ÚOOU](https://uoou.gov.cz/media/verejnost/telemarketing-vykladove-stanovisko-s-odpovedmi-na-nejcastejsi-dotazy-verejnosti.pdf), [BusinessInfo](https://www.businessinfo.cz/clanky/otravny-marketing-po-telefonu-v-cervenci-konci-firmy-potrebuji-souhlas-predem/). | Kryštof riziko přijal (R-180, 2026-12-05): sekce se nasadí, koho volat rozhoduje on. Plné znění § 96 `[DOPLNIT]` ověřit právníkem. Stav Nevolat se znovu neimportuje. |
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
| CC01 | hotovo | 2026-12-04 | migrace 165 (testovací Neon 2026-12-04, produkce ne), import a stránka se seznamy; za přihlášením neověřeno; pamatování přiřazení sloupců (`localStorage`) odloženo |
| CC02 | hotovo | 2026-12-04 | fronta, volací režim (zkratky, Zpět, termín, Vzdát), Firmy s panelem a ARES, odznak; migrace 165 na testovacím Neonu (import ověřen naostro); volání a panel za přihlášením neověřené, jen dočasná stránka |
| CC03 | hotovo | 2026-12-04 | kontext `cold` ve formuláři schůzky (klávesa 7), Warm do Hovorů a Kontaktů, háčky ve službě schůzek (`noteColdMeeting`, přesun, zrušení, Zpět), Proběhla? nad volacím režimem, klient z `convertLeadToProject`, odkaz z kontaktu a Hovorů; ověřeno testy nad PGlite, za přihlášením a se skutečným Googlem neověřeno |
| CC04 | hotovo | 2026-12-04 | `metrics.ts` + loader jednou dávkou, Přehled jako výchozí pohled, sdílené `Stat`/`Bar`/`Heatmap`; čísla ověřena testy, vzhled jen na dočasné stránce s vymyšlenými daty (390–1440 px); za přihlášením neověřeno, schůzky a klienti budou mít čísla až s CC03 |
| CC05 | hotovo | 2026-12-04 | `industry.ts` (vestavěné shodné obory péče o tělo + vlastní páry, migrace 166 neaplikovaná nikde), Importy › Stejné obory, srovnání s AI asistentem v Přehledu (jen čtení `outreach_*`), karta na Dnes; ověřeno testy nad PGlite, vzhled jen na dočasné stránce s vymyšlenými daty (390–1440 px); za přihlášením neověřeno |
| CC06 | rozpracováno | 2026-12-05 | GDPR v kódu (R-180, migrace 167): výmaz a export kontaktu s cold callingem, retence v cronu, souhrn smazaných firem v Přehledu za „Vše"; testy nad PGlite; migrace 165–167 a kód na produkci 2026-12-05 (`e34ab51`). Zbývá průchod naostro za přihlášením |
| CC07 | v kódu | 2026-12-08 | výkon v Přehledu (R-184, migrace 171 neaplikovaná nikde): skóre, série, rekordy, graf, kalendář, měsíce, milníky, rozbor a zadání pro Claude, denní cíl; testy nad PGlite, vzhled na dočasné stránce 390–1440 px; za přihlášením neověřeno |
| CC08 | v kódu | 2026-12-08 | pruh „Dnes N z 30" a oslavy ve volacím režimu, karta na Dnes s pruhem a Pokračovat ve volání; za přihlášením neověřeno |
| CC09 | hotovo | 2026-12-08 | dokumentace (oddíl 15), R-184, paměť |
| navíc | v kódu | 2026-12-05 | ruční Přidat firmu a Nastavit stav v panelu firmy (bez migrace); testy nad PGlite, vzhled na dočasné stránce 390 a 1280 px; na produkci 2026-12-05 (`75719a3`), za přihlášením neověřeno |
| R-187 | v kódu | 2026-12-08 | nové výsledky (Zavolat jindy, Warm call s termínem do Hovorů, Schůzka, Nezájem, Nemá cenu volat, Nevolat; Nezvedl, Zavolat znovu a Špatné číslo bez tlačítka), pohled Zavolat jindy s vrácením do fronty, Poslat portfolio e-mailem (klávesa E); migrace 172 neaplikovaná nikde; testy nad PGlite, vzhled na dočasné stránce 390 a 1280 px |
| R-192 | v kódu | 2026-12-12 | úpravy sekce (oddíl 16): Zvedl / Nezvedl, čísla ze zvednutých hovorů, rychlá schůzka v kartě, údaje oběma směry, obor seznamu; migrace 179 (data) neaplikovaná nikde; testy nad PGlite, vzhled na dočasné stránce 390 a 1280 px |

---

## 13. Otázky k dalšímu rozvoji (bavíme se o nich, nestavět bez rozhodnutí)

1. **Skript a námitky:** mít ve volacím režimu text hovoru a zaškrtávat námitky („nemáme čas", „web máme",
   „drahé")? Pak by šlo měřit, která námitka padá nejčastěji v kterém oboru (robot to už měří).
2. ~~**Denní cíl:** např. 50 hovorů denně, ukazatel na Dnes a v hlavičce volacího režimu.~~ Hotové v CC07–CC08 (R-184, 30 hovorů, oddíl 15).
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

## 15. Výkon a motivace (CC07–CC09, R-184, 2026-12-08)

**Úspěch = domluvená schůzka.** Výsledky hovorů ve čtyřech skupinách: **Ano** = Schůzka · **Ne** = Nezájem, Nevolat ·
**Nedovoláno** = Nezvedl, Špatné číslo · **Rozjednané** = Warm, Zavolat znovu (ani úspěch, ani prohra).

- **Dny** podle `called_at` v Europe/Prague; **Ano po dnech** = firmy s `meeting_booked_at` v ten den (jako „Domluvené
  schůzky" v oddílu 6, takže se započte i schůzka domluvená později z Hovorů). **Úspěšnost** = schůzky / dovolané
  hovory, vždy s počty („2 z 14").
- **Denní cíl** `cold_callers.daily_goal` (migrace 171, 1–500, výchozí 30); bez filtru volajícího součet aktivních
  volajících. Nad cílem se počítá dál (1,5× a 2× mají vlastní hlášku).
- **Série** = pracovní dny v řadě s hovory ≥ cíl; víkend a státní svátek bez hovorů ji nepřeruší, pracovní den bez
  splněného cíle ano, dnešek až po skončení. Víkend se splněným cílem sérii prodlouží.
- **Skóre** Dnes / Týden / Měsíc proti předchozímu stejně dlouhému úseku do téže hodiny (týden do téhož dne a hodiny
  minulý týden). **Rekordy**: nejvíc hovorů a schůzek za den, schůzek za týden, nejdelší série, nejlepší úspěšnost
  dne s aspoň 15 dovolanými. **Milníky** (16) se neukládají, počítají se z historie s datem dosažení.
- **Odhad** „schůzka zhruba za N hovorů": hovory na schůzku za 30 dní minus hovory od poslední schůzky; pod 3
  schůzkami se neukáže.
- **Co z čísel plyne**: věty z pravidel (týden proti minulému, hovorů na schůzku, nejlepší a nejhorší hodina a den,
  obor nad a pod průměrem, podíl nedovolaných nad 60 %, dny se splněným cílem). Hlubší rozbor bez placeného API:
  „Zkopírovat rozbor pro Claude" poskládá čísla do zadání pro Claude Code (bez firem, jmen a telefonů).
- **Oslavy** ve volacím režimu: nejvýš jedna, pořadí schůzka → milník hovorů → rekord dne → splněný cíl (se sérií)
  → 2× → 1,5× cíle. Odchylka od plánu: ukazují se 8 s v pruhu (`aria-live`), ne toastem, aby nepřekryly toast se Zpět;
  a pruh se obnoví z `router.refresh()`, ne z návratové hodnoty akce zápisu.
- Kde: horní blok Přehledu, pruh v hlavičce volacího režimu, karta na Dnes (ukáže se i jen s firmami ve frontě).

## 16. Úpravy sekce (R-192, 2026-12-12)

Po rozboru dat z produkce (157 hovorů 8.–10. 12.: 0 poznámek, 1 délka, 47× Nevolat z prvního dne, e-mail ze schůzky
neuložený u firmy, schůzky v Hovorech jako Studený kontakt, údaje jen jedním směrem).

- **Volací režim, dva kroky.** Nejdřív Zvedl (1) / Nezvedl (2). Nezvedl = hotovo, firma se vrátí za 2 pracovní dny.
  Po Zvedl výsledky 1–7: Zavolat jindy, Warm call, Schůzka, Nezájem, Nemá cenu volat, Nevolat, Již domluvená schůzka;
  Esc vrátí krok. Zavolat jindy se ptá na termín (předvolby, vlastní, Bez termínu): s termínem stav `callback`
  („Zavolat v termínu", firma se vrátí sama), bez termínu `later` („Zavolat jindy", vrací Kryštof). Výsledek hovoru
  je v obou případech `callback` (Rozjednané).
- **Schůzka** = rychlý formulář v kartě (`quick-meeting.tsx`): den, čas, délka 15–90 min, e-mail. Stejná služba
  a kontext `cold` jako velký formulář; „Víc možností" otevře velký s vyplněným. E-mail se uloží k firmě, kontaktu
  i do Hovorů (`setColdLeadEmail`), řádek v Hovorech dostane Velký zájem (`hot`).
- **Počítání.** Hovor = zvednutý (`isReached`: ne Nezvedl, Špatné číslo, Odloženo). `ProgressDay.calls` a
  `ColdScore.calls` jsou zvednuté, `dials` všechna vytočení. Ze zvednutých: denní cíl a série, rekordy, milníky,
  graf (sloupec = vytočení po skupinách, nedovolané nahoře, čára cíle proti zvednutým), měsíce, úspěšnost, odhad
  schůzky, „jedna schůzka na N hovorů" v Přehledu. Z vytočení: dovolatelnost, mřížka kdy zvedají, rozpad výsledků,
  varování „nikdo nezvedl X %".
- **Údaje oběma směry.** Firma → kontakt a Hovory: `pushColdLeadDetails` po úpravě údajů, portfoliu a schůzce
  (`absorbIntoContact`, bez kontaktu rovnou Hovory). Kontakt → firma: `propagateContact` přepíše e-mail a telefon
  firmy, který byl prázdný nebo starý; Nevolat ne, telefon jen když ho nemá jiná firma. Warm u firmy s řádkem
  v Hovorech do něj zapíše termín, stav Slabý zájem (ne přes Velký a převedený) a poznámku; Zpět vrátí snímek
  (`hovory_before`) a poznámku smaže (`HOVORY_UNDO_CTES`).
- **Oprava výsledku** posledního hovoru srovná stav firmy (`correctionTransition`, Warm a Schůzka stav nemění),
  jen když stav od té doby nikdo nezměnil; Zpět posílá `restore`.
- **Panel firmy** (`admin/cold-panel-vysledek` nad `admin/cold-upravy`, `components/admin/cold/call-result.tsx`): ve Firmách
  a v Historii (`FirmPanelRoute` → `withCallResult`) má panel nahoře **Výsledek hovoru**: poznámka a tlačítka
  `COLD_OUTCOME_BUTTONS` jedním seznamem (Nezvedl první, bez kroku Zvedl / Nezvedl). Zapisuje přes `recordColdCallAction`
  jako volací režim, takže se počítá do Přehledu, Výkonu, „Dnes N z 30" i karty na Dnes; volající z localStorage
  volacího režimu, délka `null` (hovor bývá z mobilu). Zavolat jindy a Warm call se ptají na termín (`ColdWhenPicker`,
  i Bez termínu), Schůzka otevře velký formulář schůzky nad panelem (kontext `cold`). Po výsledku se panel zavře,
  Zpět v upozornění hovor smaže. Firma na Nevolat, Warm, Schůzka nebo Klient výsledek v panelu nemá. Ruční stav je
  pod „Změnit stav bez hovoru" (oddíl 4, Ruční práce bez hovoru), Zrušit Nevolat → Nová s potvrzením
  (`COLD_MANUAL_FROM` obsahuje `do_not_call`). Volací režim ukazuje v panelu jen stav bez hovoru.
- **Importy:** Seznamy bez oboru (obor celému seznamu, jen firmám bez oboru, i jejich hovorům; Zpět podle id).
  Průvodce se na obor zeptá v náhledu, když není sloupec Obor.
- **Délka hovoru** od zobrazení firmy, Zavolat ji začne znovu, nad 30 min `null`; u Nezvedl vždy `null`.
- **Migrace 179** (jen data): Nevolat z 8. 12. 2026 (pražský den) → Nemá cenu volat u hovorů i firem, jejichž
  poslední hovor to byl; schůzky z cold callingu → Velký zájem v Hovorech. Idempotentní.

