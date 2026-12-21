# Reklamy — plán

> Zdroj pravdy pro sezení **RK01–RK07**. Rozhodnutí **R-205** (`memory/rozhodnuti.md`).
> Vznikl 2026-12-20 z brainstormingu s Kryštofem, průzkumu kódu a skutečného reklamního účtu (Meta MCP).
> Stav sezení se zapisuje do oddílu 15 po každém sezení. Oddíl 16 jsou otázky k dalšímu rozvoji.

---

## 1. Co stavíme jednou větou a co bude vidět

**Jednou větou:** v adminu je nová sekce **Reklamy**, která čte kampaně, sady reklam a reklamy z Mety,
spojí je s tím, co se s lidmi z reklam dělo v CRM (lead → schůzka → klient → zaplacená faktura),
a každý týden z toho udělá rozbor s doporučeními. Změny dělá Kryštof v Ads Manageru, aplikace si je
sama zapíše do deníku a po týdnu vyhodnotí, jestli pomohly.

**Není to druhý Ads Manager.** Ads Manager říká, co se stalo. Reklamy v adminu říkají, kolik stál
skutečný klient, co z čísel plyne a co udělat dál, a pamatují si, co už jsme zkoušeli.

Co Kryštof uvidí:

- **Přehled** (výchozí): útrata, trychtýř od zobrazení po tržby, cena za každý krok, srovnání s minulým
  obdobím, tři věty „co z čísel plyne", upozornění.
- **Kampaně:** strom kampaň → sada → reklama v jedné tabulce, detail v pravém panelu.
- **Reklamy:** galerie kreativ s čísly a značkou únavy.
- **Leady:** kdo přišel z které reklamy a co se s ním stalo dál.
- **Rozbory:** rozbory od AI a doporučení k rozhodnutí.
- **Deník a poznatky:** změny s důvodem a výsledkem, ověřená pravidla.
- **Nastavení:** účty, cíle, upozornění, kontext podnikání pro AI.
- Karta **Reklamy** na Dnes, jen když je co řešit.

---

## 2. Rozhodnutí (Kryštof 2026-12-20, zapsáno jako R-205)

| # | Rozhodnutí |
|---|---|
| D-R1 | **Vlastní reklamy i klienti.** Teď účet Vizeon, model je od začátku připravený na víc reklamních účtů a na účet přiřazený klientovi (kontakt, zakázka). Správa reklam jako služba a zpráva v klientském prostoru přijdou později (RK07). |
| D-R2 | **Měřítko úspěchu je cena za klienta a tržby.** Trychtýř končí zaplacenou fakturou. Dokud je klientů málo, řadí se podle ceny za schůzku, pak podle ceny za lead. Srovnatelné s cold callingem (R-184) a AI asistentem. |
| D-R3 | **Data přes Meta Marketing API v aplikaci**, systémový uživatel ve firmě Vizeon. Meta MCP zůstává pro rozbory a práci s Claudem, aplikace přes něj data netahá. |
| D-R4 | **Aplikace v Metě nic nemění, jen čte a doporučuje.** Žádné pozastavení, rozpočty ani tvorba kampaní z aplikace. Změny dělá Kryštof v Ads Manageru (nebo Claude přes MCP na jeho pokyn), aplikace je sama pozná a zapíše do deníku. Stačí oprávnění `ads_read`. |
| D-R5 | **Nejdřív kód a rozhraní, pak skutečná data.** RK01–RK04 běží nad ukázkovým zdrojem dat se stejným tvarem jako Meta, RK05 vymění zdroj za Marketing API. Rozhraní se tím nemění. |
| D-R6 | **AI rozbor v předplatném, ne přes placené API** (stejně jako R-149, R-184): kontext ke zkopírování do Claude Code a týdenní cloudová úloha, která rozbor zapíše zpátky do adminu. |
| D-R7 | **Doporučení se jen schvaluje jako úkol.** „Udělám to" vytvoří položku k provedení v Ads Manageru; až synchronizace změnu uvidí, spáruje ji s doporučením. AI navrhuje, člověk rozhoduje (R-084, R-111). |

Navazuje na R-176 (poptávka do Hovorů), R-141 (kontakt je zdroj údajů), R-179 a R-184 (cold calling,
měření), R-149 (cloudová úloha v předplatném), R-092 (dávky), R-081 a R-103 (Dílky v adminu), R-202 (náklady).

---

## 3. Dnešní stav (2026-12-20)

- **Reklamní účty (Meta MCP):** `1072376125477100` pod firmou Vizeon (aktivní, CZK, platební metoda je)
  a `2235452130197205` bez firmy a bez platební metody. Ve Vizeonu je **jediná kampaň**: podpořený příspěvek
  z Instagramu „Kuba otevírá zabouchnuté dveře…" (cíl prokliky, rozpočet 55 Kč, 619 zobrazení, 32 kliků,
  CTR 5,17 %, 1,94 Kč za proklik, od 2026-11-06). **Začínáme prakticky od nuly**, sekce musí dávat smysl
  i s malým rozpočtem a jednou dvěma kampaněmi.
- **V repu nic k reklamám není.** Poptávky z webů (`lib/web-leads.ts`, `lib/lead-origins.ts`) UTM ani
  `fbclid` neukládají. Náklady mají kategorie (`lib/admin/costs.ts`), útrata za reklamy se tam zatím nepíše.
- **Vzory k převzetí:** pohledy přes `?pohled=` a pravý panel z cold callingu (`app/dashboard/cold-calling/`,
  `components/admin/cold/`), čísla a grafy `components/admin/stats/`, karta na Dnes v `Suspense`,
  „Zkopírovat rozbor pro Claude" (`lib/admin/cold/analysis-prompt.ts`), cloudová úloha s vstupy
  `/api/public/rozbory` (R-149), minutový spouštěč z pg_cron (`/api/cron/meeting-reminders`).

---

## 4. Smyčka učení (jádro celé sekce)

```
Synchronizace: čísla z Mety + výsledky z CRM
        ↓
Rozbor (AI, týdně nebo na požádání): co funguje, co ne, proč
        ↓
Doporučení → Kryštof: Udělám to / Zamítnout / Později
        ↓
Změna v Ads Manageru → synchronizace ji pozná → záznam v Deníku
   (co se změnilo, před a po; Kryštof dopíše proč a co čeká)
        ↓
Po 7 dnech: aplikace porovná 7 dní před a po → návrh výsledku (pomohlo / beze změny / horší)
        ↓
Potvrzený výsledek → Poznatek („co víme") → každý další rozbor ho dostane v kontextu
```

Proč takhle: rozbor bez paměti opakuje obecné rady. Rozbor, který ví „zkoušeli jsme širší publikum
a cena leadu stoupla o 60 %", radí konkrétně pro vás.

---

## 5. Pohledy a obrazovky

Adresa `/dashboard/reklamy?pohled=…`, nahoře přepínač pohledů, období (7 / 30 / 90 dní / tento měsíc / vše)
a výběr účtu (jen když jich je víc). Menu: nová skupina **Marketing** mezi Prací a Penězi, položka
**Reklamy** s odznakem počtu otevřených upozornění.

### 5.1 Přehled (výchozí)
- **Pruh čísel:** útrata (proti měsíčnímu plánu), leady, schůzky, klienti, tržby, návratnost (tržby / útrata).
  U každého čísla změna proti minulému stejně dlouhému období a počet, ze kterého vychází.
- **Trychtýř:** zobrazení → prokliky → leady → schůzky → klienti → tržby, mezi kroky procento a cena za krok.
- **Co z čísel plyne:** nejvýš tři věty z pravidel (bez AI), např. „Kampaň X má o 45 % levnější lead než
  průměr a utrácí jen 20 % rozpočtu." Stejný vzor jako `lib/admin/cold/insights.ts`.
- **Graf po dnech:** útrata a leady, čára denního plánu.
- **Upozornění** (oddíl 7) a poslední rozbor s otevřenými doporučeními.
- **Prázdný stav bez účtu:** co sekce umí a jeden krok „Připojit reklamní účet" (do RK05 odkaz do Nastavení
  s vysvětlením). **S účtem bez dat:** „Zatím tu nic neběží" a odkaz na návod k první kampani.

### 5.2 Kampaně
- Jedna tabulka, řádek kampaně se rozbalí na sady a sada na reklamy. Sloupce: stav, útrata, výsledky,
  cena za výsledek, leady, schůzky, klienti, cena za klienta, CTR, frekvence. Řazení kliknutím do hlavičky
  (`lib/admin-table.ts`), filtr stavu (běží / pozastavené / vše). Pod 640 px karty.
- **Panel vpravo:** čísla za období, graf po dnech, nastavení jen ke čtení (cíl, rozpočet, strategie, publikum
  v lidské řeči, umístění, odkaz), leady z této části, změny z deníku, doporučení, tlačítko **Otevřít v Ads
  Manageru** (přímý odkaz na kampaň, sadu nebo reklamu).

### 5.3 Reklamy (kreativy)
- Galerie karet: náhled obrázku nebo videa, text, výzva k akci, cílová adresa, čísla (útrata, CTR,
  cena za lead, leady → klienti).
- Značky: **Nejlepší** (nejnižší cena za lead nebo klienta při dostatku dat), **Unavená** (frekvence nad
  limit a CTR klesá), **Málo dat**.
- Řazení podle ceny za lead, za klienta, útraty.

### 5.4 Leady
- Výpis leadů s přiřazenou reklamou: kdy, odkud (formulář Mety, web s UTM, ručně), kampaň → sada → reklama,
  stav v CRM (v Hovorech, schůzka, zakázka, zaplaceno, ztracený) a proklik na kontakt.
- **Nepřiřazené poptávky** z webů za období: přiřadit ke kampani ručně (lead přišel „z Instagramu").
- Upozornění na leady z reklam, na které nikdo nereagoval do 24 hodin. Lead za peníze nesmí vychladnout.

### 5.5 Rozbory
- Seznam rozborů (datum, období, zdroj: cloudová úloha / vloženo z Claude Code), detail jako čitelný text.
- **Doporučení** z rozboru jako karty: co, proč, očekávaný dopad, priorita, čeho se týká (odkaz do Kampaní).
  Tlačítka **Udělám to** / **Zamítnout** (s důvodem, AI se z něj učí) / **Později**, vše se Zpět.
- **Zkopírovat kontext pro Claude** a **Vložit rozbor** (rozbor napsaný v Claude Code se vloží zpátky,
  doporučení se z textu rozpoznají ve stanoveném tvaru).

### 5.6 Deník a poznatky
- **Deník:** časová osa změn. Automatické ze synchronizace (oddíl 9) i ruční („změnil jsem text na webu").
  U každé: co, před → po, **Proč** a **Co čekám** (doplní Kryštof), po 7 dnech návrh výsledku s čísly
  před a po, potvrzení jedním klikem.
- **Poznatky:** krátké věty s důkazem („video s člověkem: lead o 40 % levnější, 3 kampaně, listopad 2026"),
  jistota (jeden pokus / opakovaně ověřeno), archivace.

### 5.7 Nastavení
- **Účty:** připojené reklamní účty, vlastník (moje podnikání / klient s výběrem kontaktu a zakázky),
  poslední synchronizace a chyba.
- **Cíle:** měsíční rozpočet, nejvyšší přijatelná cena za lead, cílová cena za klienta, průměrná hodnota
  zakázky (když chybí tržby).
- **Upozornění:** zapnout a vypnout jednotlivá pravidla, prahy.
- **Kontext podnikání pro AI:** co prodávám, komu, za kolik, čím se liším, co v reklamách nechci
  (volný text, předvyplněný z `PRODUCT.md` a cenových pravidel nabídek).

### 5.8 Karta na Dnes
Jen když je co řešit: nové leady z reklam bez reakce, upozornění, doporučení čekající na rozhodnutí,
změny v deníku bez „proč", vyhodnocení po 7 dnech. Jinak se nezobrazí (prázdný stav nekreslit).

---

## 6. Čísla a jak se počítají

| Číslo | Výpočet |
|---|---|
| Útrata | součet `spend` z denních čísel za období (z Mety), jen v měně účtu; různé měny se nesčítají |
| Zobrazení, dosah, prokliky, CTR, frekvence | z Mety; CTR = prokliky na odkaz / zobrazení; frekvence za období z Mety, ne průměr dnů |
| Výsledky a cena za výsledek | z Mety podle cíle kampaně (u prokliků = prokliky) |
| **Lead** | kontakt nebo poptávka v CRM s přiřazením k reklamě (oddíl 8) ve sledovaném období; jeden člověk = jeden lead za 30 dní |
| Lead podle Mety | `lead` z Mety; ukazuje se vedle CRM leadů, rozdíl je vidět (formulář vyplnil, ale do CRM nedorazil) |
| **Schůzka** | přiřazený lead, který má domluvenou schůzku (služba schůzek, R-177) |
| **Klient** | přiřazený lead, z jehož kontaktu vznikla zakázka |
| **Tržby** | zaplacené faktury zakázek toho kontaktu vystavené do 12 měsíců od leadu, jen CZK (cizí měny zvlášť, R-049) |
| Cena za lead / schůzku / klienta | útrata / počet; při nule pomlčka, ne nekonečno |
| Návratnost | tržby / útrata; když tržby chybí a je vyplněná průměrná hodnota zakázky, zobrazí se „odhad" zřetelně odlišeně |
| Atribuce | poslední přiřazená reklama před vznikem leadu (last click); lead se počítá jen jednou |

**Opravy z Mety:** Meta čísla zpětně upravuje (až ~28 dní). Synchronizace proto vždy přepíše posledních
28 dní, starší dny se už nemění. Dnešek je označený jako neúplný.

**Málo dat:** u ceny za lead pod 5 leady a u ceny za klienta pod 3 klienty se ukáže šedě s poznámkou
„málo dat" a pravidla z něj nedělají závěry (stejně jako značka *Málo dat* u oborů v cold callingu).

---

## 7. Upozornění (výchozí prahy, mění se v Nastavení)

| Pravidlo | Kdy |
|---|---|
| Lead bez reakce | lead z reklamy je 24 h bez hovoru, poznámky nebo schůzky |
| Drahý lead | cena za lead za 3 dny > nejvyšší přijatelná cena (jen s ≥ 3 leady) |
| Utrácí bez výsledku | kampaň utratila > 2× nejvyšší cenu za lead a nemá žádný lead |
| Neutrácí | kampaň je aktivní a 24 h má nulovou útratu |
| Únava | frekvence za 7 dní > 3,5 a CTR klesl o > 30 % proti předchozím 7 dnům |
| Zamítnutá reklama | stav reklamy od Mety „zamítnuto" nebo „s problémem" |
| Rozpočet | útrata za měsíc > 90 % a > 100 % měsíčního plánu |
| Synchronizace | poslední úspěšná synchronizace starší než 26 h, nebo chyba přístupu (vypršelý token) |

Upozornění se ukládají a mají stav (otevřené / vyřešené / skryté), aby se stejné neopakovalo každý den.
Odznak v menu = otevřená upozornění.

---

## 8. Přiřazení leadu k reklamě (spojení s CRM)

Tři zdroje, v pořadí důvěry:

1. **Formuláře Mety (Lead Ads)** (RK06): webhook přinese lead s `ad_id`, `adset_id`, `campaign_id`
   a `form_id`. Založí kontakt (`ensureContact`) a řádek v Hovorech se zdrojem „Reklama" (stejná cesta jako
   R-176), přiřazení je jisté.
2. **UTM a `fbclid` z webu** (RK06): odkazy reklam dostanou `url_tags`
   (`utm_source=meta&utm_medium=paid&utm_campaign={{campaign.id}}&utm_content={{ad.id}}`), formuláře na
   vizeon.cz a dalších webech je pošlou s poptávkou, admin je uloží a spáruje podle ID.
3. **Ručně:** v Leadech nebo u kontaktu „Přišel z reklamy" s výběrem kampaně (když člověk zavolal sám).

Přiřazení žije ve vlastní tabulce (`ads_attributions`), takže se nesahá do stávajících tabulek poptávek
a Hovorů, jen se na ně odkazuje.

---

## 9. Deník změn ze synchronizace

Aplikace nic nemění (D-R4), takže změny musí poznat sama:

- Každá synchronizace porovná nastavení kampaní, sad a reklam s uloženým stavem: **stav** (běží /
  pozastaveno), **rozpočet**, **strategie nabídek**, **cíl optimalizace**, **publikum** (otisk cílení),
  **kreativa** (text, obrázek, odkaz), **nová / smazaná** položka.
- Rozdíl = záznam v deníku se zdrojem „synchronizace", hodnotou před a po. Víc změn téže položky
  v jedné synchronizaci = jeden záznam.
- Později doplní detail Meta Activity Log (`/act_{id}/activities`), kdo a kdy přesně změnu udělal.
- Záznam spáruje otevřené doporučení se stejnou položkou a druhem změny → doporučení „provedeno".
- **Vyhodnocení po 7 dnech:** porovná 7 dní před změnou a 7 dní po (cena za lead, CTR, útrata, leady),
  navrhne výsledek, při málo datech napíše „zatím nelze říct" a počká dalších 7 dní.

---

## 10. Kontext pro AI a rozbory

**Kontext** (`lib/admin/ads/context.ts`) je jeden text v Markdownu, skládaný jen z dat aplikace:

1. Podnikání a cíle (Nastavení: kontext, rozpočet, limity).
2. Souhrn účtu za období a za minulé období.
3. Kampaně → sady → reklamy s čísly, nastavením v lidské řeči a texty kreativ.
4. CRM: leady, schůzky, klienti a tržby po kampaních a reklamách (bez jmen a kontaktů, jen počty).
5. Deník za 90 dní s důvody a výsledky, potvrzené poznatky, zamítnutá doporučení s důvodem.
6. Zadání: co chceme od rozboru a **přesný tvar odpovědi** (souhrn, co funguje, chyby, příležitosti,
   doporučení jako seznam s poli `co`, `proc`, `ocekavany_dopad`, `priorita`, `tyka_se`).

**Tři cesty:**

- **Zkopírovat kontext pro Claude** → vložit do Claude Code (i s Meta MCP pro detaily) → výsledek
  **Vložit rozbor** zpátky.
- **Týdenní cloudová úloha** (pondělí ráno, skill `zakaziq-rozbor-reklam` v repu): `GET /api/public/reklamy/kontext`
  s klíčem, rozbor (smí číst Meta MCP), `POST /api/public/reklamy/rozbory`. Stejný vzor jako R-149.
- **Ručně se mnou** v Claude Code, když chce Kryštof hned něco upravit v Metě.

Text od AI je nedůvěryhodný vstup: ukládá se jako text, vykresluje bez HTML, doporučení se ověří
Zodem (délky, povolené hodnoty, `tyka_se` musí existovat v účtu).

---

## 11. Datový model (migrace 188, schéma `public`, role `admin_app`)

| Tabulka | Co drží |
|---|---|
| `ads_accounts` | reklamní účet: `provider` ('meta'), `external_id`, název, měna, časová zóna, `owner` ('self' / 'client'), `contact_id`, `project_id`, `is_demo`, `last_synced_at`, `sync_error` |
| `ads_campaigns` | `account_id`, `external_id`, název, cíl, stav, efektivní stav, denní / celkový rozpočet, strategie, začátek, konec, `settings_hash`, `raw` jsonb; unikát `(account_id, external_id)` |
| `ads_adsets` | `campaign_id`, totéž + cíl optimalizace, umístění, `targeting` jsonb a `targeting_summary` (lidská věta) |
| `ads_ads` | `adset_id`, totéž + `creative` jsonb (nadpis, text, obrázek, video, výzva, odkaz, `url_tags`), náhled |
| `ads_insights_daily` | `account_id`, `level`, `external_id`, `day`, útrata `numeric(12,2)`, zobrazení, dosah, prokliky, prokliky na odkaz, výsledky, leady podle Mety, frekvence, video jsonb; unikát `(account_id, level, external_id, day)` |
| `ads_attributions` | přiřazení leadu: odkaz na kontakt / řádek Hovorů / poptávku z webu, `campaign_ext`, `adset_ext`, `ad_ext`, UTM, `fbclid`, zdroj ('lead_form' / 'utm' / 'manual'), `captured_at` |
| `ads_changes` | deník: položka, druh, před a po (jsonb), zdroj ('sync' / 'manual' / 'meta_activity'), `why`, `expected`, `review_due`, výsledek, poznámka, `recommendation_id` |
| `ads_learnings` | poznatek: text, důkaz, jistota, `change_id`, stav |
| `ads_reviews` | rozbor: účet, období, zdroj, text, `context_hash`, kdy |
| `ads_recommendations` | doporučení: `review_id`, co, proč, očekávaný dopad, priorita, `tyka_se` (úroveň + ID), stav ('open' / 'accepted' / 'done' / 'rejected' / 'later'), důvod zamítnutí, `change_id` |
| `ads_alerts` | upozornění: pravidlo, položka, den, stav ('open' / 'resolved' / 'dismissed'), detail; unikát `(rule, entity, day)` |
| `admin_settings.ads_settings` | jsonb: cíle, prahy upozornění, kontext podnikání |

Peníze v `numeric(12,2)` s měnou účtu, žádné sčítání měn. Vazby přes `id uuid`, `ON DELETE CASCADE`
od účtu dolů. Migrace idempotentní, práva jen `admin_app`, žádné `anon` / `authenticated` (R-200).

---

## 12. Zdroj dat (D-R5)

```ts
interface AdsSource {
  listAccounts(): Promise<SourceAccount[]>
  fetchStructure(accountExt: string): Promise<{ campaigns; adsets; ads }>
  fetchInsights(accountExt: string, from: string, to: string): Promise<SourceDailyRow[]>
}
```

- **`DemoAdsSource`** (RK01): deterministická vymyšlená data se stejným tvarem jako Meta, účet je
  `is_demo` a v rozhraní nese štítek „Ukázková data". Běží jen ve vývoji a v testech; na produkci se
  nikdy nezapne a jde smazat jedním tlačítkem (vzor R-041).
- **`MetaApiSource`** (RK05): Graph API (verze v jedné konstantě), `/me/adaccounts`, `/act_{id}/campaigns`,
  `/adsets`, `/ads` s poli, `/act_{id}/insights?level=…&time_increment=1`, stránkování, `appsecret_proof`,
  zpětné ustupování při limitech.
- **Synchronizace** `lib/admin/ads/sync.ts`: zdroj → upsert struktury → porovnání a deník → denní čísla
  (posledních 28 dní) → upozornění. Spouští ji minutový spouštěč (pg_cron) jednou za hodinu a tlačítko
  **Synchronizovat teď**. Zábor přes `cron_runs`, aby neběžely dvě naráz.
- **Útrata do Nákladů** (RK05): první den v měsíci náklad „Reklama Meta — {měsíc}" v kategorii firmy
  za každý účet `owner = 'self'`; u klientských účtů ne (platí klient).

Env (RK05): `META_SYSTEM_USER_TOKEN`, `META_APP_SECRET`, `META_APP_ID`; jen server, zápis do `.env.example`,
reference a Vercelu. Do RK05 žádná nová env.

---

## 13. Bezpečnost a GDPR

- Token Mety jen na serveru, nikdy `NEXT_PUBLIC_`, nikdy do kontextu pro AI ani do logu.
- Oprávnění jen `ads_read` (D-R4); pro Lead Ads navíc `leads_retrieval` a přístup ke stránce (RK06).
- Webhook Lead Ads: ověření podpisu (`X-Hub-Signature-256`), idempotence podle `leadgen_id`, příjem leadu
  nesmí spadnout kvůli notifikaci.
- Vstupy pro cloudovou úlohu: klíč v hlavičce, limit, Zod; kontext neobsahuje jména, e-maily ani telefony.
- Leady z formulářů Mety jsou osobní údaje stejně jako Hovory; výmaz a export kontaktu (R-180, Z3) musí
  zahrnout `ads_attributions`. Conversions API (později) posílá hashované údaje: nejdřív doplnit
  ochranu osobních údajů.
- Záznam do `.claude/security/` ve stejném commitu, kdy přibude route nebo token (RK04, RK05, RK06).

---

## 14. Rizika

| Riziko | Co s tím |
|---|---|
| Meta zpětně mění čísla | přepis posledních 28 dní, dnešek označený jako neúplný |
| Meta ruší verze API zhruba po dvou letech | verze v jedné konstantě, upozornění „Synchronizace" při chybě |
| Malý rozpočet = málo dat, falešné závěry | prahy „málo dat", pravidla a vyhodnocení bez závěru, dokud data nestačí |
| Leady z webu bez UTM se ke kampani nepřiřadí | ruční přiřazení, nepřiřazené poptávky v Leadech, UTM do formulářů (RK06) |
| Doporučení AI obecná nebo škodlivá | kontext s deníkem a poznatky, doporučení jen jako úkol, Kryštof rozhoduje |
| Limit Meta API ve vývojové úrovni | jeden účet a pár kampaní se vejde; synchronizace hodinová, ne minutová |
| Sekce roste mimo admin | jen `app/dashboard/reklamy/`, `components/admin/ads/`, `lib/admin/ads/`, admin pravidla R-081, R-103 |

---

## 15. Sezení a stav

| Sezení | Co přinese | Data | Stav |
|---|---|---|---|
| **RK01** | Migrace 188, `lib/admin/ads/` (zdroj, ukázkový zdroj, synchronizace, výpočty), menu Marketing › Reklamy, **Přehled** a **Kampaně** s panelem, prázdné stavy | ukázková | **v kódu 2026-12-20** (migrace 188 na testovacím Neonu, produkce ne) |
| **RK02** | **Reklamy** (galerie, únava), **Leady** a přiřazení (`ads_attributions`, ruční přiřazení), trychtýř až po klienty a tržby | ukázková | **v kódu 2026-12-20** |
| **RK03** | **Deník** (rozdíly ze synchronizace, ruční záznam, vyhodnocení po 7 dnech), **Poznatky**, **upozornění**, odznak v menu, karta na Dnes | ukázková | **v kódu 2026-12-20** (bez migrace) |
| **RK04** | **Kontext pro AI**, **Rozbory** a doporučení, Vložit rozbor, vstupy pro cloudovou úlohu, skill `zakaziq-rozbor-reklam` | ukázková | **v kódu 2026-12-20** (bez migrace; týdenní úloha čeká na klíč, oddíl 18) |
| **RK05** | **Marketing API**: systémový uživatel, `MetaApiSource`, hodinová synchronizace, Nastavení › Účty, útrata do Nákladů | **skutečná** | **v kódu 2026-12-20** (bez migrace; čeká na token, oddíl 17) |
| **RK06** | UTM v odkazech a formulářích webů, webhook **Lead Ads** → Hovory a Kontakty, výmaz a export kontaktu | skutečná | **v kódu 2026-12-21** (bez migrace; čeká na `leads_retrieval`, webhook a formulář webu, oddíl 19) |
| **RK07** | **Klienti**: účty klientů u zakázky, měsíční zpráva o reklamách v klientském prostoru, Conversions API | skutečná | **v kódu 2026-12-21** (migrace 189 neaplikovaná; Conversions API čeká na datovou sadu a zásady, oddíl 21) |

**RK01 (2026-12-20):** odchylky od plánu: dosah a frekvence se v součtech za období neukazují (přes dny se
nesčítají; frekvence za období přijde s Marketing API v RK05 jako samostatné číslo z Mety). Pohledy Reklamy, Leady,
Rozbory, Deník a Nastavení se zatím neukazují (R-043). Náhledy obrázků z Mety potřebují v RK05 `img-src` pro
`*.fbcdn.net` (CSP-LOG). Vzhled ověřen na dočasné stránce s ukázkovými daty (390, 768 a 1280 px, bez přetečení,
plochy ≥ 44 px, konzole čistá); za přihlášením neověřeno.

**RK02 (2026-12-20):** odchylky od plánu: značka **Unavená** stojí zatím jen na poklesu CTR o víc než 30 % za
posledních 7 dní proti 7 dnům předtím (oba úseky aspoň 1 000 zobrazení); podmínku frekvence nad 3,5 doplní RK05,
protože frekvence za 7 dní se z denních řádků spočítat nedá. Ručně se přiřazuje jen **kampaň** (sadu a reklamu ví
formulář Mety a UTM, RK06) a jen v pohledu Leady; „Přišel z reklamy" u karty kontaktu přibude s RK06. Lead se počítá
jednou za období podle poslední reklamy (kořen sloučených kontaktů), pravidlo „jeden člověk = jeden lead za 30 dní"
se tím u období delších než 30 dní zjednodušuje. Sloupce leady, klienti a cena za klienta ve stromu Kampaní a v panelu
zatím nejsou (čísla CRM jsou v Přehledu, Leadech a galerii); přijdou s upozorněními v RK03. Když starší databáze nemá
sloupec, který čtou dotazy CRM (testovací Neon nemá migraci 184), ukážou se čísla reklam a vypne se jen ten dotaz.

**RK05 (2026-12-20):** odchylky od plánu: `META_APP_ID` není potřeba (`appsecret_proof` stačí tajný klíč), env jsou jen
`META_SYSTEM_USER_TOKEN` a `META_APP_SECRET`. Útrata do Nákladů bez migrace: zapsaný měsíc si pamatuje
`admin_settings.ads_settings.costs_recorded` ve stejném příkazu jako zápis (smazaný náklad se nevrátí); zapisuje se až
**3. den** dalšího měsíce (Meta mezitím dopočítá poslední dny) a jen měsíce **od připojení účtu** (starší mohly být zapsané
ručně), kategorie Obecné. Hodinová synchronizace jede v `after()` minutového spouštěče, nový pg_cron není potřeba.
Náhledy kreativ místo `img-src *.fbcdn.net` přes vlastní `/api/ads/nahled/<id>` (CSP beze změny, DECISIONS #096).
Značka **Unavená** už bere i frekvenci za 7 dní od Mety (`ads_ads.raw.frequency7d`). Frekvence za celé období v Přehledu
a Activity Log Mety zatím ne. Klienta (kontakt, zakázku) k účtu jde vybrat až v RK07, v Nastavení je zatím jen „Moje
podnikání / Klient". Ostrý běh proti Metě neproběhl: token zatím neexistuje (oddíl 17); ověřeno testy proti podvržené
Graph API ve tvaru skutečného účtu Vizeon (přečteného přes Meta MCP) a vzhled Nastavení na dočasné stránce (390 a 1280 px).

**RK04 (2026-12-20):** odchylky od plánu: „Kontext podnikání pro AI" je v pohledu Rozbory (blok „Co o vás AI ví"
vedle podkladů), ne v Nastavení, a není předvyplněný (`PRODUCT.md` popisuje Workspace, ne to, co Kryštof v reklamách prodává;
vymyšlený text by AI svedl). Uloží se do `admin_settings.ads_settings.aiContext`, ostatní klíče zůstávají. Stav „provedeno" se
nezapisuje při synchronizaci: přijaté doporučení s položkou se ukáže jako provedené, jakmile deník (RK03) zachytí změnu té položky
po rozhodnutí (čtení, `REC_STATUS_SQL`); do sloučení RK03 jde jen ruční Hotovo. Doporučení k rozhodnutí na kartě Dnes a v odznaku
menu doplní RK03 se svou kartou. Kontext nese období z přepínače (výchozí 30 dní), proti minulému stejně dlouhému a posledních
7 dní proti týdnu předtím. Vzhled ověřen na dočasné stránce s vymyšlenými rozbory (390 a 1280 px, bez přetečení, plochy ≥ 44 px,
konzole čistá); za přihlášením a se skutečnou odpovědí Claude neověřeno.
**RK03 (2026-12-20):** větev `admin/reklamy-rk03` (worktree `.claude/worktrees/reklamy-rk03`) z `1071093`, protože v původním
worktree souběžně běží RK05; sloučená do `admin/reklamy` v sezení RK06 (spojené Nastavení: účty z RK05 nahoře, cíle a upozornění z RK03 pod nimi). Odchylky od plánu: přidán pohled **Nastavení** jen
s cíli a vypínači upozornění (bez cílů tři pravidla nemají s čím srovnávat); účty přijdou v RK05, kontext pro AI v RK04.
Deník bere stav z nastaveného `status`, ne `effective_status` (ten se mění i sám); první synchronizace účtu se nezapisuje;
nová nebo smazaná kampaň nezapíše zvlášť své sady a reklamy. Vyhodnocení po týdnu porovnává 7 dní před a dny po změně
(až 28): cenu za výsledek při aspoň 5 výsledcích v obou úsecích, jinak CTR při aspoň 1 000 zobrazení, hranice ±15 %;
bez dat posune termín o 7 dní, po 28 dnech „Nedá se říct". „Utrácí bez výsledku" hlídá jen kampaně s cílem na leady,
„Unavená reklama" pokles CTR (frekvenci za 7 dní z RK05 bere značka v galerii). Upozornění se přepočítají po každé synchronizaci; stará synchronizace
(přes 26 h) se neukládá, počítá se při čtení (odznak, Přehled, Dnes). Jméno u „Lead bez reakce" se neukládá (GDPR výmaz),
čte se z kontaktu. Přehled načte upozornění souběžně se svými čísly (dvě dávky naráz, ne po sobě). Ukázkový účet dostane tři
záznamy deníku, ať je vidět vyhodnocení. Vzhled na dočasné stránce s vymyšlenými daty (390 a 1280 px, bez přetečení, konzole
čistá); za přihlášením neověřeno.

**RK06 (2026-12-21):** odchylky od plánu: webhook je `/api/public/reklamy/meta-leady`; lead se dočte z Graph API tokenem
systémového uživatele (k `ads_read` navíc `leads_retrieval`), z těla webhooku se bere jen `leadgen_id`. Navíc **pojistka**: hodinová
synchronizace dotáhne leady reklam, které za 3 dny podle Mety lead měly (nejvýš 20 reklam), takže leady přijdou i bez webhooku.
Lead z formuláře = kontakt (zdroj `reklama`, bez doplnění cizího kontaktu), řádek v Hovorech „warm" s úkolem „Zavolat — lead z reklamy"
na dnešek a odpověďmi formuláře v poznámce, přiřazení s celou cestou reklamy, upozornění `ads_lead` do zvonku; vše jednou podle
`leadgen_id`. Poptávka z webu se přiřadí podle `utm_content` (ID reklamy), jinak `utm_campaign` (ID nebo název), jinak jen s `fbclid`
k jedinému připojenému účtu; reklamu, kterou synchronizace ještě nezná, doplní další synchronizace. Značky (`utm_*`, `fbclid`) jsou nová
**nepovinná** pole kontraktu poptávek (kontaktní formulář i rezervace), starší formuláře fungují beze změny. Nastavení má „Odkud se berou
leady" (stav tří zdrojů, značky a adresa webhooku ke zkopírování, reklamy bez značek), panel reklamy ukáže, jestli odkaz značky má, karta
kontaktu má „Reklama" (odkud přišel, ruční přiřazení ke kampani se Zpět). Výmaz kontaktu smaže přiřazení ve stejné transakci (i přes Hovory
podle e-mailu), export má sekci `reklamy`. Poptávka předaná do Hovorů po smazání zůstává přiřazená přes kontakt. Testy proti podvrženým
odpovědím Mety, ostrý webhook neproběhl (oprávnění zatím není). Vzhled Nastavení a karty kontaktu ověřen na dočasné stránce
s vymyšlenými daty (390 a 1280 px, bez přetečení, plochy ≥ 44 px, konzole čistá); za přihlášením neověřeno.

**RK07 (2026-12-21):** odchylky od plánu: zpráva pro klienta není automatická, Kryštof ji v pohledu **Klienti** připraví
a zveřejní (koncept = živý náhled z čísel, zveřejněním se čísla zmrazí, pozdější opravy Mety ji nezmění); Dnes od 3. dne měsíce
připomene klienty s útratou v minulém měsíci bez zveřejněné zprávy. Zpráva nese útratu, zobrazení, kliknutí, cenu kliknutí,
formuláře z reklamy, poptávky z webu (KP17, s větou, že nejsou jen z reklam), pět kampaní podle útraty, srovnání s minulým
měsícem až od 20 kliknutí v obou a slovo od Kryštofa; žádná jména lidí, žádné CTR ani CPC. Klient ji vidí v detailu projektu
v části Reklamy a jako zprávu v „Co se dělo" (`project_activity`); Zpět ji stáhne. Klientský účet se vybírá k **zakázce**
(kontakt převezme), ne ke kontaktu. Původní rozpracovaná větev `admin/reklamy-rk07` (worktree `.claude/worktrees/reklamy-rk07`, z doby
před RK06) dodala model, migraci a Conversions API; převzato sem, worktree zůstal netknutý. **Conversions API** posílá jen za vlastní účty
Lead (ne u formulářů Mety, ty Meta zná), Schedule a Purchase (jen CZK) do 7 dní, e-mail a telefon jako otisk; vypnuté, dokud ho Kryštof
nezapne v Nastavení s potvrzením zásad ochrany údajů, odesílá po hodinové synchronizaci, jednou podle `event_id`. Ověřeno testy proti
podvržené Metě (17), vzhled pohledu Klienti, Nastavení a části Reklamy v prostoru na dočasné stránce s vymyšlenými daty (390 a 1280 px,
bez přetečení, plochy ≥ 44 px, konzole čistá); za přihlášením, v prostoru s přihlášeným klientem a proti Metě neověřeno.

Každé sezení: testy Vitestem (výpočty, synchronizace nad PGlite, deník), `tsc`, build, vzhled na dočasné
stránce s vymyšlenými daty na 390 a 1280 px, zápis do paměti.

---

## 16. Otázky k dalšímu rozvoji

- Google Ads a TikTok: model má `provider`, ale zdroj pro ně se nestaví, dokud nebudou kampaně.
- Má cloudová úloha kromě rozboru navrhovat i **texty a obrázky nových reklam** (koncept, který Kryštof
  postaví v Ads Manageru nebo se mnou přes MCP)?
- Srovnání nákladů na klienta: reklamy × cold calling × AI asistent v jednom přehledu (Profil?).
- Zpráva o reklamách pro klienta: jak často, co v ní (RK07), a jestli se správa reklam stane službou
  v cenových pravidlech nabídek.

---

## 17. Ruční kroky RK05 (Kryštof, jednou)

Bez nich sekce na produkci ukáže „Připojení k Metě čeká na nastavení". Nic z toho aplikace sama neudělá.

1. **Aplikace Mety:** developers.facebook.com › My Apps › vytvořit aplikaci typu **Business** (název třeba „ZakazIQ Reklamy"),
   přiřadit ji firmě Vizeon. Přidat produkt **Marketing API**. Stačí vývojová úroveň (Standard Access), jeden účet se do limitu vejde.
2. **Tajný klíč:** v aplikaci Nastavení › Základní › Tajný klíč aplikace → `META_APP_SECRET`. V Nastavení › Upřesnit zapnout
   **Vyžadovat app secret** (token pak bez klíče nikde jinde neprojde).
3. **Systémový uživatel:** business.facebook.com › Nastavení firmy › Uživatelé › Systémoví uživatelé › Přidat (role Zaměstnanec,
   název „ZakazIQ čtení"). **Přiřadit prostředky:** reklamní účet Vizeon `1072376125477100` s oprávněním jen **Zobrazit výkon**
   (ne Spravovat). Přiřadit i aplikaci z kroku 1.
4. **Token:** u systémového uživatele Vygenerovat nový token, aplikace z kroku 1, platnost **Nikdy**, oprávnění jen **`ads_read`**
   → `META_SYSTEM_USER_TOKEN`. Token se ukáže jednou; uložit do Klíčenky (`zakaziq-meta-token`).
5. **Vercel:** obě proměnné do Production (sensitive), nové nasazení. Lokálně do `.env.local`, chce-li se zkoušet proti skutečné Metě.
6. **Admin:** Reklamy › Nastavení › u účtu Vizeon **Připojit** (stáhne 120 dní historie), pak smazat ukázková data, jsou-li tam.
   Kontrola: Přehled ukazuje kampaň „Kuba otevírá zabouchnuté dveře…" s útratou, jakou ukazuje Ads Manager.

Únik tokenu: v Business Manageru token zneplatnit (Systémoví uživatelé › Odvolat tokeny), vytvořit nový, zapsat do Vercelu
a do `.claude/security/AUDIT-LOG.md`.

---

## 18. Ruční kroky RK04 (Kryštof, jednou)

Ruční cesta (Zkopírovat podklady → Claude Code → Vložit rozbor) funguje hned. Týdenní rozbor sám potřebuje:

1. **Klíč:** vygenerovat náhodný řetězec aspoň 32 znaků (`openssl rand -hex 32`), uložit do Klíčenky (`zakaziq-ads-review-key`).
2. **Vercel:** `ADS_REVIEW_API_KEY` do Production (sensitive), nové nasazení.
3. **Cloudová úloha** na claude.ai/code/routines: repo ZakazIQ (větev `main`), plán **pondělí 6:00**, prostředí s přístupem k síti
   na `www.zakaziq.cz` a network secretem `Authorization: Bearer <klíč>` pro tuto doménu (stejně jako rozbor firem, R-149).
   Text spuštění: „Udělej týdenní rozbor reklam podle skillu zakaziq-rozbor-reklam." Volitelně připojit Meta MCP (jen ke čtení).
4. **Zkouška:** spustit úlohu ručně → v Reklamy › Rozbory přibude „Týdenní rozbor" s doporučeními. Druhé spuštění týž den nic nezdvojí.

Únik klíče: nový klíč ve Vercelu i v prostředí úlohy, záznam do `.claude/security/AUDIT-LOG.md`.

---

## 19. Ruční kroky RK06 (Kryštof, jednou)

Leady z formulářů přijdou samy, až bude hotové:

1. **Oprávnění:** v aplikaci Mety z RK05 přidat produkt **Webhooks** a oprávnění **`leads_retrieval`**. Systémovému uživateli
   „ZakazIQ čtení" přiřadit i **stránku** Vizeon (prostředek Stránky, oprávnění pro leady) a vygenerovat token znovu s `ads_read`
   a `leads_retrieval` (+ `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, které Meta pro leady vyžaduje).
   Nový token do Vercelu místo starého (`META_SYSTEM_USER_TOKEN`) a do Klíčenky.
2. **Ověřovací token:** `openssl rand -hex 32` → Vercel Production `META_WEBHOOK_VERIFY_TOKEN` (sensitive) a Klíčenka
   (`zakaziq-meta-webhook-token`), nové nasazení.
3. **Webhook:** v aplikaci Mety › Webhooks › objekt **Page** › Callback URL z Reklamy › Nastavení › Odkud se berou leady
   (`https://www.zakaziq.cz/api/public/reklamy/meta-leady`), Verify token z kroku 2 › Ověřit a uložit › přihlásit pole **`leadgen`**.
   Pak aplikaci přihlásit k odběru stránky Vizeon (Business Manager › Integrace › Přístup k leadům, nebo Graph API Explorer
   `POST /{page-id}/subscribed_apps?subscribed_fields=leadgen` s tokenem stránky).
4. **Zkouška:** developers.facebook.com/tools/lead-ads-testing › stránka a formulář › Vytvořit lead → do minuty v Hovorech,
   v Kontaktech a ve zvonku „Lead z reklamy". Druhé doručení nic nezdvojí. Štítek v Nastavení přejde na „Připojeno".
5. **Značky do odkazů:** u každé reklamy v Ads Manageru vložit značky z Nastavení do „Parametrů adresy URL".
6. **Web:** formulář na vizeon.cz musí značky z adresy poslat s poptávkou (zadání
   `new - area of zakaziq/prompty/admin/vizeon-web-znacky-reklam.md`, spouští se v repu webu).

Únik ověřovacího tokenu: nový ve Vercelu i u webhooku v aplikaci Mety. Podvržené doručení bez tajného klíče aplikace neprojde
podpisem a lead si server vždy dočte z Mety.

---

## 20. Reklamy pro klienty a Conversions API (RK07)

- **Účet klienta:** Nastavení › Účty › Čí je účet: Klient › Zakázka klienta. Útrata klientského účtu nejde do Nákladů (platí klient)
  ani do Conversions API. Bez zakázky se zprávy nepřipravují.
- **Pohled Klienti** (`?pohled=klienti`): účty klientů, ukončené měsíce od začátku dat se stavem (Zveřejněná, Rozepsaná, Nepřipravená),
  náhled zprávy, Slovo od vás, Zveřejnit (Zpět v upozornění), u zveřejněné Stáhnout z prostoru. Když zakázka není v klientském prostoru,
  stojí to u tlačítka.
- **V prostoru:** detail projektu › Reklamy (nejnovější zpráva celá, starší rozbalovací) a zpráva „Zpráva o reklamách za {měsíc}"
  v „Co se dělo". Funkce `portal.ads_reports` vydá jen zveřejněné zprávy zakázek klienta (12 nejnovějších).
- **Conversions API:** Nastavení › Výsledky zpátky do Mety. Události: Lead (lead z reklamy přes značky z odkazu nebo ruční přiřazení),
  Schedule (první schůzka po leadu), Purchase (zaplacená faktura do 12 měsíců, jen CZK, hodnota v korunách). Okno 7 dní (Meta starší
  nebere), jen od zapnutí. `ads_capi_sent` si pamatuje odeslané `event_id`, selhané se zkusí znovu při další synchronizaci.

## 21. Ruční kroky RK07 (Kryštof, jednou)

1. **Migrace 189** na produkci (se souhlasem), právo `portal_app` na funkci dává sama migrace.
2. **Klient:** připojit reklamní účet klienta (Business Manager klienta dá Vizeonu přístup k účtu, systémovému uživateli ho přiřadit),
   v Nastavení zvolit Klient a jeho zakázku; zakázku pozvat do klientského prostoru.
3. **Conversions API:** Events Manager › datová sada (pixel) Vizeonu › Nastavení › Conversions API › Vygenerovat přístupový token.
   ID datové sady a token do Vercel Production (`META_CAPI_DATASET_ID`, `META_CAPI_TOKEN`, sensitive) a do Klíčenky
   (`zakaziq-meta-capi-token`), nové nasazení. Na zkoušku `META_CAPI_TEST_CODE` z Events Manageru › Testovat události, pak smazat.
4. **Zásady ochrany údajů na vizeon.cz:** doplnit, že výsledky z reklam (otisk e-mailu a telefonu, schůzka, platba) předáváte Metě
   k měření a zlepšení reklam (oprávněný zájem, s možností námitky). Teprve pak v Nastavení zaškrtnout potvrzení a Zapnout.
5. **Zkouška:** lead z reklamy se značkami → schůzka → v Events Manageru › Testovat události Lead a Schedule; v Nastavení „Za 7 dní odešlo".

Únik tokenu datové sady: v Events Manageru zneplatnit, nový do Vercelu, záznam do AUDIT-LOG (DECISIONS #099).

