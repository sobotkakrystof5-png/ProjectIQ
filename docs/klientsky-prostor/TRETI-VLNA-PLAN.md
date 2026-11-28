# Klientský prostor — třetí vlna (R-162)

> Plán: společný kalendář, kontakt na Kryštofa, obrázky projektu a živé verze, sekce Proces se záznamem
> práce a nový Přehled. Navazuje na `PLAN.md` (KP00–KP17, R-121–R-131). Sezení KP18–KP22, stav v oddílu 7.
> Zadání Kryštofa 2026-11-28, volby k D-K21–D-K24 dal týž den.

## 1. Proč

Kryštof 2026-11-28 nad Přehledem `/klient`: „vypadá to opravdu hrozně". Dnešní Přehled je jedna věta
„Teď od vás nic nepotřebujeme." a karta zakázky s „Hotovo 0 %". Klient z něj nepozná, co se na webu
děje, kdy co bude, jak vypadá, ani jak Kryštofovi rychle zavolat. Kryštof chce:

1. **Kalendář jen pro sebe a klienta**, kam se samy propíšou termíny z kalendáře ZakazIQ.
2. **Kontakt:** jeho telefon, okamžité zavolání, napsat zprávu.
3. **Detail projektu s obrázky** projektu a živé verze a s odkazem, který Kryštof vloží.
4. **Pod Konzultacemi i Termíny:** co musíme dodržet a do kdy, v interaktivním kalendáři.
5. **Sekci Proces pod Fakturami:** všechno, co klient chtěl, se zapisuje samo. Klient ve zprávě
   zaškrtne „tohle chci", propíše se to, Kryštof na tom pracuje a eviduje se přesně, kdy a jak.
   K tomu evidence toho, co si spolu domluvili.
6. **Přeskládat Přehled** profesionálněji a s funkcemi, které pomůžou oběma stranám.

## 2. Rozhodnutí (Kryštof 2026-11-28)

| # | Otázka | Rozhodnutí |
|---|---|---|
| D-K21 | Co klient vidí ve společném kalendáři | Své **konzultace**, **termíny** (etapy, předání, úkoly s termínem, splatnost faktur) a **vybrané události**: u události v kalendáři adminu Kryštof zaškrtne „Vidí klient" a vybere zakázku. Ostatní Kryštofovy události klient nevidí (ani jako „obsazeno"; volné časy už je odečítají). Ve volném okně si klient rezervuje konzultaci kliknutím do kalendáře. |
| D-K22 | Jak se eviduje čas práce v Procesu | **Stopky + ruční zápis.** U položky v adminu Začít / Hotovo, nebo ruční „1 h 30 min, co jsem dělal". Hlášení z Claude Code navázané na položku přibude jako záznam samo. |
| D-K23 | Vidí klient odpracované hodiny | **Ne, jen co a kdy.** Klient vidí časovou osu (den, co se udělalo). Hodiny vidí jen Kryštof; sedí to s cenou podle hodnoty, ne hodin (R-147). |
| D-K24 | Odkud obrázky projektu | **Obojí:** ZakazIQ sám vyfotí živou verzi z odkazu (počítač i telefon, obnova jedním klikem) a Kryštof může nahrát vlastní obrázky (návrhy, mockupy) do galerie. |

Platí dál: D-K19 (klient nevidí Kryštofovu aktivitu) — proto Proces ukazuje **co a kdy se udělalo**, ne
„Kryštof právě pracuje". Zásada 4.1 z `PLAN.md`: do `portal` jen to, co má klient vidět, triggerem nebo
úzkou `SECURITY DEFINER` funkcí; hodiny, interní poznámky a Kryštofův kalendář do `portal` nikdy.

## 3. Jak to bude fungovat

### 3.1 Kontakt na Kryštofa (KP18)

- V adminu **Nastavení kontaktu pro klienty** (Profil): telefon, e-mail, WhatsApp ano/ne, kdy je
  k zastižení (volný text, např. „Po–Pá 9–17"), fotka/iniciály. Ukládá se do `admin_settings.client_contact`.
- Do `portal` jde kopie triggerem do jednořádkové tabulky `portal.studio` (jméno, telefon, e-mail,
  WhatsApp, dostupnost). Telefon dodavatele z faktury se **nepoužije** (DECISIONS #042 ho drží mimo
  `portal.invoices`); kontakt pro klienty je vědomě zvlášť a Kryštof ho může mít jiný.
- V prostoru **karta Kryštof**: iniciály nebo fotka, „Váš kontakt", tlačítka **Zavolat** (`tel:`),
  **Napsat zprávu** (chat zakázky), **WhatsApp** (`wa.me`, je-li zapnuté), **E-mail**. Na telefonu
  v liště nahoře ikona telefonu, ať je zavolání vždy na jedno klepnutí. Mimo „k zastižení" věta
  „Teď nejspíš nezvednu, napište zprávu a ozvu se."

### 3.2 Obrázky projektu a živé verze (KP19)

- U zakázky v adminu karta **Obrázky**: odkaz na živou verzi (dnešní `projects.project_url`, popisek
  „Odkaz pro klienta") a tlačítko **Vyfotit živou verzi**. Server otevře stránku v Chromiu (stávající
  `puppeteer-core` + `@sparticuz/chromium`, semafor R-138) ve dvou šířkách: počítač 1440 × 900
  a telefon 390 × 844, uloží PNG → WebP/JPEG do soukromého úložiště a zapíše čas snímku.
- **Ochrana (SSRF):** jen `https`, jen veřejná adresa (DNS se ověří, soukromé a místní IP odmítnout,
  i po přesměrování), strop 15 s, strop velikosti, žádné cookies ani přihlášení. Spouští jen admin,
  nejvýš 1× za minutu na zakázku. Zápis do `.claude/security/DECISIONS.md`.
- **Galerie:** Kryštof nahraje PNG/JPEG/WebP (typ podle obsahu, ne přípony, jako přílohy chatu), popisek,
  druh **Návrh / Hotové / Před**, pořadí přetažením, skrýt před klientem. Úložiště: Supabase Storage
  (bucket `chat-prilohy` už je, D-K18) s vlastním prefixem `projekty/<zakázka>/…`, soubory jen přes
  náš server s kontrolou členství; CSP se nemění (`img-src 'self'`).
- **Klient vidí:** v Přehledu a v detailu zakázky velký náhled živé verze (přepínač Počítač / Telefon),
  „Otevřít web", datum snímku a galerii návrhů s lupou. Bez snímku jen odkaz; bez odkazu nic.
- Snímek se volitelně obnoví sám po schváleném hlášení z Claude Code (vypnutelné), jinak ručně.

### 3.3 Kalendář a Termíny (KP20)

- **Kalendář adminu:** v okně události nový výběr **Zakázka** a přepínač **Vidí klient** (výchozí
  vypnuto; u konzultací vždy zapnuto). `calendar_events.project_id` už existuje, přibude
  `client_visible`. Projekce do `portal.events` jen pro viditelné události: čas, název, místo nebo
  odkaz na Meet, krátký popis pro klienta (vlastní pole, ne interní popis).
- **Termíny** = jeden seznam „co musíme dodržet a do kdy", skládaný z dat, která už existují:
  termíny etap (`project_phases.due_date`), termín zakázky (`projects.deadline`, „Předání"), úkoly
  klienta s termínem etapy, splatnost nezaplacených faktur, konzultace. Každý řádek říká **kdo je na
  tahu** (my / vy), stav (v plánu, blíží se ≤ 3 dny, po termínu, hotovo) a odkaz na místo, kde se to řeší.
  Žádná nová tabulka termínů — jen nový pohled `portal.deadlines` nad projekcemi.
- **V prostoru sekce Kalendář** (dnešní Konzultace přejmenované na „Konzultace a termíny"):
  - nahoře **Termíny** (nejbližší tři, zbytek rozbalit),
  - **kalendář** měsíc / týden / seznam (na telefonu výchozí seznam): konzultace, viditelné události,
    termíny jako celodenní štítky, volná okna pro konzultace jako šrafovaná plocha,
  - klik do volného okna = rezervace konzultace (stávající `portal.book_consultation`), klik na vlastní
    konzultaci = přesunout / zrušit (R-126 beze změny),
  - **„Přidat do mého kalendáře"**: soubor `.ics` u každé události a odběr celého kalendáře přes tajný
    odkaz (webcal, jen čtení, jde zneplatnit) — viz návrh N3, rozhodne se v KP20.

### 3.4 Proces: co klient chtěl, co se dělá a kdy (KP21)

Položka Procesu = jeden požadavek klienta, na kterém se dá pracovat a odškrtnout ho.

- **Vznik:**
  1. Klient u své zprávy v chatu klepne **„Chci tohle udělat"** (zaškrtnutí). Zpráva dostane štítek
     a vznikne položka v Procesu s textem zprávy (snímek textu, neměnný) a časem. Kryštof dostane zvonek.
  2. Kryštof u kterékoli zprávy klienta v adminu **„Přidat do Procesu"** (i z několika zpráv naráz,
     navazuje na „Udělat z toho zadání", R-127), klient ji pak v Procesu potvrdí „Ano, chci".
  3. Kryštof založí položku ručně (např. z hovoru); klient ji potvrdí.
- **Stavy:** Čeká na potvrzení → Přijato → Pracuji na tom → Ke kontrole → Hotovo (klient potvrdí
  „Sedí" nebo vrátí „Ještě upravit"), případně Odloženo / Nebude (s důvodem). Každá změna se zapíše
  do časové osy položky (kdo, kdy, co).
- **Záznam práce (jen admin):** u položky **Začít** spustí stopky (jedny běžící naráz; zapomenuté se
  po 4 h zeptají ve zvonku), **Hotovo** je zastaví a zeptá se na jednu větu „co jsem udělal". Ruční
  zápis: datum, délka, věta. Hlášení z Claude Code (KP04) jde navázat na položku: skript dostane
  `--polozka` a záznam práce vznikne sám (čas od–do ze sezení, je-li k dispozici, jinak bez délky).
  V adminu součet hodin za položku, zakázku a měsíc, a **efektivní hodinová sazba zakázky** (cena /
  hodiny) jen pro Kryštofa — podklad pro cenová pravidla navrhovače (R-147, R-157).
- **Klient vidí:** seznam položek po stavech, u každé časovou osu „28. 11. přijato · 29. 11. pracuji ·
  2. 12. hotovo, ke kontrole" a věty ze záznamů práce (bez délek), tlačítka Sedí / Ještě upravit.
- **Dohody (evidence toho, co jsme si domluvili):** každá položka nese, kdo ji navrhl a kdo ji potvrdil,
  s časem a neměnným textem; potvrzená položka = dohoda. Stránka Proces má filtr **Dohody** (vše
  potvrzené oběma stranami) a export do PDF „Co jsme si domluvili" (stejná cesta jako předávací
  dokument). Chce to potvrzení Kryštofa, že tohle myslel slovy „evidovat, co bylo mezi mnou
  a klientem domluvené" (oddíl 6, D-K25).
- **Admin:** v detailu zakázky záložka Proces; nová obrazovka **Práce › Proces** přes všechny klienty
  (sloupce Čeká / Přijato / Pracuji / Ke kontrole, běžící stopky nahoře), na Dnes karta „Rozpracované
  položky".
- Text klienta je nedůvěryhodný vstup: do Claude Code jen přes stávající zadání s pevnými pravidly
  (R-159), nikdy se nespustí sám.

### 3.5 Nový Přehled (KP18, doplní KP19–KP21)

Místo věty „Teď od vás nic nepotřebujeme" jeden **stavový řádek** a pod ním mřížka karet. Pořadí podle
toho, co klient hledá první: co se děje → co po mně chtějí → kdy co bude → jak to vypadá → peníze.

```
Počítač (1280+):
┌───────────────────────────────────────────────────────────────────────────────┐
│ Dobrý den, Jane.  Web pro kavárnu běží podle plánu.            [K] Kryštof    │
│ Teď: Vývoj (etapa 2 ze 4) · další termín Předání návrhu 12. 12. Zavolat Napsat│
├───────────────────────────────────────────────┬───────────────────────────────┤
│ ŽIVÁ VERZE                    Počítač|Telefon │ NA TAHU JSTE VY (2)           │
│ ┌───────────────────────────────────────────┐ │ ▢ Dodat fotky interiéru  12.12│
│ │                                           │ │ ▢ Schválit návrh menu  [Otevř]│
│ │          snímek webu (1440 px)            │ ├───────────────────────────────┤
│ │                                           │ │ TERMÍNY                       │
│ └───────────────────────────────────────────┘ │ čt 4. 12. Konzultace 14:00  Meet│
│ Vyfoceno dnes 9:12 · [Otevřít web]            │ 12. 12. Předání návrhu    my  │
├───────────────────────────────────────────────┤ 20. 12. Spuštění webu     my  │
│ POSTUP                                        │ [Celý kalendář]               │
│ ● Analýza ─ ● Návrh ─ ◐ Vývoj ─ ○ Spuštění     ├───────────────────────────────┤
│ 50 %   Vývoj do 12. 12.                       │ PENÍZE                        │
├───────────────────────────────────────────────┤ Zaplaceno 12 000 / 20 000 Kč  │
│ PROCES  2 pracuji · 1 ke kontrole · 5 hotovo  │ ▓▓▓▓▓▓▓▓░░░░  Zbývá 8 000 Kč  │
│ ◐ Menší logo v hlavičce        pracuji 29.11. │ Faktura 2026007 splatná 10.12.│
│ ◎ Galerie na úvodní stránce ke kontrole [Sedí]├───────────────────────────────┤
│ [Celý proces]                                 │ POSLEDNÍ ZPRÁVY       [Napsat]│
├───────────────────────────────────────────────┤ Kryštof: Posílám návrh… 2 h  │
│ CO JE NOVÉHO                                  │                               │
│ 29. 11. Hotová stránka Menu (z hlášení)       │                               │
│ 27. 11. Schválen návrh barev                  │                               │
└───────────────────────────────────────────────┴───────────────────────────────┘

Telefon (390): stavový řádek → Na tahu jste vy → Živá verze (telefonní snímek) → Termíny →
Proces → Peníze → Co je nového. Dole lišta: Přehled · Zprávy · Kalendář · Proces · Více
(Faktury, Vaše údaje). Ikona telefonu vpravo nahoře.
```

- Stavový řádek se skládá z dat, ne z AI: „běží podle plánu" (žádný termín po splatnosti),
  „jeden termín se blíží" (≤ 3 dny), „čekáme na vás" (úkol klienta po termínu). Žádné vymyšlené věty.
- Víc zakázek: nahoře přepínač zakázek (chips), karty platí pro vybranou; hotové zakázky dole sbaleně.
- Prázdné stavy s užitkem: bez snímku „Ukázku webu sem dám, jakmile bude první verze.", bez termínů
  „Termíny doplním po první konzultaci." + Domluvit konzultaci.
- Menu vlevo: **Přehled, Zprávy (zakázky jako kanály), Kalendář, Proces, Faktury**, dole Kryštof
  (kontakt), Vaše údaje, Odhlásit. Spodní lišta telefonu z 4 na 5 položek.

### 3.6 Vzhled a UX (pro všechna sezení)

- Dílky beze změny palety; víc **hierarchie**: jeden velký prvek (živá verze) na obrazovku, ostatní
  karty stejné výšky v mřížce, popisky sekcí malé, čísla v `font-num`.
- Stav = tón z `lib/admin-status.ts` logiky (signal = čeká na vás, info = běží, success = hotovo,
  danger = po termínu), v prostoru stejné tóny přes tokeny `[data-app="ws"]`.
- Postup jako osa etap s tečkami (hotovo plná, běží půl, čeká prázdná) místo holého „Hotovo 0 %".
- Kostlivce při načítání ve tvaru karet, ať se nic nepřeskládá; plochy ≥ 44 px; `prefers-reduced-motion`.
- Texty podle `zakaziq-ux-texty-cs`, oslovení vy, obyčejná čeština, žádný žargon („deploy", „issue").

## 4. Data a bezpečnost (návrh, upřesní sezení)

| Sezení | Migrace (od 147; 146 drží R-161) | Co přibude |
|---|---|---|
| KP18 | 147 | `admin_settings.client_contact` (jsonb), `portal.studio` (1 řádek) + trigger, grant čtení `portal_app` |
| KP19 | 148 | `project_media` (zakázka, druh `snimek_pc`/`snimek_tel`/`navrh`/`hotove`/`pred`, cesta v úložišti, mime, rozměry, popisek, pořadí, viditelné, čas), projekce `portal.media` bez cesty, `portal.media_file(id, member)` jako u příloh, mazání přes frontu `storage_deletions` |
| KP20 | 149 | `calendar_events.client_visible`, `client_title`, `client_note`; projekce `portal.events` (trigger), pohled `portal.deadlines`, případně `portal.calendar_feeds` (token odběru, hash) |
| KP21 | 150+ | `work_items` (zakázka, zdroj zprávy, text-snímek, kdo navrhl/potvrdil a kdy, stav, pořadí), `work_item_events` (časová osa), `work_time_entries` (jen `public`, `portal_app` bez práv: od, do, minuty, věta, zdroj stopky/ruční/claude_code), projekce `portal.work_items` + `portal.work_item_events` (věty, ne délky), funkce `portal.request_work_item(message)`, `portal.confirm_work_item`, `portal.review_work_item` |

- Retence: obrázky, položky a záznamy práce spadají pod R-076 (3 roky od posledního pohybu dokončené
  zakázky); doplnit `purge_client_retention`, `portal_export_member` a `portal_erase_member` (R-131).
- Každé sezení: testy oddělení klientů nad PGlite (klient A nevidí B, `portal_app` nevidí hodiny ani
  cesty souborů), `web-security-review`, zápis do `.claude/security/`.

## 5. Návrhy navíc (co by pomohlo oběma stranám)

Seřazeno podle poměru užitek / práce. Nic z toho není v KP18–KP21, dokud to Kryštof nevybere (D-K26).

| # | Návrh | Pro koho | Práce |
|---|---|---|---|
| N1 | **Páteční souhrn e-mailem** (co se tento týden udělalo z Procesu a hlášení, co dál, nejbližší termín; jen když se něco stalo) | klient vidí pokrok bez přihlášení, méně „jak to vypadá?" zpráv | S |
| N2 | **„Mám dotaz / Nahrát podklady / Domluvit konzultaci"** jako tři rychlé akce na Přehledu | klient nehledá, kam kliknout | S |
| N3 | **Odběr kalendáře do Google/Apple kalendáře klienta** (webcal s tajným odkazem) | termíny má klient ve svém telefonu | S |
| N4 | **Výkaz času a efektivní hodinovka** v adminu po zakázkách a měsících, napojené na navrhovač nabídek | Kryštof vidí, které zakázky se vyplatí, a zpřesní ceny | M |
| N5 | **Komentáře přímo do snímku** (klient klikne do obrázku návrhu a napíše „tohle menší"; vznikne položka Procesu s výřezem) | méně nedorozumění u zpětné vazby | M |
| N6 | **Porovnání Před / Po** (starý web vs nový, posuvník) a po spuštění **rychlost webu** (PageSpeed) a **dostupnost** (kontrola 1× denně) | klient vidí hodnotu, kterou zaplatil; podklad pro správu 999 Kč | M |
| N7 | **Odpočet do spuštění** a milník „Web je venku" s tlačítkem sdílet | radost a doporučení | S |
| N8 | **Dokumenty projektu**: smlouva, nabídka, předávací dokument, přístupy (KP08 odložené) na jednom místě | klient nehledá v e-mailech | M |
| N9 | **Upozornění v telefonu** (PWA push) na novou zprávu a „ke kontrole" | rychlejší odpovědi | M |
| N10 | **Kanban Procesu v adminu napříč klienty** s běžícími stopkami na Dnes | Kryštof ví, na čem dělá | v KP21 |

## 6. Otevřené otázky pro Kryštofa

Kryštof 2026-11-28 rozhodl D-K26 (všechny návrhy N1–N10; N1 jako shrnutí po každé schůzce, ne páteční
souhrn), D-K27 (ano, vypnutelné) a D-K28 (ano, s větou). Týž den potvrdil i **D-K25**: „evidovat, co jsme
si domluvili" = položky Procesu potvrzené oběma stranami + PDF „Co jsme si domluvili". Otevřené otázky nezbyly.

## 7. Sezení a stav

Rozfázování do šesti fází a sezení **KP18–KP25** (pořadí, závislosti, co patří kam a kdy je hotovo) je
v [`TRETI-VLNA-FAZE.md`](TRETI-VLNA-FAZE.md), stav se vede tam. Čísla sezení z původní verze tohoto
oddílu (KP19 obrázky, KP20 kalendář, KP21 Proces, KP22 návrhy) neplatí.
