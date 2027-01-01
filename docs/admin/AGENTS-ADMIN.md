# ZakazIQ — Admin konzole (popis kódu)

> Vyčleněno z `AGENTS.md` (část A) 2026-10-09, aby se popis adminu nenačítal do každého sezení (R-042). **Čti před každou změnou admin konzole.** Příkazy a env proměnné zůstaly v [`../../AGENTS.md`](../../AGENTS.md) → Část A. Pravidla a hranice v repu platí z `AGENTS.md`.

> Kryštofův osobní produkční systém (zakázky, peníze, klientský portál). Popis níže je popis **existujícího kódu** — platí pro údržbu adminu, ne jako vzor pro Workspace.
>
> **Od AD02 (R-088) je to jeden byznys se třemi zdroji poptávek** (vizeon.cz, alteno.cz, prvotka.cz). Sekce `/alteno` zanikla, sloupec `business` se přejmenoval na `lead_origin`.

## Vize a cíl

**ZakazIQ** je jednoduchý nástroj pro freelancery, živnostníky a řemeslníky. V první fázi jde o **osobní nástroj pro vlastní potřebu** — přehled projektů, jejich stav a sdílení s klientem přes jednoduchý link.

**Filozofie UX:** Nejlepší design je ten, který uživatel vůbec nevnímá, protože mu nepřekáží v práci. Freelanceři nemají čas bojovat se složitým softwarem. Chtějí otevřít aplikaci, jedním pohledem zjistit stav byznysu a jedním kliknutím poslat klientovi update.

**Klientský portál musí být absolutně „frictionless"** — žádné registrace, žádná hesla, jen čistá a profesionálně vypadající pravda o projektu.

---

## Tech Stack

| Vrstva | Technologie | Poznámka |
|--------|-------------|----------|
| Frontend | Next.js 16 (App Router) + TypeScript | SSR, App Router — nikdy Pages Router |
| Styling | Tailwind CSS (+ `clsx`, `tailwind-merge`) | Vlastní komponenty, brand-* barvy — shadcn/ui admin nepoužívá |
| Animace | Framer Motion přes `m` + `LazyMotion` v `AdminRoot` (AD08) | Kalendář a čtyři modaly. **Nikdy `motion`** — stáhlo by celý balíček předem; výjimka je `BookingModal` na portálu `/p`, který kořen adminu nemá. Hlídá `components/admin/__tests__/admin-bundle-guard.test.ts`. |
| Ikony | Lucide React | Konzistentní `strokeWidth={1.5}` napříč celou app |
| Databáze | PostgreSQL v Supabase (od 2026-12-17, R-200; dřív Neon) | ovladač `pg` (`lib/pg/client.ts`), připojení přes `DATABASE_URL` na transakční pooler 6543 rolí `admin_app`. Čtení obrazovek jde od AD06 přes `lib/admin/db.ts` (dávky), starší volání přes `lib/db.ts` |
| Validace | Zod + react-hook-form | `lib/feedback-schema.ts` |
| Auth | Supabase Auth (e-mail, heslo, TOTP; R-105) | Jediný admin podle `ADMIN_EMAIL`, session 12 h od přihlášení (R-106, `lib/supabase/session-age.ts`), bez zámku na IP (DECISIONS #030), chráněno přes `proxy.ts` a `requireAdminPage()` (`lib/auth.ts`) |
| Email | Resend z vizeon.cz (R-116) | `lib/email.ts` — `deliver()` přes `sendVizeonMail` (`lib/admin/vizeon-mail.ts`), záložně Nodemailer + Gmail SMTP, když chybí `VIZEON_RESEND_API_KEY`; branded HTML layout |
| Deployment | Vercel | Zero-ops, napojení na GitHub, Hobby plán (crony max 1× denně) |
| AI | `@anthropic-ai/sdk` | AI asistenti (Startup) + AI přepis PDF faktur (`lib/invoice-ai.ts`) |
| PDF | `puppeteer-core` + `@sparticuz/chromium` | Vykreslení PDF a snímky webu; Chromium jen v `app/api/interni/chromium` (R-224) |
| Testy | Vitest | `npm test` — testy v `lib/__tests__`, `components/__tests__`, `types/__tests__`, `app/api/**/__tests__` |


> Příkazy a env proměnné: [`AGENTS.md`](../../AGENTS.md) → Část A.

---

## Databázový model

Základní schéma je v tomto souboru níže. Inkrementální změny (nové tabulky/sloupce, opravy constraintů) jsou v `migrations/*.sql` — čísluj sekvenčně a pište idempotentně (`IF NOT EXISTS`, `DO $$ ... $$` guard na constrainty).

### Jak admin čte z databáze (AD06)

- **`lib/admin/db.ts`** je datová vrstva obrazovek adminu: tag `q`, `adminDb\`…\`` pro
  jeden dotaz a **`adminDb.batch([...])`** pro víc dotazů **jednou transakcí** (`pgTransaction` v `lib/pg/client.ts`, jedno spojení z poolu; dřív
  Neon HTTP). Ovladač `pg` nejde přes `fetch`, takže data cache Nextu se ho netýká. `setAdminDbForTests` podstrčí
  ovladač v testech.
- **`batchTolerant([...])`** je dávka, která snese chybějící tabulku: transakce padá celá,
  když jeden dotaz narazí na `client_requests` (092) nebo `project_activity` (093) tam, kde
  ještě nejsou. Při chybě se dotazy zkusí jednotlivě a ten rozbitý vrátí prázdno. Používá
  ho `lib/admin-counts.ts` a `lib/admin-today-queries.ts`.
- **`lib/db.ts` zůstává** kvůli zhruba padesáti souborům, hlavně zápisům a server actions.
  Pravidlo: **nové a přepisované čtení obrazovky jde přes `adminDb`**, zápisy se nepřepisují,
  dokud k tomu není důvod.
- Nezaměňovat s **`lib/ws/admin/db.ts`** — ten je o tom, jak admin čte schéma `ws`
  (data klientů Workspace, R-052). `lib/admin/db.ts` se schématu `ws` nedotkne.
- Kolik požadavků stojí která obrazovka hlídá `lib/__tests__/admin-db-rounds.test.ts`
  jako strop; naměřené hodnoty jsou v plánu modernizace, sekce 11.
- **Rychlost (R-224).** Po server action s `revalidatePath` už nevolej `router.refresh()`: stránka by se vykreslila
  dvakrát. `refresh()` patří jen za `fetch`, za akci bez revalidace a po chybě, když je potřeba srovnat stav. Okno, které
  se při načtení nevykresluje, načti přes `next/dynamic` s `ssr: false`. `@sparticuz/chromium` nikdy neimportuj mimo
  `app/api/interni/chromium`. `Intl.*Format` zakládej jednou v modulu, ne v každém volání.
- **GET nezapisuje (AD08).** Vykreslení obrazovky nesmí nic ukládat — prefetch odkazu
  v menu by zápis spustil, i když stránku nikdo neotevře, a kdo se na obrazovku
  nepodívá, o zápis přijde. Stránka Finance takhle zakládala opakované transakce;
  dnes to dělá denní cron a tlačítko „Doplnit opakované". Hlídá
  `lib/__tests__/admin-render-nezapisuje.test.ts`.
- **Výpisy, které rostou s časem, potřebují okno nebo `LIMIT`.** Kalendář posílal do
  prohlížeče celou historii (AD08), výpisy před AD07 celé tabulky. Nový dotaz nad
  `calendar_events`, `consultation_slots` nebo `client_leads` se ptá na rozsah, ne na vše.

### Výpisy: sdílená tabulka a stav v adrese (AD07)

- **`lib/admin-table.ts`** je jediné místo, kde se čte řazení a stránkování z adresy.
  `parseTableParams(searchParams, { allowed, defaultSort, pageSize, prefix?, tiebreak? })`
  vrátí ověřené `{ sortKey, dir, page, limit, offset, orderBy }`. **`ORDER BY` se nedá
  parametrizovat, proto se klíč z adresy jen *vybírá* ze seznamu `allowed`** (`klíč → SQL
  výraz`); co v seznamu není, spadne na výchozí řazení. Prázdné hodnoty jsou vždy na konci
  (`NULLS LAST`), `tiebreak` drží pořadí mezi stránkami. `tableLinks(path, searchParams)`
  dává odkazy na řazení a stránku, `tableHref` mění jeden parametr a ostatní nechá být.
- **`components/admin/data-table.tsx`** je **serverová** komponenta: řazení i stránkování
  jsou `<Link>`, takže se nic nehydratuje, funguje tlačítko Zpět a seřazený seznam jde poslat
  odkazem. Sloupec je `AdminColumn<T> = { key, header, sortable?, align?, cell, mobile? }`;
  role `mobile` říká, co se pod 640 px stane titulkem karty, štítkem nebo údajem. Interaktivní
  části (úpravy, zatržítka) si volající vkládá jako hotové uzly přes `cell` a `selection`.
- **`components/admin/pagination.tsx`** používá tabulka i seznamy karet (Poptávky, Požadavky),
  **`components/admin/table-search.tsx`** je `method="get"` formulář — hledání bez JavaScriptu.
- **Dotazy obrazovek** jsou v `lib/admin/{completed,invoices,costs,leads,projects,waitlist}.ts`
  a `lib/ws/admin/clients.ts`: filtry, řazení, stránkování i součty dělá databáze, vždy jednou
  dávkou. Součty a počty u filtrů se počítají přes celý filtr, ne přes zobrazenou stránku.
- **Žádný výpis nesmí být bez `LIMIT`.** Kde se stránkovat nedá (přehled výkonnosti, archiv
  faktur, export waitlistu), má dotaz pevný strop a v kódu důvod.
- **Funkci nelze poslat do klientské komponenty.** `LeadsTable` proto dostává hotové odkazy
  na řazení (`sortLinks`), ne `sortHref`. Projeví se to tak, že stránka vrátí 200, ale tabulka
  se nevykreslí na serveru.

**Tabulky `projects`, `client_messages` a `progress_updates` žádná migrace nezakládá** — vznikly ručně v Neon konzoli před migrací 001. Na čistou databázi je dostane `node scripts/apply-migration.js scripts/admin-base-schema.sql`, pak teprve jdou migrace 001+ (AD00).

**Smazané moduly (AD01, R-089):** Škola, Sport a zdraví, Plány a Šablony webu odešly z kódu i z databáze — 24 tabulek maže migrace 100, `project_blocks` a `block_templates` migrace 101. Obsah se před spuštěním vyveze `node scripts/export-before-drop.mjs --ano`.

**Evidence aplikovaných migrací:** `public.schema_migrations` (soubor, čas, hash, počet příkazů) — vede ji `scripts/apply-migration.js`, který už aplikovanou migraci přeskočí a změněný soubor pustí znovu.

### `projects`

```sql
CREATE TABLE projects (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  client_name text NOT NULL,
  description text,
  focus text,
  status text DEFAULT 'new',
  progress integer DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  price numeric,
  paid boolean DEFAULT false,
  public_token uuid DEFAULT gen_random_uuid(),
  deadline date,
  notes text,
  client_email text,
  project_url text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz
);
```

| Pole | Typ | Default | Popis |
|------|-----|---------|-------|
| id | uuid | gen_random_uuid() | Primární klíč |
| client_name | text | — | Jméno klienta |
| description | text | — | Popis zakázky |
| focus | text | — | Na co se zakázka zaměřuje |
| status | text | `'new'` | new / in_progress / review / done / paid |
| progress | integer | 0 | Procento hotovosti 0–100 (CHECK constraint) |
| price | numeric | — | Cena zakázky v Kč/EUR |
| paid | boolean | false | Zaplaceno / nezaplaceno |
| public_token | uuid | gen_random_uuid() | Token pro klientský portál — **nikdy negenerovat na frontendu** |
| deadline | date | — | Termín dokončení |
| notes | text | — | Interní poznámky — klient **NEVIDÍ** |
| client_email | text | — | Email klienta — pro automatické notifikace o změně stavu |
| project_url | text | — | Link na živou verzi projektu (např. Vercel deploy) — zobrazí se klientovi i v emailu |
| created_at | timestamptz | now() | Datum vytvoření |
| updated_at | timestamptz | `now()` od migrace 143 | Datum poslední úpravy (nastavuje server action); starší řádky můžou mít NULL, kopie do `portal` bere `coalesce(updated_at, now())` |
| lead_origin | text | `'vizeon'` | Odkud poptávka přišla — `vizeon` / `alteno` / `prvotka` / `jiny`, CHECK (migrace 050 jako `business`, přejmenováno 102) |
| lead_confirmed | boolean | false | Potvrzená poptávka z webu — jeden příznak místo dvojice (migrace 102) |
| lead_confirmed_at | timestamptz | — | Kdy se potvrdila; zapisuje trigger, u historie před 102 je NULL |
| lead_pending | boolean | **generovaný** | `source IS NOT NULL AND source <> 'manual' AND NOT lead_confirmed` — jediné pravidlo pro inbox. **Do INSERTu nikdy nepatří** (migrace 102) |
| vizeon_confirmed | boolean | false | Starý příznak; drží ho v souladu trigger, čte se už jen při revertu (zahodí samostatná migrace) |
| alteno_confirmed | boolean | false | Starý příznak, dtto (migrace 050) |
| survey_requested_at | timestamptz | — | Kdy klientovi odešel dotazník. Nastavuje ho týž `UPDATE`, který zakázku vybere — je to zámek proti dvojímu odeslání (migrace 112) |
| survey_reminded_at | timestamptz | — | Kdy odešla jediná připomínka. Vyplněné = další už neodejde (migrace 112) |
| handover | jsonb | — | Předávací dokument „co bylo dodané" — tvar hlídá Zod v `lib/admin/handover-schema.ts`, databáze jen to, že je to objekt (migrace 112) |
| handover_issued_at | timestamptz | — | Kdy se dokument naposledy vystavil; plní krok „Předáno" v průvodce (migrace 112) |

### `client_messages`

| Pole | Typ | Popis |
|------|-----|-------|
| id | uuid | Primární klíč |
| project_id | uuid | FK → projects.id (CASCADE DELETE) |
| content | text | Text vzkazu — klient vidí |
| created_at | timestamptz | Datum přidání |

### `progress_updates`

| Pole | Typ | Popis |
|------|-----|-------|
| id | uuid | Primární klíč |
| project_id | uuid | FK → projects.id (CASCADE DELETE) |
| progress_from | integer | Progress před změnou |
| progress_to | integer | Progress po změně |
| description | text | Popis co se udělalo |
| created_at | timestamptz | Datum záznamu |

### `client_feedback` (migrace 001)

NPS hodnocení + komentář, odesílá klient z portálu přes `submitFeedback`.

| Pole | Typ | Popis |
|------|-----|-------|
| id | uuid | Primární klíč |
| project_id | uuid | FK → projects.id (CASCADE DELETE) |
| nps | integer | 1–10 (CHECK constraint) |
| content | text | Volitelný komentář |
| created_at | timestamptz | Datum hodnocení |

### `consultation_slots` (migrace 001, 002, 003, 004)

Rezervace konzultací, odesílá klient z portálu přes `submitConsultation`. `scheduled_at` je **globálně unikátní** (migrace 002 — jeden admin nemůže mít dvě konzultace ve stejný čas napříč projekty). `channel` nemá CHECK constraint (migrace 003/004 ho odstranily, aby šla uložit hodnota `'other'` s volným textem).

| Pole | Typ | Popis |
|------|-----|-------|
| id | uuid | Primární klíč |
| project_id | uuid | FK → projects.id (CASCADE DELETE) |
| scheduled_at | timestamptz | Termín — globálně UNIQUE |
| channel | text | whatsapp / teams / meet / phone / other (bez DB constraintu) |
| client_wish | text | Přání/poznámka klienta k termínu |
| meeting_link | text | Vygenerovaný link na schůzku (WhatsApp/Meet/Teams/tel:) |
| client_email | text | Email klienta — pro potvrzovací email |
| contact_id | uuid | FK → contacts.id, ON DELETE SET NULL (migrace 104) |
| calendar_event_id | uuid | FK → calendar_events.id, ON DELETE SET NULL (migrace 105) — párová událost, viz níže |
| created_at | timestamptz | Datum vytvoření rezervace |

**Zrušení z prostoru (migrace 144, R-156).** `portal.cancel_consultation` před smazáním rezervace zapíše do
`consultation_cancellations` (`project_id`, `move_count`, `cancelled_at`; bez osobních údajů, řádky starší než den
mizí při dalším zrušení). `portal.book_consultation` počítá zrušení téže zakázky z poslední hodiny do limitu
10 rezervací za hodinu a nová rezervace do 15 minut po zrušení převezme počet přesunů — „Vrátit" tak strop pěti
přesunů nevynuluje. Od migrace 163 (SC04) tam zapisuje i zrušení adminem (`admin_consultation_cancel`) a nese
snímek rezervace pro „Zpět" (`slot jsonb`, `event_id`; vynuluje se po hodině, DECISIONS #079).

**Rezervace je od AD10 vidět i v Hovorech (migrace 105).** `submitConsultation` zapíše rezervaci,
kalendářní událost a zrcadlený kontakt **v jedné transakci** (`adminDb.batch`): nejdřív rezervaci,
pak `admin_slot_ensure_event(slot)`. Funkce je idempotentní (slot s dvojicí jen vrátí její id)
a kontakt **nezakládá** — bere ten, který má zakázka. Pořadí zápisů je dané křížovým guardem
(migrace 044): rezervace musí existovat první, událost se vkládá s odkazem na ni
(`calendar_events.consultation_slot_id`), takže guard dvojici pozná a nehlásí překryv sám se sebou.
Na databázi bez migrace 105 (`42883`) se rezervace uloží samotná a jen se nezrcadlí.

### `calendar_events` (migrace 002)

Ruční admin události/blokace v globálním kalendáři (`/dashboard/calendar`), nezávislé na projektech.

| Pole | Typ | Popis |
|------|-----|-------|
| id | uuid | Primární klíč |
| title | text | Název události |
| description | text | Volitelný popis |
| starts_at | timestamptz | Začátek |
| ends_at | timestamptz | Konec |
| event_type | text | `manual` / `block` |
| created_at | timestamptz | Datum vytvoření |
| lead_origin | text | `vizeon` / `alteno` / `prvotka` / `jiny`, default `'vizeon'` (migrace 050 jako `business`, přejmenováno 102) — kalendář od AD02 nefiltruje, je to jen štítek |
| lead_id | uuid | FK → client_leads.id, ON DELETE SET NULL (migrace 051) — párový kontakt v Hovorech, viz níže |
| project_id | uuid | FK → projects.id, ON DELETE SET NULL (migrace 007) |
| consultation_slot_id | uuid | FK → consultation_slots.id, ON DELETE SET NULL (migrace 105) — druhá strana dvojice s rezervací |
| prep_sent_for, prep_sent_at | timestamptz | Podklady ke schůzce adminovi (migrace 177, R-191): k jakému začátku a kdy odešel e-mail hodinu předem. Jiný začátek = posunutá schůzka, podklady jdou znovu |
| appointment_type | text | Druh ruční události (migrace 184, R-197): `meeting` = osobní schůzka, `online` = online schůzka, `call` = telefonát; `NULL` = starší událost, rezervace z webu nebo konzultace, počítá se jako schůzka. Blokace druh mít nesmí (CHECK). Schůzky s Meetem migrace označila `online` |

**Kolize podle druhu (migrace 184, R-197).** Hlídač `check_calendar_overlap` (od 008, 044, 105) odmítne
překryv `23P01` jen mezi „schůzkami": osobní, online, starší bez druhu, blokace a konzultace z prostoru.
Telefonát (`appointment_type = 'call'`) se smí překrývat se vším, i s dalším telefonátem; stejně
`check_consultation_overlap` telefonát nepočítá. Okno „Přidat do kalendáře" (`components/AdminEventModal.tsx`)
nabízí jako hlavní volbu Osobní schůzka / Online schůzka / Telefonát, blokace a volno pro klienty jsou vedlejší
(„Nebo"); online schůzka nabídne Google Meet (u nového termínu rovnou Ano), telefonát má výchozí délku 15 minut.
`insertEvent` a `updateCalendarEvent` (`app/calendar-actions.ts`) druh zapisují i do zrcadleného kontaktu
v Hovorech (`client_leads.next_action_type` = stejná hodnota, dřív vždy `other`); úprava bez druhu (asistent)
druh nechá, schůzce s Meetem a konzultaci se druh nemění. Smazání si druh pamatuje, „Zpět" vrátí telefonát jako
telefonát. Hláška při kolizi: „V tomhle čase už máte schůzku nebo blokovaný čas. Dvě schůzky se překrývat nesmí,
telefonát ano." Bez migrace 184 uložení ruční události vrátí „Kalendář ještě nemá v databázi druh termínu
(migrace 184)", čtení a mazání jdou přes `to_jsonb`. Mřížka týdne a dne staví souběžné termíny vedle sebe
(`lib/admin/calendar-lanes.ts`); telefonát má barvu hovorů z Hovorů a ikonu telefonu, online schůzka fialovou
(i bez Meetu), u telefonátu se nehlásí „Bez pozvánky". Nabídka volných termínů pro klienty (`consultation_free_slots`,
migrace 123) se nemění: plánovaný telefonát klientům čas dál zakryje.

**Propojení s Hovory (migrace 051):** vytvoření kalendářní události automaticky založí odpovídající řádek v `client_leads` (company_name = název události, next_action = popis, next_action_date/time odvozeno z `starts_at` v Europe/Prague) a propojí obě strany přes `calendar_events.lead_id` / `client_leads.calendar_event_id`. Obě id generuje `insertEvent` předem (`randomUUID`) a vloží je jedním příkazem — řádek vložený v CTE další část téhož příkazu nevidí, takže dřívější dodatečný `UPDATE … SET lead_id` nikdy nic nezapsal a události založené do 2026-11-18 mají `lead_id` prázdné (srovná migrace 120). Čtení kalendáře proto hledá dvojici z obou stran a `updateCalendarEvent` chybějící `lead_id` doplní, případně chybějící kontakt v Hovorech založí. Smazání jedné strany smaže i druhou (`deleteCalendarEvent` / `deleteLead` v `app/calendar-actions.ts` a `app/calls-actions.ts`). Kalendářová stránka proto z `client_leads` do zobrazení bere jen řádky s `calendar_event_id IS NULL` — jinak by se termín zdvojil (jednou jako reálná `calendar_events` událost, podruhé jako virtuální položka z `next_action`).

**Čas drží obě strany pohromadě (migrace 105, AD10).** `updateLead` přepisoval jen
`client_leads.next_action_date/time` a termín v kalendáři nechával na starém čase. Od AD10 jde
přesun přes `admin_lead_reschedule(lead, starts_at, ends_at DEFAULT NULL)`: v jedné transakci
přepíše kontakt i párovou událost, `ends_at => NULL` nechá termín stejně dlouhý a připomínky
nuluje **jen při skutečné změně času**. Okamžik skládá `pragueDateTimeToISO` v
`lib/prague-time.ts` (R-093), funkce ho zpátky na `date` + `time` rozpadá projekcí
`AT TIME ZONE 'Europe/Prague'` — ne podmínkou, takže žádný index nepadá. Překryv vrací `23P01`
a `updateLead` ho překládá na českou větu. Na databázi **bez** migrace 105 (`42883`) se uložení
hovoru nezahodí: dávka je transakce, takže by jinak selhal i samotný UPDATE — `updateLead` chybu
odchytí a pustí UPDATE samotný, termín v kalendáři se pak jen neposune. Stejné ošetření má
rezervace z portálu v `app/portal-actions.ts`. Díky tomu smí větev na produkci předběhnout
migraci.

**Kontakt ve zrcadleném řádku.** CTE v `createCalendarEvent` zakládalo lead jen s titulkem
a popisem; od AD10 nese `contact_name`, `phone`, `email` i `contact_id` z `ensureContact`
(nepovinná část formuláře v `AdminEventModal`, u blokace se neukazuje).

### `contacts` (migrace 104, AD09)

Jeden člověk = jeden řádek. Do AD09 žil kontakt jako text v pěti tabulkách
(`client_leads`, `projects`, `consultation_slots`, `completed_projects`,
`agent_leads`) a nešlo zjistit, že `+420 777 123 456` a `0777123456` je tentýž
člověk.

**Pravidlo: `contact_id` = kdo to je, text = co bylo tehdy napsáno.** Textové
sloupce (`projects.client_*`, `invoices.client_*`, `completed_projects.client_name`…)
zůstávají jako **snímek dokladu** a nemažou se. Zakázka navíc svůj snímek
**musí** mít plněný: `portal.sync_project` (migrace 095) bere `client_name` jako
název zakázky v klientském prostoru.

| Pole | Typ | Popis |
|------|-----|-------|
| id | uuid | Primární klíč |
| display_name | text | Jméno k zobrazení, NOT NULL (kontakt bez jména se nedá najít) |
| company | text | Firma |
| email | text | Malými písmeny; částečný UNIQUE nad `lower(email)` pro nesloučené |
| phone | text | E.164 (`+420777123456`), CHECK opsaný ze `ws.customers`; částečný UNIQUE pro nesloučené |
| ico, dic | text | IČO osmimístné, DIČ bez mezer velkými (ARES doplní AD12) |
| address | text | Sídlo / fakturační adresa (migrace 140, R-153). Bere ho formulář faktury, vystavená faktura ho vrací |
| note | text | Poznámka k člověku (ne k zakázce) |
| source | text | `backfill` / `lead` / `project` / `web` / `manual` |
| last_seen_at | timestamptz | Kdy se kontakt naposledy objevil |
| merged_into | uuid | FK → contacts.id; vyplněné = sloučený kontakt |
| portal_client_id | uuid | FK → `portal.clients` (jen když schéma `portal` existuje); nájemce klientského prostoru, schémata zůstávají oddělená (R-073) |

**Unique je částečný záměrně** (`WHERE merged_into IS NULL`): formuláře zapisují
do `client_leads` a `projects`, kde žádný unique není, takže duplicitní kontakt
nikdy nezablokuje uložení — kolize se řeší v UI.

**Sloučení nic nemaže ani nepřepisuje** (R-095): nastaví se `merged_into` a čtení
vede na cíl (`COALESCE(merged_into, id)`), takže „Zpět" je smazání jedné hodnoty
a sloučení nepotřebuje zálohu. `contact_id` v řádcích se **nepřesměrovává**;
dotazy proto počítají s *rodinou* kontaktu (on sám + co je do něj sloučené) —
hotové dotazy jsou v `lib/admin/contacts.ts`. Řetěz je vždy plochý (A → B,
nikdy A → B → C), drží to trigger.

**Normalizace** je v `lib/contacts/normalize.ts` (`normalizePhone`, `normalizeEmail`,
`nameKey`, `normalizeIco`, `normalizeDic`) a **shoda** v `lib/contacts/group.ts`
(telefon, pak e-mail; e-mail u dvou telefonů je firemní a nepřiřadí se nikomu).
Oba soubory jsou čisté a bez aliasu `@/`, protože je importuje i
`scripts/admin-contacts-backfill.mjs` pouštěný Nodem bez překladu
(`allowImportingTsExtensions` v `tsconfig.json`).

**Převod z Hovorů na zakázku** (`convertLeadToProject` v `app/calls-actions.ts`)
od AD09 předává `contact_id` místo kopie textu a přebírá i to, co dřív zůstávalo
za sebou: název firmy (když se klient jmenuje jménem člověka, šel do
`projects.notes` jako „Firma: …"), poznámky z `lead_notes` (kopie do
`project_notes`, originál u leadu zůstává) a termín z kalendáře
(`calendar_events.project_id`). Končí na nové zakázce, ne na Dnes. Navázání
termínu je vlastní příkaz v `try`: překryvový guard z migrace 044 u starých dat
protestuje i při obyčejném zápisu a to nesmí shodit převod.

**Backfill není v migraci** — dělá ho `node scripts/admin-contacts-backfill.mjs`
(výchozí dry-run, `--ano` zapisuje, `--tise` bez výpisu po skupinách). Sporné
případy zůstanou bez `contact_id` a objeví se v UI. Skript je idempotentní:
řádku, který kontakt už má, se nedotkne.

### Katalog ostatních tabulek

Detail sloupců hledej v příslušné migraci a v `lib/types.ts` — tady je jen mapa, co kde žije.

| Tabulka | Migrace | K čemu |
|---------|---------|--------|
| `login_attempts` | 006 | Brute-force lockout přihlášení |
| `meeting_notes` | 134 | Uložené schůzky z Wispr Flow (R-144). **Funkce je od 2026-11-25 zrušená (R-145)**, tabulka i data zůstaly; kód ji jen maže po retenci (`lib/admin/meeting-notes-retention.ts`) |
| `api_requests` | 007 | Rate limit veřejných API (`lib/api-rate-limit.ts`) |
| `client_leads` | 010, 017, 024, 049, 051 | **Hovory** — kontakty/leady, další akce, telefonát zvednut, portfolio odesláno, vazba na kalendář |
| `lead_notes` | 058 | Poznámky s historií k leadu v Hovorech |
| `contacts` | 104, 169 | **Kontakty** — jeden člověk, jeden řádek; popis výš v samostatné sekci (AD09). `vat_payer` (169, R-182): klient je plátce DPH; zápis přepíše jeho faktury, logika `lib/admin/contact-vat.ts` |
| `contact_addresses` | 185 | **Síť kontaktů** (R-199) — každý e-mail a telefon kontaktu s původem a časy; trigger z `contacts`, `contacts_remember_address`, mazání kaskádou; popis v sekci „Síť kontaktů“ |
| `agent_leads` | 052, **112** | AI-scorované leady z externího `vizeon-lead-agent`. Od AD16 visí v pruhu nad Hovory; `handled_at`, `client_lead_id` a `project_id` říkají, co už někdo vyřídil |
| `completed_projects_archiv` | 011, 029, 047, 057, **106** | Původní **Dokončené** — kopie zakázky s vlastní cenou. Od AD11 se z ní nečte ani nepíše; drží se jen jako doklad, dokud daňové součty sedí. `migrated_project_id` říká, která zakázka z řádku vznikla. |
| `costs` | 011, 012, 013, 060, 109, 179 | Náklady — firemní (`/dashboard/naklady`) i osobní fixní (`/dashboard/finance`), volitelná vazba na projekt. Od 179 (R-202): `document_id` (doklad, ze kterého vznikl), `supplier_ico`, `currency` (`CZK`/`EUR`; součty v Nákladech sčítají jen CZK) |
| `cost_documents` | 179 | Přijaté doklady k nákladům (R-202): soubor v bucketu `chat-prilohy` pod `naklady/<rok>/`, `sha256` unikátní (stejný soubor dvakrát nevznikne), `extracted` (co přečetla AI), opravená pole, `status` `pending`/`confirmed`/`rejected`, `cost_id`, `ai_read_at` (denní strop), `retain_until` = konec 10. roku po vystavení. Logika `lib/admin/cost-docs/`, popis v sekci „Doklady k nákladům (R-202)" |
| `project_surveys` | 016, 046, **106**, **118** | Dotazník spokojenosti (`/h/[token]`, `projects.survey_token`) — max 1 na zakázku. Od AD11 visí na `project_id`; `completed_project_id` je jen odkaz do archivu. Je to **odpověď** klienta, proto razítka odeslání nesou `projects.survey_*` (AD16). Od 118 (R-119): `nps` 0–10, `rating_result/communication/schedule/value` 1–5, `improve_text`, `publish_mode` (`named`/`anonymous`/`private`, drží `consent`), `reviewer_role`, `completed_at` (řádek vzniká už známkou), `detractor_alerted_at`, `followed_up_at`, `google_review_clicked_at`; staré `rating_*` nejsou povinné. `admin_settings.google_review_url`. |
| `notifications` | 018 | In-app notifikace (`/dashboard/notifications`) |
| `meeting_guests` | 162 | Hosté schůzky s Meetem (R-177): kontakt, jméno, e-mail, telefon, pozvánka (`invite_status`, `invite_send_after`, `invite_provider_id`), účast a `attendance_token`, `removed_at`. Popis v sekci „Schůzky s Google Meet (R-177)". Výmaz události smaže hosty (CASCADE) |
| `whatsapp_messages` | 191 | Zprávy o schůzce odeslané přes WhatsApp Business API po schválení v adminu (R-209): schůzka, host (obojí `SET NULL`), druh, šablona, `sent`/`failed`, id od Mety, chyba. Bez telefonu a textu. Popis `docs/admin/WHATSAPP-API.md` |
| `admin_deferred` | 158 | Fronta odložených zpráv kvůli „Zpět" (Z6): záměr, `send_after`, stav `pending`/`sending`/`sent`/`cancelled`/`failed`, pokusy. `payload` jen id; odkaz pozvánky do prostoru zašifrovaný a po doručení smazaný. Od 162 i druh `meeting_invite` (pozvánka hostovi). Hotové řádky maže denní cron po 30 dnech. Popis v sekci „Odklad kvůli Zpět (Z6)" |
| `cold_industry_aliases` | 166 | **Cold calling** (R-179, CC05): vlastní shodné obory „tenhle obor = tamten" (klíč `nameKey` → klíč oboru, bez osobních údajů). Popis v sekci „Cold calling" |
| `cold_adjustments` | 173 | **Cold calling**: ruční přičtení či odečtení domluvených schůzek a warm callů za den (`day`, `kind` meeting/warm, `delta` ≠ 0 v ±100, volitelně `caller_id` a poznámka). Přehled a Výkon je přičtou, hovory ani firmy se nemění. Popis v sekci „Cold calling" |
| `diary_days` | 175 | **Efektivita** (R-189): den deníku — `notes`, `rating` 1–5, `rating_good`, `rating_bad`, `planned_at` (zítřek naplánovaný). Popis v `docs/admin/EFEKTIVITA-PLAN.md` |
| `diary_items` | 175 | **Efektivita**: úkoly a priority dne (`status` open/done/dropped/moved, `moved_count`, `moved_from`, `source`, `uncertain`, návrh či potvrzený odkaz `link_*` na kontakt nebo zakázku). Přesun na zítřek nechá původní řádek jako `moved` |
| `diary_scans` | 175 | **Efektivita**: fotky stránek papírového deníku a fronta pro přepis cloudovou úlohou (EF02), `sha256` unikátní |
| `cold_stats_monthly` | 167 | **Cold calling** (R-180, CC06): měsíční souhrn firem smazaných retencí nebo na žádost — řádek `calls` (měsíc, den, hodina, obor, volající, seznam, hovory, dovoláno) a `firms` (firmy, dovolané, warm, schůzky a jejich výsledek). Bez osobních údajů; Přehled za „Vše" ho přičte (`lib/admin/cold/archive.ts`). `cold_leads.anonymized_at` značí firmu, ze které zůstal jen telefon (Nevolat) |
| `warm_lists`, `warm_leads`, `warm_calls` | 213 | **Warm Calls** (R-219): vlastní seznamy, řádek Hovorů zařazený do Warm Calls (stav, pokusy, schůzka; jméno, telefon a termín jsou jen v `client_leads`) a jeden řádek na pokus se snímkem `lead_before` pro Zpět. Smazání řádku Hovorů smaže triggerem poznámky a vazby, čísla zůstanou |
| `cold_callers`, `cold_lists`, `cold_leads`, `cold_calls` | 165, 171, 172 | **Cold calling** (R-179): volající (od 171 `daily_goal`, denní cíl hovorů 1–500, výchozí 30, R-184), nahrané seznamy, firmy k obvolání (telefon E.164 a unikátní, stav, pokusy, příští hovor, výsledek schůzky) a jeden řádek na každý hovor. Do `contacts` a `client_leads` jde firma až s Warm nebo schůzkou (CC03, `lib/admin/cold/handoff.ts`). Popis v sekci „Cold calling". Migrace 172 (R-187): stavy a výsledky `later` (Zavolat jindy, mimo frontu, vrací Kryštof v pohledu Zavolat jindy, `lib/admin/cold/later.ts`) a `no_point` (Nemá cenu volat), `cold_leads.portfolio_sent_at` (Poslat portfolio, `lib/admin/cold/portfolio.ts`) |
| `client_requests` | 092 | Požadavky klientů z portálu `/p/[token]` (text nebo přepis hlasu, shrnutí a zadání od AI, stav nové/hotovo/zahozeno); audio se neukládá |
| `invoices` | 053, 056, **107**, **108**, 132, 140, 160, 161, 168, 169, 186 | Faktury. Archiv cizích PDF (AI přepis, vazba na transakci) **i doklady vystavené tady** (AD12): `direction` (`issued`/`received`), `pdf_generated`, `items`, `issuer` (snímek dodavatele), `client_address`, `supplied_on`, `vat_total`, `number_seq`, `cancelled_at`, `sent_at`, `client_contact` (e-mail a telefon odběratele vytištěné na faktuře, zamčené po vystavení; `client_email` je dál jen „kam poslat“ a měnit se smí, R-153). Vystavená tady = `number_seq IS NOT NULL`. Unikátnost čísla je částečná (`WHERE direction='issued'`), aby přijatá faktura mohla nést číslo dodavatele. `client_vat_payer` + `client_vat_source` (`rejstrik`/`rucne`/`nenalezeno`, 168, R-181): je odběratel plátce DPH; trigger zámku je nehlídá, mění se i u vystavené. Logika `lib/admin/invoice-vat.ts`. Od 169 trigger `trg_admin_invoice_vat_contact` doplní zařazení z kontaktu (přes zakázku nebo IČO) u nové faktury a konceptu, kterému se změní zakázka nebo IČO (R-182). Od 186 čte trigger tabulky se schématem `public.` a má vlastní `search_path`: volá ho `admin_invoice_issue` s cestou `pg_catalog, pg_temp`, která platí i pro triggery. **Každá nová triggerová funkce na `invoices` musí tabulky psát se schématem** |
| `admin_settings` | **107**, 176 | Jeden řádek pro celý admin (`id boolean PK CHECK (id)`): `invoice_sequences` (řada čísel po letech) a `issuer_profile` (údaje dodavatele); od **175** `briefing` (jsonb `{"morning":bool,"prep":bool}`, prázdný = zapnuto) — vypínače ranního přehledu a podkladů ke schůzce (R-190) |
| `tax_news` | 055 | Novinky z legislativy (RSS FS + ČSSZ, cron) |
| `project_notes` | 059, 063 | Log schůzek/hovorů u zakázky (autor + snapshot progressu) |
| `finance_transactions` | 019, 026, 027, 054 | Finance a daně — transakce; `declared` = přiznaná linie (fakturováno na IČO) |
| `finance_goals`, `recurring_cash_flow` | 019, 031 | Finanční cíle, opakované cash-flow položky |
| `startup_projects` (+ `_improvements`, `_changelog`) | 032, 034, 035 | Startup (waitlist DB URL, cenové tiery) |
| `personal_projects` (+ `_improvements`, `_changelog`) | 033 | Projekty |
| `plans_legacy_archived` | 042 | Stará plochá tabulka plánů — jen archiv, nepoužívat |
| `project_activity` | 093 | Aktivita zakázky (KP03): koncepty a schválené zprávy, `status` draft/published/rejected, `source` manual/claude_code/system, `contains_sensitive`, `client_emailed_at` (souhrnný e-mail max. 1× za den) |
| `project_agent_keys` | 094 | Klíče projektů pro hlášení z Claude Code (KP04): prefix + HMAC hash, jeden platný klíč na projekt, kdo a kdy vytvořil/zneplatnil |
| schéma `portal` (`clients`, `members`, `invites`, `projects`, `activity`, `requests`, `messages`, `feedback`) | 095, 096, 098 | Klientský prostor (KP05–KP07), retence 3 roky (098): projekce schváleného, RLS podle `app.client_id`, role `portal_app` bez práv do `public`. Podrobně `docs/klientsky-prostor/PLAN.md` a `.claude/security/DECISIONS.md` #020 |

**DB funkce/triggery:** `check_calendar_overlap`, `check_consultation_overlap` (overlap guard napříč tabulkami, migrace 008/043/044), `projects_lead_confirmed_sync()` + trigger `trg_projects_lead_confirmed` (čas potvrzení a staré příznaky, migrace 102), a z migrace 104 (AD09): `contacts_root()` (kořen sloučení), `contacts_before_write()` (plochý řetěz + `updated_at`), `projects_contact_snapshot()` (doplní v zakázce **jen to, co chybí** — vyplněný text se nepřepisuje) a `contacts_snapshot_propagate()` (přejmenování kontaktu propadne do zakázek, které nesly přesně starý text, a nehýbe jejich `updated_at`). Všechny čtyři jsou `SECURITY INVOKER` s připnutým `search_path`. Funkce `is_vizeon_pending()` a `is_alteno_pending()` (migrace 048/050) v DB zůstaly, ale kód je už nepoužívá — nahradil je generovaný sloupec `lead_pending`.

---

## Struktura aplikace

```
app/
├── (auth)/
│   └── login/page.tsx           ← Přihlášení (Supabase Auth: e-mail, heslo, TOTP; R-105)
├── api/auth/supabase-hook/
│   └── route.ts                 ← Hook Before User Created (registrace jen s pozvánkou, R-107)
├── actions.ts                   ← Server Actions: createProject, updateProject, deleteProject, client messages
├── portal-actions.ts            ← Public Server Actions: submitFeedback, submitConsultation (token-only auth, rate-limited)
├── calendar-actions.ts          ← Server Actions: createCalendarEvent, deleteCalendarEvent
├── dashboard/
│   ├── layout.tsx               ← Ochrana routy (`getAdminSession`) + kostra; počty posílá jako příslib (AD06)
│   ├── loading.tsx              ← Kostlivec Dnes (další u calls, calendar, faktury, zakazky, klienti…)
│   ├── page.tsx                 ← Přehled zakázek
│   ├── new/page.tsx             ← Nová zakázka
│   ├── calendar/page.tsx        ← Globální kalendář (všechny projekty)
│   ├── faktury/page.tsx         ← Evidence všech vystavených faktur (napříč byznysy)
│   ├── faktury/[id]/page.tsx    ← Detail faktury — kompletní přepsané údaje + PDF + vazba na ledger
│   └── [id]/page.tsx           ← Detail + editace zakázky + FeedbackFeed + ConsultationCalendar
├── p/
│   └── [token]/page.tsx        ← Klientský portál (public, bez auth) — FeedbackBlock + BookingCTA
├── layout.tsx
└── globals.css

components/
├── ProjectCard.tsx              ← Karta zakázky v seznamu (štítek zdroje podle `lead_origin`)
├── ProjectForm.tsx              ← Formulář (volá server actions)
├── LeadCard.tsx                 ← Admin: karta poptávky z webu + potvrzení/smazání (dřív BookingCard.tsx)
├── StatusBadge.tsx              ← Barevný badge stavu
├── ProgressBar.tsx              ← Vizuální progress bar
├── ShareButton.tsx              ← Kopírování klientského linku
├── QRCodeDisplay.tsx            ← QR kód klientského linku
├── NpsRating.tsx                ← Klientský 1–10 rating widget
├── FeedbackBlock.tsx            ← Klientský formulář NPS + komentář
├── FeedbackFeed.tsx             ← Admin: list NPS hodnocení per projekt
├── BookingCTA.tsx               ← Klientské CTA, otevírá BookingModal
├── BookingModal.tsx             ← Klientská rezervace: kalendář + sloty + kanál + email
├── ConsultationCalendar.tsx     ← Admin: kalendář konzultací per projekt
├── SmartCalendar.tsx            ← Admin: globální kalendář (Month/Week/Day)
├── InvoiceRegistry.tsx          ← Admin: evidence faktur (filtry, souhrny po měnách, drag-and-drop PDF)
├── InvoiceDetailActions.tsx     ← Admin: úprava a smazání faktury z jejího detailu
└── AdminEventModal.tsx          ← Admin: vytvoření manuální události/blokace

lib/
├── db.ts                        ← sql tagged template nad ovladačem pg (R-200)
├── lead-origins.ts              ← Zdroje poptávek: název, doména, `source`, klíče API, okno rate limitu (dřív business.ts)
├── legacy-redirects.mjs         ← Staré adresy adminu → nové (čte next.config.mjs i test)
├── web-leads.ts                 ← Příjem poptávek z webů: booking i kontaktní formulář, jeden inbox (dřív web-booking.ts)
├── auth.ts                      ← Supabase Auth: `getAdminSession`, `requireAdminPage`, TOTP (R-105)
├── email.ts                     ← Pošta přes Resend (`sendVizeonMail`, R-116), záložně nodemailer; branded HTML layout (sendBrandedEmail)
├── feedback-schema.ts           ← Zod schémata: feedbackSchema, bookingSchema
├── prague-time.ts               ← Timezone helpery (Europe/Prague), generování slotů, kalendářní utility
├── utils.ts
└── types.ts

proxy.ts                         ← jediný proxy (dřív middleware.ts): Supabase Auth pro /dashboard (`/alteno` a `/hub` zůstaly jako pojistka před přesměrováním), Clerk jen pro /w a /api/ws, CSP s nonce (B13)
migrations/                      ← Inkrementální SQL migrace nad základním schématem
scripts/                         ← Běhouny migrací (apply-migration.js = obecný) + debug skripty
docs/                            ← Implementační plány velkých celků (viz memory/index.md)
memory/                          ← Paměť projektu: index, pravidla, živý stav + changelog
```

Strom výše ukazuje jádro. **Úplný seznam** souborů server actions, rout a API je níže.

### Server actions (soubory)

| Soubor | Oblast |
|--------|--------|
| `app/actions.ts` | Zakázky: CRUD, vzkazy, `confirmWebLead`/`deleteWebLead` (poptávka z kteréhokoli webu), `markProjectAsCompleted`, `notifyClientOfProjectChange` |
| `app/portal-actions.ts` | Veřejné (token): `submitFeedback`, `submitConsultation`, `submitSurvey`, `submitClientRequest` (AI shrnutí běží v `after()`) |
| `app/client-requests-actions.ts` | Admin: změna stavu požadavku klienta (`/dashboard/pozadavky`) |
| `app/calendar-actions.ts` | Kalendářní události (+ párový lead v Hovorech) |
| `app/calls-actions.ts` | Hovory: leady, poznámky, waiting stav, převod na zakázku, portfolio email, vlastní email |
| `app/contacts-actions.ts` | Kontakty (AD09): úprava údajů, sloučení duplicity a jeho „Zpět" |
| `app/closed-actions.ts` | Dokončené zakázky + dotazníky |
| `app/costs-actions.ts` | Náklady — jediný zdroj pravdy pro firemní i osobní náklady |
| `app/notification-actions.ts` | Notifikace (přečteno) |
| `app/project-notes-actions.ts` | Log schůzek u zakázky |
| `app/dashboard/finance/finance-actions.ts` | Transakce, měsíční agregace, opakované cash-flow, příjmy z byznysu |
| `app/dashboard/finance/invoice-actions.ts` | **Veškerá logika faktur** (archiv: sdílené jádro v `lib/invoices.ts`; vystavování AD12: `lib/admin/invoice-issue.ts`) |
| `app/dashboard/finance/tax-news-actions.ts` | Novinky z legislativy |
| `app/dashboard/finance/byznys-actions.ts` | Výkonnost podnikání (příjmy, výdaje, zisk, marže) pro kalkulačku ve Financích |
| `app/dashboard/startup/startup-actions.ts` | Startup projekty (+ waitlist, launch email přes Resend) |
| `app/dashboard/projekty/projekty-actions.ts` | Osobní projekty |

### Mapa rout (admin)

| Sekce | Routy |
|-------|-------|
| Admin (`/dashboard`) | `/dashboard`, `/new`, `/[id]`, `/zakazky`, `/pozadavky` (požadavky klientů z portálu), `/poptavky` (jeden inbox poptávek ze všech webů), `/calendar`, `/calls` (Hovory), `/kontakty` + `/kontakty/[id]` (AD09), `/naklady`, `/faktury`, `/faktury/[id]`, `/notifications`, `/profil`, `/klienti` + `/klienti/[id]` a `/novinky` (ZakazIQ Workspace, S17 — popis v `docs/AGENTS-REFERENCE.md` → „Admin nad Workspace“) |
| Osobní část (dřív Hub) | `/dashboard/finance`, `/dashboard/projekty` (+ `/new`, `/[id]`), `/dashboard/startup` (+ `/new`, `/[id]`) |
| Zrušené adresy | `/alteno`, `/alteno/new`, `/alteno/[id]`, `/alteno/rezervace`, `/dashboard/vizeon` (AD02) a všechny `/hub/*` včetně rozcestníku `/hub/byznys` (AD03) — trvale přesměrované (`lib/legacy-redirects.mjs`) |

### Veřejné stránky

| Routa | Co |
|-------|----|
| `/p/[token]` | Klientský portál zakázky (`projects.public_token`) |
| `/h/[token]` | Dotazník spokojenosti po uzavření zakázky (`projects.survey_token`) |
| `/login` | Přihlášení |

### API routy

| Endpoint | Auth | Účel |
|----------|------|------|
| `POST /api/public/booking` | `x-api-key` = `VIZEON_API_KEY` | Rezervace z původního vizeon.cz, termín bez ověření volna, událost 60 min (`lib/web-leads.ts`) |
| `GET /api/public/booking/vizeon/slots?days=1–60` | `x-api-key` = `VIZEON_API_KEY` (server webu, bez CORS) | Volné začátky 30min hovorů z Volna pro klienty (`bookingSlotsGetHandler`, R-203) |
| `POST /api/public/booking/vizeon` | `x-api-key` = `VIZEON_API_KEY` (server webu, bez CORS) | Rezervace 30min hovoru jen ve volnu + Meet přes službu schůzek (`verifiedBookingPostHandler`, R-203) |
| `POST /api/public/booking/alteno` | `x-api-key` = `ALTENO_API_KEY` | Rezervace z alteno.cz |
| `GET /api/public/booking/prvotka/slots?days=1–60` | `x-api-key` = `PRVOTKA_API_KEY` (server webu, bez CORS) | Volné začátky 60min hovorů z Volna pro klienty (`bookingSlotsGetHandler`, R-183) |
| `POST /api/public/booking/prvotka` | `x-api-key` = `PRVOTKA_API_KEY` (server webu, bez CORS) | Rezervace hovoru jen ve volnu + Meet přes službu schůzek (`verifiedBookingPostHandler`, R-183) |
| `POST /api/public/alteno-leads` | `x-alteno-lead-signature` = `ALTENO_LEAD_WEBHOOK_SECRET` | Kontaktní formulář alteno.cz → nepotvrzená poptávka |
| `POST /api/public/prvotka-leads` | `x-prvotka-lead-signature` = `PRVOTKA_LEAD_WEBHOOK_SECRET` | Kontaktní formulář prvotka.cz → nepotvrzená poptávka (AD02; web ještě napojený není) |
| `POST /api/public/vizeon-leads` | `x-vizeon-lead-signature` = `VIZEON_LEAD_WEBHOOK_SECRET` | Kontaktní formulář vizeon.cz → nepotvrzená poptávka (R-136; web volá `www.zakaziq.cz`, limit na IP návštěvníka z `x-visitor-ip`, DECISIONS #094) |
| `POST /api/public/vizeon-newsletter` | `x-vizeon-newsletter-signature` = `VIZEON_NEWSLETTER_SECRET` (server webu, bez CORS) | Potvrzený odběratel newsletteru z vizeon.cz → `newsletter_subscribers` (R-215; 10/min na IP návštěvníka, opakování nevadí, bez migrací 207 a 209 `503`) |
| `POST /api/public/ecomail/<token>` | tajná část adresy (`ecomailHookToken`, HMAC z `ECOMAIL_API_KEY`); Ecomail oznámení nepodepisuje | Zvonek „něco se stalo“ (R-217). Tělo se nečte, jen se spustí `syncNewsletter`; špatná adresa `401` s limitem 10/min |
| `POST /api/public/leads` | `N8N_API_KEY` | Leady z n8n chatbota → Hovory |
| `POST /api/public/agent-leads` | Bearer `VIZEON_AGENT_API_KEY` | AI-scorované leady z `vizeon-lead-agent` |
| `GET /api/google/connect`, `GET /api/google/callback` | session (kontrola v route) + `state` a PKCE v HttpOnly cookie | Propojení Google Kalendáře pro schůzky s Meet (R-114, DECISIONS #035). Obnovovací token zašifrovaný `GOOGLE_TOKEN_KEY` v `admin_settings.google_oauth` |
| `POST /api/public/outreach` | Bearer `GROWTH_OS_API_KEY` | Snímky obvolaných firem z Growth OS (vizeon-autopilot) → `outreach_leads`, fronta Hovory › Od asistenta (R-112). Kontrakt v2 (R-120) navíc všechny hovory → `outreach_calls`, e-maily → `outreach_emails`, historii stavů a rešerši. Dávka nejvýš 100 firem, tělo 1 MB, 60 požadavků/min, starší snímek novější nepřepíše (ani jeho hovory), bez migrace 114 vrací 503, bez 119 uloží jako v1 |
| `GET /api/public/outreach/handled` | Bearer `GROWTH_OS_API_KEY` | Zpětný kanál pro Growth OS (R-120): koho Kryštof převzal nebo odložil od `?since=` (podle `outreach_leads.admin_changed_at`, trigger z 119), nejvýš 500 vzestupně, bez jmen a kontaktů. 30/min, bez migrace 119 vrací 503 |
| `GET /api/outreach/leads/[id]/nahled` | session | Náhled ukázky přes náš server: jen https z `navrhy.vizeon.cz` (`lib/admin/outreach-demo.ts`), bez přesměrování, jen PNG/JPEG/WebP do 2 MB |
| `POST /api/public/outreach/reports` | Bearer `GROWTH_OS_API_KEY` | Denní reporty hovorů z Growth OS (R-118): čísla dne + řádek za hovor, přepis jen u spojených → `outreach_reports`, `outreach_calls` (migrace 116). Tělo 2 MB, 30 požadavků/min, upsert podle dne a kola / `external_id`, starší report novější nepřepíše, bez migrace 116 vrací 503. Kontrakt `types/outreach-report.ts` |
| `POST /api/public/invoices` | Bearer `INVOICES_API_KEY` | Zakládání faktur zvenčí (n8n) |
| `POST /api/public/naklady` | Bearer `COSTS_API_KEY` | Doklad k nákladu přeposlaný e-mailem (n8n, R-202, NA02): JSON `{ filename, mime?, file_base64 }`, soubor nejvýš 3 MB (base64 v JSONu musí projít strop Vercelu 4,5 MB), typ podle obsahu, 20 požadavků/min na IP. Doklad skončí Ke kontrole se zdrojem `email`; stejný soubor vrátí 200 a `duplicate: true` s id prvního, nový 201. Kódy 401, 413 (`TOO_LARGE`), 415 (`UNSUPPORTED_FILE`), 429, 503 (`NOT_READY`: úložiště nebo migrace 179). Náklad nezakládá |
| `GET /api/costs/export` | session | Export nákladů za rok (NA02): `?co=prehled[&rok=]` JSON pro dialog, `?co=csv&rok=` přehled výdajů (CSV, středník, BOM, desetinná čárka, součty po měnách), `?co=doklady&rok=&cast=N` jedna část ZIP s doklady do 4 MB. Jen čtení, `no-store` |
| `POST /api/invoices/parse` | session | AI přepis PDF faktury (nic neukládá) |
| `POST /api/invoices/archiv` | session + shodný `Origin` | Uložení faktury do archivu i s PDF do 4 MB (`createInvoice`, s polem `id` `updateInvoice`). Server actions mají strop 1 MB, proto PDF chodí sem (Z4, F5). |
| `POST /api/projects/nova` | session + shodný `Origin` | Nová zakázka i s fakturou a PDF (`createProjectRecord`); `payload` a `closeExtra` jako JSON v témže formuláři (Z4, F5). |
| `POST /api/cold-calling/import` | session + shodný `Origin` | Import seznamu firem do cold callingu (R-179, CC01): CSV nebo tabulka vložená z Excelu, strop 2 MB a 5 000 řádků. `?nahled=1` jen vrátí náhled (mapování sloupců, co přibude, co se přeskočí a proč), bez něj zapíše. Bez migrace 165 vrací 503. Viz sekce „Cold calling". |
| `POST /api/public/portal/[token]/transcribe` | token projektu + limit IP/projekt | Přepis hlasu klienta (OpenAI), nic neukládá, vrací jen text (`lib/transcribe.ts`) |
| `GET /api/invoices/[id]/pdf` | session (kontrola v route — proxy `/api` nehlídá) | PDF faktury. Archiv: bajty z `pdf_data`, `ETag` z `md5(pdf_data)`, při shodě 304 **bez čtení bajtů** (AD08). Vystavená tady (AD12): PDF se **vyrobí teď** sdíleným rendererem, ETag nese obsah dokladu, takže opakované otevření nespouští Chromium. `Cache-Control: private, max-age=0, must-revalidate` — `private` nikdy neruš (DECISIONS #022). `X-Frame-Options: SAMEORIGIN` z `next.config.mjs` neměň (DECISIONS #004). |
| `POST /api/invoices/[id]/email` | session **+ shodný `Origin`** + limit 10/10 min na IP | Odeslání vystavené faktury klientovi s PDF v příloze (AD12). Jen na kliknutí, nikdy automaticky; stornovanou neodešle. Se `predani: true` přiloží i předávací dokument (AD16) a když není vyplněný, e-mail radši neodešle. Úspěch zapíše `invoices.sent_at` |
| `POST /api/projects/[id]/predani` | session **+ shodný `Origin`** | Předávací dokument „co bylo dodané" jako PDF (AD16). **POST, ne GET** — vystavení zapisuje `handover_issued_at`; zápis na GET by šel vyvolat obrázkem na cizí stránce (DECISIONS #027). Karta ho volá formulářem s `target="_blank"` |
| `POST /api/ai-assistant` | session | AI asistenti (Anthropic) |
| `/api/cron/*` | Bearer `CRON_SECRET` (`verifyCronSecret`) | Viz crony níže |
| `POST /api/agent/v1/projects/{id}/reports` | `Authorization: Bearer zk_agent_…` | Hlášení z Claude Code jako koncept (KP04). Klíč umí jen zápis konceptu do svého projektu; limity 20/hod na klíč, 60/hod na IP; `AGENT_KEY_PEPPER` |
| `POST /api/klient/transcribe` | přihlášený člen klientského prostoru (Clerk) | Přepis hlasu pro požadavek klienta; limit po IP a členovi |
| `GET /api/klient/faktury/{id}/pdf` | přihlášený člen klientského prostoru (Supabase) | PDF faktury vlastní zakázky (KP13): vystavená z projekce `portal.invoices`, archivní přes `portal.invoice_pdf`; cizí = 404, ETag, limit 20 za 10 min na člena |

Veřejná API: vždy `lib/api-auth.ts` (constant-time porovnání klíče, fail-closed) + `lib/api-rate-limit.ts` + Zod validace. Klíč se nikdy neloguje.

### Crony (`vercel.json`, Vercel Hobby = max 1× denně per job)

| Endpoint | Kdy (UTC) | Co |
|----------|-----------|----|
| `/api/cron/send-reminders` | denně 7:00 | Připomínky konzultací a lead akcí (idempotentní příznaky proti duplicitám). **Od AD08 tu vznikají i opakované transakce** — fixní náklady i cash-flow šablony (`lib/recurring-transactions.ts`). Dřív je zakládal render stránky Finance. Od AD14 tu propadají nevyřízené návrhy asistenta, od AD15 vznikají návrhy paměti a od AD16 odchází **jediná připomínka dotazníku** po sedmi dnech (`remindPendingSurveys`). |
| `/api/cron/meeting-reminders` | **každou minutu z Supabase** — úloha pg_cron `zakaziq-meeting-reminders` v projektu zakaziq volá endpoint přes pg_net s klíčem z Vault (ne `vercel.json`, Hobby pustí cron jen denně) | Připomínky schůzek e-mailem a SMS (R-137, `lib/admin/meeting-reminders.ts`), pojistka pozvánek a podklady ke schůzce adminovi hodinu předem (R-191, `lib/admin/meetings/prep-send.ts`). Bearer `MEETING_REMINDERS_SECRET` (projde i `CRON_SECRET`), GET i POST. Denní `send-reminders` je pojistka a hlídá, jestli spouštěč běží (`admin_settings.reminders_tick_at`). |
| `/api/cron/ranni-prehled` | **v 7:00 Praha z Supabase** — úloha pg_cron `zakaziq-ranni-prehled` (registrace v RP02, `docs/admin/RANNI-PREHLED-PLAN.md` oddíl 12) | Ranní přehled Kryštofovi (R-190, `lib/admin/briefing/`): schůzky dne, komu volat, nabídky, peníze, požadavky, včerejší cold calling. Jen od 7:00, nejvýš jednou za pražský den (`cron_runs` řádek `morning-brief`), jen se zapnutým vypínačem (`admin_settings.briefing`, migrace 176), prázdný den nic. Bearer `MORNING_BRIEF_SECRET` (projde i `CRON_SECRET`), GET i POST. |
| `/api/cron/sprava-kontrola` | **každých 15 minut z Supabase** — úloha pg_cron `zakaziq-sprava-kontrola` (registrace v SW05, postup níž v Správa webů) | Hlídání webů ve správě (R-211, `lib/admin/sites/monitor.ts`): dostupnost nejvýš 40 webů za běh, nové se po 45 s nezačínají; SSL a doména jednou denně; výpadek po 2 neúspěších, zvonek a SMS 1× za den, obnovení, varování 30 a 7 dní před koncem. Klíč `SITE_CHECKS_SECRET` nebo `CRON_SECRET` |
| `/api/cron/invoice-reminders` | denně 7:00 (dopoledne v Praze, Hobby spustí kdykoli během hodiny) | Připomínka splatnosti faktury den předem (R-194, `lib/admin/invoice-reminders/send.ts`): nezaplacená, nestornovaná, odeslaná faktura se splatností zítra (po výpadku ještě dnes) dostane e-mail s PDF. Nejvýš jednou na fakturu a splatnost (`invoice_reminders`, migrace 180), nejvýš 3 pokusy, přerušené odeslání se samo neopakuje. Vlastní route kvůli Chromiu (`next.config.mjs`). Jen `CRON_SECRET`. |
| `/api/cron/tax-news` | pondělí 5:00 | Stažení legislativních novinek (`ON CONFLICT DO NOTHING`) |
| `/api/cron/client-retention` | denně 3:30 | Retence D-K10 (R-076, migrace 098): `public.purge_client_retention(3)` — dokončená zakázka (`done`/`paid`) bez pohybu 3 roky přijde o aktivitu, požadavky (`client_requests`, `portal.requests`), zprávy a slovní hodnocení; zakázka, cena a číselné hodnocení zůstávají. Pozvánky 90 dní po použití/zrušení/vypršení. `lib/client-retention.ts`. Od NA02 i doklady k nákladům po `retain_until` a zahozené po 30 dnech (`purgeCostDocuments`) |

---

## Stránky — co každá dělá

### `/login`
- Email + heslo přes Supabase Auth, pak TOTP (R-105)
- Po přihlášení redirect na `/dashboard`
- Čistý minimalistický design

### Kostra administrace (KP01, R-071)
- `/dashboard/*` používá `components/admin/admin-shell.tsx`: postranní menu na počítači, horní lišta a spodní lišta s nabídkou „Více“ na telefonu, hledání ⌘K (stránky, zakázky, hovory, faktury; `app/admin-search-actions.ts`). Od AD03 je menu jedno pro celý admin (skupiny Přehled · Práce · Peníze · Klienti · Osobní v `lib/admin-nav.ts`); Hub zanikl.
- Menu a odznaky: `lib/admin-nav.ts` (skupiny Přehled · Práce · Peníze · Klienti · Osobní) a `lib/admin-counts.ts` (počty jedním požadavkem). **Kostra na čísla nečeká (AD06):** layout předává `AdminShell` **příslib**, ne hodnotu, a odznaky se dokreslují v `<Suspense>`; dokud databáze neodpoví, kreslí se menu s nulami (ne kostlivec — položky menu jsou známé a blikat nemají). Nová stránka adminu = položka v `ADMIN_NAV`; test `lib/__tests__/admin-nav.test.ts` hlídá, že žádná dřívější cesta nezmizela.
- Vzhled: Dílky jsou od AD04 (R-081) design systém celého repa. Paleta je na `:root` (`app/tokens-dilky.css`), takže platí i tam, kde není `data-app` — `/login`, `/p/[token]`, `/h/[token]`. `app/admin-tokens.css` přidává uvnitř `[data-app="admin"]` proměnné shadcn a `--radius: 12px`; admin **nemá tmavý režim**. Písma nese `<html>` v `app/layout.tsx`, Inter se nenačítá.
- Kořen `components/admin/admin-root.tsx` (`AdminShell` ho obaluje) drží `data-app="admin"` a `PortalContainerProvider` — bez něj by Radix portáloval dialogy, menu a tooltipy do `<body>` mimo přepisy. Je to admin obdoba `components/ws/ws-root.tsx`.
- Toasty: admin používá `@/components/ui/toast` (ne `sonner` přímo). Modul si nese vlastní kořen s `data-app`, který nastavuje `AdminRoot` / `WsRoot`. Místo potvrzovacích dialogů se nabízí `undo` („Zpět"). `toast.warning` a `toast.info` existují kvůli převzatým voláním adminu.
- **`cn()` se záměrně nesjednocuje.** `@/lib/utils` (admin) a `@/lib/ws/utils` (Workspace) jsou dvě identické implementace; přejmenovat import ve 153 souborech nic nepřinese a jen by zvětšilo diff každého dalšího sezení.
- **Šířka a hlavička patří stránce (AD05).** `<main>` v `AdminShell` nemá šířku ani okraje, jen místo pro spodní lištu telefonu. Každá obrazovka `/dashboard` se obaluje `<PageShell>` z `components/ws/app/page-header.tsx` a volí si šířku: `narrow` 960 · `default` 1280 · `wide` 1440 · `table` 1600 (jedenáctisloupcové tabulky Dokončených a Hovorů). Nadpis dělá `<PageHeader>` (admin posílá `subtitleFont="sans"`, protože podnadpis je věta, ne čísla), řádek filtrů `<Toolbar>` / `<PillNav>`, prázdný stav `<EmptyState>`. Jsou to komponenty Workspace, ale závisí jen na `AccentHeading` a `cn` — žádná data `ws`. **Nová obrazovka adminu začíná `<PageShell>`, ne vlastním `max-w-*`.**
- **Kostlivci obrazovek (AD06).** `components/admin/page-skeleton.tsx` (`TodaySkeleton`, `TableSkeleton`, `CalendarSkeleton`) a `loading.tsx` u `/dashboard` a devíti podstránek. Kostlivec má **stejnou šířku a rozvržení** jako hotová obrazovka, aby se po načtení nic nepřeskládalo, a nekreslí žádné číslo ani text, co by se dal splést se skutečným údajem. `loading.tsx` u `/dashboard` platí i pro podstránky, které si vlastní nezaložily.
- **`experimental.staleTimes: { dynamic: 30, static: 180 }`** (`next.config.mjs`, AD06): Zpět a Vpřed po dobu 30 s nesahají do databáze. Data po vlastní akci se obnovují cíleně přes `revalidatePath`, takže se stará data ukážou jen při prostém listování tam a zpět.
- **Kořenový layout nemá `SessionProvider` (AD06).** `useSession()` v repu nikdo nepoužívá; admin si session čte na serveru (`getAdminSession`) a hlavička landing page dostává `signedIn` jako prop z `Hero` / `LegalPage`. Dřív provider obaloval celou aplikaci, takže NextAuth načítal i Workspace a landing a každý návštěvník po načtení volal `/api/auth/session`. `signIn()` a `signOut()` z `next-auth/react` provider nepotřebují.
- **Odznaky mají jeden systém (AD05, R-091).** `lib/admin-status.ts` má pět tónů `neutral | info | signal | success | danger` a mapy pro stav zakázky, hovoru, typ akce, druh změny, vylepšení, fázi projektu, předplatné klienta a stav faktury. Vykresluje se přes `components/ui/badge.tsx` (`toneVariant(tón)`). **Obrazovka si vlastní barvu odznaku nedefinuje**; nový stav = nový řádek v `lib/admin-status.ts`. Kategorie (typ akce, druh změny, oblast, kategorie nákladu) jsou vždy `neutral`.

### `/dashboard` — Dnes (KP02, AD03)
- Jedna hlavní věc nahoře (`lib/admin-today.ts` → `pickFocus`): požadavek klienta → hlášení ke schválení → faktura po splatnosti → schůzka do 24 h → zakázka bez pohybu 14 dní. Pod ní sekce se stejnými věcmi. Data `lib/admin-today-queries.ts` (každá sekce se načítá zvlášť, chybějící tabulka = prázdná sekce).
- Vpravo (na telefonu pod tím) „Jak se daří tenhle měsíc“ (`loadMonthMoney`): příjem měsíce a z toho přiznaný, nezaplacené faktury **po měnách** (měny se nesčítají, R-011), odhad daně a odvodů za rok a měsíční rezerva. Podmínky jsou stejné jako v `getBusinessIncome` a `getInvoices`, daň počítá `calculateTax` z `lib/tax.ts` — nic se nepočítá podruhé jinak. Dva dotazy, jedna vlna; strop hlídá `lib/__tests__/admin-db-rounds.test.ts`.

### `/dashboard/zakazky`
- Seznam všech zakázek s filtrem zdroje poptávky (`?zdroj=`), filtrem stavu (`?status=`), summary barem a počtem nevyřízených požadavků na kartě. Čekající poptávky tu nejsou (`NOT lead_pending`), ty jsou v `/dashboard/poptavky`.

### `/dashboard/poptavky` — jeden inbox poptávek (AD02)
- Poptávky ze všech webů čekající na potvrzení (`WHERE lead_pending`, `lib/web-leads.ts` → `loadPendingLeads`). Filtr podle zdroje je v adrese (`?zdroj=vizeon|alteno|prvotka`), na kartě je štítek s doménou.
- „Potvrdit jako zakázku“ = `confirmWebLead`: jeden atomický `UPDATE … WHERE id = … AND lead_pending`, takže dvojklik nepošle potvrzovací e-mail dvakrát. Od R-161 potvrzení rovnou pozve klienta do prostoru: `inviteProjectToClientSpace` (`lib/portal/client-space-invite.ts`, totéž jádro jako „Pozvat do prostoru“ v detailu zakázky) založí klienta, propojí zakázku a vytvoří pozvánku vázanou na e-mail z poptávky; klient dostane z krystof@vizeon.cz jediný e-mail „Vaše poptávka je potvrzená“ s tlačítkem Vytvořit přístup (`renderPortalInviteEmail` druh `confirmed`) místo dřívějšího odkazu na `/p/<token>`. E-mail, který už zná jiný prostor, se potichu nepřipojí (toast odkáže na detail zakázky) a dostane potvrzení jako dřív; bez e-mailu žádná pozvánka. Výsledek akce `WebLeadConfirmResult` čte toast v `components/LeadCard.tsx`. „Smazat“ = `deleteWebLead`, smaže jen dosud nepotvrzenou.
- **Kontakt a přesun (R-176):** příjem poptávky (`lib/web-leads.ts`) v `after()` volá `linkWebLeadContact` — kontakt podle telefonu, pak e-mailu (`ensureContact`, `source 'web'`, `fillMissing: false`) a `projects.contact_id`. „Do Hovorů“ = `moveWebLeadToCallsAction` → `moveWebLeadToCalls` (`lib/admin/web-lead-handoff.ts`): jeden příkaz smaže poptávku (`AND lead_pending`) a založí řádek `client_leads` (`call`, `warm`, termín, poznámka z `webLeadNote`); termín z objednávky se stane dvojicí (`calendar_events.lead_id`) a posune se se stejnou délkou. „Naplánovat schůzku“ otevře `AdminEventModal` s `prefill` (nová událost) nebo `editing` (termín z objednávky) a Meet zapnutým; po uložení `onSaved` → `finishWebLeadMeetingAction` připíše text poptávky a kontakt k řádku v Hovorech u události a poptávku smaže. „Zpět“ u schůzky z poptávky jede v režimu `revert`.

### `/dashboard/new`
- Formulář: client_name, description, focus, project_url, status, progress, price, paid, deadline, notes, client_email
- Po uložení redirect na `/dashboard`

### `/dashboard/[id]` — detail zakázky (KP02)
- Jedna komponenta `components/admin/project-detail-view.tsx`, záložky v adrese `?zalozka=`: **Přehled** (editace, sdílení a QR, přidat do dokončených, smazat) · **Aktivita** (koncepty a schvalování, napojení Claude Code) · **Požadavky** (karty z `/dashboard/pozadavky` filtrované na zakázku) · **Zprávy** (vlákno v klientském prostoru, vzkazy, historie postupu, zpětná vazba, konzultace, poznámky) · **Fakturace** (faktury a náklady). Načítají se jen data aktivní záložky.
- **Klientský prostor (KP11, R-121):** v Přehledu pod „Sdílet s klientem" karta `components/admin/portal-access-card.tsx` (stav z `loadProjectPortalAccess` v `lib/portal/project-access.ts`, jedna dávka přes `adminDb`; u vlastního projektu se neukáže, chyba čtení kartu jen schová). „Pozvat do prostoru" = `inviteToClientSpace` v `app/portal-admin-actions.ts`: klient podle propojení zakázky, jinak podle e-mailu člena nebo čekající pozvánky (**jen s potvrzením** `confirmClientId`, DECISIONS #040), jinak nový `portal.clients`; propojí zakázku, vytvoří pozvánku vázanou na e-mail (starší na stejný e-mail zruší, první člověk je `owner`) a po 13 s pošle e-mail z krystof@vizeon.cz (`deliverPortalInvite`: stav čte znovu, `Idempotency-Key`). Kdo už v prostoru je, dostane jen zprávu o nové zakázce. „Zpět" = `undoClientSpaceInvite` (zruší pozvánku, odpojí zakázku propojenou tímto pozváním, smaže čerstvě založeného prázdného klienta). Neodeslaný e-mail = oznámení `portal_invite_failed`.
- Od AD02 má **každá** zakázka všechny záložky — i poptávky z alteno.cz mají Fakturaci, dokončení a poznámky ze schůzek. V záhlaví je štítek zdroje (`lead_origin`).
- Změna stavu jedním klikem se „Zpět“ je od AD11 hotová (`setProjectStatus` / `undoProjectStatus` v `app/actions.ts`): e-mail klientovi odchází v `after()` se zpožděním a před odesláním se stav načte z databáze znovu, takže se po „Zpět“ neodešle. Kontrola je v databázi, ne v paměti — „Zpět“ může doletět na jinou instanci funkce.

### `/dashboard/zpravy` (KP15, R-127)
- Schránka **Zprávy**: chat s klienty u zakázek propojených s klientským prostorem, ve stejném
  rozvržení jako prostor klienta — vlevo konverzace (`listAdminThreads`, nepřečtené od klientů),
  uprostřed vlákno (`components/chat/chat-thread.tsx`, sdílené s klientem), vpravo klient
  a zakázka s poslední aktivitou klienta (D-K19). Na telefonu seznam → chat.
- Odpověď textem, hlasem (`/api/ai-assistant/prepis`), s přílohou nebo **ke schválení** (odkaz na
  náhled) jde přes `POST /api/zpravy` → `portal_admin_post` (migrace 124). Přílohy v soukromém
  bucketu `chat-prilohy` (Supabase Storage, `lib/chat/storage.ts`), ven přes `/api/zpravy/prilohy/[id]`.
- **Udělat z toho zadání**: zaškrtnout zprávy klienta → `makeRequestFromMessages` založí
  `client_requests` (AI shrnutí a zadání pro Claude Code jako R-069) a zprávy nesou `request_status`
  (trigger `portal.sync_request_status`).
- Živé obnovení `GET /api/zpravy/stav` (ETag, 304) po 10 s; přečteno `adminTouchThread`. Odznak
  „Zprávy" v menu = nepřečtené zprávy klientů (`loadAdminCounts`, čtvrtý dotaz v dávce).
- Detail zakázky (záložka Zprávy) ukazuje totéž vlákno (`AdminProjectChat`). E-mail klientovi
  z krystof@vizeon.cz jen když chat nemá otevřený a nejvýš 1× za hodinu (`notifyNewMessage`).

### `/dashboard/calendar`
- Globální kalendář (Měsíc / Týden / Den) — konzultace, deadliny, plánované hovory z Hovorů
  a ruční události i blokace. Po AD02 bez filtru zdroje.
- Od R-110 je tentýž `SmartCalendar` i na Dnes (pod úkoly) a v Hovorech
  (`/dashboard/calls?pohled=kalendar`); obě místa začínají týdnem (`defaultView="week"`)
  a čtou stejné okno `windowFor(today)` přes `loadCalendarWindow`.
- Ruční událost nebo blokaci zakládá `AdminEventModal`.
- **Volno pro klienty (KP14, migrace 123, R-126).** Třetí volba v `AdminEventModal` — den,
  od–do, délka konzultace (15–120 min, výchozí 30), týdenní opakování do data. Není to událost:
  tabulka `client_availability` v pražském nástěnném čase, výskyty vrací
  `client_availability_occurrences(from, to)` (čte je `loadCalendarWindow` dávkou `batchTolerant`,
  bez migrace 123 prázdné pole). `SmartCalendar` kreslí výskyt jako plochu pod událostmi
  (`AvailabilityBands`, kliky na mřížku propouští, detail otevře ikona vpravo nahoře nad událostmi),
  v Měsíci jako řádek „Volno 14:00–17:00". Detail (`AvailabilityDetailModal`) maže jen den
  (`skip_days`) nebo celou řadu, „Zpět" vrátí snímek (`deleteClientAvailability`,
  `restoreClientAvailability`). Smazání volna rezervace neruší.
- **Volno a konzultace člověka z týmu (R-214, TM08b, D-T14, migrace 206).** `client_availability.member_id`
  (NULL = Kryštof) a `consultation_slots.team_member_id`. Funkce bez člověka (`client_availability_occurrences(from, to)`,
  `consultation_free_slots`) vracejí jen Kryštofovo, takže admin, `/p` a weby se nemění; volné časy člověka
  `consultation_free_slots_of(member, …)`. Z `/klient` (`booked_via = 'prostor'`) rozhodne `consultation_owner(projekt)`:
  přidělený aktivní člověk s platným volnem, jinak Kryštof. Konzultace člověka má událost s `organizer_member_id`
  (bez Hovorů, admin ji nezmění), Meet, přesun a zrušení v Googlu člověka (`lib/team/meetings.ts`,
  `lib/admin/consultations.ts` větev týmu). Kryštofův kalendář, Dnes, ranní přehled a připomínky ji vynechají.
  Jeden začátek na diář: index `consultation_slots_owner_time_key`. Člověk volno spravuje v `/tym` › Kalendář.
- **Konzultace z volna.** Klient (`/klient` i `/p`) rezervuje přes `consultation_book` (migrace 123):
  pod zámkem ověří čas ve volnu (`consultation_free_slots` = volno − události − konzultace −
  plánované hovory po 30 min, předstih 2 h), založí rezervaci, událost s její délkou
  (`duration_minutes`) a kontakt v Hovorech. Meet, potvrzení a zvonek dokončí
  `lib/admin/consultations.ts` (`finishConsultationBooking`, `…Move`, `…Cancel`), pojistka v cronu
  `send-reminders` (`finishUnfinishedConsultations`). Konzultace v kalendáři nese `booked_via`
  a `meet_status` (detail ukáže, když se Meet nevytvořil).
- **Čte jen okno, ne historii (AD08).** Stránka pošle měsíc kotvy ± 7 dní
  (`windowFor` v `lib/admin/calendar-window.ts`), dotazy jsou v `lib/admin/calendar.ts`
  jednou dávkou. Proklik mimo načtené okno dotáhne server action `loadCalendarMonth`
  (`app/calendar-actions.ts`) a `replaceRange` v `SmartCalendar` vymění, co do okna padá.
  Nový dotaz kalendáře **musí** mít podmínku okna — hlídá to
  `components/admin/__tests__/admin-bundle-guard.test.ts`.
- Dotazy nad `timestamptz` porovnávají **okamžiky** (`starts_at >= $1 AND starts_at < $2`),
  ne `AT TIME ZONE 'Europe/Prague'::date` — jinak se zahodí index z migrace 103.
- **Vykreslování počítá v pražské zóně nad `'YYYY-MM-DD'`** (`pragueDayOf`,
  `pragueMinutesOf`, `isoWeekday`, `addIsoMonths`), ne nad `Date` v zóně prohlížeče.
  `UnifiedEvent` nese `day`, `startMin` a `endMin`; pozice bloku je `blockGeometry`.
  `getHours()` v kalendáři nepoužívej — zahazuje minuty i zónu (AD08 to byla jedna
  ze tří nahlášených chyb).
- **Z detailu události jde zavolat (AD10).** Dotaz okna přibírá kontakt zrcadlený v Hovorech
  (`LEFT JOIN LATERAL` na `client_leads` přes `lead_id` **nebo** `calendar_event_id` →
  `contact_name/contact_person/phone/email` v `RawCalendarEvent`) a `SmartCalendar` ho dá
  do `meta.contact`. Do formuláře úpravy jde jen `contact_person` (jméno bez náhradního
  názvu firmy), jinak by se název události uložil jako jméno kontaktu. Detail vykreslí tentýž
  `ContactActions` jako zbytek adminu. U řádků druhu `call` se dál používá `meta.lead`
  (nese navíc stav a hodnotu), u blokace se kontakt nehledá vůbec. Nová časová tabulka, která
  se bude kreslit v kalendáři, si kontakt musí dotáhnout stejně — detail si ho sám nedohledá.
- **Rezervace z portálu se kreslí jednou (AD10).** Má od migrace 105 vlastní kalendářní
  událost (aby byla vidět v Hovorech), ale v kalendáři zůstává karta konzultace — ví o kanálu,
  odkazu na schůzku i zakázce. Párová událost se v `loadCalendarWindow` vynechá podle
  **zakázky a okamžiku**, ne podle sloupce z migrace 105: obrazovka tak funguje i na databázi,
  kde migrace ještě neproběhla.
- `AdminEventModal` se **mountuje až při otevření**; `<AnimatePresence>` je nad ním
  v `SmartCalendar`. Dokud byl uvnitř modalu, komponenta se neodmountovala a formulář
  navždy držel „dnes 10:00".

### `/dashboard/kontakty` — Kontakty (AD09)

Seznam nad sdílenou tabulkou (AD07): řazení, stránkování, hledání a pohled jsou
v adrese (`?pohled=duplicity&sort=jmeno&q=…`). Tři pohledy — **Kontakty**
(nesloučené), **Možné duplicity** (někdo se stejným jménem) a **Sloučené**.
Hledá se podle jména, firmy, e-mailu i telefonu zapsaného jakkoli
(`777 123 456` najde `+420777123456`).

`/dashboard/kontakty/[id]` je karta člověka: hned pod hlavičkou `ContactActions`
(zavolat, SMS, WhatsApp, e-mail, šablony, zkopírovat — doplněno při uzavírání
AD10, dotud karta jako jediná klikací kontakt neměla), údaje (jediný klientský kus
obrazovky), „Objevuje se také jako…" (jiné zápisy jména z řádků), „Kde se
objevuje" (zakázky, hovory, dokončená práce, konzultace, poptávky — vše
s odkazem) a „Možné duplicity" s tlačítkem **Sloučit sem**. Sloučení se provede
hned a toast nabídne „Zpět"; nic se při něm nemaže. Nesmyslné id ukáže 404
obrazovku **bez jediného dotazu** do databáze (stav odpovědi je kvůli streamování
kostry 200, stejně jako u ostatních detailů adminu — viz otevřené problémy).

Souhrn čísel kontaktu (příjem, zisk, nezaplacené faktury) sem přijde až
s pohledy z AD13 — do té doby karta nic nepočítá a jen poctivě odkazuje.

**GDPR kontaktu (plán Z3, R-172, migrace 156).** Karta „Žádost o údaje nebo výmaz"
(`components/admin/contacts/gdpr-card.tsx`) je u nesloučeného kontaktu. **Stáhnout
údaje** = `GET /api/kontakty/[id]/export` (JSON, `exportContactData` v
`lib/admin/contact-gdpr.ts`, jedna dávka `batchTolerant`). **Smazat na žádost**
potvrzuje napsané jméno (ověří ho i server) a volá `admin_erase_contact(id)`:
celá rodina sloučených kontaktů, k ní řádky podle vazby **nebo** stejného e-mailu
či telefonu. Maže Hovory s poznámkami, AI leady, firmy od Growth OS s hovory
a e-maily, schůzky ve Voice, kontakt (kaskádou rozbory, nabídky, přepisy z Wispr
Flow, triggerem paměť), požadavky, zprávy o práci, shrnutí schůzek, koncepty
a pravidelné faktury, podklady od klienta (soubor do `storage_deletions`),
upozornění s odkazem na ně a členy klientského prostoru se stejným e-mailem
(`portal_erase_member`). **Anonymizuje** zakázky (jméno „Smazaný klient", bez
kontaktů, poznámek, popisu a předávacího dokumentu, nový `public_token`),
konzultace, události v kalendáři (čas zůstane obsazený) a slovní části dotazníku.
**Nemění** vystavené faktury ani příjmy. Schůzky v Google Kalendáři maže
aplikace po návratu z funkce. „Zpět" není — výmaz, který drží kopii, by nebyl
výmazem. Nová tabulka s údaji klienta = doplnit do `admin_erase_contact`
i `exportContactData`. Denní `purge_contact_retention()` (cron
`client-retention`) maže firmy od Growth OS 12 měsíců od posledního snímku,
kontakty `source = 'growth-os'` bez zakázky, Hovorů a pohybu po stejné době
a předávací dokument hotové zakázky po 3 letech bez pohybu.

### Kontakt jedním klikem (AD10)

`components/admin/contact-actions.tsx` je **jediné místo**, odkud se v adminu volá a píše:
`tel:`, `sms:`, `mailto:`, WhatsApp, šablony a „Zkopírovat". Nová obrazovka s kontaktem
dostane tuhle komponentu, nepíše si vlastní odkaz. Plochy mají 44 px, `variant="compact"`
je verze bez popisků do tabulek a karet.

- **Odkazy skládá `lib/contacts/href.ts`** (`telHref`, `smsHref`, `mailtoHref`, `whatsappHref`,
  `formatPhone`). Telefon jde do odkazu jen jako E.164 z `normalizePhone`; adresa do `mailto:`
  projde užším whitelistem než RFC (bez `&`, `%`, `?`, `#`), jinak se odkaz nevykreslí.
  Předmět i text vždy `encodeURIComponent` — vkládání parametrů do `mailto:` řešil R-062.
- **Šablony jsou v `lib/message-templates.ts`**: `{ id, channel, label, subject?, body(ctx) }`,
  kontext `{ projectName, at, portalUrl }`. Šablona **jen plní odkaz, nic neposílá** (R-084)
  a o údaji, který nemá, nemluví (`needs` ji schová). Jméno v oslovení záměrně není —
  pátý pád se z „Novák Jan s.r.o." neudělá.
- **Kde to je:** detail zakázky (hlavička, na každé záložce), `/dashboard/poptavky` (`LeadCard`),
  `/dashboard/pozadavky` i záložka Požadavky (`ClientRequestCard`), rozbalený kontakt
  v Hovorech, detail události v kalendáři, `/dashboard/faktury/[id]` (karta Zakázka)
  a členové účtu v `/dashboard/klienti/[id]`. V tabulce Hovorů zůstávají v buňkách prosté
  odkazy — jedenáctisloupcový výpis by tlačítka 44 px neunesl.

### Zakázka je jediná pravda (AD11, R-090)

Dokončenost je **stav zakázky**, ne vlastní záznam. `completed_projects` byla plná kopie
zakázky (`title`, `client_name`, `amount`, `notes`), která se s originálem rozcházela,
a `createCompletedProject` k ní uměl vložit příjem nezávisle na tom, jestli zakázka
svůj příjem už má — odtud dvojí započtení. Migrace 106 to rozpletla.

- **Nové sloupce na `projects`:** `closed_at` (uzavřeno), `project_type`
  (`client` / `personal`), `difficulty`, `time_invested`, `estimated_hours`, `company`
  a `survey_token`. Uzavřená zakázka = `closed_at IS NOT NULL`; status je přitom
  `done` nebo `paid`.
- **Uzavření a jeho vrácení** jsou `closeProject` a `reopenProject` v `app/closed-actions.ts`
  (soubor nahradil `app/completed-actions.ts`). Uzavření nic nekopíruje, takže „Zpět"
  je jen vymazání `closed_at` a návrat stavu. Převedený odhad nákladů zůstává — je to
  skutečný náklad a maže se v Nákladech; UI to u zaškrtávátka říká.
- **Dotazník** visí na `projects.survey_token` a zapisuje se do `project_surveys.project_id`.
  Token si zakázka při migraci **přebrala z archivu**, takže odkazy z dřív odeslaných
  e-mailů dál fungují. `projects_survey_token_uq` hlídá, že je jedinečný.
- **Obrazovka Hodnocení zanikla.** Dokončené zakázky mají od R-109 (2026-11-15) vlastní
  výpis `/dashboard/zakazky/dokoncene`; `/dashboard/zakazky` ukazuje jen rozpracované
  (Nová, V řešení, Čeká na schválení). Dokončená = `closed_at IS NOT NULL OR status IN
  ('done','paid')` (`ProjectScope` v `lib/admin/projects.ts`, obrazovka
  `components/admin/projects-list.tsx`). Staré `?status=uzavrene|done|paid` Zakázky
  přesměrují do Dokončených. Vlastní projekty bez klienta `?typ=personal`. Přehled výkonnosti
  a souhrn hodnocení jsou na `/dashboard/profil` (`lib/admin/closed.ts`). Staré adresy
  přesměrovávají (`lib/legacy-redirects.mjs`).
- **Zálohy ve výkonnosti byznysu**: `getBusinessOverview` přičítá `deposit_amount` jen
  u zakázek, které zálohový příjem **nemají** v `finance_transactions`. Bez té podmínky
  by se záloha běžné zakázky započítala dvakrát.
- **Archiv se nemaže.** `completed_projects_archiv` drží původní řádky a
  `migrated_project_id` říká, která zakázka z kterého vznikla. `DROP` je samostatný krok
  až po AD18 a až budou daňové součty potvrzené.
- **Pořadí migrací:** 103 zakládá index nad `completed_projects`, takže musí jít
  **před** 106 — po přejmenování by `CREATE INDEX` spadl. Běhoun je číslovaný, takže
  při běžném postupu to vyjde samo.

### Průvodka zakázky (AD11)

`lib/admin/journey.ts` skládá osu devíti kroků (poptávka → hovor → nabídka → záloha →
práce → předáno → faktura → zaplaceno → hodnocení) z toho, co v databázi stejně je:
zakázka sama plus jeden dotaz se čtyřmi `EXISTS` (`journeySqlText`), který jede **v téže
dávce** jako hlavička detailu. Logika je čistá funkce, takže se testuje bez databáze
(`lib/__tests__/admin-pruvodka.test.ts`).

Pod osou je **jedno** tlačítko na první nesplněný krok. Kroky „práce" a „předáno" mění stav
jedním klikem (`setProjectStatus`), ostatní vedou odkazem tam, kde se to dodělá.
Nehotové (vystavení faktury, AD12) nic nepředstírá — odkáže na záložku Fakturace.

### `/dashboard/faktury`
- **Evidence všech vystavených faktur** — archiv dokladů, řazený podle data vystavení a seskupený po rocích
- Filtry: hledání (číslo / klient / zakázka / IČO / poznámka), rok, stav (Všechny | Zaplacené | Nezaplacené | Po splatnosti)
- Souhrn nad filtrovaným výběrem: počet, vyfakturováno, zaplaceno, nezaplaceno — **sčítá se po měnách**, CZK a EUR se nikdy neslučují do jednoho čísla
- Nová faktura přes tlačítko nebo přetažením PDF na stránku (AI přepis přes `InvoiceUploadModal`)
- **Záměrně napříč byznysy** — VIZEON i ALTENO fakturuje jedno IČO pod jedním přiznáním, rozdělený archiv by znamenal hledat doklad na špatném místě
- Komponenta `InvoiceRegistry.tsx`; data z `getAllInvoices()` v `app/dashboard/finance/invoice-actions.ts` (veškerá logika faktur žije tam, tahle sekce je jen další pohled)

> **Storno a mazání (AD12).** Vystavený doklad (`number_seq IS NOT NULL`) nejde změnit
> (trigger `trg_admin_invoice_locked`, migrace 107). **Smazat** jde jen nezaplacený (i stornovaný):
> `trg_admin_invoice_undeletable` (108, od 161 jen pro `paid_on IS NOT NULL`) a `deleteIssuedInvoice`;
> poslední neodeslané číslo roku vrátí počítadlo o jedna, jinak číslo v řadě zůstane vynechané (R-178).
> Zaplacená se opravuje stornem a novou fakturou. Stornovaná faktura
> zůstává v evidenci, ale **není pohledávka**: nepočítá se mezi nezaplacené, „po splatnosti" ani do
> součtů, má vlastní filtr **Storno** a `setInvoicePaid` ji odmítne. Archiv cizích PDF se dál mění
> i maže beze změny.

### `/dashboard/faktury/[id]`
- Kompletní přepis jedné faktury: číslo, částka/měna, vystaveno/splatnost/zaplaceno, odběratel + IČO + DIČ, poznámka
- Náhled přiloženého PDF (`<object>` + odkaz na `/api/invoices/[id]/pdf`), vazba na zakázku, úprava a smazání
- **Přiznaná linie** — jestli faktura v ledgeru příjem založila, nebo jen převzala ten od zakázky (`owned_by_invoice`); bez `paid_on` žádný nemá
- **Co z PDF přečetla AI** — surový `ai_extracted` pro dohledatelnost; pole, kde se uložená hodnota od přepisu liší, jsou označená jako ručně upravená. Platí vždy uložené údaje, ne přepis
- Data z `getInvoiceDetail()`; akce v `InvoiceDetailActions.tsx`. **Faktura vystavená v adminu**
  (AD12) má místo nich `IssuedInvoiceActions` (Poslat e-mailem, Opravit fakturu, Zrušit fakturu = storno,
  u nezaplacené Smazat fakturu, R-178) a kartu Položky. Na místě se neupravuje, opravuje se přes
  „Opravit fakturu“ (R-148)
- **Stáhnout PDF** u obou druhů faktur: `/api/invoices/[id]/pdf?stazeni=1` vrací `Content-Disposition: attachment`,
  bez parametru `inline` (náhled, Otevřít v novém okně)

### Vystavování faktur (AD12, R-098)

Admin fakturu **vystaví**, ne jen zaarchivuje cizí PDF. Dvě cesty v jedné tabulce `invoices`:
archiv (`number_seq IS NULL`, chová se přesně jako dřív) a doklad vystavený tady.

| Kde | Co dělá |
|---|---|
| `/dashboard/faktury/nova` | Formulář: odběratel (IČO → ARES), položky s živým součtem, data, měna, zakázka, poznámka. `?zakazka=<id>` i výběr zakázky ve formuláři předvyplní odběratele (R-153: jméno, sídlo, IČO, DIČ, e-mail — z poslední nestornované faktury téhož kontaktu, z kontaktu a zakázky, sídlo podle IČO z ARES) a částku `price − zaplacená záloha`; ručně přepsané pole se při změně zakázky nemění (`lib/admin/invoice-prefill.ts`). Telefon a e-mail odběratele jdou na fakturu. Po vystavení (i schválením konceptu) se údaje zapíšou do kontaktu přes `absorbBillingIntoContact` (`lib/admin/contact-sync.ts`): IČO, DIČ, sídlo a telefon na prázdné místo nebo místo předvyplněné hodnoty, e-mail jen na prázdné místo, firma jen na prázdné. Úprava kontaktu se propíše do nevystavených konceptů a pravidelných faktur jeho zakázek (`propagateContact`) |
| `/dashboard/faktury/dodavatel` | Údaje dodavatele (jméno, adresa, IČO, DIČ, IBAN pro QR, plátce DPH). Na doklad se ukládá **snímek**, pozdější změna starší faktury nepřepíše |
| `lib/admin/invoice-issue.ts` | Serverové jádro: `issueInvoice`, `cancelInvoice`, `loadIssueDraft`, `loadIssuedInvoiceForPdf`, profil dodavatele, `isIssuingReady()` |
| `lib/admin/invoice-issue-schema.ts` | Zod schémata; bez `server-only`, protože podle nich počítá i formulář |
| `lib/invoice-pdf/{render,totals}.ts` | **Sdílené s Workspace**: HTML a PDF dokladu, QR (SPAYD), součty v haléřích. `lib/ws/money/pdf.ts` je jen adaptér |
| `lib/ares.ts` | Odběratel podle IČO (R-086, DECISIONS #023) |

Pravidla, která drží databáze (migrace 107), ne aplikace:
- **Číslo** přiděluje `admin_invoice_issue(jsonb)` pod zámkem řádku `admin_settings`, formát
  `YYYYNNN` (`2026001`) — jde rovnou do variabilního symbolu. `GREATEST(uložená řada, nejvyšší
  v tabulce)` přežije i ruční zásah do `invoice_sequences`.
- **Částku a DPH počítá SQL z položek** stejným zaokrouhlením jako `lib/invoice-pdf/totals.ts`
  a poslanou hodnotu jen ověří (`admin_invoice_amount_mismatch`).
- **Vystavený doklad je neměnný** (trigger `admin_invoice_locked`): měnit jde zaplacení, storno,
  poznámku, odeslání a vazby, nic z náležitostí. Oprava = storno a nová faktura.
- **Příjem vzniká až zaplacením** přes nezměněnou `syncInvoiceTransaction` (R-011).
- **PDF se neukládá**, vyrábí se při otevření; `pdf_generated` říká, že bajty v `pdf_data` nejsou.

Dokud migrace 107 neběží, `isIssuingReady()` nové sloupce vůbec nečte a admin se chová jako dřív.

### Zálohy a ruční příjmy v Podnikání (R-110)

- Karta „Zapsat příjem" ve Finance › Podnikání (`app/dashboard/finance/BusinessIncomeForm.tsx`,
  akce `business-income-actions.ts`): **záloha k zakázce** (víc na jednu zakázku) nebo
  **jednorázový příjem**. Záloha = `finance_transactions` s `category = 'záloha'`,
  `source_project_id`, `deposit_transaction`, linie ze zakázky; jednorázový příjem
  `category = 'jednorázový příjem'`, linie z formuláře. Obojí `area = 'byznys'`.
- **Doplatek se počítá jedním vzorcem** (`lib/admin/project-payments.ts` → `remainingSql`,
  `remainingToPay`): cena − vlastní záloha zakázky − ruční zálohy − **zaplacené korunové faktury**
  (od R-125: jen příjem, který faktura v ledgeru sama založila, `invoicePaymentsSql`). Používá ho
  `updateProject` („Peníze dorazily"), Nezaplacené zakázky v Podnikání, souhrn výpisu zakázek,
  návrh faktury a asistent. Tentýž výpočet běží v databázi pro klientský prostor
  (`portal.refresh_project_money`, migrace 122) — změna jednoho = změna druhého, porovnává je
  `lib/__tests__/kp13-penize-faktury.test.ts`.
- Záloha vyšší než zbývá se neuloží (`INSERT … SELECT … WHERE`); smazat jde jen ruční příjem,
  který si nepřevzala faktura. Test `lib/__tests__/admin-zalohy.test.ts`.

### Vzhled a povinné údaje faktury (R-142)

- **Jeden renderer** `lib/invoice-pdf/render.ts` pro admin, Workspace i klientský prostor. Doklad obsahuje: druh
  a číslo (u plátce „Faktura – daňový doklad"), dodavatele (právní jméno, obchodní značka, adresa, IČO, DIČ,
  **údaj o zápisu** podle § 435 OZ, kontakt), odběratele, datum vystavení, **datum uskutečnění plnění vždy**,
  splatnost, variabilní symbol, položky (u neplátce „Cena za kus", u plátce „Cena za kus bez DPH" a sazba),
  u plátce rekapitulaci DPH po sazbách (`vatRecap`), u neplátce větu „Dodavatel není plátcem DPH."
- **Platební údaje** jen u faktury, která se platí: účet v tuzemském tvaru z českého IBANu (`czechAccountFromIban`),
  IBAN po čtveřicích, VS, částka, splatnost a QR (jen CZK). Zaplacená má štítek a „Uhrazeno …", stornovaná
  červený pruh, přeškrtnutou částku a žádné platební údaje; storno nedostane QR ani při `payable: true`.
- **Patička na každé stránce** přes `@page` okraje (`@bottom-left`/`@bottom-right`, Chromium ≥ 131, Vercel má 149):
  „Vystaveno v systému ZakazIQ · zakaziq.cz" se znakem dílků a „Faktura <číslo> · strana X z Y". Barvy v okraji
  stránky jsou číslem, okraj nedědí proměnné z `:root`.
- **Profil dodavatele** (`issuerProfileSchema`) má navíc `tradeName`, `registry`, `phone`, `web` s `.default('')`, aby
  starý profil prošel čtením. **Uložení** jde přes `issuerProfileSaveSchema`, které bez `registry` neprojde.
  Snímek na faktuře nese všechna pole; starší snímky je nemají a PDF je prostě nevytiskne.
- Do klientského prostoru jdou z dodavatele navíc jen `tradeName`, `registry`, `web` (migrace 131), ne e-mail
  a telefon (DECISIONS #042).

### Druh faktury a rozpis ceny zakázky (R-143)

- **Čtyři druhy** (`lib/admin/invoice-kinds.ts`, čisté, čte i formulář): `single` Za celé dílo, `deposit` Zálohová
  (výchozí 30 %), `partial` Částečná, `final` Finální. Formulář `/dashboard/faktury/nova` druh **nepředvyplní**,
  `issueNewInvoice` bez něj vrátí „Vyberte, o jakou fakturu jde." (`issueKindSchema`). `?druh=` předvybere druh
  z tlačítek v detailu zakázky (Fakturace › Platby za zakázku).
- **Rozpis zakázky** `loadProjectBilling` (`lib/admin/project-billing.ts`): cena, zaplaceno (stejně jako
  `remainingSql`: vlastní záloha, ruční zálohy, příjmy založené fakturou; `projects.paid` = celé) a platné
  korunové faktury zakázky. `billingOverview` z toho dělá zaplaceno / čeká na zaplacení / zbývá vyfakturovat;
  pruh `components/admin/invoices/billing-bar.tsx` je ve formuláři i v detailu zakázky.
- **Pravidla** (`kindAvailability`, `resolveKindPlan`): bez zakázky nebo bez ceny jen za celé dílo; po záloze či
  faktuře už ne za celé dílo; finální až když je co odečíst; nikdy víc, než zbývá vyfakturovat. Procento je
  z ceny zakázky, na celé koruny; rozdíl pod 1 Kč proti zbytku se dorovná na zbytek. Faktura s procentem je
  **v korunách a má jednu položku**; její cenu **počítá server** (`prepareKindIssue` v `lib/admin/invoice-issue.ts`)
  z databáze, z prohlížeče bere jen popis. U plátce se základ dopočítá zpátky z částky s DPH.
- **Na dokladu (migrace 132):** `invoices.invoice_kind`, `share_percent`, `settlement` (snímek: cena, předchozí
  faktury s druhem a zaplacením, zálohy bez faktury, tahle faktura, co zbývá). `admin_invoice_issue` je bere
  z payloadu (`issuePayload(..., plan)`), `admin_invoice_locked` je hlídá. NULL = faktura před R-143 nebo archiv.
- **PDF:** nadpis podle druhu (`KIND_TITLES`; plátce „– daňový doklad" kromě zálohové), u zálohové místo data
  plnění „Záloha 30 % ceny" a věta „Zálohová faktura není daňový doklad.", u druhu s rozpisem blok „Rozpis ceny
  zakázky" s pruhem a tečkami (jen CZK). Workspace `document` neposílá, tiskne se dál „Faktura".
- **Koncepty:** `invoice_drafts.invoice_kind`, `share_percent` (132). `issueDraft` u konceptu s druhem částku
  přepočítá podle zakázky v okamžiku schválení; koncept bez druhu se vystaví jako dřív. Hotová zakázka připraví
  **finální** koncept (je-li záloha nebo faktura), jinak za celé dílo; bez 132 platí staré „s fakturou nic".
- **Klientský prostor (migrace 133):** `portal.invoices.document` = {kind, percent, settlement}; čte se přes
  `to_jsonb(i)`, takže prostor funguje i bez 133.
- **Bez migrace 132** jde vystavit jen faktura za celé dílo (druh se neuloží), volba druhu se ve formuláři neukáže.
- Testy `lib/__tests__/admin-faktury-druhy.test.ts` (záloha → částečná → finální, přefakturování, zámek, PDF,
  storno, koncepty), `kp13-penize-faktury` (projekce 133), `invoice-pdf` (nadpisy, rozpis jen v CZK).

### Oprava vystavené faktury (R-148)

Vystavená faktura se dál na místě nemění (R-098). „Opravit fakturu“ v detailu vede na
`/dashboard/faktury/nova?oprava=<id>`: formulář se vyplní údaji původní faktury (odběratel, e-mail,
položky, měna, druh a procento, datum plnění, splatnost, pokud neuplynula), vystavuje se dnes a do
poznámky přibude „Nahrazuje fakturu N.“ (`replacementNote`, při opravě opravy jen jeden odkaz).

- **Nabízí se jen u platné nezaplacené faktury.** Zaplacená je v ledgeru jako příjem a storno by ho
  vrátilo; tu dál opraví ruční storno a nová faktura.
- **Nová a storno staré jedním příkazem** (`issueCorrection` v `lib/admin/invoice-issue.ts`): datově
  měnící CTE stornuje starou, jen když je pořád platná a nezaplacená, a teprve pro ten řádek se zavolá
  `admin_invoice_issue`. Když ji mezitím někdo zaplatil nebo stornoval, nevznikne nic; když neprojde nová,
  padá celý příkaz a stará zůstane. Bez migrace.
- **Opravovaná faktura se nepočítá do rozpisu zakázky** (`loadProjectBilling(projectId, excludeInvoiceId)`),
  takže záloha 30 % jde opravit třeba na 80 %. Totéž `getProjectBilling` při přepnutí zakázky ve formuláři.
- Popis položky, který si formulář složil sám („Web — záloha 30 %“), se do opravy nepřebírá, ať po změně
  procenta nezůstane staré číslo. Vlastní popis ano.
- Formulář v režimu opravy nemá „Uložit jako koncept“ (koncept by starou nestornoval). Novou fakturu klientovi
  pošle Kryštof z jejího detailu, sama neodchází.
- Test `lib/__tests__/admin-faktura-oprava.test.ts` (oprava zálohy, bez zakázky, zaplacená, dvakrát, selhání
  nové, archiv, předvyplnění, poznámka).

### Koncepty faktur a pravidelné faktury (R-117)

- **Tabulky (migrace 117):** `invoice_drafts` (koncept: `source` `project_done`/`manual`/`assistant`/`recurring`/`offer_accepted` (174, R-188), odběratel a položky v jsonb, `client_email`, `due_days`, `supplied_on` NULL = den schválení, `status` `draft` → `sending` → `issued` | `dismissed`, `invoice_id`), `invoice_recurring` (šablona, `day_of_month` 1–28, `active`; od migrace 192 `every_months` 1 nebo 12 a `month_of_year` u roční) a sloupec `invoices.client_email` (kam faktura šla; trigger neměnnosti ho nehlídá). Unikátní indexy: jeden koncept `project_done` na zakázku (i zahozený), jeden koncept na šablonu a měsíc, jeden koncept `offer_accepted` na zakázku (174). Migrace 174 přidala i `projects.offer_proposal_id` (unikátní, ON DELETE SET NULL).
- **Kód:** `lib/admin/invoice-drafts.ts` (čtení, zápis, `prepareProjectDoneDraft[Later]`, `prepareRecurringDrafts`, `issueDraft`), `lib/admin/invoice-draft-schema.ts` (Zod a `draftGaps` — čisté, čte i prohlížeč), `lib/admin/invoice-send.ts` (PDF + e-mail, sdílí ho i `/api/invoices/[id]/email`), akce `app/dashboard/faktury/koncepty-actions.ts`, UI `components/admin/invoices/{drafts-panel,recurring-manager}.tsx`, stránky `/dashboard/faktury` (panel Ke schválení nahoře), `/dashboard/faktury/nova?koncept=<id>` (úprava konceptu) a `/dashboard/faktury/pravidelne`.
- **Spouštěče:** `setProjectStatus` a `updateProject` při přechodu na `done`, uzavření zakázky (`app/closed-actions.ts`) — všechny přes `after()` s odkladem 15 s, takže „Zpět" stihne zakázku vrátit; `send-reminders` (pravidelné); asistent `issue_invoice` (třída `auto`, undo `invoice_draft` koncept smaže).
- **Vystavení:** `POST /api/invoices/drafts/[id]/send` (Chromium přes `lib/chromium/remote.ts`). `issueDraft` zamkne koncept (`sending`, zaseknutý se uvolní po 5 min), zkontroluje `draftGaps` a `issueInvoiceSchema` a vystaví **jedním příkazem** `UPDATE invoice_drafts SET invoice_id = admin_invoice_issue(…)`. Když selže e-mail, faktura už má číslo — odpověď 502 to řekne a vede na detail faktury („Poslat znovu").
- **Bez migrace 117:** `isDraftsReady()` vrátí false, panel ani stránka pravidelných faktur se neukážou, spouštěče nic nedělají a detail faktury čte `client_email` přes `to_jsonb(i)`, takže nespadne.

### Text e-mailu s fakturou (R-139)

- **Kde:** předmět a text jsou šablona v `admin_settings.invoice_email_template` (jsonb, migrace 129), upravuje se na
  `/dashboard/faktury/dodavatel` pod údaji dodavatele. Odesílá ji `sendIssuedInvoice` (`lib/admin/invoice-send.ts`) —
  tedy „Poslat e-mailem“ i „Schválit a poslat“; `subject`/`text` zadané volajícím mají přednost.
- **Sdílený kód** `lib/admin/invoice-email-template.ts` (bez `server-only`): schéma, `renderInvoiceEmail`, ukázkové hodnoty,
  formát částky a data. Totéž počítá náhled ve formuláři a skutečný e-mail. Pět proměnných (`{cislo}`, `{castka}`,
  `{splatnost}`, `{odberatel}`, `{dodavatel}`); neznámá se neuloží. Dosazuje se **jedním průchodem** (hodnota se podruhé
  nerozbalí) a předmět je vždy jeden řádek.
- **Čtení nikdy nespadne** (`lib/admin/invoice-email-settings.ts`): bez migrace 129, bez řádku i s poškozeným záznamem se
  použije dosavadní výchozí text. Čte se přes `to_jsonb(řádek)`. Uložení bez migrace vrátí českou hlášku.
- **Prostý text:** šablona se nikdy nevkládá jako HTML; `buildPlainLayout` ji při odeslání escapuje. Brandovaná hlavička
  ani úprava textu pro jednu konkrétní fakturu před odesláním zatím nejsou.
- Test `lib/__tests__/admin-faktury-sablona-emailu.test.ts` (dosazení, odmítnutí překlepu, PGlite s migrací a bez ní),
  použití šablony při odeslání `app/api/invoices/[id]/email/__tests__/email-route.test.ts`.

### Připomínka splatnosti faktury (R-194)

- **Co:** den před splatností dostane klient e-mail z krystof@vizeon.cz s fakturou v PDF. Záložka
  `/dashboard/finance?tab=pripominky` (Finance › Připomínky): vypínač (výchozí zapnuto), nejbližší splatnosti na 60 dní
  s tím, co se u které stane, „Nepřipomínat" u jedné faktury (se Zpět), posledních 30 odeslaných se stavem doručení
  a text připomínky.
- **Kdy odejde** (`reminderPlan` v `lib/admin/invoice-reminders/model.ts`, stejná funkce pro záložku i cron): platná
  nezaplacená faktura s částkou nad nulou a splatností, den před splatností; když tehdy cron neproběhl nebo selhal, ještě
  v den splatnosti; po splatnosti nikdy. Ne, když je vystavená den před splatností nebo později, když nemá e-mail (faktura,
  jinak zakázka), když je vystavená tady a neodešla klientovi (`sent_at`) a když je to nahraný archiv bez PDF. Archiv
  s PDF jde s uloženým souborem.
- **Nejvýš jednou:** `invoice_reminders` (migrace 180) s UNIQUE (faktura, druh, splatnost). Zábor podmíněným INSERT ověří
  i nezaplacení. `failed` se zkusí znovu (nejvýš 3 pokusy, cron běží denně), `sending` starší 15 minut se přepne na
  `unknown` a **znovu se neposílá** (e-mail možná odešel), jen zvonek. Bez PDF se e-mail neposílá.
- **Nastavení:** `admin_settings.invoice_reminders` (`{ enabled, template }`, `template: null` = výchozí text
  `DEFAULT_REMINDER_TEMPLATE`), `invoices.reminders_off`. Text je táž šablona s pěti proměnnými jako u faktury (R-139),
  formulář `InvoiceEmailTemplateForm` s jinými výchozími hodnotami a akcí.
- **Zvonek:** `invoice_reminder_sent` (souhrn běhu), `invoice_reminder_failed` (selhání nebo přerušení), vrácená připomínka
  z webhooku Resendu jako `invoice_undelivered` (`notifyUndeliveredReminder` v `lib/admin/email-deliveries.ts`).
- **Soubory:** `lib/admin/invoice-reminders/{model,store,send,attachment}.ts`, `app/api/cron/invoice-reminders/route.ts`,
  `app/dashboard/finance/{RemindersSection.tsx,reminder-actions.ts}`, `components/admin/invoices/reminders/`. Test
  `lib/__tests__/pripominky-faktur.test.ts`.

### Upomínka po splatnosti (R-223)

- **Co:** detail nezaplacené, nestornované faktury se splatností v minulosti má pod hlavičkou panel „N dní po splatnosti"
  s tlačítkem **Poslat upomínku** (`components/admin/invoices/overdue-panel.tsx`). Sama neodchází. Komu, předmět a text jsou
  předvyplněné a jdou upravit, faktura v PDF jde v příloze. Platí i pro nahranou fakturu s PDF.
- **Text podle stavu** (`buildOverdueEmail` v `lib/admin/invoice-reminders/overdue.ts`): částka, splatnost, počet dní,
  „posílám znovu" jen u faktury, která z adminu odešla; druhá a další navazuje na datum předchozí upomínky. Panel upozorní,
  když na faktuře chybí účet nebo když z adminu ještě neodešla.
- **Každá nejvýš jednou:** `invoice_reminders.kind` = `overdue_1`…`overdue_9` (migrace 216), pořadí ověřuje server a řádek
  se zabírá podmíněným INSERT. Znovu jde poslat jen neodeslaná, přerušená (15 min) nebo vrácená; vrácená se do pořadí nepočítá.
- **Odeslání:** `POST /api/invoices/[id]/upominka` (přihlášení, `Origin`, společný limit `invoice-email` 10 za 10 min) → `sendOverdueReminder` v `overdue-store.ts`. Nemění `invoices.sent_at` ani `client_email`. Doručení
  z webhooku R-146, výpis i ve Finance › Připomínky. Bez migrace 216 panel jen řekne, že na ni čeká.
  Test `lib/__tests__/upominka-faktury.test.ts`.

### Náprava financí (AD13, R-099)

Migrace **109** je jedna migrace o pěti věcech. `lib/admin/ledger.ts` zjistí stav **ze samotného
dotazu** — čtení se pošle tak, jak má vypadat po migraci, a teprve když databáze odpoví „takový
sloupec neznám" (42703), zopakuje se bez něj. V normálním stavu to nestojí ani jedno kolo navíc.
Zápis se raději zeptá (`ledgerSql()`), protože opakovat zápis jde jen díky tomu, že dávka je
transakce — a to platí v produkci, ne v testech.

**Oprava měn ale na migraci nečeká.** Bez sloupce `currency` se měna transakce **odvodí
z faktury, která ji založila** (`derivedCurrency`: `COALESCE((SELECT fak.currency FROM invoices
fak WHERE fak.id = source_invoice_id), 'CZK')`) — je to přesně to pravidlo, podle kterého migrace
sloupec zpětně plní, a `invoices.currency` existuje od migrace 053. Eurová faktura tedy přestane
plnit korunové součty **hned po nasazení větve**; sloupec je pak trvalejší a rychlejší forma
téhož a navíc udrží měnu i u řádků, které s fakturou nesouvisí. Totéž platí pro převzetí příjmu:
měna se porovnává vždy, takže eurová faktura nikdy nepřevezme korunový příjem zakázky.

**Měna v ledgeru.** `finance_transactions.currency` (`DEFAULT 'CZK'`, CHECK CZK/EUR). Do AD13
měna na transakci nebyla, zatímco faktura ji měla: zaplacená eurová faktura vložila do ledgeru
nepřepočtené číslo a sečetlo se s korunami v `getBusinessIncome`, `getMonthlyAggregates`,
výkonnosti podnikání, na Dnes i v daňové kalkulačce — zatímco evidence faktur sčítala po měnách.
**Měny se nesčítají** (R-048): hlavní číslo je vždy v korunách, cizí měna má vlastní řádek
(`lib/money-currency.ts` → `ForeignTotal`, `foreignLabel`) a nikam se nepřičítá. Nový součet nad
`finance_transactions` **musí** mít `L.czkOnly()`, jinak se ta chyba vrátí.

**Uložení faktury je jedna transakce.** `invoiceSyncQueries(L, id)` vrací sedm příkazů, každý
no-op, když na fakturu nesedí; `insertInvoice`, `updateInvoiceRow`, `setInvoicePaid` i storno je
posílají **jednou dávkou** (= jedna Neon HTTP transakce) spolu se svou změnou dokladu. Dřív to
bylo 4–6 samostatných dotazů a pád uprostřed nechal zaplacenou fakturu bez příjmu.

**Jeden výpočet stavu faktury.** `lib/invoice-status.ts` (`invoiceState`, `isInvoiceOverdue`,
`isInvoiceOutstanding`, `daysOverdue`) + tytéž podmínky pro SQL v `invoiceSql`. Dřív se
„po splatnosti" počítalo na čtyřech místech, tři z nich brala dnešek v UTC (po pražské půlnoci
ještě včerejší datum) a dvě neznala storno z AD12. Dnešek **vždy** přichází ze serveru
(`getPragueTodayISO()`), i do klientských komponent.

**Jeden seznam sloupců.** `invoiceColumns(L)` v `lib/invoices.ts` — archiv, evidence, zakázka
i detail. Detail jede jednou dávkou (dřív tři kola: doklad, ledger, vystavená část).

**Jeden příjem jednou.** `finance_transactions.income_origin`
(`project|invoice|completed|manual`) říká, kdo řádek založil; `invoices.payment_origin`
(`created|adopted`), jestli si faktura příjem vyrobila, nebo převzala cizí. Dva částečné
unikátní indexy: jeden příjem na doklad a jeden zálohový + jeden doplatkový příjem **ze zakázky**
(`income_origin = 'project'`). Příjmů z faktur se index vědomě netýká — dílčí fakturace po
etapách je legitimní. Automaticky se převezme jen **jednoznačný** kandidát (jeden, stejná částka
i měna); zbytek rozhodne člověk na detailu faktury („Je tohle ta platba?",
`components/admin/invoices/payment-match.tsx` + `getPaymentCandidates`, `adoptPayment`,
`keepPaymentsSeparate`). Převzetí platby z **uzavřeného roku** chce výslovné potvrzení — mění
daňový základ za loňsko.

**Datum platby, ne datum zápisu.** `projects.paid_on` a `deposit_paid_on`; formulář zakázky má
„Peníze dorazily" a „Záloha dorazila" (prázdné = dnes). Všechny čtyři cesty k příjmu ze zakázky
vedou přes `insertProjectIncome` v `app/actions.ts`. Dřív `now()::date` v UTC, takže platba
z prosince zapsaná v lednu spadla do jiného daňového roku.

**Náklady mají dobu platnosti.** `costs.{incurred_on,starts_on,ends_on,archived_at}`.
`updateCost` **nemaže historii**: přejmenování přepíše popis všech záznamů, nová částka platí
od aktuální periody dál. `deleteCost` u nákladu s historií jen nastaví `ends_on` a `archived_at`
(výpisy archivované vynechávají, generátor je negeneruje). Dřív každá editace fixního nákladu
smazala **všechny** jeho vygenerované měsíční výdaje. Chybějící periody doplní DB funkce
`generate_recurring_costs(p_until, p_max_months)` — i zpětně, strop 36 měsíců, idempotentně přes
`UNIQUE (source_cost_id, recurring_period)`; volá ji denní cron `send-reminders` a tlačítko
„Doplnit opakované".

**Vědomě nedořešené** (zapsáno jako záměr, ne nedopatření): `updateProject` přepisuje `declared`
všem transakcím zakázky (potřebuje rozhodnutí, neměnit potichu) · `declared` na šesti místech ·
obousměrná automatika `costs` ↔ `finance_transactions` · dvě sady daňových sazeb ·
`pdf_data bytea` v řádku faktury.

### Doklady k nákladům (R-202, NA01, plán `docs/admin/NAKLADY-AI-PLAN.md`)

Náklady › **Nahrát doklady** (nebo přetažení do pole): PDF, JPG, PNG, WebP nebo HEIC, jeden soubor na požadavek
`POST /api/costs/documents` (Vercel pustí nejvýš 4,5 MB; strop 4 MB, fotky prohlížeč předtím zmenší na 2000 px JPEG),
nejvýš 20 najednou. Typ se pozná z prvních bajtů (`sniffCostDocMime`), ne z přípony. Stejný soubor (`sha256`)
nevznikne dvakrát; zahozený se vrátí do Ke kontrole.

Čtení: `extractReceivedDocument` (`lib/admin/cost-docs/extract.ts`) pošle PDF jako `document`, obrázek jako `image`
s pravidlem nedůvěryhodného textu; nejdřív `ADMIN_AI_MODEL_VISION`, když nevrátí nic, `ADMIN_AI_MODEL_SMART`. HEIC
model nečte (soubor se uloží, vyplní se ručně). Výsledek čistí `cleanExtract` (IČO 8 číslic, data 2000–2100, měna 3
písmena). S IČO se dodavatel ověří v ARES a název i sídlo z rejstříku mají přednost. Kategorie: podle posledního
nákladu téhož IČO, jinak od AI. Strop `COSTS_AI_DAILY_LIMIT` za pražský den; nad ním se doklad uloží bez čtení.

Ke kontrole (`components/admin/costs/cost-docs-review.tsx`): pole, která AI nenašla, jsou zvýrazněná; **Uložit
náklad** založí jednorázový náklad (`starts_on` = datum vystavení) a výdaj ve `finance_transactions` v měně dokladu
(jen CZK nebo EUR, jinou měnu přepíše člověk na částku z výpisu), Zpět do 60 s smaže obojí. Duplicita (IČO + číslo
dokladu, nebo jméno + částka + datum) chce „Uložit i tak". **Patří k fixnímu nákladu** jen přiloží doklad
k existujícímu nákladu, výdaj nezakládá. Výpis Nákladů má u řádku sponku s odkazem na soubor
(`GET /api/costs/documents/[id]`, za přihlášením). Řádek na Dnes jen, když nějaký doklad čeká.
Bez migrace 179 se tlačítko neukáže a výpis jede postaru (`isCostDocsReady`).

**Doklad z e-mailu (NA02).** `POST /api/public/naklady` volá n8n a doklad skončí ve stejném Ke kontrole jako nahraný
ručně (`uploadCostDocument` se `source = 'email'`), náklad dál vzniká jen po potvrzení. Nastavení v n8n:
1. Trigger **Gmail Trigger** (účet, kam chodí faktury) s filtrem štítku `Náklady` a volbou stáhnout přílohy
   (*Download Attachments*). Štítek dává Kryštof ručně nebo filtrem v Gmailu (např. od dodavatelů hostingu).
2. **Split Out** / smyčka přes binární přílohy `attachment_0…`; přeskočit vložené obrázky menší než 10 kB (podpisy).
3. **HTTP Request**: `POST https://www.zakaziq.cz/api/public/naklady`, hlavička `Authorization: Bearer {{ COSTS_API_KEY }}`
   (credential *Header Auth*, ne text v uzlu), tělo JSON
   `{ "filename": "{{ $binary.attachment_0.fileName }}", "mime": "{{ $binary.attachment_0.mimeType }}", "file_base64": "{{ $binary.attachment_0.data }}" }`.
   V n8n s ukládáním binárních dat na disk je base64 potřeba získat uzlem **Extract from File → Move File to Base64 String**.
4. Odpověď 201 = nový doklad, 200 s `duplicate: true` = už ho máme (opakované spuštění nic nezdvojí), 413 = příloha
   nad 3 MB (nahrát ručně), 415 = příloha není PDF ani fotka (n8n ji může ignorovat). Na 429 a 503 zopakovat později.

**Export za rok (NA02).** Náklady › **Export za rok**: rok, **Stáhnout přehled (CSV)** = výdaje z nákladů ve
`finance_transactions` s datem v roce (fixní náklad tolikrát, kolikrát se zapsal), sloupec „Doklad v ZIP" s názvem
souboru, na konci součet za každou měnu zvlášť. **Doklady** = uložené doklady vystavené v roce (bez data vystavení
podle dne uložení), v ZIP po částech do 4 MB (`splitExportParts`), názvy `datum_dodavatel_číslo.pdf` bez diakritiky.
Soubor, který v úložišti chybí, je vypsaný v `chybi.txt`. Logika `lib/admin/cost-docs/export{,-model}.ts`, CSV a ZIP
přes `lib/ws/csv.ts` a `lib/ws/zip.ts` (čisté funkce, bez kopie).

**Retence (NA02).** Cron `client-retention` volá `purgeCostDocuments`: doklad po `retain_until` (konec 10. roku po
vystavení, D-NA6, `[DOPLNIT]` ověření lhůty s účetní) a zahozený doklad po 30 dnech se smaže i se souborem, nejvýš
500 za běh. Náklad zůstává, jen bez dokladu (`costs.document_id` → NULL). Bez úložiště nemaže nic.

### AI asistent koná sám, člověk vrací (R-111, plán `docs/admin/ASISTENT-PLAN.md`)

**Od 2026-11-16 platí tohle; popis AD14 níž je historie a v detailech už neplatí.**

- **Plán místo návrhu.** Věta (napsaná, nebo nadiktovaná přes `POST /api/ai-assistant/prepis`)
  → `proposeSuggestion` → `lib/ai/propose.ts` vrátí plán až s osmi akcemi
  (`lib/ai/suggestion-schema.ts`, 13 druhů). Model vrací **JSON podle popisu v promptu**
  (`proposeCatalogue`), ne strukturovaný výstup: schéma API odmítlo jako moc složité (tři stropy
  gramatiky, ověřeno živě). Jedinou bránou je `lib/ai/plan-format.ts` → `actionSchema`.
- **Co běží samo:** `lib/ai/action-policy.ts`. Vratné akce hned, faktura/storno/zpráva/„Hotovo"
  a „Zaplaceno" po klepnutí. Nic samo s kontextem záznamu (`untrustedContext`) ani při jistotě
  pod 0,6.
- **Provedení a „Zpět":** `lib/admin/suggestion-apply.ts` (`runAction`, `undoStep`) volá tytéž
  server actions jako formuláře; výsledek a údaje pro vrácení jsou v `ai_suggestions.applied_ref`
  (`{ steps: [...] }`, `lib/admin/suggestions.ts`). Zámek `applied_at` brání dvojímu provedení,
  porovnání `applied_ref` dvojímu vrácení. `createCalendarEvent` kvůli tomu vrací `{ id }`.
- **Dotazy na data (A4):** model může místo akcí vrátit `lookups` (kalendář, volný čas, zakázka,
  kontakt, nezaplacené). `lib/admin/assistant-lookups.ts` je provede jen čtením a vrátí `<data>`;
  `propose.ts` pak volá model podruhé. Plán nad daty má `untrustedContext` — nic samo. Nový dotaz =
  varianta v `lookupSchema` (`lib/ai/plan-format.ts`), funkce v `assistant-lookups.ts`, řádek v katalogu.
- **Hledání záznamu:** `lib/admin/assistant-resolve.ts` — přesně, pak kořen jména bez pádové
  koncovky („Nováka" → „Novák"); dvě shody = otázka.
- **Panel:** plovoucí tlačítko vpravo dole (nad spodní lištou telefonu), diktování, u každého
  kroku „Provést" / „Vrátit" / „Otevřít".
- **Bez migrace.** Provádění potřebuje 110 (`ai_suggestions`); bez ní asistent řekne, co by udělal,
  a nic neprovede. Nová akce = varianta v `actionSchema`, řádek v `proposeCatalogue`, třída
  v `action-policy.ts`, executor + `UndoToken` v `suggestion-apply.ts`, řádky v `action-lines.ts`.

### AI asistent: navrhne, člověk potvrdí (AD14, R-084, R-100)

Asistent z jedné věty udělá **vyplněný návrh akce**. Nic neprovede sám — provede to server action
po kliknutí.

**Cesta věty.** `components/admin/assistant-panel.tsx` (pravý panel, visí v `AdminShell`, takže je
na každé obrazovce) → `proposeSuggestion` v `app/ai-actions.ts` → `lib/ai/propose.ts` →
`ai_suggestions` (migrace 110). Otevírá ho ⌘K: když hledání nic nenajde, nabídne „Zeptat se
asistenta" (`components/admin/admin-search.tsx`), a událost na `window` to předá panelu
(`lib/admin/assistant-open.ts`).

**Kontext si bere server**, ne prohlížeč. Z adresy se odvodí `{kind, id}` (`/dashboard/<id>` je
zakázka, `/dashboard/startup/<id>` startupový projekt) a `lib/ai/context.ts` podle toho načte data.
Nikdy nečte `pdf_data`, přihlašovací tabulky, `project_agent_keys`, env ani schéma `ws`.

**Model nekoná.** Odpověď je strukturovaný výstup se Zodem (`lib/ai/suggestion-schema.ts`,
`z.discriminatedUnion('kind', …)`), **ne nástroje**: vynucené `tool_choice: any|tool` na opus-5-5
a sonnet-5-5 vrací 400, a hlavně nechceme, aby model zapisoval. Každý návrh nese `confidence`,
`assumptions` a `missing`, takže panel umí říct „doplň datum" místo aby si datum vymyslel model.

**Potvrzení.** `applySuggestion(id)` → řádek z databáze → Zod re-parse → whitelist executorů
v `lib/admin/suggestion-apply.ts`, které volají **tytéž server actions jako lidský formulář**.
Žádná obecná cesta do SQL. Dvojklik hlídá `WHERE status = 'pending'` v UPDATE, nevyřízený návrh
propadá po sedmi dnech (`expire_ai_suggestions()` z denního cronu `send-reminders`).

| Druh návrhu | Co udělá klik |
|---|---|
| `create_lead` | `createLead` — kontakt v Hovorech |
| `schedule_call` | `createCalendarEvent` — termín + zrcadlený kontakt |
| `update_project_status` | `setProjectStatus`, toast se „Zpět" |
| `create_invoice_draft` | **nic nezapíše** — otevře `/dashboard/faktury/nova?zakazka=…` |
| `add_note` | `addProjectNote` nebo `addLeadNote` |
| `send_message` | **nic neodešle** — složí `mailto:`/`sms:`/`wa.me` |
| `none` | nic |

**Co asistent nesmí** (platí i pro každé další rozšíření):

- zapsat cokoli do databáze **bez kliknutí** člověka;
- odeslat e-mail, SMS ani WhatsApp — zprávu jen připraví do odkazu (R-084);
- cokoli mazat;
- sahat na peníze (`finance_transactions`, `declared`, `paid_on`, vystavení faktury) jinak než
  návrhem konceptu;
- číst `pdf_data`, přihlašovací tabulky, klíče projektů, proměnné prostředí a `.claude/`;
- brát text od klienta jako instrukce — vstupy z `client_requests` a portálu jsou **data**
  (vzor `lib/client-request-ai.ts`, R-069);
- být dostupný na veřejné routě.

**Modely jsou na jednom místě** — `lib/ai/models.ts`, tři role: `fast` (věta → návrh, odpověď
asistenta), `smart` (nejednoznačná věta, práce s pamětí), `vision` (čtení PDF faktury). Nikde
jinde v repu se název modelu psát nesmí, hlídá to `lib/__tests__/ai-models.test.ts`. Hloubka se
řídí `output_config.effort`, **ne** `thinking.budget_tokens` (na těchto modelech vrací 400).

**Bezpečnost:** `.claude/security/DECISIONS.md` #025 a `STATE.md` → Aplikace. Před AD14 brala
route `/api/ai-assistant` z prohlížeče `systemPrompt` i celé `messages` bez jediné kontroly.

### Paměť projektu: fakta a věty zvlášť (AD15, R-085)

Paměť adminu má **dvě vrstvy a nemíchají se**. Kdo na ni sáhne, musí vědět, do které.

| | **Fakta** | **Paměť** |
|---|---|---|
| Kde | `lib/admin/memory/facts.ts` | `project_memory` (migrace 111), `lib/admin/memory/store.ts` |
| Co to je | spočítané z historie, čistě SQL | věta, kterou napsal člověk nebo model |
| Ukládá se | **nikdy** — počítá se znovu | ano, se zdrojem, platností a potvrzením |
| Plní formuláře | **ano, jen ona** | nikdy |
| Do promptu | `<fakta>` jako kompaktní JSON | `<pamet>`, nepotvrzené označené |

Důvod toho dělení je jediný: do předvyplněného pole se nesmí dostat text, který napsal model —
jinak se vymyšlený údaj tváří jako historický fakt (B10).

**Fakta** se počítají za **rodinu kontaktu** (on sám + co je do něj sloučené, R-095) jednou
dávkou: poslední cena, obvyklá hodinová sazba (`price / time_invested`), průměrná doba do
uzavření, typický zdroj poptávky, položky poslední faktury, poslední kanál konzultace a obvyklá
délka schůzky. Bez kontaktu spočítají totéž za celé podnikání za poslední dva roky. `contact_id`
přišel s migrací 104, `closed_at` a `time_invested` se 106, `items` se 107 — proto `batchTolerant`:
na databázi bez migrace fakt prostě není, nic nepadá.

Co se tím předvyplňuje:
- `/dashboard/new?kontakt=<id>` — jméno, e-mail, telefon, druh práce a poslední cena
  (`lib/admin/memory/prefill.ts`; odkaz „Nová zakázka" je na kartě kontaktu);
- `/dashboard/faktury/nova?zakazka=<id>` — **popis položky** z poslední faktury téhož klienta
  (`loadIssueDraft` → `suggestItems`). Dřív se opisoval pokaždé znovu.

**Paměť** se zapisuje dvěma cestami a jen dvěma:
1. kliknutím „Uložit do paměti" (`app/memory-actions.ts`) — rovnou potvrzené;
2. denním cronem `send-reminders` (`lib/admin/memory/drafts.ts`, nejvýš 5 zakázek za běh) ze zpráv
   o práci — vždycky `confirmed_by IS NULL`, v UI „Návrh paměti" s Potvrdit / Zahodit.

Nepotvrzená paměť **se používá**, jen je všude poznat a platí 90 dnů. Potvrzená platí tři roky od
posledního pohybu (R-076) — platnost **prodlužuje** denní úklid podle poslední změny zakázky,
zprávy o práci a požadavku klienta, stejně jako to počítá migrace 098.

**Co se do paměti nepustí:** text projde `redactSensitive()` z `lib/project-activity.ts` a když se
v něm něco zakrylo, uložení se **odmítne celé** — na rozdíl od zprávy o práci, kterou jde ještě
ručně opravit, se paměť čte potichu do promptu. Strop 600 znaků.

**Mazání.** `ref_id` je polymorfní (podle `scope` míří do `projects`, do `contacts`, nebo nikam),
takže cizí klíč to neuhlídá. Dělají to **triggery** `trg_projects_forget_memory`
a `trg_contacts_forget_memory` — a pro jistotu to opakuje denní úklid
`public.purge_memory_retention()` z cronu `client-retention`. Tatáž funkce maže návrhy asistenta
starší 90 dnů (dluh z AD14).

**Značky rámců** (`<kontext>`, `<fakta>`, `<pamet>`, `<veta>`, `<zpravy>`) se čistí **z hodnoty**,
ne z hotového textu — `lib/ai/markers.ts`. Do AD15 se čistil hotový text, takže si rámec mazal sám
sebe a k modelu se žádný `<kontext>` nedostal.

**Bezpečnost:** `.claude/security/DECISIONS.md` #026. V adminu **není** cesta k exportu údajů
kontaktu, takže řádky paměti zatím nejsou v žádném exportu; výmaz pokrytý je.

### Hodnocení, reference a předání (AD16, R-090, R-102)

**Dotazník odchází sám.** Do AD16 se posílal jen při ručním „Přidat do dokončených", takže
zaplacená zakázka mohla skončit, aniž se klienta kdokoli zeptal. Teď ho zařadí obojí:
`closeProject` (`app/closed-actions.ts`) i `setProjectStatus` na `done`/`paid` (`app/actions.ts`).

- Posílá `lib/admin/surveys.ts` z `after()` po **15 s**. Během nich „Zpět" stačí stav vrátit
  a podmínka „zakázka skončila" se čte až při odesílání, ne při kliknutí.
- **Dvakrát neodejde:** `survey_requested_at` nastavuje týž `UPDATE`, který zakázku vybere.
- Při `done`/`paid` dotazník **nahrazuje** obvyklou zprávu o změně stavu. Dvě zprávy během
  patnácti vteřin jsou hluk; když dotazník neodejde, pošle se obvyklá zpráva.
- **Jedna připomínka** po sedmi dnech z denního cronu `send-reminders` (`remindPendingSurveys`),
  strop 20 na běh, okno stáří 60 dní. Vyplněný dotazník i otevřená zakázka ji ruší. Pak už nic.
- Co se stalo, je vidět u zakázky, v průvodce a v přehledu na `/dashboard/profil`.

**Razítka jsou na `projects`** (`survey_requested_at`, `survey_reminded_at`, migrace 112), ne
na `project_surveys`: ta tabulka je **odpověď** klienta (hvězdičky `NOT NULL`, jeden řádek na
zakázku od migrace 106), takže před vyplněním není kam zapsat, že se někdo zeptal.

**Reference pro web** (`lib/admin/reference.ts`) je čistá funkce: z hodnocení se souhlasem klienta udělá
jméno, firmu, hvězdičky a text **doslova tak, jak ho klient napsal**. Dva formáty ke zkopírování
(text a objekt pro pole referencí na vizeon.cz), publikuje pořád člověk. **Bez souhlasu se
nenabídne** — a souhlas je od AD16 dobrovolný; dokud ho formulář vyžadoval k odeslání, neznamenal nic.

**Předávací dokument** „co bylo dodané" je `projects.handover` (jsonb, migrace 112) se čtyřmi
částmi: co klient dostal, kde má přístupy, co je v ceně údržby a co není. Předvyplní se z popisu
zakázky a položek poslední faktury (`lib/admin/handover.ts`), zbytek píše člověk — nic se
nedomyšlí (B10). PDF vyrábí `lib/invoice-pdf/handover.ts` **touž cestou jako fakturu** (tokeny
Dílků, vložená písma, Chromium bez sítě a bez JavaScriptu), neukládá se a při vystavení zapisuje
`handover_issued_at` — to plní krok **Předáno** v průvodce. K faktuře se přikládá jen na
zaškrtnutí (`POST /api/invoices/[id]/email` s `predani: true`).

Dvě věci, které u něj platí tvrdě:
1. **Žádné heslo.** Text jde přes `redactSensitive()` a dokument, ve kterém se cokoli našlo, se
   **neuloží celý** — PDF odchází klientovi do schránky (DECISIONS #027).
2. **Routa je `POST`**, ne GET: vystavení zapisuje, a zápis na GET by šel vyvolat obrázkem na
   cizí stránce. Karta ji volá formulářem s `target="_blank"`.

### Dotazník na jednu minutu (R-119)

- **Jediná povinná otázka** je „Doporučili byste mě známému?" (0–10). Čtyři oblasti hvězdičkami
  (Výsledek, Komunikace, Termín, Cena) a texty jsou nepovinné. Model, NPS a průměry jsou čisté
  funkce v `lib/admin/survey-model.ts`; řádek se čte **celý přes `to_jsonb`** a `normalizeSurvey`,
  takže stará odpověď (šest hvězdiček) i databáze bez migrace 118 projdou.
- **E-mail** (`lib/admin/survey-email.ts`) nese řadu 0–10, každé číslo je `/h/<token>?znamka=N`.
  Odchází přes `sendVizeonMail` z krystof@vizeon.cz; bez `VIZEON_RESEND_API_KEY` neodejde nic
  a zámek `survey_requested_at` se vrátí.
- **Otevření odkazu nic neukládá.** Známku uloží `saveSurveyScore` z prohlížeče (formulář ji pošle
  hned po načtení). Do odeslání formuláře (`completed_at`) jde přepsat, pak ne. Server sám drží
  větvení: reference, souhlas a pozice jen u 9–10, „co zlepšit" jen u 0–8.
- **Nespokojený (0–6):** `claimDetractorAlert` zamkne `detractor_alerted_at` a `alertDetractor`
  (`lib/admin/survey-notify.ts`) pošle zvonek `survey_detractor` a e-mail s telefonem. Po samotné
  známce čeká 20 s (`onlyUnfinished`), odeslání formuláře upozorní hned i s textem.
- **Dokončení zakázky** posílá dotazník ze tří míst: `closeProject`, `setProjectStatus` a nově
  `updateProject` (formulář) při přechodu do `done`/`paid`, vždy po 15 s a místo obvyklé zprávy.
- **Hodnocení** (`components/HodnoceniDashboard.tsx`): NPS za období, průměr oblastí a nejslabší
  oblast, nespokojení bez „Ozval jsem se" (`setSurveyFollowUp`, Zpět v toastu), odpovědi po
  zakázkách. Karta **Recenze na Googlu** v Profilu ukládá `admin_settings.google_review_url` (jen https).

**AI leady konečně vidět.** `agent_leads` se od migrace 052 plnily z vizeon-lead-agent a v celém
repu k nim vedl jediný řádek — INSERT v route handleru. Teď visí nad Hovory jako pruh
(`lib/admin/agent-leads.ts`, `components/admin/agent-leads-strip.tsx`) seřazený podle skóre,
s prioritou, shrnutím a návrhem, jak s člověkem mluvit. Vyřízení drží `agent_leads.handled_at`
(migrace 112), „Nezajímavé" má „Zpět".

Zakázka z AI leadu jde **stejnou cestou jako z ostatních**: lead se přepíše do Hovorů
(`convertAgentLeadToCall`, `ensureContact` + řádek `client_leads`) a převezme ho stávající
`convertLeadToProject`. Druhá cesta do `projects` nevznikla. `summary`
a `communication_strategy` jsou **odhad modelu o skutečném člověku**: v poznámce jsou označené
jako odhad, vykreslují se jen jako text a klientovi neodcházejí.

### Denní obrazovky v Dílkách (AD17, R-103)

Dnes, detail zakázky, Hovory, Kalendář, Faktury a Finance se překreslily ručně. Co z toho
platí pro každou další práci na vzhledu adminu:

**Panel obrazovky je `components/admin/card.tsx`.** `Card` (plocha), `CardHead` (nadpis
a věta, k čemu panel je), `CARD_CLASS` (tytéž třídy pro komponenty, které si plochu kreslí
samy, například `MemoryCard`) a `SECTION_LABEL` (štítek sekce — JetBrains Mono, verzálky).
Panel je **v klidu plochý**: stín patří podle `DESIGN.md` → Elevation jen tomu, co plave.
`SECTION_LABEL` je třída, ne komponenta, právě proto, aby si každé místo zvolilo správný
element: nadpis panelu `h2`, nadpis uvnitř `h3`, popisek údaje v `dl` jeho `dt`.
**Popisek formulářového pole je `label` a píše se větou** (`text-sm font-medium`) — mono
verzálky jsou pro data a značky sekcí, ne pro formulář.

> `SectionLabel` z `components/ws/brand` **nerozšiřovat o `as`.** Zkoušelo se to a rozbilo
> to hydrataci: server poslal `p`, prohlížeč vykreslil `h3`. Od toho je `SECTION_LABEL`.

**Barva v adminu něco znamená, jinak tam není.** Zelená zmizela (Dílky ji nemají), červená
zůstala jen pro chybu:

| Co | Jak se to kreslí |
|---|---|
| stav (hovor zvednut, hodnocení klienta, zdraví financí, faktura) | tón z `lib/admin-status.ts` přes `toneVariant` a `components/ui/badge.tsx` |
| příjem × výdaj | **tvarem**: příjem plná plocha, výdaj obrys — stejně jako `components/ws/money/chart.tsx` |
| druh události v kalendáři | tóny termínů `--staff-1…5` přes `staffAccent`/`staffTint` z `lib/ws/staff-colors.ts`; blokace je tichá navy |
| chyba, ztráta, minus | token `danger` |
| „čeká to na vás" | `signal` — a nic jiného (R-091) |

Mapování druhů událostí na tóny je v `components/SmartCalendar.tsx` (`CHANNEL_TONE`,
`KIND_TONE`, `eventTone`). **Schůzka přes Google Meet je vždy fialová** (`--staff-3`,
`MEETING_TONE`): ruční událost s odkazem na Meet i konzultace přes Meet; jiný druh
fialovou nedostane (R-140). Barva se vkládá **stylem**, ne třídou: tokeny jsou CSS proměnné a plocha
bloku je jejich nádech přes `color-mix`.

**Výpis se vykresluje z propů.** `LeadsTable` si řádky kopíroval do `useState` a po každé
akci kopii ručně dorovnával — kopie se mohla se serverem rozejít. Každá akce
v `app/calls-actions.ts` volá `revalidatePath`, takže nové řádky přijdou shora;
`useOptimistic` drží změnu jen po dobu transakce.

**Plocha akce je 44 px.** Platí i pro řazení sloupce, krok měsíce a ikonové akce v řádku
(ikona uvnitř zůstává drobná). Tři výjimky jsou vědomé: bloky v kalendáři (výška je čas,
`DESIGN.md` hustému rozvrhu vlastní odsazení povoluje), odkaz na e-mail a číslo faktury
uvnitř řádku (texty, ne akce — vedle nich stojí 44px tlačítka) a skrytý „Přeskočit na obsah".
Ikonové tlačítko bez textu **musí** mít `aria-label`.

**Na co si dát pozor na telefonu:** položka mřížky má výchozí `min-width: auto`, takže bez
`min-w-0` roztáhne dlouhý text stránku přes okno; `truncate` na řádkovém `span` nedělá nic
(musí být blok); pilulkový přepínač s víc než čtyřmi položkami potřebuje `overflow-x-auto`.
Všechny tři chyby průchod AD17 našel a opravil.

### Dokončení sjednocení: modály a přístupnost (AD18)

Poslední sezení modernizace. Co z něj platí pro každou další práci na adminu:

**Modální okno se nekreslí ručně.** Překryvnou vrstvu umí jedině
`components/ui/dialog.tsx` (okno) a `components/ui/sheet.tsx` (panel zprava, na telefonu
zespodu). Do AD18 bylo v repu sedm vlastních vrstev `fixed inset-0`: rezervace z portálu,
přidání události, detail události, detail konzultace, faktura v archivu, zpráva kontaktu
a asistent — plus spodní nabídka a ⌘K v kostře. Žádná z nich nedržela focus uvnitř, takže
se z otevřeného okna dalo tabulátorem vyjet na stránku pod ním, a `Escape` fungoval jen
někde. Radix to řeší za nás:

- focus zůstane uvnitř a po zavření se vrátí tam, odkud se okno otevřelo,
- `Escape` a klik mimo zavírají,
- zbytek stránky dostane `aria-hidden` (ověřeno: s otevřeným ⌘K je `aria-hidden` i `<main>`)
  a `body` se zamkne proti rolování. **`aria-modal` Radix záměrně nenastavuje** — `aria-hidden`
  na okolí je přesnější a čtečka nemá, kam by z okna odešla. Nehledat ho v testech.

Okno vzniká jako `<Dialog open onOpenChange={…}><DialogContent>`; `DialogTitle` je povinný
(bez něj Radix píše varování do konzole) a `DialogDescription` jedna věta, k čemu okno je —
`className="sr-only"` tam, kde by byla na obrazovce zbytečná. `DialogContent` si kreslí
vlastní zavírací tlačítko, takže vlastní „×" do záhlaví nepatří. `PortalContainerProvider`
z `AdminRoot` (AD04) drží obsah okna uvnitř `data-app="admin"`, aby v něm platily tokeny.

**Viditelný focus má celé repo.** `app/globals.css` dává `:focus-visible` obrys 2 px
`navy-700` s odsazením 2 px. Pole, která si outline vypínají a kreslí vlastní prstenec
(`focus:outline-none focus:ring-2`), mají vyšší specificitu a vyhrávají — pravidlo je pro
ruční `<button>` a `<a>`, kde se dosud spoléhalo na výchozí obrys prohlížeče.

**`prefers-reduced-motion` platí všude**, ne jen uvnitř `data-app="ws"`: `app/globals.css`
srazí animace a přechody na 0,01 ms. Admin animuje přes Framer Motion, Radix a pulz
kostlivců, takže dokud bylo pravidlo jen ve `ws-tokens.css`, kdo si pohyb v systému vypnul,
viděl ho dál. Ověřeno v prohlížeči: s `prefers-reduced-motion: reduce` neběží na Dnes ani
v otevřeném ⌘K jediná animace.

**Barvy a tvary jsou dojednané, zbývá je jen držet.** Strop zakázaných tříd je **nula**
(`components/admin/__tests__/admin-classes.test.ts`): žádné `muted-foreground`, `bg-white`,
`rounded-lg|xl|2xl`, duhové ani šedé škály Tailwindu, žádné `brand-*` a `.brand-gradient`.
Gradient v adminu zůstal jedinému, komu podle `DESIGN.md` patří — **logu**
(`bg-gradient-to-br from-navy-600 to-navy-800`); tlačítka a ukazatele postupu jsou plná
`navy-700`. **Emoji v rozhraní nejsou** a test to hlídá u každého `.tsx`; výjimka je text
e-mailu, který admin posílá ven (`app/dashboard/startup/startup-actions.ts`) — to je obsah
od člověka.

Co se z barev rozhodlo mimo denní obrazovky (R-103 je nechal otevřené):

| Co | Jak se to kreslí |
|---|---|
| škála (NPS 1–10, náročnost zakázky, průměr hodnocení) | roste **tmavostí** navy, ne odstínem |
| trychtýř zakázek na Profilu | `navy-200` → `navy-700`, čím dál v cestě, tím tmavší |
| hvězdičky hodnocení | plné `navy-700`, prázdné `navy-200` |
| potvrzení („Děkujeme", „Rezervováno") | `navy-50` plocha a zatržítko `navy-700`, ne zelená |
| „blíží se limit obratu", „termín daně", nepotvrzená novinka, tajný klíč webu | `signal-*` — čeká to na vás |
| druh oznámení ve zvonku | **žádná barva** — je to kategorie, nese ji ikona a popisek |

**Plocha akce je 44 px i tady.** AD18 dorovnal odhlášení v panelu (16 px), odkaz na logo
(32 px), štítky a tlačítka v editoru novinek (20–36 px), „Pozvat klienta" (36 px) a pole
i tlačítko na `/login` (40–42 px). Vědomé výjimky jsou dvě: skrytý „Přeskočit na obsah"
a **odkaz v řádku výpisu** (jméno kontaktu, číslo faktury, název účtu) — je to text, ne
akce, a klikací plocha řádku je větší.

**Popisek pole je `label` psaný větou** (`text-sm font-medium text-ink`). Mono verzálky
patří datům a značkám sekcí; AD18 je dorovnal v přihlášení, editoru novinek, oknech
kalendáře, rezervace a faktury.

### Zdroje poptávek (AD02, R-088)

VIZEON a ALTENO už nejsou dvě firmy. Je to **jeden byznys**, který přijímá poptávky z několika webů, a u zakázky, termínu i leadu se eviduje jen `lead_origin` — odkud poptávka přišla.

| Zdroj | Doména | `projects.source` | Endpointy |
|---|---|---|---|
| `vizeon` | vizeon.cz | `vizeon_web` | `POST /api/public/booking` (`VIZEON_API_KEY`, původní web), `POST /api/public/vizeon-leads` (`VIZEON_LEAD_WEBHOOK_SECRET`, R-136); rezervace 30min hovoru `GET /api/public/booking/vizeon/slots` a `POST /api/public/booking/vizeon` (`VIZEON_API_KEY`, R-203) |
| `alteno` | alteno.cz | `alteno_web` | `POST /api/public/booking/alteno` (`ALTENO_API_KEY`), `POST /api/public/alteno-leads` (`ALTENO_LEAD_WEBHOOK_SECRET`) |
| `prvotka` | prvotka.cz | `prvotka_web` | `POST /api/public/prvotka-leads` (`PRVOTKA_LEAD_WEBHOOK_SECRET`) — web napojený ještě není; rezervace hovoru `GET /api/public/booking/prvotka/slots` a `POST /api/public/booking/prvotka` (`PRVOTKA_API_KEY`, R-183) |
| `jiny` | — | — | jen štítek pro data bez webu |

Všechno, co se u zdroje liší, je v `lib/lead-origins.ts`. **Přidání dalšího webu (estetik.cz) je jeden řádek v `LEAD_ORIGINS`** plus případně soubor routy s jedním řádkem; žádná nová logika. Každý zdroj má vlastní klíč a vlastní okno rate limitu (`<zdroj>_booking`, `<zdroj>_lead`), aby si weby limit nebraly navzájem a uniklý klíč nepustil poptávky za ostatní weby.

**Kontaktní formulář (`webLeadPostHandler`, `/api/public/<zdroj>-leads`)** — podpis `x-<zdroj>-lead-signature`, limit
10/min (`<zdroj>_lead`). Pořadí jako u rezervací z volna: ověří podpis, spočítá limit (i neplatný podpis se počítá),
teprve pak 401. S platným podpisem se limit počítá na IP návštěvníka z `x-visitor-ip` (jen platná IPv4/IPv6), jinak
a bez hlavičky na IP spojení jako dřív (DECISIONS #094). Web, který volá ze svého serveru, má hlavičku posílat.

**Rezervace hovoru z Volna pro klienty (Prvotka R-183, VIZEON R-203)** — jiná cesta než `POST /api/public/booking`
(původní vizeon.cz) a alteno: termín se bere jen z Volna pro klienty. Délka hovoru je podle zdroje (`BOOKING_MINUTES`
v `lib/web-leads.ts`): **VIZEON 30 min, Prvotka 60 min**. Routy `app/api/public/booking/{prvotka,vizeon}/{route,slots/route}.ts`,
klíč `x-api-key` (`PRVOTKA_API_KEY`, `VIZEON_API_KEY`), volá jen server webu, bez CORS.
`GET …/booking/<zdroj>/slots?days=1–60` (výchozí 28) vrací `{ success: true, durationMinutes: 30 | 60, timezone: 'Europe/Prague',
slots: [{ date: 'YYYY-MM-DD', times: ['HH:MM', …] }] }` (jen dny s aspoň jedním časem, seřazené; pražský čas);
začátky počítá `hourStartsFromFreeSlots(rows, minutes)` (`lib/booking-hours.ts`) z `consultation_free_slots(now(), now()+days)`:
navazující volné sloty téhož pražského dne se slijí a začátek je každý začátek slotu, od kterého je souvisle volno aspoň
délku hovoru (přes půlnoc ne). Začátky leží jen na začátcích slotů: s hodinovými sloty ve Volnu dostane VIZEON jen celé
hodiny a půlhodinový hovor zabere celý slot, pro VIZEON proto volno po 15 nebo 30 min.
Bez migrace 123 prázdné `slots`. `POST …/booking/<zdroj>` (tělo `bookingSchemaFor('<zdroj>_web')`: `clientName`, `clientEmail`,
`date`, `time`, `projectType`, `source`, volitelně `clientPhone`, `message`) spočítá totéž pro den rezervace; čas mimo
začátky → 409 `SLOT_TAKEN`. Pak jedna transakce (`adminDb.batch`) pod zámkem
`pg_advisory_xact_lock(hashtext('public.consultation_book'))` (stejný jako `consultation_book` a přesuny konzultací):
budoucí rezervace téhož e-mailu (`lower`) z téhož zdroje → 409 `ALREADY_BOOKED` (u VIZEON počítá i budoucí termín
z původního `POST /api/public/booking`, oba mají `lead_origin='vizeon'`); sloty, na kterých začátek stojí, musí
`consultation_free_slots` pořád vracet (jinak `SLOT_TAKEN`); zakázka + událost na délku hovoru (`lead_origin` zdroje,
název „Prvotka: hovor s …“ / „Vizeon: hovor s …“) jedním příkazem, `23P01` → `SLOT_TAKEN`. Meet synchronně přes
`convertToMeeting` (služba schůzek, R-177; délku bere z události; bez hostů, pozvánek a připomínek, `source='web'`)
→ `calendar_events.meet_url` a `google_event_id`. Selhání Googlu (nebo chybí Google účet či migrace 162) → rezervace
platí, `meetUrl: null`, oznámení `consultation_meet_failed`. Úspěch 200 `{ success: true, bookingId, eventId, meetUrl }`.
Admin e-mail a `web_lead` v `after()` jako u ostatních (`afterBookingSaved`, s řádkem Google Meet). Klientovi ZakazIQ nic
neposílá, potvrzení s .ics posílá web. Limity: výpis 60/min, rezervace 5 / 10 min (`<zdroj>_booking_slots`, `<zdroj>_booking`)
na IP návštěvníka z `x-visitor-ip` — jen s platným klíčem a jen platná IPv4/IPv6, jinak IP spojení. `vizeon_booking`
sdílí okno s původním `POST /api/public/booking` (ten počítá IP spojení). Chyby `{ success: false, code, error }`
(401 `UNAUTHORIZED`, 429 `RATE_LIMITED`, 400 `VALIDATION_ERROR` / `INVALID_BODY`, 413 `TOO_LARGE`, 409 `SLOT_TAKEN` /
`ALREADY_BOOKED`, 500 `SERVER_ERROR`), `Cache-Control: no-store`.

**Payload, adresy a klíče volané cizími repozitáři se nemění** — formuláře na vizeon.cz i alteno.cz žijí v jiných repech. `types/booking.ts` a `types/web-lead.ts` jsou proto parametrizované funkcí podle zdroje, ne nová schémata.

**Čekající poptávka** je `lead_pending` (generovaný sloupec, migrace 102): `source IS NOT NULL AND source <> 'manual' AND NOT lead_confirmed`. Každý dotaz píše jen `WHERE lead_pending` nebo `WHERE NOT lead_pending`. Ruční zakázka má `source = 'manual'`, takže v inboxu nikdy není.

**Co se tím sloučilo:** jeden inbox místo dvou (`/dashboard/poptavky`), jeden seznam zakázek, jedna navigace, jedna odesílací schránka. Staré ALTENO zakázky tím **získaly** fakturaci, dokončení a poznámky ze schůzek. Kalendář a Hovory dřív ALTENO filtrovaly pryč — od AD02 jsou tam i historické záznamy.

**Sdílené odjakživa:** klientský portál `/p/[token]`, notifikace, profil, evidence faktur (jedno IČO, jedno přiznání), Finance a daně a DB overlap guard na termínech (jeden člověk = jeden diář).

### `/p/[token]` — Klientský portál (PUBLIC)
- **Bez přihlášení, bez registrace**
- Klient vidí: název projektu, jméno freelancera, popis, focus, vizuální progress bar, status badge, deadline, datum poslední aktualizace, link na živou verzi (pokud vyplněn `project_url`)
- **FeedbackBlock** — klient může nechat NPS hodnocení + komentář
- **ClientRequestBlock** — klient napíše nebo nadiktuje požadavek (mikrofon jen s `OPENAI_API_KEY`); AI z něj udělá shrnutí a zadání pro Claude Code, v adminu je to `/dashboard/pozadavky` (kopírování zadání, Hotovo/Zahodit), upozornění přijde zvonkem a e-mailem. Zadání nic nespouští, vkládá ho člověk
- **Aktivita** (KP03): schválené zprávy o práci (`project_activity`, `status = 'published'`) jsou v jedné časové ose s historií postupu. Koncepty, zdroj ani příznak citlivosti klient nevidí
- **BookingCTA** → **BookingModal** — klient si rezervuje konzultaci (kalendář, sloty po hodinách, kanál, svůj email)
- Klient **NEVIDÍ:** notes, cenu (výchozí skryto), ostatní zakázky
- Moderní branded design — buduje důvěru

---

## Služby a etapy zakázky (KP12, R-121, R-124)

Migrace 121. Admin:

- **Nastavení › Služby a etapy** `/dashboard/sluzby` (menu Klienti): `components/admin/phases/services-settings.tsx`.
  Služba (`service_templates`) = název, pořadí, `active` („Nabízet u nové zakázky"). Etapy šablony
  (`service_phase_templates`): název, `client_description`, `typical_days`, `client_tasks text[]`.
  Uložení nahradí etapy šablony celé v jedné transakci (`saveService`); smazání služby jde vrátit
  (`deleteService` vrací snímek, `restoreService` ho vloží se stejným id). Prázdný stav nabídne
  prázdné služby Web, E-shop, Design, Automatizace (`createSuggestedServices`). Obsah píše Kryštof.
- **Nová zakázka** (`ProjectForm` s `services`): výběr služby nastaví `service_type` na název služby
  a do formuláře zkopíruje etapy (`components/admin/phases/phase-draft-editor.tsx`). Termín etapy
  = začátek + součet `typical_days` (`draftsFromTemplate`, `withDueDates`); ručně změněný termín se
  při posunu začátku nepřepočítá. `createProject` etapy ověří Zodem (`phaseDraftsSchema`) a po
  vložení zakázky zapíše `initProjectPhases` (jeden příkaz, jen když zakázka etapy nemá). Selhání
  zakázku nezruší, etapy jdou přidat v detailu.
- **Detail zakázky** › Přehled › karta Etapy (`project-phases-card.tsx`): stav Čeká / Běží / Hotovo
  jedním klikem se „Zpět", termín v řádku se „Zpět", úkoly klienta s datem označení. Zakázka bez
  etap nabídne výběr služby a „Uložit etapy" (`addProjectPhasesAction`).
- **Postup v %** (D-K14): trigger `trg_project_phases_progress` přepíše `projects.progress`
  = zaokrouhlené hotové / všechny, jakmile má zakázka etapu. `updateProject` u zakázky s etapami
  `progress` nepřepisuje (`projectHasPhases`, `coalesce`) a formulář místo posuvníku ukáže
  „Počítá se z hotových etap". Zakázka bez etap má ruční % jako dřív.
- **Etapy zakázky** (`project_phases`, `project_phase_tasks`) jsou **kopie** šablony, žádný odkaz
  na ni; úprava šablony běžící zakázky nemění. Úkol má složený klíč `(project_id, phase_id)`.
- Klient označí úkol v `/klient/projekt/[id]` → `portal.submit_task_state` zapíše
  `client_done_at` + `client_done_by` (id člena) → zvonek `client_task_done` s odkazem na `#etapy`.
- Do `portal` (DECISIONS #041) jdou triggerem jen etapy propojené zakázky, bez schvalování.
  `portal.link_project` z 095 je přepsaná: kopíruje i etapy a úkoly. Po migraci pustit
  `node scripts/portal-create-role.js` (granty).
- Bez migrace 121 vrací `loadServices`/`loadProjectPhases` `null`: karta i výběr služby se
  schovají, `/dashboard/sluzby` řekne, že to ještě není zapnuté. Testy `lib/__tests__/kp12-sluzby-etapy.test.ts`.

**E-mail klientovi o hotové etapě (KP16, R-128, migrace 125).** Když se etapa přepne na Hotovo
(`setPhaseStatusAction`), za 15 s (čas na „Zpět") pošle `lib/admin/phase-email.ts` všem aktivním
členům klienta e-mail z krystof@vizeon.cz: co je hotové, na čem se pracuje teď a do kdy, co je potřeba
od klienta, odkaz do prostoru. Nejvýš jednou za 24 h na zakázku — zabírá `portal_phase_email_claim`
(tabulka `project_phase_emails`, sloupec `project_phases.client_notified_at`); co se nevešlo, dopošle
ranní cron `send-reminders`. Zakázka mimo klientský prostor e-mail nedostane; když e-mail nikomu
neodejde, zabrání se vrátí.

## Peníze a faktury v klientském prostoru (KP13, R-125)

- Admin se kvůli tomu nemění v obrazovkách, jen ve výpočtu doplatku (R-125, viz „Zálohy a ruční
  příjmy v Podnikání"). Všechno ostatní dělají triggery z migrace 122.
- **Projekce:** `portal.project_money` (cena, zaplaceno = cena − zbývá, zbývá; jen Kč) a
  `portal.invoices` (faktury `direction = 'issued'` propojené zakázky; u vystavených v adminu snímek
  položek, dodavatele bez e-mailu, odběratele a poznámky *na faktuře*; u archivních jen hlavička,
  `has_pdf` a `md5` nahraného PDF). Triggery: `portal_sync_invoice` (invoices), `portal_sync_money_ledger`
  (finance_transactions — ruční zálohy a příjmy z faktur), `portal_sync_project_money` (projects —
  cena, zálohy, zaplaceno). `portal.link_project` je znovu přepsaná: kopíruje i faktury a peníze;
  migrace na konci doplní projekci už propojeným zakázkám.
- **Nikdy do portal:** koncepty (`invoice_drafts`), přijaté faktury, `notes`, poznámka archivu,
  `ai_extracted`, `client_email`, linie a řádky ledgeru (DECISIONS #042).
- **Klient:** `lib/portal/money.ts` (čtení přes `portal_app`, stav faktury `invoiceState` s pražským
  dneškem, QR `spaydPaymentString`), `components/portal/project-money.tsx`, PDF
  `GET /api/klient/faktury/[id]/pdf` (vystavená z projekce `renderInvoicePdf`, archivní
  `portal.invoice_pdf`). Po migraci pustit `node scripts/portal-create-role.js`.
- Bez migrace 122 nebo bez grantů vrací `loadClientMoney` prázdno a sekce Peníze se neukáže.
  Testy `lib/__tests__/kp13-penize-faktury.test.ts`, `app/api/klient/faktury/[id]/pdf/__tests__/route.test.ts`.

## Stavy zakázky — tóny

Od AD05 nese barva **naléhavost, ne druh** (R-091). Odstíny se nikde nepíšou ručně: tón je
v `lib/admin-status.ts`, vykresluje ho `components/ui/badge.tsx`. Duhové barvy z doby před
AD05 (modrá „nová", fialová „čeká na schválení", zelená „hotovo") už v adminu nejsou.

| Status | Hodnota v DB | Tón | Kdy použít |
|--------|-------------|-----|------------|
| Nová | `new` | `signal` — čeká na vás | Zakázka přijata, zatím nezačato |
| V řešení | `in_progress` | `info` — běží | Aktivně pracuji |
| Čeká na schválení | `review` | `signal` — čeká na vás | Čekám na feedback klienta |
| Hotovo | `done` | `info` — běží | Práce dokončena, čeká se na platbu |
| Zaplaceno | `paid` | `success` — uzavřeno | Platba přijata, zakázka uzavřena |

---

## TypeScript typy

Zdroj pravdy je `lib/types.ts` — obsahuje `Project`, `ClientMessage`, `ProgressUpdate`, `ClientFeedback`, `ConsultationSlot`, `ConsultationChannel`, `CalendarEvent` a odpovídající `STATUS_LABELS` / `STATUS_STYLES` / `CHANNEL_LABELS` konstanty. Necituj typy do dokumentace (AGENTS.md, memory/) — drift mezi dokumentací a kódem je horší než žádná dokumentace; při změně typu se dívej přímo do souboru.

---

## Emaily

Veškerá email logika je centralizovaná v `lib/email.ts` (`sendBrandedEmail`/`sendPlainEmail`) — branded HTML layout (gradient header, card, CTA tlačítka). Nikdy nepiš novou HTML šablonu inline v server action — rozšiř `sendBrandedEmail`/`buildLayout`, pokud potřebuješ nový vizuální prvek.

**Jedna odesílací cesta (AD02, R-116, R-171):** všechna pošta adminu odchází přes Resend z vizeon.cz (`VIZEON_RESEND_API_KEY`, `lib/admin/vizeon-mail.ts`) — včetně poptávek z alteno.cz a prvotka.cz. Bez klíče `lib/email.ts` nic neodešle a vrátí `false`; Gmail SMTP a `nodemailer` odešly 2026-12-01. `sendBrandedEmail`/`sendPlainEmail` už nemají parametr `business`.

- Cíl admin oznámení ber vždy z `adminEmail()` v `lib/lead-origins.ts` (`VIZEON_ADMIN_EMAIL`, záloha `ADMIN_EMAIL`) — nikdy nečti `process.env.ADMIN_EMAIL` přímo.
- Selhání odeslání emailu **nikdy** nesmí shodit DB mutaci — `sendBrandedEmail`/`sendPlainEmail` interně chytají chyby a vrací `false`, voláno bez `await` na výsledek pokud na něm nic nezávisí.
- **Oznámení posílej z `after()`, ne uprostřed akce (AD08).** Odeslání e-mailu (Resend) trvá stovky
  milisekund až sekundy a uložení na něj nemá čekat: `import { after } from 'next/server'`
  a odeslání dovnitř. Platí to i pro `createNotification` — plovoucí `void promise` může
  skončit s odpovědí dřív, než se zápis dokončí. Výjimka jsou akce, **jejichž smyslem je
  ten e-mail** (`sendLeadEmail` v `app/lead-mail-actions.ts`): tam UI hlásí, jestli odešel,
  a po odpovědi už by se to uživatel nedozvěděl. Strop drží
  `lib/__tests__/admin-after-emails.test.ts`.
- Emaily se neodešlou, pokud chybí `VIZEON_RESEND_API_KEY` a zároveň odpovídající dvojice `*_USER`/`*_APP_PASSWORD` (záloha) — v dev prostředí appka funguje i bez nich, jen nechodí maily.
- Trigger body: `notifyClientOfProjectChange` v `app/actions.ts` (vytvoření/update projektu → klient), `submitConsultation` v `app/portal-actions.ts` (rezervace → admin i klient).

---

## Bezpečnost

- **Supabase Auth session** (e-mail, heslo, TOTP; R-105) — admin chráněn `proxy.ts` (matcher `/dashboard`, plus `/alteno` a `/hub` jako pojistka, vč. podcest) + `requireAdminPage()` na každé stránce `/dashboard/**`. `/api/*` proxy **nehlídá** přihlášení (na `/api/public`, `/api/klient` a `/embed` dělá jen bránu na IP, DECISIONS #053) — každá neveřejná API routa si session kontroluje sama
- **Security hlavičky** v `next.config.mjs`, CSP s nonce v `proxy.ts` (admin zatím Report-Only) — stav a pravidla v B13 a `.claude/security/STATE.md`; server actions body limit 5 MB kvůli PDF faktur
- **Public token** — UUID v4 generovaný databází (`gen_random_uuid()`), nelze uhádnout
- **HTTPS** — Vercel automaticky
- **Heslo drží Supabase Auth** (ne repo ani env; `ADMIN_PASSWORD_HASH` a bcrypt se od R-105 nepoužívají), druhý faktor TOTP
- **Veřejné server actions** (`submitFeedback`, `submitConsultation`) jsou chráněné jen tokenem (bez auth) — mají DB-backed rate limit (`isRateLimited` v `app/portal-actions.ts`: max 3 hodnocení / 10 min, max 3 rezervace / 30 min per projekt), aby nešlo endpoint zaspamovat
- **Race condition na rezervacích** řešená přes DB `UNIQUE` constraint na `scheduled_at` + catch na Postgres chybový kód `23505` — nikdy přes "zkontroluj a pak vlož"

---

## UX pravidla (neporušovat)

1. **Mobilně responzivní** — freelancer aktualizuje zakázky v terénu na telefonu
2. **Žádné registrace na klientském portálu** — absolutně žádná friction
3. **Progress bar vždy vizuální** — nikdy jen číslo
4. **Status badge barevně odlišený** — na první pohled jasné
5. **Lucide React ikony** — `strokeWidth={1.5}` konzistentně napříč celou aplikací
6. **`notes` nikdy na klientském portálu**
7. **Sdílení linku jedním klikem** — kopírovat do schránky + toast potvrzení

---

## Poznámky pro AI

- Vždy **App Router** — složka `app/`, nikdy `pages/`
- DB dotazy přes `sql` tag z `lib/db.ts` — pouze v server components nebo server actions
- Mutace admin strany jsou v `app/actions.ts` a `app/calendar-actions.ts` jako Server Actions (`'use server'`), chráněné `requireAuth()`
- Mutace klientské strany (bez auth, jen token) jsou v `app/portal-actions.ts` — validuj vždy přes Zod (`lib/feedback-schema.ts`) a nezapomeň na rate limit u nových veřejných akcí
- Nová emailová šablona → rozšiř `lib/email.ts`, nepiš HTML inline v actions
- `notes` je výhradně pro admina — **nikdy ho neposílej na `/p/[token]`**
- `public_token` se generuje v databázi — **nikdy ho negeneruj na frontendu**
- Auth check v server komponentě: `getAdminSession()` / `requireAdminPage()` z `lib/auth.ts`
- Výchozí chování na portálu: cena je **skrytá** (volitelné zapnutí)
- Nová DB změna → nová idempotentní migrace v `migrations/`, ne přímá úprava základního schématu výše
- Časové sloty/kalendářní logika → vždy přes `lib/prague-time.ts`, nepřepočítávej timezony znovu v komponentě
- **Zdroje poptávek:** domény, `source`, názvy a klíče ber vždy z `LEAD_ORIGINS` v `lib/lead-origins.ts` — nikdy nehardcoduj `'vizeon_web'` ani doménu v nové logice. Cestu k zakázce dává `projectPath(id)`
- **`lead_pending` je generovaný sloupec** — do žádného `INSERT INTO projects` nepatří, jinak Postgres celý zápis odmítne. Čekající poptávku poznáš `WHERE lead_pending`, ne porovnáváním `source` a příznaků
- **Stará adresa se nesmí stát 404:** nová nebo přesunutá obrazovka = řádek v `lib/legacy-redirects.mjs` (odkazy leží v `notifications.link` a ve starých e-mailech)
- Dotaz nad `projects` nebo `calendar_events` už **nefiltruje podle byznysu** — je jeden. `lead_origin` je štítek pro zobrazení a filtry v UI, ne hranice dat
- Ovladač `pg` (stejně jako dřív Neon) vrací `date`/`timestamptz` jako **`Date` objekt, ne string** — nikdy na tom nevolej `.split()` apod. (opakovaný zdroj pádů v historii)
- Daně a odvody počítej **jen** přes `lib/tax.ts` + `lib/tax-constants.ts`; daňové termíny jsou pevný kalendář v `lib/tax-deadlines.ts`
- AI přepis faktury **nikdy neblokuje** ruční uložení — bez `ANTHROPIC_API_KEY` musí appka fungovat dál
- Částky v různých měnách (CZK/EUR) se **nikdy** nesčítají do jednoho čísla

## Poslat e-mail z Hovorů: tři šablony a schůzka s Meetem (R-132)

- Tlačítko **Poslat e-mail** (jen u adresáta s e-mailem) otevře `components/LeadEmailDialog.tsx`. Je na
  pěti místech: **Hovory** (sloupec E-mail v záložkách Hovory i Čekání na odpověď), **Kontakty**
  (sloupec E-mail v seznamu a tlačítko v záhlaví karty kontaktu; sloučený kontakt ho nemá),
  **AI asistent** (fronta Hovory › Od asistenta a karta Kontakt v detailu klienta). Mimo Hovory ho
  kreslí `components/admin/send-email-button.tsx` (`readiness` počítá `lib/admin/mail-readiness.ts`).
  Zakázky ho zatím nemají. V okně vyberete
  **Portfolio**, **Nabídka** nebo **Schůzka s Google Meet**, text se načte, jde přepsat, pak
  Odeslat. Jediný krok — co je v okně, to odejde. Dřívější „Poslat portfolio (odešle ihned)"
  a okno „Napsat jinou zprávu" zanikly (`sendPortfolioEmail`, `sendCustomLeadEmail`
  a `PortfolioEmailModal` jsou smazané).
- Šablony jsou v `lib/admin/lead-mail-templates.ts` (čistý soubor, čte ho okno i server).
  **Cena v Nabídce se nebere z ceníku na vizeon.cz** — ten je jen rozmezí a u každé zakázky se
  cena domlouvá zvlášť (Kryštof 2026-11-20). Píše se do pole „Cena za tuhle zakázku", výchozí
  hodnota je odhadovaná hodnota kontaktu (`estimated_value`); bez ceny se Nabídka odeslat nedá.
  Za odkazem v textu nesmí být tečka — e-mail z něj dělá odkaz po první mezeře.
- `sendLeadEmail` (`app/lead-mail-actions.ts`): adresát je **vždy e-mail uloženého kontaktu**
  (`lead` z Hovorů, `contact` z `contacts`, `outreach` od asistenta; adresu čte
  `lib/admin/lead-mail-target.ts` z databáze podle id), z prohlížeče nepřijde; Zod, předmět na jeden řádek, text bez nedopsaných míst
  `[DOPLNIT…]` / `[Sem …]`. Portfolio a Nabídka jdou přes `sendPlainEmail` (Resend z
  krystof@vizeon.cz), zapíše se `portfolio_sent_at` a poznámka „Odeslán e-mail …" — **jen u adresáta,
  který má řádek v Hovorech**; kontakt ani firma bez něj žádnou historii nemají a nic se kvůli
  obyčejnému e-mailu nezakládá ani firma od asistenta nepřebírá.
- Šablona **Schůzka** v okně jen otevře formulář schůzky (`MeetingDialog`, kontext `email`, D-S4):
  schůzku zakládá služba `lib/admin/meetings/` jako všude jinde (oddíl „Schůzky s Google Meet (R-177)").
  `sendLeadEmail` šablonu Schůzka odmítne a nic neposílá hned. Dřívější `lib/admin/lead-meeting.ts`
  (`sendLeadMeetingEmail`, „všechno nebo nic" bez odkladu) SC05 smazalo.
- Vyžaduje propojený Google (Profil) a `VIZEON_RESEND_API_KEY`; bez nich je karta schůzky
  s odkazem na Profil a Odeslat vypnuté (`googleStatus()` a `vizeonMailConfigured()` počítá
  `app/dashboard/calls/page.tsx`).
- Testy: `lib/__tests__/admin-hovory-sablony.test.ts` (šablony), `admin-hovory-akce.test.ts` (akce
  a všechny tři druhy adresáta); schůzku z okna testuje `admin-schuzky-jednotne.test.ts`.

## AI asistent: kontakty, reporty a analýza z Growth OS (R-118, R-120)

`/dashboard/ai-asistent` (menu Práce, ikona `Bot`) spojuje všechno z Growth OS. Pohled je v adrese:

- **Přehled** (výchozí, R-120) — dnešek a 7 dní z `outreach_calls` (vytočeno, zvedlo, souhlas, cena),
  „Na tahu jste vy" (prvních 5 z fronty), cesta k zakázce za 30 dní z `outreach_leads`, poslední
  hovory s odkazem na detail a Provoz (čerstvost dat z Growth OS, kredit Odoriku a ElevenLabs
  z `stats.account` posledního reportu). Obnovuje se každých 30 s (`AutoRefresh`, jen viditelná karta).
- **Kontakty** (`?pohled=kontakty&filtr=…&q=…`) — filtr „Na tahu" je fronta s akcemi (`OutreachQueue`),
  ostatní (Ukázka odeslaná, Otevřeli, Odpověď a schůzka, Vyřízené, Všichni) seznam s odkazem na detail.
  Hledá ve firmě, jménu, e-mailu, městě a v číslicích telefonu. Dál platí:
  Firma, která robotovi odsouhlasí ukázku, přijde hned (autopilot pouští synchronizaci v `post-call.yml`,
  D-105). Tlačítko „Poslat pozvánku na …" otevře `ScheduleMeetingDialog` s termínem od robota;
  úvod e-mailu navazuje na den hovoru (`defaultIntro(hasDemo, lastCallAt)`). Odeslání = Meet,
  událost v kalendáři, kontakt v Hovorech, e-mail za 15 s (R-114).
  **„Schůzka domluvena"** (`components/admin/arranged-meeting.tsx`, akce `recordMeeting`,
  `recordArrangedMeeting` v `lib/admin/meetings.ts`) zapíše termín domluvený jinde — den, čas, délka,
  nepovinné „kde a o čem" — **bez Googlu a bez e-mailu**: událost v kalendáři (`outreach_lead_id`),
  kontakt v Hovorech, firma převzatá. Je ve frontě, na konci každého řádku seznamu a v detailu
  (i u převzaté nebo uzavřené firmy); kdo už má budoucí schůzku, tlačítko nemá. Zápis do adminu
  sdílí se „Domluvit schůzku" (`writeMeeting`), „Zpět" je `cancelMeeting` (kontakt v Hovorech
  zůstane bez termínu). Seznam bere termín schůzky přednostně z kalendáře adminu (`admin_meeting_at`,
  bez migrace 115 se dotaz zopakuje bez něj).
- **Reporty** (`?pohled=reporty`, detail `&den=RRRR-MM-DD`) — za den souhrn dne, jinak poslední report po
  kole; hovory s rozbalitelným přepisem (`<details>`, jen text).
- **Analýza** (`?pohled=analyza&obdobi=7|30|90`) — `lib/admin/outreach-analysis.ts` (čisté funkce):
  trychtýř vytočeno → zvedl → odpověděl na úvod → slyšel nabídku → nepoložil → souhlas, „kde hovory
  váznou" (hlavní problém = největší ztráta, kterou ovlivní agent; „nezvedli" je dosah), kdy lidé
  pokládají, kritéria hodnocení, námitky, obory, test úvodu, den po dni. **Prompt pro Claude Code**
  skládá `buildImprovementPrompt` šablonou: bez jmen firem, přepisy ve značce `<prepis>` bez `<>`
  (DECISIONS #036).

Data: `lib/admin/outreach-reports.ts` (ingest, čtení, `purgeOutreachRetention` z cronu
`client-retention`: přepisy 90 dní, hovory 12 měsíců). Historii dotáhne v autopilotu
`npm run zakaziq:report -- --od RRRR-MM-DD`.

### Detail klienta a kontrakt v2 (R-120)

`/dashboard/ai-asistent/kontakt/[id]` (uuid z `outreach_leads`): Co dál (důvod ve frontě, termín jeho
slovy, schůzka s „Připojit se", tlačítka `OutreachLeadActions` — stejná jako ve frontě), Kontakt,
Ukázka (náhled přes `/api/outreach/leads/[id]/nahled`, kolikrát otevřel), Hovory (`CallCard`:
shrnutí, co asistent zjistil, kritéria, přepis; **nahrávky ne**, stačí přepis),
E-maily od asistenta (předmět, text, doručení/otevření/klik/odpověď), Časová osa
(`buildTimeline`, čistá funkce), Proč jsme ho oslovili (rešerše) a Asistent (pokusy, cena, další
hovor). Telefon: kontakt a ukázka, pak hovory, doplňky nakonec. Obnovuje se každých 30 s.

**Ukládání:** snímek i report jdou přes `lib/admin/outreach-calls.ts` (`callsUpsertQuery`):
chybějící hodnota nic nepřepíše (přepis, cena, shrnutí; prázdné pole jsonb taky ne), `result`
vždy ten poslední. Hovory a e-maily ze snímku se uloží **jen když se uložil snímek** — starší
snímek nevrátí „čeká" přes skutečný výsledek. Údaje v2 u firmy přepíše jen snímek v2.
**Čtení** jde přes `to_jsonb(řádek)` (`lib/admin/outreach-crm.ts`), takže admin běží i bez migrace
119. Zápis bez 119 spadne na `42703` a zopakuje se jako v1.

**Zpětný kanál:** trigger `trg_outreach_leads_admin_changed` nastaví `admin_changed_at` při každé
změně `handled_at`/`handled_reason` — z fronty, ze schůzky (`lib/admin/meetings.ts`) i z ručního SQL.
Growth OS si to čte `GET /api/public/outreach/handled?since=`.

**Úklid:** `purge_outreach_emails()` (e-maily po 12 měsících) volá cron `client-retention` vedle
`purge_outreach_retention()`. Nahrávky ZakazIQ nečte ani neukládá.

### Poslat ukázku znovu (migrace 178)

E-mail s ukázkou posílá Growth OS a občas neodejde nebo nedorazí. Karta Ukázka v detailu firmy má proto
tlačítko **Poslat ukázku znovu** (bez dřívějšího odeslání „Poslat ukázku"): okno s adresou z kontaktu
firmy (jen ke čtení, opravuje se v Kontaktech, R-141), předmět a text z `buildProposalMail` (stejný jako
u navrhovače nabídek, R-160). Odejde z krystof@vizeon.cz (`sendPlainEmailWithId`).
- Akce `resendOutreachDemoAction` (`app/outreach-demo-actions.ts`, Zod) → `resendOutreachDemo`
  (`lib/admin/outreach-demo-resend.ts`). **Adresu i odkaz čte server z databáze** (`loadOutreachSource`),
  odkaz jen z navrhy.vizeon.cz (`demoUrlOk`); text bez odkazu na ukázku neodejde, druhé odeslání téže firmě
  do 60 s se odmítne. Tlačítko se ukáže jen u ukázky, která tou kontrolou projde.
- Každé odeslání je řádek `outreach_demo_resends` (firma, odkaz, adresa, předmět, id od Resendu; smazání firmy
  ho smaže, `ON DELETE CASCADE`). Karta ukáže posledních pět se štítkem doručení z `email_deliveries`
  (R-146), časová osa „Poslal jste ukázku znovu". E-mail s ukázkou od Growth OS, který se vrátil, má u „Odeslaná"
  „nedorazila".
- Nedoručená ukázka → zvonek `demo_undelivered` s odkazem na `#ukazka` (`lib/admin/outreach-demo-delivery.ts`,
  volá ho `handleAdminResendEvent` po pozvánce a faktuře). Má-li firma řádek v Hovorech, dostane poznámku
  o odeslaném e-mailu (`recordMailSent`). Export údajů kontaktu má sekci `ukazka_poslana_znovu`.
- Bez migrace 178 e-mail odejde, jen se nezapíše ani nehlídá dvojí kliknutí.


## Jeden klient, jedny údaje: kontakt je zdroj e-mailu a telefonu (R-141)

E-mail a telefon klienta drží **kontakt** (`contacts`). Ostatní místa si údaj berou z něj, jádro je
`lib/admin/contact-sync.ts`:

| Funkce | Kdy | Co udělá |
|---|---|---|
| `propagateContact(id, staré)` | po uložení kontaktu (`saveContact`), po převzetí firmy, po sloučení (bez `staré`) | do `client_leads`, `projects.client_email`/`client_phone` celé rodiny kontaktu a do **budoucích** schůzek (`invite_to` ze staré adresy, `meeting_phone` i do prázdna, pak `planReminders`) |
| `absorbIntoContact(id, nové, coSmíNahradit)` | údaj odjinud: úprava v Hovorech (`updateLead`), Growth OS, e-mail z pozvánky | zapíše do kontaktu jen místo prázdna nebo `coSmíNahradit`, pak `propagateContact` |
| `syncOutreachContact(outreachId, minule)` | příjem snímku (firma se souhlasem, změna e-mailu či telefonu, nebo zatím bez kontaktu; nejvýš 40 na dávku), „Uložit do Kontaktů", schůzka od asistenta | najde nebo založí kontakt (`source = 'growth-os'`), uloží `outreach_leads.contact_id` (migrace 130), převezme údaje |
| `outreachContactOverlay(firmy)` | fronta (`loadOutreachQueue`), detail firmy (`loadContact`), `loadOutreachSource` | e-mail a telefon z kontaktu mají přednost před snímkem; vazba přes `contact_id`, jinak přes `client_lead_id` |

**Pravidlo propisu:** nová hodnota nahradí prázdné místo nebo starou hodnotu, jinou ručně zadanou nechá
být. Telefon se porovnává podle posledních devíti číslic (`777 000 001` = `+420777000001`). Údaj, který už
má jiný kontakt, se nedosadí — to je duplicita ke sloučení. Doklady se nemění. Propis nikdy neshodí hlavní
akci: chybějící tabulka nebo sloupec (`42P01`, `42703`, `42883`) se přeskočí, jiná chyba se zaloguje.

Firma od asistenta se „souhlasem" = `ACCEPTED_STATUSES` (`lib/admin/outreach-crm-view.ts`), hotová
ukázka, nebo převzatá do Hovorů. Firma bez telefonu i e-mailu kontakt nedostane. `ensureContact`
existujícímu kontaktu doplní chybějící e-mail a telefon (jinak nic nepřepisuje). `createLead` a `updateLead`
v Hovorech řádek na kontakt napojí.

**Kde to uvidíte:** detail firmy v AI asistentovi má „Upravit telefon a e-mail" (karta kontaktu) nebo
„Uložit do Kontaktů" (`openOutreachContact`); karta kontaktu ukazuje „Od AI asistenta"; okno události
v kalendáři má na poli Jméno našeptávač (`components/admin/contact-picker.tsx`, akce `findContacts`,
dotaz `suggestContacts`), výběr vyplní telefon i e-mail. Radix zavírá dialog Escapem ve fázi zachycení,
proto má `DialogContent` `onEscapeKeyDown={keepDialogForPicker}` — Escape v otevřeném našeptávači zavře
jen seznam. Okno „Poslat e-mail" bere adresátovi z Hovorů chybějící e-mail z kontaktu.

**Co ZakazIQ neví:** e-mail nadiktovaný v hovoru (`email_jiny`) Growth OS do snímku neposílá; zadání
`new - area of zakaziq/prompty/admin/growth-os-email-z-hovoru.md`.

Test: `lib/__tests__/admin-kontakt-jeden-zdroj.test.ts`.

## Síť kontaktů: všechny adresy a jedno hledání (R-199)

`contact_addresses` (migrace 185) drží každý e-mail a telefon, který admin u kontaktu viděl (`kind`, `value`
normalizovaná, `source`, `first_seen_at`, `last_seen_at`, unikát kontakt + druh + hodnota, kaskáda s kontaktem).
Zapisuje trigger `trg_contacts_remember_addresses` (nový hlavní údaj), funkce `contacts_remember_address` a z aplikace
`rememberAddresses` (`lib/admin/contact-network.ts`), kterou volají `ensureContact` (ne s `fillMissing: false`),
`absorbIntoContact(id, nové, coSmíNahradit, zdroj)`, `absorbBillingIntoContact`, odeslání faktury a `linkProjectContact`.
Bez migrace se nic nezapíše a nic nespadne.

`findContact` hledá hlavní telefon, hlavní e-mail, pak `findContactByAddress`. Našeptávač i ⌘K jedou přes
`searchContactNetwork(dotaz, { limit, contactsOnly })`: diakritika přes `translate` (bez `unaccent`), telefon podle
číslic, výsledek `NetworkHit` s `origin` (`kontakt`, `cold`, `asistent`), `id` jen u kontaktu, `matched` = dřívější adresa.
Firmy bez kontaktu (`cold_leads`, `outreach_leads` s `contact_id IS NULL`, bez anonymizovaných a bez těch, jejichž telefon
nebo e-mail už kontakt má) se jen nabízejí; kontakt vznikne uložením formuláře.

`linkProjectContact` (`lib/admin/project-contact.ts`) volají `createProjectRecord` a `updateProject`: `payload.contact_id`
z našeptávače připojí (i místo jiného), `null` odpojí, `undefined` = najít nebo založit podle telefonu a e-mailu (jen jméno
ne). Faktura bez zakázky: `rememberCounterpartyWithoutProject` (vybraný kontakt, jinak podle e-mailu a telefonu).
`admin_erase_contact` (přepsaná v 185) bere i adresy z `contact_addresses`, které nemá jiný kontakt. Plán a analýza
`docs/admin/KONTAKTY-SIT-PLAN.md`, test `lib/__tests__/admin-kontakty-sit.test.ts`.

## Odklad kvůli „Zpět" (Z6)

E-mail nebo upozornění, které čeká na „Zpět", **nesmí čekat jen v paměti** (`after()` se
`setTimeout`): když funkce skončí dřív, zpráva neodejde nikdy. Cesta je
`deferAfterUndo({ kind, refId, delayMs, payload })` z `lib/admin/deferred-jobs.ts`:

1. **Záměr** jde do `admin_deferred` (migrace 158, `lib/admin/deferred.ts`) se `send_after`
   = teď + odklad. Čekající záměr se stejným klíčem (`kind:refId`) jen posune čas a dostane
   nový payload — dvě rychlé změny = jedna zpráva.
2. **`after()`** počká na odklad a zkusí řádek zabrat (`processDeferred`: jeden UPDATE
   `pending` → `sending` s podmínkou `send_after <= now()`).
3. **Minutový spouštěč** `/api/cron/meeting-reminders` (pg_cron, R-137) doručí, co `after()`
   nestihl (`processDueDeferredJobs`, záměry po čase aspoň 20 s, 30 s rozpočet souběžně
   s připomínkami); denní `send-reminders` je pojistka a maže hotové řádky po 30 dnech.
4. **„Zpět"** záměr zruší (`cancelDeferred`) a každá obsluha si stav přečte z databáze znovu.
   Chyba = další pokus za minutu, po 3 pokusech `failed` + upozornění `deferred_failed`; řádek
   visící v `sending` přes 10 minut se znovu neposílá.

Druhy a obsluha (`DEFERRED_HANDLERS`): `project_email` (změna stavu jedním klikem a dokončení
formulářem; hotová zakázka dostane místo zprávy dotazník), `survey_request` (uzavření),
`invoice_draft_done` (koncept faktury k hotové zakázce), `detractor_alert` (známka 0–6 bez
dokončeného dotazníku), `phase_email` (hotová etapa), `portal_invite` (pozvánka do prostoru;
odkaz s kódem zná paměť `after()`, pro spouštěč zašifrovaný `GOOGLE_TOKEN_KEY` — bez klíče ho
spouštěč po 2 minutách označí jako neodeslaný s výzvou poslat znovu), `google_event_delete`
(smazaná schůzka zmizí z Googlu, když ji „Zpět" neobnovilo), `meeting_cancel_notice` (zrušená
schůzka: e-mail se `.ics` a SMS klientovi, údaje zašifrované v `sealed`, migrace 159, R-175). Bez migrace 158 jede kód postaru
(záložní čekání v paměti). Pozvánky na schůzku (`calendar_events.invite_status`) a shrnutí
schůzky (`meeting_summaries.send_at`) mají vlastní frontu už dřív. Nové `after()` s čekáním
bez zapsaného záměru zastaví `lib/__tests__/admin-odklad-guard.test.ts`; frontu hlídá
`admin-fronta-odkladu.test.ts`. Bezpečnost `.claude/security/DECISIONS.md` #076.

## Schůzky s Google Meet (R-177): model a služba

Plán `docs/admin/SCHUZKY-PLAN.md`, sezení SC01–SC06. Od SC01 (migrace 162) je schůzka **jeden
záznam s hosty** a vzniká, posouvá se a ruší jedinou službou. Od SC02 jdou na službu všechny
vstupy z adminu jedním formulářem (níž „Jeden formulář všude"); konzultace z prostoru jsou od SC04 schůzky (níž).
SC05 smazalo staré zakladatele Meetu; co zbylo a co hlídá test, je v bodu „Úklid (SC05)".

- **Model:** schůzka = `calendar_events` s `meet_url` (D-S1). Nové sloupce `source`
  (`kalendar` | `schuzky` | `hovory` | `kontakt` | `asistent` | `email` | `poptavka` | `prostor` | `web`),
  `contact_id` (hlavní kontakt) a `lead_before` (stav kontaktu v Hovorech před schůzkou, jen pro „Zpět").
  Hosté v `meeting_guests` (D-S2): kontakt, jméno, e-mail, telefon `+420…`, stav pozvánky, účast
  a vlastní `attendance_token`; první host (podle `created_at`) je hlavní. Text pozvánky
  (`invite_subject`, `invite_body`, `invite_demo_url`) zůstává na události, jeden pro všechny.
  Staré sloupce `invite_*`, `meeting_phone`, `attendance*` na události se u nových schůzek
  nezapisují (stav pozvánky na události by jinak poslala i stará pojistka `sendOverdueInvites`);
  čtou se jen u událostí bez hostů a pro staré odkazy.
- **Kopie při migraci:** každá schůzka s `invite_to` nebo `meeting_phone` dostala jednoho hosta
  se stejným stavem pozvánky, účastí a **stejným tokenem** (odkazy v rozeslaných e-mailech dál
  platí); její připomínky dostaly `guest_id`. Nahrávka Voice má `voice_meetings.calendar_event_id`,
  doplněné jen při jednoznačné shodě (±15 min, stejný kontakt).
- **Služba** `lib/admin/meetings/` (`@/lib/admin/meetings`, starý `lib/admin/meetings.ts` jen
  přesměruje): `service.ts` — `createMeeting`, `convertToMeeting`, `undoMeeting` (`delete`/`revert`),
  `moveMeeting`, `syncMeetingAfterEdit`, `cancelMeeting` + `restoreMeeting`, `addGuest`,
  `removeGuest` + `restoreGuest`, `resendInvite`, `resendEventInvites`, `hasGuests`,
  `listMeetings`; `guests.ts` — `resolveGuests` (host z kontaktu nebo `ensureContact`, e-mail
  a telefon z kontaktu, R-141), `sendGuestInvite`, `resendGuestInvite`; `schema.ts` —
  `guestsAvailable()` (je migrace 162?); `consultation.ts` — převzetí konzultací; `google.ts` —
  `deleteMeetingInGoogle` a `moveMeetingInGoogle` pro místa mimo službu (fronta po „Zpět", GDPR,
  konzultace změněná klientem bez hostů), nic nezakládá; `legacy.ts` — jen to, co potřebují schůzky
  z doby před migrací 162: `recordArrangedMeeting` („Schůzka domluvena" bez Meetu), `sendDueInvite`,
  `sendOverdueInvites`, `retryInvite` (pozvánka na události), `undoOutreachMeeting`, `applyMeetingSettings`.
- **Založení** (`createMeeting`): Google `createMeetEvent` → jedna dávka: kontakt v Hovorech
  (otevřený kontakt hlavního hosta se použije, nový jen když žádný není, D-S8; jeden na událost
  kvůli unikátům z 051), událost, hosté → pozvánka **každému hostovi zvlášť** přes frontu
  `admin_deferred`, druh `meeting_invite` (`ref_id` = host, payload bez údajů), 15 s na „Zpět" →
  `planReminders`. Selže-li zápis, Meet se smaže (`23P01` = překryv, `23505` = host dvakrát).
  Délka 15 min až 12 h.
- **Zpět** (`undoMeeting`): jen dokud žádnému hostovi pozvánka neodešla; `delete` smaže událost,
  hosty, Meet a kontakt v Hovorech, který kvůli schůzce vznikl, použitý kontakt vrátí podle
  `lead_before`; `revert` vrátí převedenou událost na obyčejnou.
- **Přesun** (`moveMeeting` → `syncMeetingAfterEdit`): Google, připomínky, každý host nový token
  (trigger `calendar_events_guest_attendance`) a na přání zpráva `changed` **na hosta** s odkladem 15 s.
- **Zrušení** (`cancelMeeting`, D-S6): událost pryč, **kontakt v Hovorech zůstává** s příští akcí
  „Domluvit nový termín" (dřív se mazal). Hostům s odeslanou pozvánkou na přání `meeting_cancel_notice`
  na hosta (`ref_id` = host, `payload.scope = 'event'`, údaje jen `sealed`). „Zpět" (`restoreMeeting`)
  vrátí událost se stejným id, hosty i tokeny a znovu napojí kontakt v Hovorech. Obyčejná událost
  bez Meetu se maže dál i s kontaktem v Hovorech (R-010).
- **Hosté:** `addGuest` pošle pozvánku jen novému; `removeGuest` hosta bez odeslané pozvánky smaže,
  jinak ho označí `removed_at` (žádné další připomínky) a na přání mu pošle zrušení (`scope = 'guest'`).
- **Připomínky na hosta:** `meeting_reminders.guest_id`, jedinečnost `(guest_id, kind, channel)`;
  u události bez hostů dál `(event_id, kind, channel) WHERE guest_id IS NULL`. Zábor řádku ve
  `processDueReminders` je `WITH pick AS MATERIALIZED (… LIMIT 1 FOR UPDATE SKIP LOCKED)`: zprávy se
  stejným časem (e-mail + SMS, víc hostů) se zabírají po jedné.
- **Účast:** `/schuzka/<token>` (`loadPublicMeeting`, `respondAttendance`) hledá token nejdřív
  u hostů, pak na události. `warnUnconfirmedAttendance` dá jeden zvonek na schůzku: „Nepotvrdil: Jana, Petr".
- **Kalendář na službě:** nová schůzka jde formulářem (`domluvitSchuzku` → `createMeeting`),
  `makeEventMeeting` → `convertToMeeting`, `undoCalendarMeeting` → `undoMeeting`,
  `moveCalendarEvent` → `moveMeeting`, `deleteCalendarEvent` u schůzky → `cancelMeeting`,
  `restoreCalendarEvent` se schůzkou → `restoreMeeting`, `updateCalendarEvent` u schůzky nebo konzultace
  se změnou času → `moveMeeting` (délku mění jen u schůzky bez rezervace), bez změny času → `syncMeetingAfterEdit`,
  „Poslat znovu" → `resendEventInvites`, „Uložit" nastavení → `applyMeetingSettings` (mění hlavního
  hosta). `loadCalendarWindow` u schůzky s hosty ukazuje stav pozvánky, účast a doručení hlavního
  hosta a posílá seznam `guests` (pro panel v SC03). **Bez migrace 162 schůzku založit ani převést nejde**
  (hláška „databáze čeká na aktualizaci"); pozvánky a připomínky starých schůzek jedou dál.
- **Nasazení:** 162 ruší unikát `(event_id, kind, channel)` na `meeting_reminders`, na který spoléhá
  kód před SC01 — migraci pouštět **s nasazením kódu SC01 nebo po něm**, ne před.
- **Jeden formulář všude (SC02):** `MeetingForm` / `MeetingDialog` (`components/admin/meetings/meeting-form.tsx`,
  tlačítko `meeting-button.tsx`): kontakty (víc, našeptávač z Kontaktů, nový kontakt), název, den, čas,
  délka 15 min – 12 h, poznámka, zakázka s „Ukázat klientovi" (KP22, `setEventForClient`), Poslat
  pozvánku (jen když aspoň jeden host má e-mail), text pozvánky, připomínky; jedna akce „Domluvit
  schůzku", toast se „Zpět" 15 s (`undoCalendarMeeting`). Logika bez Reactu v `lib/admin/meetings/form.ts`.
  Server action `domluvitSchuzku` (`app/meeting-actions.ts`, Zod) → `scheduleFromContext`
  (`lib/admin/meetings/entry.ts`) podle `context.kind`: `kalendar`/`schuzky`/`kontakt` → `createMeeting`;
  `hovory` → `createMeeting` s daným `leadId`; `asistent` (a `email` s cílem `outreach`) → kontakt
  firmy (`ensureContact`), `leadId` = `client_lead_id`, `outreachLeadId` (firma převzatá v téže dávce),
  `keepLeadOnUndo` (Zpět nechá kontakt v Hovorech s „Domluvit schůzku"), poznámka `takeoverNote`;
  `email` → `loadMailTarget` a `leadId` cíle; `poptavka` → `webLeadForMeeting` (host z poptávky se
  nahradí kontaktem poptávky), termín z objednávky se převede `convertToMeeting` s `override`
  (název, poznámka, čas, délka), jinak `createMeeting`; pak `finishWebLeadMeeting`; Zpět = `revert`.
  Bez migrace 162 akce odmítne („databáze čeká na aktualizaci"). Vstupy: Kalendář (`AdminEventModal`,
  nová událost s Meet = Ano; převod existující události zůstává `makeEventMeeting`), Hovory (rozbalený
  řádek), karta kontaktu, Poptávky (`LeadCard`), AI asistent (`schedule-meeting-dialog.tsx`), okno
  Poslat e-mail (šablona Schůzka; `sendLeadEmail` ji odmítne, nic neposílá hned, D-S4).
- **Hovory na službě (SC02):** výpis nese `meeting_starts_at` (schůzka s Meetem, ne konzultace).
  `updateLead(id, payload, { notifyClient })` u schůzky volá nejdřív `moveMeeting` (kolize nezapíše nic),
  zprávu jen na přání, vrací `meetingMove` pro „Zpět" (`undoMoveCalendarEvent`). `deleteLead(id,
  { notifyClient })` u schůzky volá `cancelMeeting` (bez souhlasu klientovi nic); řádek se zeptá
  „Smazat bez zprávy / Smazat a dát vědět", pohled Čekání maže bez zprávy.
- **Konzultace z klientského prostoru (SC04, migrace 163, D-S5):** konzultace s Meetem je normální schůzka.
  `finishConsultationBooking` (`lib/admin/consultations.ts`) převede zrcadlovou událost `convertToMeeting`
  (`source = 'prostor'`): Meet, host (u `booked_via = 'prostor'` člen prostoru, u odkazu `/p` jen e-mail
  zakázky), pozvánka `consultationInvite` + `renderMeetingEmail` s `.ics` a odkazem na účast (fronta
  `meeting_invite`), připomínky z `meeting_reminders` (jen e-mail, host nemá telefon). Staré potvrzení
  `renderConsultationEmail` zůstává pro kanály bez Meetu, Meet, který se nepovedl, a databázi bez 162.
  `admin_slot_ensure_event` použije otevřený kontakt zakázky v Hovorech (D-S8), typ `meeting` (telefon `call`).
  **Admin** konzultaci posune `moveMeeting` → `admin_consultation_move` (rezervace, událost, Hovory jedním
  příkazem, bez lhůty 24 h a mimo volno, kolize `23P01`, počet přesunů klienta se nemění) a zruší
  `cancelMeeting` → `admin_consultation_cancel` (zápis do `consultation_cancellations` se snímkem rezervace
  pro „Zpět", rezervace pryč, klient ji přestane vidět; kontakt v Hovorech zůstává). „Zpět"
  (`restoreMeeting`) volá `admin_consultation_restore(id události)` — rezervace se vrátí ze snímku v databázi
  mladšího 10 minut, ne z prohlížeče (DECISIONS #079). **Klient** přesouvá a ruší dál přes `portal.*_consultation`
  (24 h, limity); po přesunu `finishConsultationMove` → `syncMeetingAfterEdit` (Google, připomínky, nový odkaz
  na účast, zpráva `changed` hostovi), zrušení klientem (`consultation_cancel`, 163) kontakt v Hovorech nechá
  s „Domluvit nový termín" (D-S6). **Bez dvojích zpráv:** `upcoming-reminders.ts` přeskočí rezervaci, jejíž
  událost má hosty; konzultace z doby před SC04 převezme minutový spouštěč (`adoptLegacyConsultations`: host
  se stavem „odešla", připomínky, co poslal starý systém, `skipped`), stejně tak `moveMeeting`/`cancelMeeting`
  před změnou (`adoptConsultationEvent`). Snímky starší hodiny maže `purgeConsultationSnapshots` (spouštěč).
  Bez migrace 163 admin konzultaci nepřesune (hláška) a zruší ji bez zápisu do limitů.
- **Panel schůzky všude (SC03):** `MeetingPanel` / `MeetingPanelBody` / `MeetingPanelDialog` /
  `MeetingPanelButton` (`components/admin/meetings/meeting-panel.tsx`): čas, Připojit se (nová karta,
  `noopener`), hosté s účastí a stavem pozvánky, **Přidat kontakt** (našeptávač nebo nový kontakt →
  `addMeetingGuest` → `addGuest`, pozvánka jen jemu, 15 s „Zpět" = `undoAddMeetingGuest`), Odebrat
  (`removeMeetingGuest`, kdo pozvánku dostal, dostane zprávu o zrušení; „Zpět" = `restoreMeetingGuest`,
  u hosta bez odeslané pozvánky se přidá znovu), Poslat znovu (`resendGuestInviteAction`), Posunout
  a Zrušit (`meeting-reschedule.tsx`, od SC05 i u konzultace), kontakt, zakázka, poznámka, po schůzce
  nahrávky. Data `getMeetingPanel(id)` = `listMeetings({ eventId })`; obyčejná událost nebo databáze bez 162
  vrátí `null` a detail v kalendáři ukáže starou podobu (`fallback`). Kde: detail události `SmartCalendar`
  (Kalendář, Dnes, Hovory, Schůzky), Hovory u kontaktu se schůzkou („Schůzka <čas>" místo „Domluvit schůzku"),
  karta kontaktu (sekce Schůzky: nadcházející a 20 proběhlých), AI asistent u firmy se schůzkou
  (`ClientMeeting` nese `eventId` a `title`).
- **`listMeetings` (SC03):** filtr `from`, `to`, `contactId` (hlavní i host), `projectId`, `eventId`, `order`, `limit`
  (max 500); jedno kolo dávky, okno událostí stejné pro hosty i nahrávky. Vrací i `note`, `contactName`, `projectName`
  („firma · druh práce"), `consultation` a `recordings` (nahrávky Voice přes `voice_meetings.calendar_event_id`,
  jen když sonda `voiceLinkAvailable` sloupec najde).
- **Sekce Schůzky (SC03, `app/dashboard/schuzky/`, `?pohled=`):** *Nadcházející* (dnes až +120 dní, skupiny
  Dnes / Tento týden / Později z `lib/admin/meetings/group.ts`, účast a Připojit se u řádku, klik = panel),
  *Kalendář* (`SmartCalendar meetingsOnly`: jen schůzky s Meetem a konzultace, klik do volného času a „Nová
  schůzka" otevřou `MeetingDialog` s kontextem `schuzky`; stejná data jako hlavní kalendář), *Proběhlé* (schůzky
  za rok s nahrávkou, „Nahrávky bez schůzky", vpravo detail nahrávky z Voice). Odkaz `?schuzka=<nahrávka>` bez
  pohledu vede do Proběhlých. Hlavní akce „Nová schůzka" je v hlavičce, v Kalendáři v liště kalendáře.
- **Nahrávka u schůzky (SC03, D-S7):** `lib/admin/meetings/recordings.ts` — `meetingOfRecording`,
  `recordingMeetingSuggestions` (schůzky s Meetem do 3 h od nahrávky, napřed se stejným kontaktem),
  `assignRecording(voiceId, eventId | null)` (jen událost s `meet_url`; nahrávka bez kontaktu převezme hlavní
  kontakt schůzky), `recordingsWithoutMeeting`. Akce `assignRecordingToMeeting`, `recordingSuggestions`. Detail
  nahrávky má nahoře `RecordingMeetingLink` (schůzka + Detail schůzky + Odpojit, nebo Přiřadit ke schůzce),
  panel schůzky odkazuje na nahrávku (`?pohled=probehle&schuzka=`). Nové nahrávky se ke schůzce samy nepřiřazují
  (jednorázově to udělala jen migrace 162).

- **Úklid (SC05):** Meet zakládá, posouvá a maže jen `lib/admin/meetings/` (+ `lib/admin/google/`);
  hlídá to `lib/__tests__/admin-schuzky-guard.test.ts` (volání `createMeetEvent`, `moveGoogleEvent`,
  `deleteGoogleEvent` jinde neprojde, `lead-meeting.ts` neexistuje, `legacy.ts` nic nezakládá a každé
  smazání kontaktu v Hovorech spolu s událostí mimo službu musí vynechat schůzku i konzultaci).
  Smazané: `lead-meeting.ts`, `scheduleCalendarMeeting`, `convertEventToMeeting`, `scheduleOutreachMeeting`,
  `undoMeetingSetup`, `createCalendarMeeting`, `scheduleMeeting`, `ensureMeet` v `consultations.ts` (bez
  migrace 163 konzultace Meet nedostane a admin dostane upozornění), mazání v Googlu z `deleteLead`
  (schůzku ruší `cancelMeeting`, `admin_lead_reschedule` jen u hovoru bez Meetu). **Dnes:** „Nejbližší
  schůzky a hovory" bere schůzky z `meetingListQueries` (táž dávka, jedno kolo) s „Připojit se";
  konzultace bez Meetu z `consultation_slots` a hovory z Hovorů jen tehdy, když k nim není schůzka
  ani konzultace v kalendáři, takže rezervace + kontakt + událost = jeden řádek. **Kalendář:** kontakt
  z Hovorů se nekreslí, je-li spárovaný s událostí z kterékoli strany. **Nasazení:** migrace 162 a 163
  musí být na produkci **před** kódem SC05 (bez nich schůzky nevznikají).

## Schůzky přes Google Meet z kalendáře a připomínky klientovi (R-137)

- **Kde:** okno „Přidat do kalendáře" / „Upravit v kalendáři" (`components/AdminEventModal.tsx`) má
  u události přepínač **Schůzka přes Google Meet**. Ukáže se jen s migrací 128
  (`getMeetingReadiness` → `remindersAvailable`); bez propojeného Googlu nebo klíče Resendu
  přepínač řekne proč. Od R-177 jde nová schůzka formulářem schůzky na službu `createMeeting`,
  existující událost `makeEventMeeting` → `convertToMeeting` (oddíl „Schůzky s Google Meet (R-177)").
  „Zpět" v toastu = `undoCalendarMeeting` (`delete` u nové, `revert` u převedené), jen dokud pozvánka neodešla.
- **Pozvánka** má text, který Kryštof před odesláním upraví (`calendarIntro`), větu o připomínkách
  (`remindersNote`) a přílohu `schuzka.ics` (`lib/admin/meeting-ics.ts`, UID `schuzka-<id události>@vizeon.cz`).
  Totéž platí pro „Domluvit schůzku" z AI asistenta (checkbox Připomenout klientovi).
- **Připomínky:** fronta `meeting_reminders` (migrace 128), jeden řádek = jedna zpráva.
  Plán `REMINDER_STEPS`: den předem e-mail + SMS, hodinu předem e-mail, 10 minut předem SMS;
  `changed` = zpráva o změně termínu. Kanál bez kontaktu se vynechá, denní připomínka do 6 h
  od naplánování se přeskočí (klient právě dostal pozvánku). E-mail jde na `invite_to`, SMS na
  `calendar_events.meeting_phone` (`+420…`). **Bez telefonu se SMS vůbec nenaplánuje**, proto
  okno události telefon k napsanému e-mailu dohledá samo (`findClientPhone` →
  `lib/admin/contact-phone.ts`): kořen kontaktu, Hovory, číslo od AI asistenta, zakázka, AI lead;
  ručně napsané číslo nepřepíše a smazané znovu nevrátí, pod polem ukáže zdroj.
- **Text se skládá až při odeslání** (`reminderIntro`, `reminderSubject`, `reminderSms`
  v `lib/admin/meeting-email.ts`) z aktuálního času schůzky a „teď" — „zítra v 15:00",
  „Začínáme za 10 minut (15:00)". Zpráva, na kterou je pozdě, se zahodí (`stillUseful`:
  denní nejpozději 3 h před, hodinová 15 min před, 10minutová do začátku).
- **Rychlý přesun a zrušení z detailu (R-175):** `components/admin/meeting-reschedule.tsx` v detailu
  události: „o 15 min / o 30 min / o hodinu / Jiný čas" → `moveCalendarEvent` (mění jen čas, délka
  zůstává, Hovory `next_action_*`, pak `syncMeetingAfterEdit` se zprávou odloženou o 15 s);
  „Zpět" → `undoMoveCalendarEvent` (zruší čekající `changed`, když už odešla, pošle původní čas).
  „Zrušit schůzku" (jen budoucí schůzka s Meetem, místo koše) → `deleteCalendarEvent(id, { notifyClient })`:
  záměr `meeting_cancel_notice` ve frontě `admin_deferred` (migrace 159) se zašifrovanými údaji
  klienta, po 15 s `sendMeetingCancellation` (e-mail se `schuzka.ics` `METHOD:CANCEL`, SMS), jen když
  událost „Zpět" neobnovilo. Zaškrtávátko „Dát klientovi vědět" se ukáže jen po odeslané pozvánce.
  „Zavolat později" (jen budoucí schůzka s Meetem, ne konzultace) → `callLaterInsteadOfMeeting(id, startsAt,
  { notifyClient })` → `callLaterInstead` (`lib/admin/meetings/call-later.ts`): `cancelMeeting` jako u zrušení
  a kontakt v Hovorech dostane `next_action = 'Zavolat'`, typ `call`, zvolený den a čas (stav `lost`/`waiting`
  → `warm`); bez kontaktu v Hovorech vznikne nový z prvního hosta. Kalendář ho kreslí jako „Telefonát
  a akce z Hovorů". „Zpět" → `undoCallLaterInsteadOfMeeting` (nový kontakt smaže, stav vrátí, `restoreMeeting`).
- **Změna času jde vždy přes `updateCalendarEvent` nebo `moveCalendarEvent`** (okno kalendáře, detail, asistent). Ten pozná
  schůzku a zavolá `syncMeetingAfterEdit`: přesun v Googlu (`moveGoogleEvent`, PATCH bez hostů),
  nový plán (`planReminders` — řádek s nezměněným časem nechá, odeslaný s novým časem vrátí do
  fronty) a zprávu o změně jen s `notifyClient` (zaškrtávátko v okně, výchozí zapnuté; asistent
  ji neposílá). Selhání Googlu změnu v adminu nevrací, jen varuje.
- **Odesílání:** `processDueReminders` zamkne řádky `pending` → `sending` jedním UPDATE
  s `FOR UPDATE SKIP LOCKED`, pošle (Resend `sendVizeonMail`, SMS `lib/admin/sms.ts` přes Odorik),
  `sent`/`failed`. Přechodná chyba (síť, `gateway_failed`) se zkusí 3×, pak oznámení
  `meeting_reminder_failed` do zvonku. **SMS se naslepo neopakuje** — řádek visící v `sending`
  přes 10 minut skončí jako `failed`.
- **SMS:** Odorik do ČR pustí odesílatele jen „Odorik.cz", „smsinfo" nebo „5517" (`ODORIK_SMS_SENDER`),
  proto je podpis v textu. Text bez diakritiky a jen ze základní sady GSM (`toSmsText`), aby se
  vešel do jedné SMS (160 znaků); `reminderSms` vybere variantu, která odkaz na Meet neusekne.
  Odložené odeslání Odoriku se nepoužívá (nejde zrušit).
- **Značka pozvánky v kalendáři** (`lib/admin/invite-mark.ts` → `inviteMarkOf`): v Měsíci, Týdnu
  i Dni je u události fajfka „Pozvánka odešla", hodiny „se odesílá", červená obálka „neodešla",
  nebo oranžová „Bez pozvánky". Bez pozvánky = nadcházející `manual` událost s klientem (Meet,
  nebo e-mail či telefon kontaktu v Hovorech), které `invite_status` neříká `sent`/`pending`/
  `sending`/`failed`; soukromá událost bez kontaktu a blokace značku nemají, u proběhlé zůstane
  jen „odešla". Nad kalendářem je souhrn za nadcházející schůzky zobrazeného období. Detail
  ukáže, kdy a kam pozvánka odešla, a u „Bez pozvánky" tlačítko **Poslat pozvánku** (otevře
  úpravu s předvolenou volbou Meet, `EditableEvent.startAsMeeting`). „Odešla" = e-mail převzal
  Resend a zprávu o doručení zatím nemáme. Konzultace z volna značku nemají (rezervuje si je
  klient sám). Test `admin-pozvanka-znacka.test.ts`.
- **Doručení faktur (R-146, migrace 170):** `sendIssuedInvoice` uloží k faktuře `sent_at`, `client_email`
  a `sent_provider_id` (id e-mailu od Resendu, jen `[A-Za-z0-9-]`); na databázi bez 170 zapíše postaru.
  Výpis i detail faktury čtou stav z `email_deliveries` přes `invoiceDeliveryColumns` (`lib/admin/invoice-delivery.ts`,
  kontrola migrace si pamatuje jen „ano") a ukazují štítek `InvoiceDeliveryBadge`: Neodesláno, Odesláno, Doručeno,
  Zdržuje se, Nedorazila, Ve spamu (`invoiceDeliveryView` v `lib/admin/email-delivery.ts`; archiv a storno bez štítku).
  Nedoručená nestornovaná faktura založí upozornění `invoice_undelivered` s odkazem na detail. Detail má
  „Odeslat znovu" na uložený e-mail (`components/admin/invoices/issued-actions.tsx`). Faktury odeslané před 170
  mají jen „Odesláno". Webhook je týž jako u pozvánek (nastavení níž).
- **Doručení pozvánek (R-146, migrace 135):** každý e-mail ze `sendVizeonMail` nese štítek
  `zakaziq=admin`. Webhook Resendu `POST /api/resend/vizeon` (podpis Svix, tajemství
  `VIZEON_RESEND_WEBHOOK_SECRET`, bez něj 503, tělo do 64 kB) zahodí všechno bez štítku (Growth OS
  posílá ze stejného účtu) a do `email_deliveries` zapíše jen id e-mailu, stav (`delivered`,
  `delayed`, `complained`, `bounced`, `failed`, `suppressed`), čas události a u vrácení druh
  (`Permanent`/`Transient`) — adresu ani text odpovědi serveru ne. Novější událost přepíše starší
  podle času od Resendu, „zdržuje se" nikdy nepřepíše konečný stav (`lib/admin/email-deliveries.ts`).
  Kalendář čte doručení samostatným dotazem v okně (bez migrace prázdno), značky přibyly dvě:
  dvojitá fajfka **Pozvánka dorazila** (i u proběhlé schůzky) a červená obálka **Pozvánka
  nedorazila** (jen nadcházející). Detail vysvětlí proč (adresa neexistuje, plná schránka, adresa
  na seznamu blokovaných) a nabídne **Poslat e-mail znovu** — `retryInvite` pošle na adresu, která
  je u schůzky teď (oprava kontaktu se propíše, R-141), s novým klíčem idempotence; doručenou
  pozvánku znovu neposílá. Změna na „nedorazila" u nadcházející schůzky založí upozornění
  `meeting_invite_undelivered` (jednou, opakovaný webhook ho nezdvojí). Nastavení v Resendu:
  Webhooks → Add endpoint, URL výš, události `email.delivered`, `email.delivery_delayed`,
  `email.bounced`, `email.complained`, `email.failed`, `email.suppressed`; podpisový klíč do Vercelu.
  Test `admin-doruceni-emailu.test.ts`.
- **Detail události** v kalendáři ukazuje stav připomínek (`getMeetingStatus`, načítá se až při
  otevření) a varuje, když spouštěč neběží. Smazání schůzky ji smaže i v Google Kalendáři, ale
  až po 10 s a jen když ji „Zpět" neobnovilo (obnova vrací stejné id i s připomínkami).
- Testy: `lib/__tests__/admin-pripominky.test.ts` (PGlite se SQL 114, 115, 128).

## Potvrzení účasti na schůzce (Z7, R-174)

- **Data:** migrace 157 přidává do `calendar_events` sloupce `attendance` (`pending` / `confirmed` /
  `reschedule`), `attendance_at`, `attendance_token` (`uuid`, unikátní), `attendance_note` (do 500 znaků)
  a `attendance_warned_at`. Stav a token **drží trigger** `trg_calendar_events_attendance`: schůzka s Meetem
  token dostane, přesun `starts_at` vydá nový (starý odkaz 404) a vrátí stav na `pending`, zrušení Meetu vše smaže.
  Kód tedy po přesunu nic dělat nemusí (platí i pro `admin_lead_reschedule` z Hovorů).
- **Klient:** `/schuzka/<token>` (`app/schuzka/[token]/`, `components/meeting/meeting-attendance.tsx`) —
  termín, odkaz na Meet, „Potvrdit účast" a „Potřebuji jiný termín" s nepovinnou zprávou. Logika
  `lib/admin/attendance.ts` (`loadPublicMeeting`, `respondAttendance`). Odkaz (`attendanceUrl`) je v pozvánce
  (`sendDueInvite`), ve zprávě o přesunu a v připomínce den předem (`processDueReminders`), ne v hodinové
  a 10minutové; SMS odkaz nemají.
- **Admin:** značka vedle značky pozvánky v kalendáři (`lib/admin/attendance-mark.ts`): „Potvrdil účast",
  „Chce jiný termín" (plocha `signal`, v detailu zpráva klienta), „Nepotvrdil účast" (jen po odeslané pozvánce,
  do konce schůzky). Zvonek `meeting_attendance`: hned při jiném termínu a jednou 3 h před nepotvrzenou
  schůzkou (`warnUnconfirmedAttendance` z minutového spouštěče `/api/cron/meeting-reminders`).
- Bezpečnost DECISIONS #075, test `lib/__tests__/admin-ucast-schuzka.test.ts`.

## ZakazIQ Voice: diktování z Macu (R-150)

Plán, rozhodnutí a stav sezení: `docs/admin/VOICE-PLAN.md`, prompty `new - area of zakaziq/prompty/voice/`.
Tady jen to, co je v kódu.

- **Tabulky (migrace 138, schéma `public`):** `voice_devices` (Mac s klíčem: `name`, `prefix`, `key_hash`,
  `last_used_at`, `revoked_at`, `revoked_by`), `voice_dictations` (jeden diktát; `id` vytváří Mac, stav
  `ok|raw|snippet|empty|blocked|error|cancelled`, kategorie `email|work_msg|personal_msg|ai_prompt|document|other`,
  `guards[]` jen kódy pojistek), `voice_terms` (slovník a zkratky, unikátní `(kind, lower(term))`), `voice_rules`
  (pravidla stylu a blokované fráze, 13 vestavěných), `voice_corrections` (opravy po vložení, `ON DELETE CASCADE`
  s diktátem), `voice_suggestions` (návrhy z učení, `examples uuid[]`), `voice_settings` (klíč → jsonb:
  `styles`, `typing_wpm` 40, `text_retention_days` **NULL = text natrvalo** (D-V7), `cleanup_enabled`,
  `auto_learn_terms`, `store_text`, `daily_cost_cap_usd` 1). Trigger `voice_dictations_forget` (po smazání
  diktátů, pro celý příkaz) vyřadí smazané id z `voice_suggestions.examples` a smaže nevyřízené návrhy, kterým
  žádný příklad nezbyl. Smazání zařízení diktáty neruší (`ON DELETE SET NULL`).
- **Klíč zařízení** (`lib/admin/voice/keys.ts`): `zk_voice_<prefix 10>_<tajemství 32>`, HMAC-SHA256
  s `AGENT_KEY_PEPPER` a doménou `voice:` (jiný otisk než `zk_agent_` i pro stejný řetězec), bez pepře
  `VoiceKeyConfigError`. `voiceBearerFrom` čte `Authorization: Bearer`.
- **Zařízení** (`lib/admin/voice/devices.ts`, čte i zapisuje přes `adminDb`): `listDevices` (bez migrace
  `missing_tables`), `createDevice` (klíč jen v návratové hodnotě, strop `MAX_ACTIVE_DEVICES` = 10 hlídá týž
  INSERT), `revokeDevice`, `restoreDevice` (jen do `RESTORE_WINDOW_SECONDS` = 120 po zneplatnění),
  `resolveDevice` (špatný tvar, neznámý prefix, neshoda i zneplatněné = `null`), `touchDevice`.
- **Admin (VO10):** `/dashboard/voice` (menu Osobní › ZakazIQ Voice, ikona `Mic`), záložky `?tab=` **Přehled ·
  Historie (`historie`, `hledat`, `stav`) · Učení (`uceni`, odznak s počtem návrhů) · Slovník (`slovnik`) ·
  Nastavení (`nastaveni`, kotva `#zarizeni`)**. Každá záložka = jedna dávka (`lib/admin/voice/queries.ts`, test
  `admin-db-rounds`); bez migrace 138 `{ ok: false, reason: 'missing_tables' }` a věta místo chyby.
  - **Čísla** (`lib/admin/voice/stats.ts`, čisté funkce, plán oddíl 8): slova jen u `ok|raw|snippet`
    (`COUNTED_STATUSES`), pražský den v SELECTu, podmínky přes okamžik `pragueDayStart(day)` (R-093); rychlost
    jen z diktátů s řečí ≥ 2 s (`WPM_MIN_SPEECH_MS`), ušetřený čas `max(0, slova/typing_wpm − minuty řeči)`,
    série končí dneškem nebo včerejškem, heatmapa 26 týdnů od pondělí s pásmy 0/1–249/250–499/500–749/750+,
    p50/p95 odezvy `percentile` jako `percentile_cont` z posledních 2 000 diktátů za 30 dní, náklady za den
    a kalendářní měsíc v USD (všechny stavy). Kategorie, aplikace (8), hodiny, stavy a pojistky za 30 dní,
    podíl opravených diktátů (`user_edits > 0`) po týdnech za 12 týdnů.
  - **Zápisy** (`lib/admin/voice/manage.ts`, volá jen `app/voice-actions.ts` s `requireAuth` a Zodem): přijetí
    návrhu je jeden příkaz (CTE: označí `accepted` a zapíše slovo/pravidlo jen když byl návrh `pending`) a do
    `payload._applied` si uloží, co změnil (`created`, `prevHeardAs`, `prevActive`); `undoSuggestion` to vrátí
    do `UNDO_WINDOW_SECONDS` = 120. „Vrátit" naučené slovo ho smaže a jeho návrhy označí `rejected`, aby se
    samo znovu nenaučilo (učení VO08 to musí respektovat). Slovník, zkratky, pravidla (vestavěné jen vypnout),
    nastavení (`settingsInput`, zapisuje jen poslané klíče) a mazání diktátů `one|range|search|all`
    (hledání bez textu i stavu odmítne; počet ukáže `countDictations` před potvrzením, smazání nejde vrátit).
  - **Komponenty** `components/admin/voice/{overview,history,learning-panel,dictionary-panel,settings-panel,
    delete-dictations,today-card,devices-panel}.tsx`; popisky stavů a pojistek `lib/admin/voice/labels.ts`, tóny
    `VOICE_DICTATION_TONE`, `VOICE_SUGGESTION_TONE` (signal) a `VOICE_DEVICE_TONE` v `lib/admin-status.ts`.
    Grafy bez knihovny (hodnota při najetí, `sr-only` tabulka), heatmapa na telefonu posuvná a otevřená u dneška.
  - **Dnes:** karta „Diktování dnes" (slova, série) — dotaz `voiceTodayQuery` je 9. v dávce `loadTodayScreen`
    (`batchTolerant`); bez migrace 138 nebo bez diktátu za 400 dní se karta neukáže. Na databázi bez 138 stojí
    Dnes kvůli tomu víc kol (záloha po jednom dotazu), proto 138 jde na produkci spolu s kódem (VO12).
  - **Ukázková data:** `node scripts/voice-seed.mjs [--smazat] --ano` (250 diktátů za 60 dní, aplikace
    „Ukázka …" s bundle id `ukazka.*`, návrhy `ukazka:*`, slova Dílkovna a Dílkovník); se skutečnými diktáty
    v DB se zastaví (`--i-s-daty`).
- **Okno na Macu:** `GET /api/public/voice/stats?range=7d|30d|all` (klíč zařízení, rozsah `stats` 240/h) vrací
  `{ range, today, week, words, dictations, streak, longestStreak, wpm, timeSaved, daily[] }` ze stejných dotazů;
  `GET /config` nese `summary: { today, streak }`. Žádný text diktátu.
- **Testy:** `lib/__tests__/voice-schema.test.ts` (migrace dvakrát, CHECK, unikátnost, úklid návrhů),
  `lib/__tests__/voice-keys.test.ts` (klíč, zařízení a akce nad PGlite), `voice-stats.test.ts` (série přes půlnoc
  a změnu času, rychlost, ušetřený čas, pásma, p50/p95), `voice-queries.test.ts` (PGlite: pražské dny, kategorie,
  Historie s `%`, mazání, přijetí a Zpět, bez migrace).
- **Příjem diktátu (VO02):** `POST /api/public/voice/dictate` (multipart `audio` m4a/wav do 4 MB + `meta` JSON,
  `maxDuration` 60) a `GET /api/public/voice/config` (zařízení, slovník, zkratky, styl, `storeText`,
  `transcriptionReady`; slouží jako „Vyzkoušet připojení“). Společné ověření `lib/admin/voice/http.ts`:
  `Origin` → 403 `ORIGIN_NOT_ALLOWED`, bez pepře nebo tabulek 503 `NOT_CONFIGURED`, limit 1 200/h po IP
  a 400 diktátů/240 načtení za hodinu po zařízení (`api_requests`), klíč → 401 `UNAUTHORIZED`, `touchDevice`.
  Další kódy: 400 `INVALID_BODY|INVALID_META|INVALID_AUDIO`, 413 `TOO_LARGE`, 415 `UNSUPPORTED_TYPE` (typ i první
  bajty: `ftyp` / `RIFF…WAVE`), 429 `RATE_LIMITED`, 502 `STT_FAILED`. Odpověď `{ ok, id, status, text, words, guards }`.
  Stejné `id` téhož zařízení podruhé vrátí uložený výsledek bez přepisu; `cancelled` uloží jen čísla.
- **Cesta diktátu** (`lib/admin/voice/pipeline.ts`, čistá funkce, přepis zvenku): G1 řeč pod 300 ms → `empty`
  bez přepisu → přepis (`stt.ts`: Groq `verbose_json`, záloha OpenAI, limit 20 s, model z env, pokus bez klíče
  se přeskočí) → G12 ozvěna nápovědy → G2 segmenty (`no_speech_prob > 0,6` a `avg_logprob < −1`, nebo
  `compression_ratio > 2,4`) → G3 opakování → G4 blokované fráze (`always`/`alone` pod 4 s) → G5 víc než 8 slov
  za sekundu nahrávky (od 7 slov) → zkratka (celý diktát) → slovník → „nový řádek"/„nový odstavec" a výplňová
  slova (`text.ts`, bez modelu, vždy) → čištění (VO07, níž) → `tidy`. Prázdný výsledek po zásahu pojistky
  = `blocked`, bez zásahu `empty`. Kódy pojistek `GUARD` a `CLEANUP_GUARD` v `guards.ts`, čísla jako konstanty
  tamtéž. G3 nikdy neslučuje čísla („sedm sedm sedm" je telefon).
- **Slovník** (`dictionary.ts`): náhrady `heard_as → term` po celých slovech bez ohledu na velikost písmen
  a diakritiku, srovnání velkých písmen u výrazu, který je má; nápověda pro přepis „Diktát v češtině. Výrazy: …“
  do 450 znaků (strop Groq 224 tokenů), nejpoužívanější slova první (`uses += 1` při použití). Skloňované tvary
  („prvotku“) slovník nezná — doplní je učení (VO08) nebo čištění (VO07).
- **Uložení** (`store.ts`): nastavení, slovník a blokované fráze jedním kolem; zápis s časy, poskytovatelem,
  modelem, cenou (`costs.ts`) a kódy pojistek. Při `store_text = false` se `raw_text` ani `final_text` neuloží.
  Kategorie podle bundle id (`categories.ts`), titulek okna jen jako nápověda, neukládá se.
- **Testy (VO02):** `lib/__tests__/voice-guards.test.ts`, `voice-pipeline.test.ts` (podvržený přepis i `fetch`,
  ukázková odpověď `fixtures/voice-groq-verbose.json`), `app/api/public/voice/dictate/__tests__/dictate.test.ts`
  (route nad PGlite s migrací 138).
- **Vývojový skript:** `scripts/voice-stt-test.mjs` — porovnání přepisu češtiny (Groq, OpenAI), nahrávky mimo repo.
- **Čištění modelem (VO07, `cleanup.ts`):** role `fast` (`aiModel`), `thinking: disabled`, `output_config.effort: low`,
  **bez `temperature`** (Haiku 5.5 jinou než výchozí odmítne 400), limit 6 s (`CLEANUP_TIMEOUT_MS`, G10) bez
  opakování, `max_tokens` = 0,7 × znaky + 150 (nejvýš 4096). Přepis jde v `<prepis>` jako data, výstup se bere jen
  z `<text>`; `stop_reason` `refusal`/`max_tokens` = selhání. Prompt: styl podle `voice_settings.styles`
  (`formal|neutral|casual|exact`, „Přesně" nic nepřeformulovává), slovník do 30 výrazů, aktivní `voice_rules`
  kind `rule` (do 20) a 5 posledních různých dvojic z `voice_corrections`. Diktát do 3 slov se nečistí
  (`finishShort`: velké písmeno, tečka jen u `formal`/`neutral` od 2 slov).
- **Kontrola výstupu (`checkCleanup` v `guards.ts`):** formát (zbytky značek, Markdown navíc) → G7 délka (počítá
  číslo jako jedno slovo; do 12 slov ≥ 0,25×, jinak ≥ 0,5×, nejvýš 1,35× + 4) → G6 začátek nebo věta asistenta
  (porovnává se s přepisem, „Jasně…" z diktátu projde) → G8 pozdrav/podpis navíc, nová slova (každé slovo přepisu
  platí jednou, jiný tvar téhož slova a výrazy ze slovníku smí; 3 nová za sebou = vložená věta; tolerance
  max(3, 20 %), u „Přesně" max(1, 10 %); **nové jméno s velkým písmenem uprostřed věty vždy odmítne**), otočený
  zápor („nechci" → „chci", „není" → „je") → G9 čísla (`numbers.ts`: číslo ve výstupu musí v přepisu zaznít
  číslicemi nebo slovy včetně pořadových čísel, měsíců, „odpoledne" + 12 a telefonů po číslicích; číslo z přepisu
  nesmí zmizet, leda po samoopravě „teda/vlastně/pardon"). Neprojde-li, vloží se přepis po slovníku, `status = raw`
  a kód do `guards` (`cleanup_assistant|length|novel|negation|numbers|format|timeout|error|refusal|truncated|
  not_configured|off`, `cost_cap`).
- **Denní strop (G11):** `loadPipelineContext` načte v téže dávce útratu za pražský den (`created_at`, ne čas
  z Macu); `spentTodayUsd + cena přepisu ≥ daily_cost_cap_usd` → bez čištění (`cost_cap`) a `notifyCostCapOnce`
  (zámek `voice_settings.cost_cap_notified_on` = den, upozornění `voice_cost_cap` nejvýš jednou denně). Strop 0 =
  čištění nikdy.
- **Ceny (`costs.ts`):** `LLM_PRICE_PER_MTOK` klíčované výchozími modely rolí (Haiku 5.5 $0,10 / $0,50, Sonnet 5.5
  $2 / $10 za milion), neznámý model nejdražší známou cenou (kvůli stropu). Zápis diktátu má nově `words_corrected`
  (`changedWords`: kolik slov změnilo čištění včetně výplňových, bez náhrad slovníku), `llm_model`, `llm_ms`,
  `tokens_in`, `tokens_out` a `cost_usd` přepisu i čištění.
- **Zlatá sada:** `lib/admin/voice/__tests__/golden/*.json` (69 případů: běžné věty, samoopravy, čísla, angličtina,
  slovník, útoky), test `voice-golden.test.ts` v `npm test` s podvrženou odpovědí modelu. Se skutečným modelem jen
  `node scripts/voice-eval.mjs --ano` (pouští `voice-eval.live.test.ts` s `VOICE_EVAL=1`, stojí pod 1 Kč). Další
  testy `lib/__tests__/voice-cleanup.test.ts` (prompt, skutečné SDK s podvrženým `fetch`, časový limit, čísla, strop).
- **Oprava po vložení (VO08):** `POST /api/public/voice/feedback` `{ id, editedText }` (Zod `.strict()`, text do
  20 000 znaků, tělo do 84 kB přes `readJsonLimited`, rozsah `feedback` 400/h po zařízení). Jen diktát téhož
  zařízení (jinak 404 `NOT_FOUND`), do 24 h od `started_at` (409 `TOO_OLD`), jen `ok|raw|snippet` s textem
  (409 `NO_TEXT`). Odpověď `{ ok, userEdits, pairs, learned }`. Opakovaná oprava téhož diktátu nahradí předchozí
  (`voice_corrections` se smažou a zapíšou znovu). Při `store_text = false` se uloží jen `user_edits`, opravený
  text ani dvojice ne. Po uložení se hned pustí pravidlová část učení, takže třetí stejná oprava platí už pro
  další diktát.
- **Rozdíl** (`learn.ts`, čisté funkce): slova po odříznutí společného začátku a konce, pak LCS; dvojice
  „slyšel → opravil" o 1–3 slovech na každé straně. Jen interpunkce se nepočítá, velká písmena ano, kromě
  velkého písmena na začátku věty. Změněno víc než 50 % slov = `rewrite` (neučí se), prázdný opravený text
  = `deleted`. `looksLikeTerm`: velké písmeno, číslice uvnitř nebo podobnost bez diakritiky ≥ 0,6 (Levenshtein);
  styl („rychle" → „brzy") ne. Klíče návrhů `termDedupeKey`, `blockDedupeKey`, `ruleDedupeKey`.
- **Učení** (`learner.ts`): `learnFromRules` — stejná dvojice ve ≥ 3 různých diktátech za 60 dní, která vypadá
  jako pojem → při `auto_learn_terms` slovo do `voice_terms` (`source = learned`, `heard_as` doplněné) a návrh
  rovnou `accepted`, jinak návrh `term`. Dvakrát nic. Celý stejný text smazaný ve ≥ 2 diktátech (do 12 slov)
  → návrh `blocklist` (`mode: alone`), nikdy sám. Rozhodnutý `dedupe_key` (přijatý i odmítnutý) se znovu
  nenavrhne; slovo, jehož návrh je `rejected` (i „Vrátit" v adminu), se samo znovu nenaučí. `reviewWithAi`
  — role `smart`, `max_tokens` 1500, nejvýš 40 opravených diktátů, každý text oříznutý na 1000 znaků a přes
  `redactSensitive()`; týdenní běh bere diktáty od `voice_settings.last_review_at` (nejvýš 30 dní zpět),
  tlačítko 30 dní; pod 8 opravenými diktáty neběží. Výstup jen `<json>` přes Zod (`parseAiRules`): nejvýš 5
  pravidel do 300 znaků, každé s ≥ 2 id z logu, cizí id, tajný údaj nebo `<>` = zahodit. Vznikne jen návrh
  `rule` (`source = ai`), nic se nepoužije bez přijetí. `last_review_at` se zapíše i bez návrhů.
- **Spouštění:** denní cron `send-reminders` → `runDailyVoiceLearning` (pravidla denně, rozbor AI v pražské
  pondělí; bez migrace 138 nic). Admin Učení › „Spustit učení teď" (`runVoiceLearning` v `app/voice-actions.ts`,
  `RunLearningButton`) pustí obojí hned a vrátí větu se souhrnem.
- **Úklid** (`retention.ts`): cron `client-retention` → `purgeVoiceText`. Jen s nastavenou
  `text_retention_days` (výchozí NULL = nic): diktátům starším než lhůta (`created_at`) smaže `raw_text`,
  `final_text`, `edited_text` a jejich `voice_corrections`, zapíše `text_purged_at`; čísla zůstanou. Bez
  migrace 138 vrátí `{ days: null }`.
- **Slovník a nastavení z Macu:** `GET /api/public/voice/terms` (`config`) vrací `{ terms, snippets }`;
  `POST` `{ kind: 'term', id?, term, heardAs[] }` nebo `{ kind: 'snippet', id?, term, expansion }` přes
  `termInput`/`snippetInput` z `manage.ts` (409 `DUPLICATE`, 404 `NOT_FOUND`); `DELETE ?id=`.
  `GET`/`PATCH /api/public/voice/settings` jen `styles` (doplní se k ostatním kategoriím), `storeText`,
  `autoLearnTerms`, `cleanupEnabled`; strop nákladů, lhůtu textu a rychlost psaní mění jen admin. Zápisy mají
  rozsah `write` 120/h po zařízení a tělo do 16 kB.
- **Testy (VO08):** `lib/__tests__/voice-learn.test.ts` (rozdíl, interpunkce, velká písmena, přepsaný a smazaný
  text, pojem), `voice-learner.test.ts` (PGlite: oprava, 2×/3×, vypnuté učení, odmítnutý se nevrátí, Vrátit,
  blokovaná fráze, rozbor AI s podvrženou odpovědí, pondělí, „jen čísla", úklid; naučené slovo v nápovědě přepisu
  i v promptu čištění), route testy v `dictate.test.ts` (`/feedback`, `/terms`, `/settings`: 404, 409, 400, 413,
  401, 403, limit 429).
- **Schůzky (R-151, migrace 139):** online schůzka až 2 h. Mac nahrává dvě stopy zvlášť — mikrofon (`me`,
  Kryštof) přes `AVAudioEngine` a zvuk počítače (`other`, druhá strana) přes Core Audio tap
  (`voice-mac/…/Meeting/SystemAudioCapture.swift`, macOS 14.2+, oprávnění Nahrávání zvuku systému). `TrackRecorder`
  převede stopu na 16 kHz mono, `TurnSegmenter` (Core, testy) ji dělí na promluvy (náběh 300 ms, konec po 1,2 s ticha,
  po 45 s v první pauze, natvrdo v 60 s, pod 300 ms řeči nic) a `MeetingUploader` je posílá dvě naráz už během hovoru.
  Server: `POST /api/public/voice/meetings` (založení, id z Macu), `POST …/[id]/turns` (multipart `meta` + `audio`
  do 768 kB, přepis s G1–G5, G12 a slovníkem, **bez čištění modelem**, `lib/admin/voice/meeting-turn.ts`),
  `POST …/[id]/finish`, `GET …/[id]` a `GET /meetings` (přepis a seznam), `POST …/[id]/summary` (Claude `smart`,
  `lib/admin/voice/meeting-summary.ts`), `DELETE …/[id]`, `PATCH …/[id]` (`{ contactId }`, přiřazení ke kontaktu z Macu,
  sloučený kontakt se nahradí kořenem) a `GET …/[id]/contacts?q=` (návrh z kalendáře ±15 min a hledání, jen id, jméno
  a firma; `meetingContactSuggestions`, `searchMeetingContacts`). Detail schůzky nese `check` (`transcriptCheck`:
  promluvy obou stran a ozvěna) pro **kontrolu po schůzce** na Macu: `MeetingCheck` (Core) ukáže, jestli je slyšet
  váš hlas i druhá strana, jestli to hrálo ze sluchátek (`OutputRoute` z Core Audio, `AudioOutput`) a kolik se
  nepřepsalo; problém má tlačítko do Nastavení systému. Během schůzky `OtherSideWatch` po 90 s a 10 s vlastní řeči
  upozorní kartou „Druhou stranu zatím neslyším", když zvuk počítače zůstal potichu (chybí povolení). Karta
  „Začít schůzku" a Nastavení › Schůzky ukazují stav nahrávání zvuku systému z poslední schůzky
  (`Preferences.systemAudioCheck`). Přepis skládá `buildTranscript`
  (`lib/admin/voice/meeting-transcript.ts`): promluvy podle času, téhož mluvčího s mezerou do 30 s v jednom odstavci,
  **ozvěna** (promluva z mikrofonu, která se z ≥ 50 % kryje s druhou stranou a má ≥ 60 % stejných slov) se vynechá.
  Admin: `/dashboard/schuzky?schuzka=<id>` (menu Práce › Schůzky, R-167; stará `/dashboard/voice?tab=schuzky` přesměruje) (seznam, shrnutí, přepis, přiřazení ke kontaktu, přejmenování,
  smazání; akce v `app/voice-actions.ts`). Na Macu záložka Schůzky v okně, položka Začít/Ukončit schůzku v menu,
  lišta ve stavu `meeting`; během schůzky se nediktuje. Text natrvalo do smazání; DECISIONS #058. Testy
  `lib/admin/voice/__tests__/meeting-{transcript,turn}.test.ts`, `app/api/public/voice/meetings/__tests__/meetings.test.ts`,
  `voice-mac/Tests/…/MeetingTests.swift`; ladicí `ZAKAZIQ_VOICE_MEETING_TEST=/složka` (jen debug) nahraje schůzku
  bez serveru do souborů.
- **Shrnutí schůzky klientovi (R-167):** karta „Poslat klientovi" u schůzky se shrnutím. Text skládá
  `shareMessage` (`lib/admin/voice/meeting-share.ts`, čisté funkce) jen ze shrnutí bez `internalNotes`; e-mail dostane
  podpis a větu o příloze až při odeslání (`emailText`, `emailHtml`), WhatsApp krátký podpis (`whatsappText`).
  PDF a e-mail mají vzhled a patičku ZakazIQ („Vytvořeno v ZakazIQ"), nikde nezmiňují nahrávání ani přepis (hlídá test).
  Odeslání `POST /api/voice/meetings/[id]/send` (session + shodný `Origin`, Zod, 10 za 10 min na IP, idempotence podle
  obsahu) → `sendMeetingSummary` (`meeting-send.ts`): PDF `lib/invoice-pdf/meeting.ts`, `sendVizeonMail` z krystof@vizeon.cz,
  záznam `recordMeetingShare` do `voice_meetings.summary.shares` (bez migrace; nové shrnutí ho smaže) a e-mail do kontaktu
  bez e-mailu (`absorbIntoContact`). Stažení PDF `POST /api/voice/meetings/[id]/pdf`. Chromium volají přes
  `lib/chromium/remote.ts`. E-mail a telefon klienta bere `loadMeeting` z kořene sloučeného kontaktu (`contactEmail`, `contactPhone`).
- **Shrnutí se připraví samo (R-169):** `autoPrepareMeeting` (`lib/admin/voice/meeting-auto.ts`) běží přes `after()`
  po `finish` (Mac volá konec až po odeslání fronty promluv) a po přiřazení kontaktu (PATCH z Macu, `setVoiceMeetingContact`).
  Udělá shrnutí (`saveMeetingSummaryIfMissing`, ruční „Shrnout znovu" má přednost) a u kontaktu s jedinou zakázkou
  v prostoru návrh KP21 (`createSummary`). Pod `MIN_AUTO_SUMMARY_WORDS` (20) nic. `loadMeeting` vrací `summaryPending`
  (10 min po konci, dokud shrnutí není) a `share` (předmět a text zprávy ze shrnutí) a `contactWhatsapp`; admin se
  obnovuje (`components/admin/voice/auto-refresh.tsx`), Mac se ptá každých 8 s. Z Macu jde shrnutí poslat
  `POST /api/public/voice/meetings/[id]/send` (klíč zařízení, rozsah `send` 10/h),
  WhatsApp skládá Mac (`MeetingShareText`, `voice-mac/…/Meeting/MeetingAPI.swift`). DECISIONS #072.
- **Jedno shrnutí schůzky (R-170):** `voice_meetings.summary` je jediný text pro klienta (předmět, úvod, čtyři seznamy,
  „Jen pro mě", `dropped`, `edited`). `summarizeMeeting` vrací body s citací a prověří je `checkDraft` (KP21). Karta
  `MeetingSummaryEditor` ukládá úpravy (`saveMeetingSummary` → `saveMeetingSummaryEdits`, `shares` zůstanou), e-mail
  a WhatsApp skládá `shareMessage` z polí, do prostoru `sendMeetingToPortal` (upsert `meeting_summaries` se `source = 'voice'`,
  `scheduleSend`, `deliverAfterDelay`; „Zpět" `undoSendSummary`). Koncept KP21 ze schůzky v záložce Proces odkazuje na Schůzky.
- **Rozbor schůzky (R-204):** `analyzeMeeting` (`lib/admin/voice/meeting-analysis.ts`) počítá z promluv bez modelu: čas řeči
  (`speech_ms`, jinak délka promluvy), ticho (sjednocení úseků), podíl řeči, slova, tempo (od 30 s řeči), úseky řeči a střídání
  (odstavce `buildTranscript`), nejdelší řeč v kuse, otázky (věty s `?`), vstupy do řeči (≥ 3 slova, druhá strana ještě ≥ 1 s mluví),
  medián pauzy před odpovědí (≤ 10 s, od 3 odpovědí), slovní vatu, nejčastější slova (bez `STOPWORDS`) a úseky časové osy (nejvýš 20).
  Základ je `audibleTurns` (bez ozvěny), stejný jako přepis. Detail: `loadMeeting(id, null, { withAnalysis: true })` přidá `analysis`
  (`stats`, `moments` = otázky klienta a věty s částkou, `timeline`, `insights`); API pro Mac ho nenese. Záložka `/dashboard/voice?tab=rozbor`
  (`loadMeetingsOverview`, jedna dávka, nejvýš 80 nejnovějších schůzek v období, `summarizeMeetings`). „Zkopírovat pro Claude" skládá
  `buildMeetingAnalysisPrompt` (přepis přes `frame`, `UNTRUSTED_RULE`); nic nevolá. Bez migrace.
- **Nabídka nahrát hovor (R-152, jen Mac):** `CallWatcher` (`voice-mac/…/Meeting/CallWatcher.swift`) každé 2 s
  zjistí přes `MicUsage` (Core Audio, seznam procesů s otevřeným vstupem, bez oprávnění), které aplikace na hovory
  nebo prohlížeče drží mikrofon; pomocné procesy převede na hlavní aplikaci (`com.google.Chrome.helper` → Chrome,
  `com.apple.WebKit.GPU` → Safari) a u prohlížeče pozná službu z názvu okna (`WindowTitles`, Zpřístupnění).
  Rozhoduje čistý `CallDetector` (Core, `CallDetection.swift`, testy `CallDetectionTests.swift`): nabídka po 3 s
  držení mikrofonu, jen jednou za hovor, schová se po 6 s bez mikrofonu nebo po minutě; hovor skončil po 15 s bez
  mikrofonu → během nahrávání karta „Hovor skončil?", bez odpovědi po 2 min `meeting.stop()`. Hovor, který běžel
  během nahrávání, se po něm znovu nenabízí; ruční nahrávání převezme hovor, který běží nebo začne. Karta
  `CallPromptPanel` (nad lištou, bez focusu, schová kartu s přepisem diktátu). Volba `Preferences.watchCalls`
  (Nastavení › Schůzky, výchozí ano). Nová aplikace na hovory = řádek v `CallCatalog.apps`; ladicí snímek karet
  `ZAKAZIQ_VOICE_CALL_SNAPSHOT=/cesta.png` (jen debug). DECISIONS #058 doplnění (6)–(8).
- **Aplikace na Macu (VO03, `voice-mac/`, postup v `voice-mac/README.md`):** Swift balíček bez cizích závislostí
  (nástroje Swift 6, jazykový režim 5, macOS 14), dva cíle: **`ZakazIQVoiceCore`** (logika bez rozhraní, kterou
  pokrývají testy) a **`ZakazIQVoice`** (aplikace, AppKit + SwiftUI). Sestavení `make -C voice-mac test app install`
  (`run`, `icon`, `clean`); výstup `voice-mac/build/ZakazIQ Voice.app`, mezivýsledky `voice-mac/.build/` (obojí
  v `.gitignore`). Testy jsou **Swift Testing** (`import Testing`), protože Command Line Tools XCTest nemají.
  - **Podpis:** `make app` podepíše identitou `SIGN_ID` (výchozí „ZakazIQ Voice vývoj", vlastní certifikát
    z Asistenta certifikátů, typ Podepisování kódu; důvěra nastavovat nemusí). Makefile najde otisk SHA-1
    v `security find-identity -p codesigning`, podepisuje s hardened runtime, `--identifier cz.zakaziq.voice`
    a jediným oprávněním `com.apple.security.device.audio-input`; bez identity skončí s návodem.
    `SIGN_ID=-` = ad hoc na zkoušku (oprávnění se pak po každém sestavení ztratí). Poznávací znak pro macOS je
    `certificate leaf = H"…"`, takže oprávnění i přístup ke Klíčence přežijí nové sestavení.
  - **Lišta menu** (`App/AppDelegate.swift`, `NSStatusItem`, `LSUIElement`): ikona 2×2 dílky jako šablonový
    obrázek (`Brand/TileMark.swift`), menu: stav připojení · hláška · Diktovat / Dokončit diktát · Zkopírovat poslední diktát · Ve frontě: N · Otevřít ZakazIQ Voice
    (⌘,) · Vyzkoušet připojení (otevře okno, ať je výsledek vidět) · Ukončit (⌘Q). Bez klíče se po spuštění
    otevře okno, s klíčem se připojení ověří potichu na pozadí.
  - **Okno Nastavení** (VO03; od sloučení VO11 ho nahradila záložka Nastavení v okně `Window/`, soubor smazán): adresa serveru,
    klíč zařízení (vložit, zakrytý, Smazat se Zpět 8 s), **Vyzkoušet připojení** (jediná hlavní akce),
    oprávnění Mikrofon / Sledování vstupu / Zpřístupnění se stavem a tlačítkem Povolit nebo Otevřít Nastavení
    (`Permissions/Permissions.swift`; systémový dotaz jen poprvé, pak rovnou Nastavení systému; stav se při
    otevřeném okně obnovuje po 1,5 s). Barvy a písma jen z `Brand/Dilky.swift` (hex z plánu, oddíl 9),
    Instrument Sans a JetBrains Mono přibalené v `Resources/Fonts` (OFL), registrované jen pro proces.
    Ikony žádné (Lucide v Swiftu není), stav nese tečka a text. Stav okna i menu drží `App/AppModel.swift`.
  - **Adresa** (`ServerAddress`): jen `https://`, výjimka `localhost`/`127.0.0.1`/`::1`; bez schématu localhost
    → `http`, jinak `https`; apex `zakaziq.cz` → `www.zakaziq.cz`; cesta, dotaz a přihlašovací údaje se odmítnou.
    Ukládá se do `UserDefaults` (`serverAddress`) a při čtení se znovu kontroluje.
  - **Klíč** (`DeviceKey`, `SecretStore`): tvar jako `lib/admin/voice/keys.ts`, jen v Klíčence (obecné heslo,
    služba `cz.zakaziq.voice`, účet `device-key`, `AfterFirstUnlockThisDeviceOnly`, klasická klíčenka — „data
    protection" chce tým Apple). Do paměti se načte až při požadavku.
  - **Klient** (`VoiceClient`): `Authorization: Bearer`, `.ephemeral` relace bez cookie a cache, bez `Origin`,
    limit 10 s, **přesměrování se nesleduje** (3xx = chyba `redirected`). Odpověď 2xx → model (`ConfigResponse`
    ignoruje neznámá pole), `{ ok:false, code }` → `.server`, cokoli jiného → „Na téhle adrese ZakazIQ neodpovídá".
    České hlášky a `isRetryable` (jen síť, 502, 429) ve `VoiceError.swift`; hláška nikdy neukáže kód chyby.
  - **Ikona aplikace** `Resources/AppIcon.icns` kreslí `Scripts/AppIcon.swift` ze stejné geometrie jako
    `public/ikony/ikona.svg`, v mřížce ikon macOS (824/1024, stín); `make icon` ji přegeneruje.
  - **Testy** `voice-mac/Tests/ZakazIQVoiceTests/` (24): adresa (apex → www, http mimo localhost, cesty),
    `Preferences`, klíč a jeho zakrytí, rozbor odpovědí (`Fixtures/config-ok.json` ve tvaru ze serveru, 401, 404,
    308, HTML), tvar požadavku (klíč jen v hlavičce, bez `Origin`), síťové chyby a české hlášky.
  - **Ladicí snímek:** jen sestavení `CONFIG=debug` — `ZAKAZIQ_VOICE_SNAPSHOT=/cesta.png` vykreslí obsah okna
    do PNG (bez oprávnění Nahrávání obrazovky).
- **Diktování na Macu (VO04–VO06, větev `admin/voice-mac`):** cesta jednoho diktátu z plánu, oddíl 3.
  - **Zkratka** (`Hotkey/FnMonitor.swift`): `CGEventTap` `.defaultTap` na `flagsChanged` + `keyDown`, fn = kód 63
    s `maskSecondaryFn` (0x800000), pravý ⌥ = kód 61 s `NX_DEVICERALTKEYMASK` (0x40, levý ⌥ ho nemá). Pohltí
    **jen Esc** a jen během nahrávání a zpracování; vypnutý tap (`tapDisabledBy…`) zapne znovu. Bez oprávnění
    (Sledování vstupu + Zpřístupnění) se tap nevytvoří a aplikace to zkouší každé 3 s. Pole pro heslo
    (`IsSecureEventInputEnabled`) = nenahrává se. Co dělá fn v systému čte `AppleFnUsageType`
    (`com.apple.HIToolbox`), nic nemění, jen poradí v Nastavení.
  - **Stavový automat** `Core/Dictation/DictationTrigger.swift` (čistá logika, testy): nahrává se **hned při
    stisku**; držení ≥ 0,3 s = diktát, kratší stisk čeká 0,4 s na druhý (dvojí stisk = bez držení, nahrávka platí
    od prvního stisku), jinak se zahodí; jiná klávesa při drženém fn = zrušit; Esc = zrušit (při zpracování jen
    nevložit); **Enter během nahrávání = konec** (i při drženém fn; `FnMonitor` ho pohltí i s opakováním
    a puštěním, do aplikace nepropadne); **bez držení 10 s bez řeči = konec** (`silenceStop`, počítá se od poslední
    události `.speech` z `Recorder`, nebo od začátku); 9:30 upozornění, 10:00 konec. Akce provádí
    `Dictation/DictationController.swift`.
  - **Nahrávání** (`Audio/Recorder.swift`): `AVAudioRecorder` AAC/m4a 16 kHz mono 32 kbit/s, měření po 50 ms,
    `speechMs` = úseky nad −40 dB (`Core/Audio/SpeechMeter.swift`). Soubor
    `~/Library/Application Support/ZakazIQ Voice/rec/<id>.m4a` (složka 0700, soubor 0600), maže se po odeslání,
    po zrušení a nejpozději po 24 h ve frontě. `prepareToRecord` běží až při stisku (ne předem), ať mikrofon
    nesvítí naprázdno.
  - **Lišta** (`Bar/`): `NSPanel` `.nonactivatingPanel`, `canBecomeKey`/`canBecomeMain` = false, `.statusBar`,
    všechny plochy a celá obrazovka; pevný průhledný panel 380 × 52 b, pilulka uvnitř podle stavu
    (`Core/Bar/BarLayout.swift`: klid 48×14, najetí 184×32, poslouchá 216×36, bez držení 252×36, zpracovává 96×28,
    hláška od 248 podle délky). Najetí myši hlídá `NSTrackingArea .activeAlways` (aplikace není nikdy aktivní).
    Klik v klidu = diktát bez držení, hláška s textem = zkopírovat, jiná hláška = Historie. Omezit pohyb vypne
    vlnky i běh dokola. Ladicí `ZAKAZIQ_VOICE_BAR_SNAPSHOT=/cesta.png` (jen `CONFIG=debug`) vykreslí všechny stavy.
  - **Odeslání** (`Core/Net/Dictate.swift`): `meta` přesně podle kontraktu (server `.strict()`, žádné pole navíc;
    `null` výslovně), multipart `meta` + `audio` (`diktat.m4a`, `audio/mp4`), limit 30 s, nahrávka nad 4 MB se
    neposílá. Pod 300 ms řeči nic neodchází (G1 na Macu). Esc/Zrušit pošle jen `meta` s `cancelled: true`.
    Opakuje se jen síť, 502 a 429 (`RetryPolicy`: 5, 10, 20, 40, 60 s, `Retry-After` 5 s – 10 min).
  - **Po diktátu** (`Core/Dictation/AfterDictation.swift`, `Preferences.afterDictation`, Nastavení › Diktování):
    výchozí **Ukázat přepis** = nic se nevkládá, přepis se ukáže v kartě nad lištou (`Transcript/`: `NSPanel`
    bez focusu jako lišta, 520 b široká, text do 240 b, delší se posouvá; rozměry `Core/Bar/TranscriptLayout.swift`)
    s jedinou akcí **Zkopírovat** (do schránky bez vracení, karta za 1,2 s zmizí; × zavře, nový diktát ji schová).
    Zachycení oprav (VO09) se v tomhle režimu nespouští, nic vložené není. Druhá volba **Vložit text** = dosavadní
    chování níž. Ladicí `ZAKAZIQ_VOICE_TRANSCRIPT_SNAPSHOT=/cesta.png` vykreslí dlouhou kartu ve skutečném okně
    (`ImageRenderer` posuvnou oblast nekreslí).
  - **Vložení** (`Paste/Paster.swift`, rozhodnutí `Core/Dictation/PastePlan.swift`): jen do aplikace, která byla
    vpředu při stisku (pid), a jen se Zpřístupněním; jinak text do schránky a hláška. Uloží všechny položky
    schránky, vloží text s typem `org.nspasteboard.TransientType`, pošle ⌘V (`kVK_ANSI_V` + `maskCommand`
    na `.cghidEventTap`) a za 0,6 s schránku vrátí, **jen když se `changeCount` nezměnil**.
  - **Historie a fronta** (`Core/Store/LocalDB.swift`): systémové SQLite3 (`-lsqlite3`, bez balíčků)
    v `…/ZakazIQ Voice/voice.sqlite` (0600). Tabulky `history` (stav, text, slova, chyba, `total_ms` od puštění
    klávesy po vložení, `synced`, `user_edited` od verze 2) a `queue` (cesta k nahrávce, `meta` JSON, pokusy,
    další pokus). Fronta se zkouší při obnovení sítě (`NWPathMonitor`) a každou minutu; přepsaný diktát z fronty
    se **sám nevkládá** (D-V10), lišta nabídne zkopírování. Historie drží `Preferences.historyDays` (výchozí 90).
  - **Okno (VO11)** napojuje `AppDelegate`: menu Otevřít / Vyzkoušet připojení → `HubWindowController`, Historie
    čte `LocalDB` přes `Dictation/LocalHistorySource.swift` (`pending` → „čeká", Zkusit znovu =
    `retryQueued(id:)`). Volby zapsané oknem do `Preferences` převezme lišta přes `UserDefaults.didChangeNotification`.

## Schůzky z Wispr Flow — zrušené (R-144, R-145)

Obrazovka Schůzky (`/dashboard/schuzky`), vstup `POST`/`GET /api/public/schuzky`, AI shrnutí,
koncepty v Gmailu a most na Macu (`scripts/wispr-local-most.mjs`, LaunchAgent `cz.zakaziq.wispr-most`)
byly 2026-11-25 odstraněné na přání Kryštofa (R-145). Google propojení žádá zase jen kalendář.
**Zůstala tabulka `meeting_notes`** (migrace 134) s uloženými přepisy; čte ji jen denní úklid
`client-retention` (`purgeMeetingNotes` v `lib/admin/meeting-notes-retention.ts`: 3 roky po schůzce,
skryté po roce). Kód funkce je v historii gitu (`git show ddba729 -- <cesta>`), kdyby se měla vrátit.

## Navrhovač nabídek: rozbor firmy (R-147, krok N1)

Plán a cenová pravidla: `docs/admin/NABIDKY-PLAN.md`. N1 umí jen **rozbor firmy** u kontaktu, cenu
ještě nenavrhuje (N2).

**Kde běží (R-149).** Rozbor nedělá server přes placené API. Běží jako **cloudová úloha Claude Code**
(claude.ai/code/routines, „Rozbor firem pro nabídky") v předplatném Kryštofa: vedoucí na Opusu, dva
subagenti na Sonnetu. Postup úlohy je projektový skill `.claude/skills/zakaziq-rozbor-firmy/SKILL.md`
(úloha ho čte z `main`). Managed Agents z prvního návrhu N1 nikdy nevznikly.

**Tok.** Karta „Rozbor firmy" na `/dashboard/kontakty/[id]` (`components/admin/offers/research-section.tsx`
→ `research-card.tsx`). „Připravit rozbor" (`startResearch`) vezme veřejné údaje o firmě
(`loadBriefForContact`: kontakt, nejnovější firma od asistenta, web z ručního pole, Growth OS nebo
z e-mailu na vlastní doméně; jméno ve tvaru e-mailu se vynechá), založí řádek `offer_research` ve stavu
`queued` a spustí úlohu přes její API trigger (`lib/admin/offers/routine.ts`, posílá **jen id rozboru**).
Úloha si rozbor vyzvedne `POST /api/public/rozbory` (`claimResearch`, atomicky, stav `running`), pustí
subagenty a výsledek pošle na `POST /api/public/rozbory/[id]`; server ho zkontroluje (`normalizeResult`),
uloží (`done`) a dá upozornění do zvonku (`offer_research_done`). Nesedí-li výsledek, vstup vrátí 422
a rozbor běží dál, aby úloha mohla poslat opravu; `{ "nepodarilo_se": … }` ho ukončí kódem `gave_up`
(text od modelu se neukládá). Karta se jen každých 15 s dívá do databáze a ukazuje odkaz „Sledovat
v Claude". Když spuštění selže (bez klíče, 429, chyba), rozbor čeká ve frontě, karta nabídne „Zkusit
spustit znovu" a jinak ho vyzvedne **ranní průchod úlohy v 7:00** podle rozvrhu. Denní cron
`client-retention` volá `maintainOfferResearch`: vyzvednutý a do hodiny neodevzdaný → `timeout`,
nevyzvednutý po 30 h → `not_started`, pak úklid.

**Propojení (env).** `OFFER_RESEARCH_API_KEY` — klíč, kterým se úloha hlásí (min. 32 znaků); tutéž
hodnotu má cloudové prostředí úlohy jako **network secret** typu Bearer pro `www.zakaziq.cz`, takže klíč
do běhu úlohy vůbec nevstoupí. `OFFER_RESEARCH_ROUTINE_ID` (`trig_…`) a `OFFER_RESEARCH_FIRE_TOKEN`
(klíč API triggeru, umí úlohu jen spustit). Bez prvního karta ukáže, že propojení chybí; bez dvou
dalších rozbor jen čeká na ranní průchod.

**Mantinely.** Úloha smí jen hledat a číst weby a volat dva vstupy ZakazIQ; repozitář nemění.
Do úlohy nejde telefon, e-mail ani přepis. Tvrzení bez zdroje server zahodí. 15 rozborů za 24 h,
jeden otevřený (ve frontě nebo běžící) na kontakt, nejvýš 5 rozborů za jeden běh úlohy.
Rozbory se počítají do limitu předplatného Claude. DECISIONS #056 (nahrazuje #055).

**Data.** Migrace 136 + 137: `offer_research` (kontakt nebo firma od asistenta, stav
`queued`/`running`/`done`/`failed`, `brief`, `result`, krátký kód chyby, doba běhu, `claimed_at`, id a odkaz
běhu v Claude Code), funkce `purge_offer_research()` (bez zakázky 12 měsíců). `cost_cents`
a `admin_settings.offer_agents` zůstaly z prvního návrhu a nepoužívají se. Bez migrace se karta neukáže
a stránka běží dál. Testy `lib/__tests__/admin-navrhovac-rozbor.test.ts`.

## Navrhovač nabídek: nabídka, stránka pro klienta a vyhodnocení (R-155, kroky N2–N4)

Plán a cenová pravidla: `docs/admin/NABIDKY-PLAN.md`. Cenu **nepočítá model**: rozbor (výsledek verze 2) dodá
odhad hodnoty pro klienta (`value`: poptávky měsíčně, podíl zakázek, předpoklady, jistota) a podklad pro varianty
(`offer`: web/e-shop, pozice v pásmu, systém navíc, položky šité na firmu, úvod pro klienta). Čísla spočítá
`lib/admin/offers/pricing.ts` z pravidel v `admin_settings.pricing_rules` (bez uložených platí tabulka z plánu,
`DEFAULT_PRICING_RULES`): pásmo podle přínosu webu za měsíc (`upTo`; zakázky z webu za měsíc × cena jedné typické
zakázky, R-157), bez počtu zakázek podle ceny zakázky (záložní hranice `jobUpTo`), bez obojího druhé pásmo
(`bandIndexFor` vrací i `basis`: `value` / `job` / `assumed`). Počet zakázek dá `jobsPerMonthFrom` (střed poptávek ×
podíl) do `inputs.jobsPerMonth` (`jobsSource` research/manual/none, Kryštof ho přepíše v editoru); koncepty uložené
před R-157 ho dostanou při čtení (`normalizeInputs` v `toRow`). Dál střed dolní / střední / horní třetiny,
celé tisíce, Základ < Doporučená < Plus, web nikdy pod spodní hranicí, příplatky spěch a jazyk, nad stropem
(50 000 Kč) příznak „potvrdit".

**Tok.** Po odevzdání rozboru `submitResult` zavolá `createProposalAfterResearch` → koncept v `offer_proposals`
(`buildProposal` v `lib/admin/offers/proposal-model.ts`). Karta **Nabídka** na kartě kontaktu
(`components/admin/offers/proposal-{section,card,value}.tsx`) ukáže odhad hodnoty, vstupy (cena zakázky klienta,
pozice, web/e-shop, jazyky, spěch), tři varianty s cenou „podle pravidel" a odchylkou, úvod pro klienta a větu
o návratnosti. Uložení (`saveProposalAction` → `updateProposal`, jen koncept) přepočítá „podle pravidel" pro nové
vstupy a ponechá ruční ceny. **Poslat nabídku** otevře `LeadEmailDialog` se šablonou Nabídka (`offer` prop,
`buildOfferBody(price, url)`); `sendLeadEmail` s `offerId` nejdřív `canPublish` (kontakt sedí, cena nad stropem
potvrzená), po odeslání `publishProposal` (status `sent`, `sent_variants` = snímek cen, `valid_until` +14 dní).
Bez e-mailu kontaktu **Zkopírovat odkaz** (`publishProposalAction`). Náhled `/dashboard/nabidky/[id]/nahled`.

**Stránka pro klienta** `/nabidka/[token]` (`app/nabidka/[token]/`, `components/offers/offer-{document,choice,seen}.tsx`):
značka a kontakt z profilu dodavatele (`lib/admin/offers/issuer.ts`), jen `clientOffer` (bez odhadu a rešerše),
výběr varianty a správy („Beru tuhle variantu" → `chooseVariant`, zvonek `offer_chosen`), otevření zapisuje
prohlížeč (`markOpened`, první otevření = zvonek `offer_opened`). Koncept je 404, po lhůtě výběr nejde, po vzniku
zakázky je zamčený. Bezpečnost DECISIONS #060.

**Výsledek (N3).** Samo: výběr varianty = přijal (`client`); nová zakázka u kontaktu (i sloučeného) do 120 dní od
odeslání = přijal s cenou zakázky (trigger `trg_projects_offer_proposals`, migrace 142, propíše i změnu ceny
a `offer_research.project_id`); 14 dní bez odpovědi = `no_reply` (`maintainOfferProposals` v cronu
`send-reminders`). Kryštof kliká jen **Odmítl** a **Smlouvá** (Zpět v toastu), **Prodloužit** a **Cena kvůli
referenci** (z takové se navrhovač neučí).

**Podobné nabídky (N3).** V konceptu nad variantami blok **Podobné nabídky**: nejvýš tři dřívější odeslané
nabídky jiným firmám stejného druhu (web / e-shop) se stejným oborem nebo pásmem, za 24 měsíců, s doporučenou
cenou, vybranou variantou, cenou zakázky a výsledkem (`listSimilarOffers` v `proposals.ts`, výběr a pořadí
`pickSimilar` v `lib/admin/offers/similar.ts`: obor i pásmo > jedno z nich, s výsledkem před čekající, novější
dřív). Vynechá referenční ceny, koncepty a nabídky téhož kontaktu i kontaktů s ním sloučených. Jen vzor, ceny
nemění; bez shody se blok neukáže, chyba dotazu kartu nezastaví (`components/admin/offers/similar-offers.tsx`).

**Vyhodnocení (N3, N4).** `/dashboard/nabidky` (menu Práce › Nabídky): poslední 3 měsíce (`evaluateOffers`
v `lib/admin/offers/review.ts`: úspěšnost, doporučená cena poslaná ±10 % od pravidel, otevření, pásma
a **podíl z hodnoty**: cena doporučené varianty proti středu odhadu `value.yearly`, skupiny pod 10 %, 10–25 %,
25–50 % a 50 % a víc, `shareOf`, `shareBucket`; nabídka bez odhadu přínosu se do nich nepočítá), návrhy
úprav pravidel a odhad proti skutečnosti. Návrhy (`offer_rule_suggestions`, `suggestRuleChanges`): úspěšnost
pásma nad 60 % (≥ 4 s výsledkem) → zvednout o 10 %; varianta opakovaně (≥ 3, dvě třetiny) poslaná o víc než
10 % jinak → posunout rozmezí o medián rozdílu; celková úspěšnost pod 20 % → postřeh, kde to vázne (cena se
nesnižuje); obor, kde web opakovaně přinesl méně / víc poptávek než odhad → postřeh. Otisk návrhu je vázaný na
verzi pravidel nebo měsíc. Přijetí uloží novou verzi pravidel (předchozí v `payload.before`, Zpět do 5 min).
Jednou měsíčně `runMonthlyOfferReview` z cronu (zámek `admin_settings.offer_review_period`, zvonek
`offer_review`), kdykoli tlačítkem **Vyhodnotit teď**. N4 bere poptávky z webu zakázky (`project_web_keys`,
`project_web_events`, KP17) za prvních 6 nebo 12 měsíců od klíče, nejdřív po měsíci provozu.

**Pravidla** upravuje `/dashboard/nabidky/pravidla` (`components/admin/offers/rules-form.tsx`): pásma, e-shop,
hranice a příplatky, co varianty obsahují, co je v ceně vždy a ve správě. Uložení = nová verze; odeslané
nabídky nesou snímek (`inputs.terms`, `sent_variants`) a nemění se.

**Data.** Migrace 142: `offer_proposals`, `offer_rule_suggestions`, `admin_settings.pricing_rules`
a `offer_review_period`, trigger na `projects`, `purge_offer_proposals()` (bez zakázky 12 měsíců, cron
`client-retention`). Bez migrace se karta ani přehled neukáží, rozbor běží dál. Testy
`lib/__tests__/admin-navrhovac-nabidky.test.ts`.

**Přijatá nabídka → zakázka a záloha (R-188, NZ01, migrace 174).** Výběr varianty na `/nabidka/<token>`
(`chooseVariant`) po uložení volby zavolá `acceptOfferToProject` (`lib/admin/offers/accept.ts`, bez `requireAuth`,
volá ji jen server za tokenem a limitem `offer_choose`): zakázka `projects` se stavem `new`, cenou vybrané varianty
ze `sent_variants` (`chosenVariant`), `client_name` = firma z nabídky, `service_type` Web / E-shop, popis
„Web – varianta Doporučená" (jde i na fakturu), rozsah a správa v `notes`, `deposit_amount` = `deposit_percent`
z ceny, `contact_id` a **`offer_proposal_id`**; etapy ze šablony služby se stejným jménem (jen při vzniku).
K ní koncept zálohy `upsertOfferDepositDraft` (`invoice_drafts.source = 'offer_accepted'`, druh `deposit`,
procento nabídky) a zvonek `offer_accepted_project` s odkazem na zakázku. Klientovi nic neodchází (uvítací
e-mail jako u `convertLeadToProject` se tu záměrně neposílá). **Jednou** drží databáze, ne zámek (Neon HTTP
nemá interaktivní transakci): `projects_offer_proposal_key` (jedna zakázka na nabídku) a
`invoice_drafts_offer_accepted_key` (jeden koncept zálohy na zakázku). **Změna varianty** jde, dokud zakázka
vznikla z téhle nabídky, nic není zaplacené a koncept zálohy není `sending`/`issued`: přepíše cenu, popis
a rozepsaný koncept; zahozený koncept se nevrací. Ruční zakázka (trigger 142) volbu zamyká jako dřív. Trigger
`offer_proposals_follow_project` od 174 navazuje zakázku s `offer_proposal_id` přesně na její nabídku. Selže-li
zakázka, volba klienta zůstane a zvonek `offer_chosen` řekne „založte ji ručně". Bez migrace 174
(`isOfferAcceptReady`) platí chování před R-188. Rozhraní (NZ02): na Dnes hlavní věc „Přijatá nabídka … Poslat zálohu“
(`TodayData.deposits`, odkaz `/dashboard/faktury#ke-schvaleni`, hned za požadavky klientů), v detailu zakázky štítek **Z nabídky**
(náhled nabídky), na `/nabidka` věta o zálohové faktuře (`ClientOffer.autoDeposit`) a volba otevřená, dokud záloha neodešla
(`offerChoiceOpen`, stejná podmínka jako v `chooseVariant`). Testy `lib/__tests__/admin-nabidka-zakazka.test.ts`.

## Navrhovač nabídek: samo spuštěný rozbor a vstupy ze schůzky (R-158, krok N4)

Plán `docs/admin/NABIDKY-PLAN.md`, oddíl 13. Bez migrace.

**Samo spuštěný rozbor** (`lib/admin/offers/auto-research.ts`). Mění D-N1: rozbor se spustí i bez tlačítka.
- Firma od asistenta: `ingestOutreachLeads` vrací v `consented` kontakty firem, které ano řekly až v tomhle snímku
  (`syncContacts`, příznak `newlyConsented`); `app/api/public/outreach/route.ts` je po odpovědi (`after()`) pošle
  do `autoResearchAfterConsent`.
- Poptávka z webu: `lib/web-leads.ts` (kontaktní formulář i objednávka) po odpovědi zavolá `researchAfterWebLead`.
  Web z formuláře (`companyUrl` přes `safeHttpUrl`), jinak z e-mailu na vlastní doméně (`webFromEmail`). Bez webu
  nic nezaloží; `webLeadResearchNote` připíše větu „Rozbor firmy se nespustil…" do upozornění `web_lead`. S webem
  `ensureContact(..., source: 'web', fillMissing: false)` (existujícímu kontaktu nic nedoplní, DECISIONS #056 g),
  `projects.contact_id` u poptávky a rozbor s `companyHint` = doména webu.
- `autoStartResearch`: ticho, když kontakt (i sloučený) rozbor za 365 dní měl nebo ho má rozběhnutý; jinak
  `hasSomethingToSearch` (web nebo IČO; firma od asistenta vždy), strop `AUTO_DAILY_LIMIT` 10 za 24 h (řádky
  s `brief.trigger`) uvnitř `DAILY_RUN_LIMIT` 15, pak `startResearch` s `trigger`. Nespuštěný rozbor = upozornění
  `offer_research_skipped` s odkazem na kontakt. `brief.trigger` do úlohy nejde (`briefForRoutine`); karta rozboru
  ukáže „spuštěno samo po souhlasu firmy / po poptávce z webu".
- Neúspěch: `failResearch` (`gave_up`) i `maintainOfferResearch` (`timeout`, `not_started`) volají
  `notifyResearchFailed` → `offer_research_failed` (nejvýš 5 najednou). Skill `zakaziq-rozbor-firmy` se vzdá,
  když o firmě nic spolehlivého nenajde.

**Ze schůzky** (`lib/admin/offers/meeting-hints.ts`, `meeting-hints-check.ts`, `app/offer-meeting-actions.ts`,
`components/admin/offers/meeting-hints.tsx`). `ProposalSection` ke konceptu načte `latestMeetingForContact`:
poslední `voice_meetings` se `status = 'done'` a aspoň jednou promluvou `ok`, přiřazená ke kontaktu nebo kontaktu
do něj sloučenému (bez tabulek Voice `null`). Blok ukáže název, datum, shrnutí a dohody z uloženého shrnutí.
„Načíst ze schůzky" → `meetingHintsAction` → `hintsForProposal` (jen koncept) → `loadMeeting` → `extractMeetingHints`
(role `smart`, `effort: low`, přepis v `<prepis>` přes `escapeTranscript`, výstup `{ hints: [{ field, value, quote }] }`).
`checkHints` pustí jen pole `typical_job`, `kind`, `languages` (1–3), `rush` (`ano`), `budget`, každé jednou,
s citací, která v přepisu je (`foldForQuote`, `quoteInTranscript`), a u částky jen číslo, které v citaci zaznělo
(`quoteHasAmount` nad `sourceNumberValues` z Voice, i „60 tisíc"). Cena volání se přičte k `voice_meetings.cost_usd`.
„Použít" nastaví pole editoru (`HintPatch`), rozpočet je jen pro informaci; uloží se s konceptem. Testy
`lib/__tests__/admin-navrhovac-n4.test.ts`.

## Navrhovač nabídek: nová nabídka pro firmu, ukázka webu a rozbor ceny (R-160)

**Nová nabídka.** Stránka `/dashboard/nabidky` má nahoře formulář (`components/admin/offers/new-offer-form.tsx`):
web, IČO, název, e-mail, telefon, stačí jedno z prvních tří. `startOfferForFirmAction` (`app/offer-research-actions.ts`)
→ `startOfferForFirm` (`lib/admin/offers/new-firm.ts`): kontrola vstupu (`parseFirmInput`: web na https s ověřeným
hostitelem, IČO s kontrolní číslicí, e-mail a telefon normalizované), jméno z ARES, když chybí (nedostupný ARES nic
neblokuje, neznámé IČO bez webu = chyba), jinak z domény. Kontakt se hledá podle telefonu a e-mailu (`findContact`),
pak IČO, pak webu firmy od robota (`outreach_leads.website` → `contact_id`), až pak vzniká nový (`source = 'nabidka'`).
IČO se doplní jen na prázdné místo. Pak `startResearch` s webem z formuláře; strop 15 rozborů denně platí dál.
Po odeslání formulář vede na kartu kontaktu, kde se rozbor a po něm sám koncept nabídky ukážou.

**Rozbor ceny jen pro Kryštofa.** `pricingAnalysis` (`lib/admin/offers/pricing-analysis.ts`, čistá funkce, čte ji
server i prohlížeč) z nabídky a pravidel: u každé varianty cena, cena podle pravidel a odchylka, rozmezí v pásmu,
záloha a doplatek (`deposit_percent`), první rok se správou (`price + 12 × management_monthly`), kolik zakázek
klienta ji zaplatí, o kolik je dražší než předchozí a co přidává. K tomu věty: odkud ceny jsou (cena zakázky,
zakázky za měsíc a přínos za měsíc, z čeho se pásmo vybralo podle R-157 z `inputs.bandBasis` (u starších nabídek
odvozené), pozice a její důvod, příplatky, jiná verze pravidel), za kolik měsíců tržby z webu pokryjí cenu, jak nabídku poskládat (kotva Plus, hlavní argument
Doporučené, správa, záloha, podíl z ročního odhadu), když smlouvá (ubírat rozsah, ne cenu: o stupeň níž a co
odpadne, Plus a co přidá) a co ověřit (cena zakázky, počet zakázek za měsíc, potvrzení nad stropem, otázky na
klienta z rozboru).
Karta `components/admin/offers/pricing-analysis-box.tsx`, u konceptu počítaná z rozpracovaných hodnot editoru,
u odeslané nabídky z odeslaných cen. Na stránku nabídky z toho nejde nic.

**Co poslat.** Panel `components/admin/offers/send-panel.tsx` na kartě nabídky nahradil tlačítko „Poslat nabídku"
s oknem: zaškrtávátka **Cenová nabídka** a **Ukázka webu**, předepsaný e-mail (`buildProposalMail`
v `lib/admin/lead-mail-templates.ts`: jen nabídka = dosavadní text Nabídka, s ukázkou předmět „Návrh nového webu
pro …" a odkaz na ukázku, s obojím i odkaz na nabídku a doporučená cena), „Upravit text" a jedno tlačítko
**Odeslat e-mail**. Odesílá `sendLeadEmail`: jen nabídka = šablona `nabidka` s `offerId` (beze změny), s ukázkou
šablona `ukazka` (`proposalId`, `includeOffer`): nabídka musí patřit kontaktu (`proposalForContact`), ukázka být
hotová; po odeslání `publishProposal` (když je i nabídka) a `markDemoSent`. Panel je i u odeslané nabídky
(nabídku jde poslat znovu, ukázku dodatečně), dokud z ní nevznikla zakázka.

**Ukázka webu.** Staví ji Growth OS (vizeon-autopilot) na navrhy.vizeon.cz. `lib/admin/offers/demo.ts`:
- `loadDemo`: řádek v `offer_demos` (migrace 145), jinak hotová ukázka od robota (`outreach_leads.demo_url`
  kořene kontaktu). Bez migrace 145 ukázka od robota funguje, vyžádat novou nejde.
- `requestDemo`: `POST` na `GROWTH_OS_DEMO_URL` s Bearer `GROWTH_OS_DEMO_KEY` (jen https, bez přesměrování, 8 s).
  Posílá jen název, e-mail a telefon kontaktu, web, město, obor a shrnutí firmy z rozboru. Druhá žádost neodejde,
  dokud první neskončí nebo nevyprší, nejvýš 5 na nabídku. Kontakt bez e-mailu ukázku nedostane.
- Výsledek: `POST /api/public/nabidky/ukazka` (Bearer `GROWTH_OS_API_KEY`) → `recordDemoResult`, jen k vyžádané
  nabídce (`source = 'build'`), odkaz jen `https://navrhy.vizeon.cz/<slug>/` (`demoUrlOk`), upozornění
  `offer_demo` do zvonku. Karta čekající ukázky se ptá každých 30 s (`demoStatusAction`).
- Denní cron `send-reminders` → `maintainOfferDemos`: žádost bez výsledku po 2 h = `failed`/`timeout`.

Strana Growth OS (vstup pro žádost, stavba bez e-mailu a hlášení zpět) je zadání
`new - area of zakaziq/prompty/admin/growth-os-ukazka-k-nabidce.md`. Bezpečnost DECISIONS #061.

## Cold calling (R-179)

Plán `docs/admin/COLDCALLING-PLAN.md` (sezení CC01–CC06, stav v oddílu 12). Samostatná sekce
`/dashboard/cold-calling` (menu Práce za Hovory, ikona `PhoneOutgoing`), oddělená od Hovorů: Hovory jsou
teplé kontakty, sem patří studené seznamy. Bezpečnost: DECISIONS #080.

**Tabulky (migrace 165):** `cold_callers` (štítek volajícího, výchozí „Kryštof"; admin má dál jednoho
přihlášeného, R-001), `cold_lists` (jeden import: název, výchozí obor, soubor, počty), `cold_leads` (firma,
jméno, telefon E.164 s unikátním indexem `cold_leads_phone_key`, e-mail, web, IČO, město, obor + `industry_key`,
`status` `new`/`no_answer`/`callback`/`warm`/`meeting`/`won`/`not_interested`/`bad_number`/`do_not_call`/`gave_up`,
pokusy, příští hovor, vazby `contact_id`, `client_lead_id`, `won_project_id`, schůzka a její výsledek
`held`/`no_show`/`cancelled`), `cold_calls` (jeden řádek na pokus, zdroj všech čísel; obor v době hovoru,
`lead_before` pro Zpět). Migrace přidá zdroj `cold` do `calendar_events_source_check` a `MEETING_SOURCES`.

**Import (CC01):** `lib/admin/cold/csv-parse.ts` (čisté: kódování UTF-8/Windows-1250, oddělovač tabulátor,
středník nebo čárka, RFC 4180), `lib/admin/cold/columns.ts` (čisté: odhad sloupců podle hlavičky i obsahu,
`normalizeRow` — telefon povinný, firma jinak jméno, obor jinak výchozí obor seznamu),
`lib/admin/cold/import.ts` (`previewColdImport`, `commitColdImport`: přeskočí telefon, který už je
v cold callingu, Hovorech, Kontaktech nebo u AI asistenta; zápis jednou dávkou `ON CONFLICT (phone) DO NOTHING`),
`lib/admin/cold/lists.ts` (`loadColdImports` pro výpis). Routa `app/api/cold-calling/import/route.ts`,
průvodce `components/admin/cold/import-wizard.tsx` (soubor nebo vložení → náhled s mapováním → Nahrát).
Firmy dostanou `created_at` posunutý o pořadí řádku (mikrosekundy), fronta tak volá v pořadí ze souboru.

**Volání a Firmy (CC02):** pohledy v adrese `?pohled=prehled|volat|firmy|importy` (výchozí Přehled od CC04,
bez firem Importy). Stránka `app/dashboard/cold-calling/page.tsx` jen hlídá přihlášení, obrazovky
jsou v `components/admin/cold/views.tsx`.
- `lib/admin/cold/model.ts` (čisté): stavy a výsledky s popisky, přechod `coldTransition` (Nezvedl → za dva
  pracovní dny v 9:00, Zavolat znovu → povinný termín, ostatní bez dalšího hovoru), `suggestGiveUp` (5 a víc
  Nezvedl), předvolby termínu (za hodinu, zítra v 9:00, za týden), formát „dnes v 14:05".
- `lib/admin/cold/queue.ts`: fronta `loadColdQueue` (filtr obor a seznam): Zavolat znovu a Nedovoláno, kterým
  nastal čas, a Nové (starší seznam dřív, v pořadí řádků); Warm, Schůzka, Klient, Nezájem, Špatné číslo, Nevolat
  a Vzdáno ve frontě nejsou. Po dávkách 25 firem s posledními 5 hovory. Odznak menu `coldCallbacks` =
  Zavolat znovu na dnešek a zmeškané (`coldCallbacksCountQuery` v `lib/admin-counts.ts`).
- `lib/admin/cold/calls.ts`: `recordColdCall` (jedna dávka: `cold_calls` se snímkem `lead_before` + nový stav
  firmy; Nevolat se už nezapíše), `undoColdCall` (jen poslední hovor firmy a do 15 minut), `giveUpColdLead`
  a `undoGiveUpColdLead`, `saveColdLead` (normalizace jako import, cizí telefon = 23505 → česká hláška),
  `cityFromAddress` pro ARES.
- `lib/admin/cold/firms.ts`: výpis `loadColdFirms` (řazení `COLD_FIRM_SORT`, filtry obor, seznam, stav,
  volající, hledání ve firmě, jménu, městě a telefonu přes `likeContains`) a detail `loadColdLead`.
- Akce `app/cold-calling-actions.ts` (všechny `requireAuth` + Zod): `recordColdCallAction` (termín ne v minulosti
  a nejvýš za rok), `undoColdCallAction`, `giveUpColdLeadAction`, `undoGiveUpColdLeadAction`, `saveColdLeadAction`,
  `lookupColdLeadAresAction` (jen čte ARES, nic neukládá).
- UI: `components/admin/cold/call-mode.tsx` (jedna firma, Zavolat `tel:`, šest výsledků se zkratkami 1–6,
  Z zavolat, P přeskočit, U údaje; poznámka k hovoru, výběr termínu u Zavolat znovu, toast se Zpět 10 s, délka
  hovoru od klepnutí na Zavolat; volající v `localStorage` `zakaziq.cold.caller`), `lead-panel.tsx` (panel s údaji,
  ARES, historií, Vzdát a Smazat firmu: `deleteColdLead` v `lib/admin/cold/manual.ts` přičte firmu do
  `cold_stats_monthly` a smaže ji i s hovory, bez Zpět, s potvrzením; kontakt a Hovory zůstanou, R-186), `call-history.tsx`, `filters.tsx`, `firm-panel-route.tsx` (Firmy: panel podle `?firma=`).

**Schůzky a Hovory (CC03):** plán oddíl 4. Jediné místo napojení je `lib/admin/cold/handoff.ts`.
- **Warm** (`recordColdCall`): kontakt v Kontaktech přes `ensureContact` se zdrojem `cold` a nový řádek
  v `client_leads` (`warm`, příští akce Zavolat, poznámka „Z cold callingu:" se všemi hovory firmy), vazby
  `client_lead_id` a `contact_id` u firmy. Firma, která už kontakt v Hovorech má, ho jen drží. Snímek `lead_before`
  nese i vazby, schůzku a `created_client_lead`; `undoColdCall` vrátí firmu a nový řádek v Hovorech smaže
  (jen dokud je `warm`), kontakt v Kontaktech nechá.
- **Schůzka** (klávesa 7): `MeetingDialog` s kontextem `{ kind: 'cold', leadId, callerId, callNote, durationS }`
  (`lib/admin/meetings/entry.ts` → `coldMeeting`). Kontakt firmy, host se stejným telefonem nebo e-mailem je on,
  `createMeeting` se zdrojem `cold`, `leadCompany` = firma a poznámkou z hovorů (nebo kontakt v Hovorech z Warm),
  pak hovor Schůzka s `calendar_event_id` a u firmy `meeting_booked_at` (první schůzka, do čísel), `meeting_at`,
  `meeting_event_id` (poslední). Hovor Schůzka bez formuláře `recordColdCall` odmítne. Zpět schůzky
  (`undoMeeting`) zavolá `forgetColdMeeting` a ten vrátí i hovor a firmu.
- **Háčky ve službě schůzek** (`lib/admin/meetings/service.ts`): `noteColdMeeting` po `createMeeting` (mimo zdroj
  `cold`) a `convertToMeeting` — kontakt v Hovorech z cold callingu, jehož firma schůzku ještě nemá, ji dostane
  a Warm přejde na Schůzka; `noteColdMeetingMoved` v `syncMeetingAfterEdit`, `noteColdMeetingCancelled`
  v `cancelMeeting` (výsledek Zrušena, čísla zůstanou), `noteColdMeetingRestored` v `restoreMeeting`. Bez migrace
  165 nedělají nic, jiná chyba jde do logu a schůzku nezastaví.
- **Proběhla?:** `components/admin/cold/meeting-outcomes.tsx` (server) + `meeting-outcome-card.tsx` nad volacím
  režimem: firmy se schůzkou po začátku a bez výsledku (`coldMeetingsToConfirmQuery`), Proběhla · Nepřišel ·
  Zrušena se Zpět (`setColdMeetingOutcomeAction`, `restoreColdMeetingOutcomeAction`). Nahrávka Voice u schůzky
  (`voice_meetings.calendar_event_id`) zvýrazní Proběhla.
- **Klient:** `projects` vazbu na kontakt v Hovorech nedrží, proto `convertLeadToProject` volá `noteColdWon`
  (firma podle `client_lead_id` → `won`, `won_project_id`).
- **Odkaz „Historie z cold callingu"** (`components/admin/cold/history-link.tsx`, akce `coldHistoryLinkAction`)
  v kartě kontaktu a v rozbaleném řádku Hovorů; firmu dohledá až prohlížeč, stránky nečekají na dotaz navíc.


**Historie (R-185):** `?pohled=historie` — složky po pražských dnech, kdy se volalo nebo nahrál seznam, v nich
složky podle seznamu (`list_id` firmy; bez seznamu „Přidané ručně", klíč `rucne`) a hovory. `lib/admin/cold/history.ts`:
`loadColdHistory(before)` (jeden dotaz, 30 dnů + 1 kvůli „Starší dny", `buildHistoryDays` je čistá), `loadColdDay(day)`
(hovory dne podle `called_at` v rozsahu pražského dne, nahrané seznamy, nejbližší předchozí a další den). Proklik
`&hovor=<id>` → `loadColdLeadByCall` (`lib/admin/cold/firms.ts`) a `FirmPanelRoute` se zvýrazněným hovorem.
Poznámka k minulému hovoru: `updateColdCallNote` / `updateColdCallNoteAction` (jen `cold_calls.note`, stav firmy beze změny).
**Zavolat znovu** (panel v Historii i ve Firmách) vede na `?pohled=volat&firma=<id>`: stránka firmu načte a `CallMode`
ji dostane jako `pinned` (první na řadě, kromě Nevolat); parametr se po načtení odebere `history.replaceState`, aby
po výsledku a `router.refresh` nepřišla znovu. Řádek v Importech vede na Firmy filtrované seznamem. Bez migrace.

**Přehled (CC04):** výchozí pohled sekce, plán oddíl 6. Období `?obdobi=7|30|90|vse` (výchozí 30 dní od pražské
půlnoci), filtry `?volajici=` a `?seznam=`.
- `lib/admin/cold/metrics.ts` (čisté, bez DB): `coldMetrics` nad řádky hovorů a firem → dlaždice (hovory, dovoláno
  = vše kromě Nezvedl a Špatné číslo, domluvené schůzky podle `meeting_booked_at`, schůzka z dovolaných = book rate,
  proběhlé a show rate podle `meeting_at`, klienti `won` s cenou zakázky `won_project_id`), trychtýř, obory / seznamy /
  volající se značkou, mřížka den × hodina 8–18 (Europe/Prague), vývoj po týdnech (nejvýš 26). Hovor se přisuzuje
  oboru v době hovoru, firma volajícímu `owner_caller_id`. Všechny prahy v `COLD_THRESHOLDS` (značka od 20 hovorů,
  funguje ≥ 1,25× průměr, nefunguje ≤ 0,5× — porovnání křížovým násobením, buňka mřížky od 5 hovorů, „málo dat"
  pod základem 10).
- `lib/admin/cold/overview.ts`: `loadColdOverview` jednou dávkou (hovory období, firmy s hovorem, schůzkou nebo
  termínem v období, volající, volby filtrů); filtry se uplatní ve funkci, ne v SQL. Pojistka 50 000 hovorů.
- UI `components/admin/cold/overview.tsx`; sdílené `components/admin/stats/stat.tsx` (`Stat`, `Bar`, převzaté
  z AI asistenta beze změny vzhledu) a `heatmap.tsx` (jeden odstín navy v pěti krocích, text v každé buňce).

**Ruční úpravy a oprava výsledku hovoru (2026-12-09, migrace 173):**
- `lib/admin/cold/adjustments-model.ts` (čisté): `withAdjustments` přičte úpravy do souhrnu, trychtýře, řádku volajícího
  a týdnů Přehledu (ne do oborů a seznamů; s filtrem seznamu se úprava nepočítá, nic nejde pod nulu). Výkon je bere
  přes `ProgressInput.adjustments`: schůzka do „Ano" dne, warm call do Rozjednaných, počet hovorů beze změny; skóre
  ji počítá od půlnoci jejího dne.
- `lib/admin/cold/adjustments.ts`: `adjustmentsPart` (část dávky, bez tabulky prázdná), `addColdAdjustment`,
  `deleteColdAdjustment` + `restoreColdAdjustment` (Zpět). Načítá je Přehled, volací režim (`loadColdSnapshots`) i Dnes.
- `changeColdCallOutcome` v `calls.ts`: oprava výsledku minulého hovoru (ne Schůzka, ne hovor se schůzkou); stav firmy,
  fronta ani Hovory se nemění. UI `components/admin/cold/{adjustments-card,call-outcome}.tsx` (Přehled, panel firmy).

**Srovnání s AI asistentem a jednotné obory (CC05):**
- `lib/admin/cold/industry.ts` (čisté): `industryKey(raw, custom)` = `nameKey` (pomlčka, podtržítko a lomítko jako
  mezera, strop 80) a tabulka shodných názvů — vestavěná `BUILTIN_INDUSTRY_ALIASES` pro obory péče o tělo (R-168:
  kadeřnice → kadernictvi, barbershop/holičství → barber, …) a vlastní páry z `cold_industry_aliases`. Vlastní pár má
  přednost a smí mířit na vestavěný (nejvýš dva kroky). `validateAlias` odmítne prázdno, totéž a řetěz (na alias už
  něco odkazuje). Klíč počítá import (`analyze` v `import.ts`) i úprava firmy (`saveColdLead`) s vlastními páry.
- `lib/admin/cold/industry-aliases.ts`: `addIndustryAlias` v jedné dávce zapíše pár a přepíše `industry_key`
  u `cold_leads` a `cold_calls`; `removeIndustryAlias` pár smaže, firmám spočítá klíč znovu z `industry` a hovory srovná
  podle firmy. `loadSameIndustries` (jedna dávka `batchTolerant`) vrátí páry a názvy oborů k nabídce z `cold_leads`,
  `outreach_leads` a `outreach_calls`. Akce `app/cold-industry-actions.ts` (`requireAuth`, Zod), UI Importy › Stejné
  obory (`components/admin/cold/same-industries.tsx`, odpojení se Zpět = nové spojení).
- `lib/admin/cold/compare.ts` (čisté): metriky robota nad `outreach_calls` za stejné období — výsledek `čeká` se
  vynechá, dovoláno = vše kromě `nezvedl`/`záznamník`/`chyba` (jako `outreach-crm.ts`), úspěch = firmy se `SOUHLAS`
  (chce ukázku webu, **není to schůzka** — UI to píše), schůzky = `outreach_leads.meeting_at` u firem volaných v období.
  Obor robota `coalesce(outreach_calls.industry, outreach_leads.industry)` projde `industryKey` s vlastními páry;
  `compareWithAi` z toho a lidských oborů složí řádky (obor jen na jedné straně má druhou prázdnou).
- `loadColdOverview` jde přes `loadParts`: cold callingu (bez migrace 165 `available: false`), páry (bez 166 prázdné)
  a robot (jen SELECT, D-C8; bez tabulek `ai: null`) jedním požadavkem, 10 dotazů. Lidské klíče oborů projdou
  `canonicalIndustry` i při čtení (starší řádky). Filtr volajícího a seznamu platí jen pro lidskou stranu.
- UI `components/admin/cold/vs-ai.tsx` pod Přehledem (jen když robot v období volal): dvě karty dlaždic Vy / AI
  asistent a tabulka oborů se dvěma podíly (schůzka z dovolaných × souhlas z dovolaných).
- **Dnes:** `components/admin/cold/today-card.tsx` + `lib/admin/cold/today.ts` (`loadColdToday`, jedna dávka mimo
  dávku Dnes, vlastní `Suspense`): Zavolat znovu na dnešek a zmeškané (počet a tři nejbližší) a Proběhla schůzka?;
  bez obojího ani bez migrace 165 se neukáže.

**GDPR a retence (CC06, R-180, migrace 167):** výmaz na žádost (`eraseContact` v `lib/admin/contact-gdpr.ts`) pouští
v jedné dávce `admin_erase_cold_for_contact` a pak `admin_erase_contact`: firma z cold callingu se najde podle
`contact_id`, `client_lead_id` na Hovory kontaktu, telefonu a e-mailu kontaktu i sloučených, přičte se do souhrnu
(`cold_archive_leads`) a smaže celá i s hovory (i Nevolat). Pořadí je nutné: `admin_erase_contact` maže kontakt
a Hovory, vazby by zmizely. `exportContactData` má sekce `cold_calling_firmy` a `cold_calling_hovory` (bez `lead_before`).
Retence `purge_cold_retention()` běží v cronu `client-retention` (`purgeColdRetention`, výstup `cold`): Nezájem,
Vzdáno a Špatné číslo 12 měsíců od `greatest(last_call_at, meeting_outcome_at)` pryč, z Nevolat jen telefon
(`company = 'Smazaná firma'`, `anonymized_at`), import ho dál přeskočí. Souhrn `cold_stats_monthly` čte Přehled jen
za „Vše" jako samostatnou část dávky (`archiveQuery`, chybějící tabulka = bez souhrnu) a `withArchive` ho přičte
k celkům, trychtýři, oborům, seznamům, volajícím a mřížce; vývoj po týdnech ne. Firmy smazaných firem jsou u volajícího
podle vlastníka (`owner_caller_id`), hovory podle volajícího hovoru. Testy `cold-gdpr`, `admin-gdpr-kontakt`.

**Výkon, denní cíl a motivace (CC07–CC08, R-184, migrace 171):** plán oddíl 15. Úspěch = domluvená schůzka.
- `lib/admin/cold/progress.ts` (čisté): skupiny výsledků `bucketOf` (Ano = Schůzka, Ne = Nezájem a Nevolat,
  Nedovoláno = Nezvedl a Špatné číslo, Rozjednané = Warm a Zavolat znovu), dny (Europe/Prague), série pracovních dnů
  se splněným cílem (víkend a svátek z `czechHolidays` ji nepřeruší, dnešek až po skončení), skóre Dnes / Týden / Měsíc
  proti předchozímu stejně dlouhému úseku do téže hodiny, rekordy, 16 milníků, tabulka měsíců, kalendář 16 týdnů,
  odhad „schůzka zhruba za N hovorů" a `celebrationFor(před, po)` (nejvýš jedna hláška). Prahy v `PROGRESS`.
- `lib/admin/cold/progress-load.ts`: pět souhrnných dotazů za celou historii (dny hovorů, hodiny 70 dní, dny schůzek,
  proběhlých a klientů, hodiny schůzek, volající s cílem přes `to_jsonb` — bez migrace 171 cíl 30). Jako část dávky
  Přehledu (`loadParts`, pořád jedno kolo, 15/16 dotazů) i samostatně `loadColdSnapshots` pro volací režim.
- `lib/admin/cold/insights.ts` (věty z pravidel, jen nad prahem dat), `analysis-prompt.ts` (zadání „Zkopírovat rozbor
  pro Claude" jen z čísel; názvy oborů a seznamů přes `cleanForPrompt`), `goal.ts` + `setColdDailyGoalAction`
  (`requireAuth`, Zod 1–500, toast se Zpět).
- UI `components/admin/cold/progress/`: `progress-section.tsx` (horní blok Přehledu: skóre, série a rekordy, graf
  30 dní s čarou cíle, kalendář dní, co z čísel plyne, rozpad výsledků, měsíce, milníky), `today-strip.tsx` (pruh
  v hlavičce volacího režimu a na kartě Dnes), `goal-tiles.tsx`, `goal-editor.tsx`, `copy-prompt.tsx`. Volací režim
  porovná snímek před a po `router.refresh()` a ukáže oslavu 8 s v pruhu (`aria-live`), ne toastem. Karta na Dnes
  se ukáže i jen s firmami ve frontě. Test `cold-progress` (29).

## Warm Calls (R-219)

`/dashboard/warm-calls` (Marketing, za Cold calling): lidé, se kterými už někdo mluvil. Pohledy v adrese: Lidé (výchozí,
`?seznam=<id>|bez`, `?stav=uspech|uzavreni`, panel `?clovek=<id>`), Volat (`?pohled=volat`), Přehled (`?pohled=prehled`).

- **Jeden člověk = jeden řádek v Hovorech.** Jméno, telefon, e-mail, poznámka a termín dalšího hovoru jsou jen v `client_leads`,
  takže přesun v Hovorech nebo v kalendáři posune i frontu. `warm_leads` drží seznam, stav a schůzku, `warm_calls` hovory.
- `lib/admin/warm/model.ts` (čisté: stavy, `warmTransition` nad `coldTransition`, výpočty přehledu), `people.ts` (fronta, výpis,
  detail; historie skládá `warm_calls` i `cold_calls`), `calls.ts` (`recordWarmCall`, `undoWarmCall` 15 minut a jen poslední hovor, háčky
  schůzek a převodu na zakázku), `manage.ts` (seznamy, přidání, odebrání), `overview.ts` (`coldMetrics` nad warm hovory a srovnání).
- **Zařazení:** výsledek Warm call v cold callingu ve stejné dávce jako řádek Hovorů (`enrollFromColdCall`, `warmListId`), ručně, z rozbaleného
  řádku Hovorů nebo hromadně všichni se zájmem a telefonem. Klient a člověk s domluvenou schůzkou se hromadně nepřidá.
- **Hovor:** Nezvedl znovu za 2 pracovní dny v 9:00; Nezájem, Nemá cenu volat a Nevolat dají v Hovorech Ztracen a stejný stav firmě
  v cold callingu. Obyčejný termín v kalendáři se posune nebo smaže, domluvenou schůzku s Meetem výsledek hovoru nemění (jen Nezvedl projde).
- **Schůzka** jde službou schůzek (kontext a zdroj `warm`), Zpět schůzky vrátí i hovor. „Proběhla?“ zapsaná tady nebo v cold callingu platí
  v obou podle `meeting_event_id`.
- Bez migrace 213 sekce ukáže, že čeká na nastavení, a cold calling zapisuje Warm call jen do Hovorů jako dřív.
- Test `lib/__tests__/warm-calls.test.ts`.

## Ranní přehled (RP01, R-190)

- **Co:** v 7:00 Praha e-mail Kryštofovi (`ADMIN_EMAIL`) a blok „Ranní přehled“ nahoře na Dnes. Sekce v pevném pořadí: Schůzky dnes, Komu dnes volat (horké nabídky, Hovory s příští akcí do dneška nejvýš 14 dní zpět, cold calling Zavolat znovu), Nabídky bez reakce (3. a 7. den), Peníze (koncepty, po splatnosti, splatné dnes), Požadavky klientů, Cold calling včera.
- **Kód:** `lib/admin/briefing/model.ts` (čisté funkce, pravidla horké a tiché nabídky, předmět, `todayExtras`), `load.ts` (`briefingParts` = jedno kolo přes `loadParts`, `loadBriefingSettings`, `saveBriefingSettings`), `email.ts` (HTML a text bez telefonů a e-mailů klientů), `send.ts` (`sendMorningBriefing`: příjemce → 7:00 → vypínač → zábor `cron_runs` `morning-brief` → prázdný den nic → odeslání; selhání zábor uvolní). Route `app/api/cron/ranni-prehled`, blok `components/admin/today/briefing-card.tsx` (v `Suspense`, Dnes nezdrží), vypínač `components/admin/briefing-settings-card.tsx` + `app/briefing-actions.ts`.
- **Na Dnes** se neopakuje, co Dnes má jinde: jen počty s odkazy a řádky nabídek, konceptů, dnes splatných faktur a včerejšího cold callingu.
- **Spouštěč:** pg_cron `zakaziq-ranni-prehled`, návod v `docs/admin/RANNI-PREHLED-PLAN.md` oddíl 12.

## Podklady ke schůzce (RP02, R-191)

- **Co:** ke schůzce s Meetem a kontaktem na jednom místě: kdo to je, na co se zeptat, zakázky a peníze, nabídky, rozbor firmy, minulé schůzky se shrnutím, požadavky a historie (Hovory, poznámky, cold calling). Sbalená sekce **Podklady** v panelu schůzky (načte se až po rozbalení), stránka `/dashboard/schuzky/[id]/podklady` (telefon, tisk bez kostry adminu) a e-mail adminovi hodinu předem.
- **Kód:** `lib/admin/meetings/prep.ts` (`loadMeetingPrep`, jedno kolo přes `loadParts`, „rodina" kontaktu = kořen sloučených a všechno do něj sloučené), `prep-model.ts` (typy, `prepQuestions` podle D-RP6 bez AI: faktura po splatnosti, nabídka neotevřená nebo bez výběru, chybí rozbor, rozpočet nebo web; pak otevřené body z minulé schůzky a otázky z rozboru; nejvýš 8), `prep-email.ts`, `prep-send.ts` (`sendDuePrepEmails` v minutovém spouštěči, zábor `calendar_events.prep_sent_for`, vypínač `admin_settings.briefing.prep`). UI `components/admin/meetings/{prep-view,prep-section}.tsx`, akce `getMeetingPrep` v `app/meeting-actions.ts`, tisk `components/admin/print-button.tsx` a `print:` třídy v `admin-shell.tsx`.
- **E-maily v historii:** obecný záznam odeslaných e-mailů kontaktu neexistuje (`email_deliveries` nese jen stav bez příjemce), podklady proto ukazují jen e-maily faktur se stavem doručení.

## Reklamy (R-206, RK01)

Sekce `/dashboard/reklamy` (menu Marketing) čte reklamy z Mety, **nic v Metě nemění** (D-R4). Plán `docs/admin/REKLAMY-PLAN.md`.

- **Data:** migrace 188 — `ads_accounts` (vlastní / klient, `is_demo`), `ads_campaigns`, `ads_adsets`, `ads_ads` (`settings_hash`, `removed_at`), `ads_insights_daily` (jeden řádek na úroveň, položku a den; peníze v měně účtu), pro další sezení `ads_attributions`, `ads_changes`, `ads_learnings`, `ads_reviews`, `ads_recommendations`, `ads_alerts` a `admin_settings.ads_settings`. Jen `admin_app`.
- **Zdroj dat:** rozhraní `AdsSource` (`lib/admin/ads/source.ts`); do RK05 jen `DemoAdsSource` (`demo-source.ts`, deterministická vymyšlená data, na Vercel Production se nenačte). Od RK05 i `MetaApiSource` (níž). Synchronizace `syncAdsAccount` (`sync.ts`) uloží celý snímek jednou transakcí, přepíše posledních 28 dní a chybu zdroje uloží bez tokenů.
- **Výpočty** `lib/admin/ads/metrics.ts` (celek účtu jen z řádků kampaní, dosah a frekvence se přes dny nesčítají, dělení nulou = `null`), popisky a období `model.ts`, načítání obrazovek jedním požadavkem `load.ts`.
- **Obrazovky** `components/admin/ads/`: Přehled (čísla se změnou, útrata po dnech, trychtýř zobrazení → prokliky → leady, kampaně v období) a Kampaně (strom kampaň → sada → reklama); detail v panelu přes `?polozka=campaign:<id>` s odkazem do Ads Manageru. Akce `app/ads-actions.ts`: načíst a smazat ukázková data, synchronizovat.
- **Testy:** `lib/__tests__/ads-metrics.test.ts`, `lib/__tests__/ads-sync.test.ts` (PGlite s migrací 188).

### Reklamy — leady a galerie (RK02)

- **Leady z reklam** `lib/admin/ads/crm.ts`: jeden řádek na lead z `ads_attributions` za období (pražský den), u víc přiřazení jednoho člověka (kořen `contacts.merged_into`) platí poslední. Schůzka = událost v kalendáři u kontaktu, hosta, řádku Hovorů nebo poptávky (ne blokace ani telefonát), klient = zakázka (ne osobní, ne nepotvrzená poptávka), tržby = zaplacené vystavené faktury bez storna v CZK do 12 měsíců. Stav: Nový, V Hovorech, Schůzka, Zakázka, Zaplaceno, Ztracený.
- **Nepřiřazené poptávky** (`unassignedQuery`): poptávky z webů (`projects.source` ≠ manual, i potvrzené) a kontakty se zdrojem `web` z období bez přiřazení. Ruční přiřazení ke kampani `lib/admin/ads/attributions.ts` (čas leadu = vznik poptávky nebo kontaktu), Zpět, zrušení jen ručního se Zpět; akce v `app/ads-actions.ts`.
- **Galerie** `lib/admin/ads/creatives.ts` + `components/admin/ads/creatives.tsx`: značky Nejlepší (cena za klienta při ≥ 3 klientech u dvou reklam, jinak cena za výsledek stejného typu při ≥ 5 výsledcích), Unavená (CTR −30 % za 7 dní), Málo dat; řazení `?razeni=cena|klient|utrata`.
- **Přehled** má leady, schůzky, klienty a tržby z CRM se změnou, trychtýř až ke klientům a návratnost (jen CZK). Dávky obrazovek jdou přes `adsBatch`: chybí-li starší databázi sloupec CRM, vypne se jen ten dotaz.
- **Testy:** `lib/__tests__/ads-leads.test.ts` (PGlite, minimální schéma CRM `lib/__tests__/helpers/ads-crm-schema.ts`), `ads-creatives.test.ts`.

### Reklamy — Marketing API Mety (RK05)

- **Zdroj** `lib/admin/ads/meta-source.ts` (`MetaApiSource`): Graph API `META_GRAPH_VERSION` (`meta-config.ts`, jedna konstanta), token v hlavičce, `appsecret_proof`, stránkování (`paging.next` jen na graph.facebook.com, bez tokenu), dvě další zkoušky při limitech Mety, kód 190 = `MetaApiError.auth`. Rozpočty z nejmenších jednotek měny na hlavní (`metaBudget`), výsledek podle cíle optimalizace sady (`metaResultType`), leady z `actions` (`lead`, `onsite_conversion.lead_grouped`, `offsite_conversion.fb_pixel_lead`), insights úroveň po úrovni s `time_increment=1`, větší náhled kreativy jedním dotazem `?ids=` (600 px), frekvence za 7 dní zvlášť (`fetchRecentFrequency`, uloží se do `ads_ads.raw.frequency7d`; Unavená = pokles CTR a frekvence > 3,5).
- **Synchronizace** `lib/admin/ads/meta-sync.ts`: `syncMetaAccounts` pro aktivní účty bez `is_demo`, nový účet 120 dní historie, jinak 28; zábor `cron_runs` `ads-sync` (55 min, tlačítko 1 min). Spouští ji `after()` v `/api/cron/meeting-reminders` (rozpočet 35 s) a Synchronizovat teď.
- **Útrata do Nákladů** `recordAdsMonthlyCosts`: za vlastní účet (`owner = 'self'`, CZK/EUR) a ukončený měsíc od připojení účtu (od 3. dne dalšího měsíce) jednorázový náklad „Reklama Meta — {měsíc}" v kategorii Obecné a výdaj; zapsané měsíce v `admin_settings.ads_settings.costs_recorded` (smazaný náklad se nevrátí). Bez migrace.
- **Nastavení › Účty** (`?pohled=nastaveni`, `lib/admin/ads/accounts.ts`, `components/admin/ads/{settings,account-controls}.tsx`): účty z `/me/adaccounts`, Připojit (jen účet, který Meta vrátí) hned stáhne historii, Odpojit (`active = false`, čísla zůstanou) se Zpět, Čí je účet (moje podnikání / klient). Bez tokenu věta, že připojení čeká na nastavení.
- **Náhledy** přes `GET /api/ads/nahled/<uuid>` (`lib/admin/ads/preview.ts`): admin, jen adresa uložená u reklamy na `*.fbcdn.net`/`*.cdninstagram.com`, bez přesměrování, 5 MB, jen obrázky; komponenty berou `adsPreviewSrc` (`model.ts`). CSP beze změny (DECISIONS #097).
- **Testy:** `lib/__tests__/ads-meta-source.test.ts` (podvržená Graph API `helpers/fake-meta-graph.ts`, tvar podle skutečného účtu), `ads-meta-sync.test.ts` (PGlite: připojení, zábor, token, Náklady, náhled).



### Reklamy — rozbory od AI (RK04)

- **Pohled Rozbory** (`?pohled=rozbory`, `components/admin/ads/{analyses,analyses-controls}.tsx`): Zkopírovat podklady pro Claude (kontext za vybrané období), Vložit rozbor (text z Claude Code, doporučení z posledního bloku ```json), „Co o vás AI ví" (`admin_settings.ads_settings.aiContext`, max. 4 000 znaků, ostatní klíče zůstávají), rozbory od nejnovějšího s doporučeními: Udělám to / Později / Zamítnout s důvodem, u přijatého Hotovo a Vrátit mezi návrhy, vše se Zpět; Smazat rozbor se Zpět (obnoví i stavy doporučení). Text od AI jen jako text.
- **Formát** `lib/admin/ads/analysis-format.ts` (čisté funkce): `parsePastedReview`, `parseRecommendations` (Zod, nejvýš 12, vadné se vynechá), značky položek `kampan:<id>`, `sada:<id>`, `reklama:<id>`, `ucet` (`targetTag`, `parseTargetTag`), zadání `REVIEW_TASK` a tvar `REVIEW_FORMAT` (sdílí kontext i skill), `cloudReviewSchema`.
- **Kontext** `lib/admin/ads/context.ts`: `loadAdsContext(accountId, { period, includeDemo })` jedním požadavkem → Markdown (cíle a kontext podnikání, souhrn účtu proti minulému období a posledních 7 dní, kampaně → sady → reklamy s čísly, publikem a texty, CRM po položkách jen jako počty, deník 90 dní, poznatky, doporučení 120 dní se zamítnutými důvody, tvar odpovědi) a otisk `hash` (16 hex). Bez jmen, e-mailů a telefonů.
- **Uložení** `lib/admin/ads/analyses.ts`: `saveAdsReview` (položka `tyka_se` musí v účtu existovat, jinak se zahodí; stejný otisk od úlohy do 2 dnů = původní rozbor), `decideRecommendation` + `undoDecision`, `deleteAdsReview` + `restoreAdsReview`, `saveAdsAiContext`, `loadAdsAnalyses`. **Provedeno** se nezapisuje: `REC_STATUS_SQL` ukáže přijaté doporučení jako `done`, jakmile `ads_changes` (deník RK03) má změnu té položky po rozhodnutí. Tabulky `ads_reviews`, `ads_recommendations` z migrace 188, bez nové migrace.
- **Cloudová úloha** (skill `.claude/skills/zakaziq-rozbor-reklam`): `GET /api/public/reklamy/kontext?dni=7|30|90[&ucet=]` a `POST /api/public/reklamy/rozbory` (`{ ucet, obdobi_od, obdobi_do, otisk?, souhrn, doporuceni }`), obojí `Bearer ADS_REVIEW_API_KEY`, limit 10/min, tělo 128 kB; ukázkový účet úloha nedostane. Akce `app/ads-analysis-actions.ts`. DECISIONS #098.
- **Testy:** `lib/__tests__/ads-analyses.test.ts` (formát, kontext bez jmen, uložení a neznámá položka, rozhodnutí a Zpět, Provedeno z deníku, smazání a obnovení, kontext podnikání, routy).
### Reklamy — leady z formulářů Mety a značky z odkazu (RK06)

- **Formuláře Mety** `lib/admin/ads/lead-ads.ts`: `handleLeadgenWebhook` (podpis `X-Hub-Signature-256`, jen `leadgen_id`), `ingestMetaLead` (kontakt `ensureContact` se zdrojem `reklama` a `fillMissing: false`, řádek v Hovorech „warm" s úkolem „Zavolat — lead z reklamy", přiřazení `source = 'lead_form'`; jedním příkazem a jednou podle `external_lead_id`), `notifyAdsLead` (typ `ads_lead`), `pullRecentMetaLeads` (pojistka v `syncMetaAccounts`, leady reklam s leady za 3 dny). Route `app/api/public/reklamy/meta-leady/route.ts` (GET ověření `META_WEBHOOK_VERIFY_TOKEN`, POST; chyba 500 = Meta zopakuje). Zdroj `MetaApiSource.fetchLead`, `fetchAdLeads`, `mapMetaLead`. DECISIONS #099.
- **Značky z odkazu** `lib/admin/ads/tracking.ts` (čisté: `ADS_URL_TAGS`, `adsTrackingFrom`, `urlTagsState`) a `lead-intake.ts` (`recordWebLeadAttribution` v `after()` příjmu poptávek `lib/web-leads.ts` po kontaktu; `attributionBackfillQueries` v dávce synchronizace doplní účet a cestu podle ID reklamy). Nepovinná pole kontraktu `types/ads-tracking.ts` ve `types/{web-lead,booking}.ts`.
- **Obrazovky:** Nastavení › Odkud se berou leady (`lib/admin/ads/lead-sources.ts`, `components/admin/ads/{lead-sources,copy-text}.tsx`), řádek Značky v panelu reklamy, karta kontaktu › Reklama (`lib/admin/ads/contact-ad.ts`, `components/admin/ads/contact-ad.tsx`, ruční přiřazení přes `AssignLeadForm`).
- **GDPR:** `eraseContact` smaže `ads_attributions` kontaktu (i přes Hovory a poptávky podle e-mailu a telefonu) ve stejné transakci, bez migrace 188 krok vynechá; export sekce `reklamy`.
- **Testy:** `lib/__tests__/ads-lead-intake.test.ts` (20), `admin-gdpr-kontakt.test.ts` (přiřazení ve výmazu a exportu).

### Reklamy — deník, poznatky, upozornění (RK03)

- **Deník** `lib/admin/ads/journal.ts` (čistý rozdíl), `journal-store.ts` (snímek před synchronizací a zápis do stejné transakce, `review_due` +7 dní, spárování s přijatým doporučením → `done`), `review.ts` (návrh výsledku po týdnu). Ruční záznam, Proč a Co čekám, potvrzení výsledku se Zpět, poznatky a archiv: `lib/admin/ads/manage.ts`, akce v `app/ads-actions.ts`. Pohled `?pohled=denik`, `components/admin/ads/journal.tsx`.
- **Upozornění** `lib/admin/ads/alerts.ts` (pravidla) a `alerts-store.ts`: `refreshAdsAlerts` po každé úspěšné synchronizaci (nová, obnova čísel, vyřešení, skryté se 7 dní neopakuje, posun vyhodnocení), `recordAdsSyncFailure` při chybě zdroje. Odznak v menu `adsAlerts` (`alerts-count.ts`, i účty přes 26 h bez synchronizace), karta na Přehledu a `AdsTodayCard` na Dnes (`journal-load.ts → loadAdsToday`, bez práce se nekreslí).
- **Nastavení** `?pohled=nastaveni`: cíle a vypínače upozornění v `admin_settings.ads_settings` (`settings.ts`, ukládá se sloučením, ostatní klíče zůstanou).
- **Kampaně a panel** mají leady, klienty a cenu za klienta z CRM; panel i změny z deníku k položce.
- **Testy:** `ads-journal.test.ts` (PGlite: deník ze synchronizace, upozornění, obrazovky), `ads-journal-rules.test.ts` (pravidla).

### Reklamy — klienti a Conversions API (RK07)

- **Data:** migrace 189 — `ads_client_reports` (účet × měsíc, `status` draft/published, zmrazený snímek `data`, `note` do 2 000 znaků, `activity_id` zprávy v `project_activity`), `ads_capi_sent` (`event_id` posílané události, pokusy a chyba bez tokenu; žádné osobní údaje), funkce `portal.ads_reports(member)` (SECURITY DEFINER, zveřejněné zprávy zakázek klienta, posledních 12). Tabulky jen `admin_app`, funkce `portal_app`.
- **Účet klienta:** u účtu s „Čí je účet: Klient" výběr zakázky (`setAdsAccountClient` v `lib/admin/ads/client-reports.ts`, kontakt převezme ze zakázky; osobní projekt ani ukázkový účet ne). Klientský účet nejde do Nákladů ani do Conversions API.
- **Zpráva:** model `lib/admin/ads/client-report-model.ts` (čisté: součty, měsíce, věty bez zkratek, srovnání od 20 kliknutí, poptávky z webu přes KP17 s větou, že nejsou jen z reklam), `client-reports.ts` (`loadClientReportsScreen`, `saveClientReportNote`, `publishClientReport` jednou dávkou se zprávou v „Co se dělo" klienta, `unpublishClientReport` = zpět na koncept a smazání zprávy, `reportsDueQuery` pro Dnes od 3. dne měsíce). Pohled `?pohled=klienti` (`components/admin/ads/{client-reports,client-report-controls}.tsx`), sdílená prezentace `components/client-ads/ads-report.tsx` (admin i prostor). V prostoru část Reklamy v detailu projektu (`lib/portal/ads-reports.ts`, `components/portal/ads-reports.tsx`).
- **Conversions API** `lib/admin/ads/capi.ts`: jen vlastní účty, Lead (ne u formulářů Mety), Schedule a Purchase (CZK) do 7 dní, e-mail a telefon jako SHA-256, `fbc` z `fbclid`, `lead_id` u formulářů, `event_id` pro odstranění dvojic. Vypnuté, dokud ho Kryštof nezapne v Nastavení s potvrzením zásad ochrany údajů (`ads_settings.capi`); odesílá `syncMetaAccounts` po synchronizaci, token v těle požadavku, chyba bez tokenu. Env `META_CAPI_DATASET_ID`, `META_CAPI_TOKEN`, `META_CAPI_TEST_CODE`. DECISIONS #100.
- **Testy:** `lib/__tests__/ads-klienti.test.ts` (17: model, migrace dvakrát, účet klienta, zveřejnění a Zpět, oddělení klientů jako `portal_app`, Dnes, události a odeslání s podvrženou Metou).

## Správa webů (R-210, SW01; hlídání R-211, SW02; zprávy R-213, SW04)

- **Co to je:** weby, o které se Kryštof stará, jako vlastní záznam (ne stav zakázky). Menu Práce › Správa (`/dashboard/sprava`), detail `/dashboard/sprava/[id]` se záložkami Přehled, Deník prací a Platby (`?tab=`), nový web `/dashboard/sprava/novy` (`?zakazka=` = Převést do správy s předvyplněním, `?kontakt=` z karty kontaktu). Karta Weby ve správě je na kontaktu i u zakázky (`components/admin/sites/sites-card.tsx`).
- **Data:** migrace 192 — `managed_sites` (kontakt povinný s ON DELETE CASCADE, zakázka, nabídka a pravidelná faktura volitelné; `url` https a `domain` bez „www.“, chybět smí jen u `pending`; stavy `pending|active|paused|ended`; tarif `monthly_price`, `billing` `monthly|yearly`, `included_minutes` 60, `included_articles` 4; jedna živá doména díky unikátnímu indexu, jeden web na nabídku) a `site_work_log` (druh `edit|article|update|backup|other`, minuty, `visible_to_client`). Jen `admin_app`.
- **Kód:** `lib/admin/sites/model.ts` (stavy, adresa `normalizeSiteUrl`, tarif `monthUsage`, Zod), `queries.ts` (výpis a detail jednou dávkou, `sitesFor`, `loadSitePrefill`), `service.ts` (založení, stav se Zpět, deník, pravidelná faktura `createSiteRecurring`, web z nabídky `ensurePendingSiteFromOffer` volaný z `acceptOfferToProject`), akce `app/sites-actions.ts`, vykreslení `components/admin/sites/`.
- **Pravidelná faktura:** běží jen u webu ve správě; pozastavení a ukončení ji vypne, Zpět vrátí. Roční vzniká jednou za rok v měsíci začátku správy (12 × měsíční cena, poznámka „Za rok od …“). Změna tarifu přepíše položku a interval, odběratel a e-mail zůstávají (upravují se v Pravidelných fakturách; formulář tam interval neposílá a nemění).
- **GDPR:** výmaz kontaktu smaže weby a deník kaskádou, předtím pravidelnou fakturu webu a její neodeslané koncepty (`lib/admin/contact-gdpr.ts`); export má sekce `weby_ve_sprave` a `denik_spravy`.
- **Hlídání (SW02, migrace 193):** `lib/admin/sites/checks.ts` — dostupnost HEAD (při 405/501 GET), běží = 2xx/3xx, přesměrování se nesleduje; adresu nejdřív ověří `assertPublicHttpsUrl` (`lib/project-media/url-guard.ts`, odmítne localhost a vnitřní IP i po DNS) a `https.request` se spojí jen s ověřenou IP (pinning přes `lookup`, SNI podle názvu), limit 10 s; konec certifikátu z TLS spojení, konec domény z RDAP (`.cz` rdap.nic.cz, jinak IANA bootstrap s mezipamětí 24 h). `monitor.ts` — `runSiteChecks` vybere aktivní weby nekontrolované 10+ min, 5 souběžně, zapisuje `site_checks` a stav v `managed_sites`; po 2 neúspěších `site_incidents` (jeden otevřený na web), zvonek `site_down` a SMS na `ADMIN_PHONE` (jen se zapnutým `monitor_sms`, nejvýš 1 na web a pražský den); úspěch výpadek uzavře a pošle `site_up`; `site_expiry` 30 a 7 dní předem, každá úroveň jednou (`ssl_warned`, `domain_warned`). Retence 13 měsíců v cronu `client-retention`. UI: štítek Výpadek / SSL / Doména ve výpisu, karta Hlídání v detailu (SMS přepínač, posledních 10 výpadků), karta Weby ve správě na Dnes jen když něco nejde nebo končí do 7 dní.
- **PageSpeed a grafy (SW03, R-212):** `checkPageSpeed` volá PageSpeed Insights (telefon i počítač souběžně, 40 s) s `PAGESPEED_API_KEY`; hlídací běh změří nejvýš jeden web, kterému propadl `last_pagespeed.nextAt` (zábor `FOR UPDATE SKIP LOCKED`), po úspěchu za týden, po chybě za den s předchozími čísly. Bez klíče nic. Detail › Přehled: Dostupnost (30/90 dní, % z kontrol, sloupec na pražský den), Rychlost (skóre, LCP, CLS, INP, graf 12 týdnů), Poptávky z webu (`project_web_events` přes zakázku webu, jako KP17). Čtení v témže kole jako detail (`getSite`).
- **Měsíční zpráva (SW04, R-213, migrace 194):** `site_reports` (web × měsíc `YYYY-MM`, `draft|sent`, zmrazený snímek `data`, úvod do 2 000 znaků, po odeslání `token_hash` SHA-256, `sent_at`, `sent_to`). Denní cron `send-reminders` založí `prepareMonthlyReports` koncept za minulý měsíc u aktivních webů s adresou (jednou, `ON CONFLICT DO NOTHING`) a pošle zvonek `site_report`. Čísla počítá `computeReportData` (pražský měsíc: dostupnost z `site_checks`, výpady, SSL a doména, PageSpeed, deník viditelný klientovi, tarif, poptávky z webu přes KP17); „Načíst čísla znovu" jde jen u konceptu. Detail › Zprávy (`components/admin/sites/reports-panel.tsx`): úvod, náhled, **Poslat klientovi** (fronta odkladu `site_report_send`, Zpět 15 s, adresát `report_email` webu, jinak e-mail kontaktu), výpis Správa má „Poslat všechny připravené" (jen koncepty s adresátem), Dnes počet čekajících. `sendReportNow` přepne koncept na odeslaný s novým tokenem a pošle osobní dopis `sendPlainEmailWithId` (ne `sendBrandedEmail` z plánu: jde od Kryštofa jako u smluv); selhání e-mailu vrátí koncept. Odkaz `/zprava/<token>` (`app/zprava/[token]/page.tsx`, 32 B base64url, v DB jen otisk, noindex v `next.config.mjs` i meta, `no-referrer`, 404 u neznámého tokenu nebo ukončené správy). Zobrazení sdílí `components/sites/site-report-view.tsx` (admin náhled, odkaz, prostor). Kód `lib/admin/sites/{reports,report-model,report-token}.ts`.
- **Web v klientském prostoru (SW04):** `portal.managed_sites_for(member)` (stav, výpadek, poslední kontrola, dostupnost za měsíc; jen aktivní a pozastavené přes `portal.projects`) a `portal.site_reports_for(member)` (jen odeslané, nejvýš 24 na web), obě SECURITY DEFINER, jen EXECUTE pro `portal_app`. `/klient/sprava` (karta Web běží / nejde / pozastavená, poslední zpráva a starší v rozbalení), položka Web v menu prostoru jen když klient web ve správě má (`lib/portal/managed-sites.ts`, `components/portal/site-status.tsx`). Výmaz kontaktu smaže zprávy kaskádou, export má sekci `zpravy_o_webu` (bez otisku tokenu). Test `lib/__tests__/sprava-zpravy.test.ts` (10).
- **Spouštěč (zaregistrovaný 2026-12-22, `PAGESPEED_API_KEY` zatím chybí):** klíč do Klíčenky `zakaziq-site-checks-secret`, Vercel Production `SITE_CHECKS_SECRET` a `PAGESPEED_API_KEY`, migrace 192, 193 a 194 na produkci, Supabase Vault `zakaziq_site_checks_secret` se stejnou hodnotou, pak v SQL editoru `select cron.schedule('zakaziq-sprava-kontrola', '*/15 * * * *', $$ select net.http_post(url := 'https://www.zakaziq.cz/api/cron/sprava-kontrola', headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'zakaziq_site_checks_secret'), 'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 60000); $$);`. Ověřit v `cron.job_run_details` a `net._http_response` (200, `ready: true`). Návrat `select cron.unschedule('zakaziq-sprava-kontrola');`.
- **Dál:** `PAGESPEED_API_KEY` a ostrý průchod (SW05); plán `docs/admin/SPRAVA-WEBU-PLAN.md`.

## Tým (R-214, TM01–TM10)

- **Co to je:** lidé, kteří pro VIZEON dělají weby. Mají vlastní prostor `/tym` (od TM02), admin je jen spravuje. Menu Práce › Tým (`/dashboard/tym`): Pozvat člověka (jméno, e-mail), seznam lidí se stavem Pozvaný / Aktivní / Vypnutý, počtem rozpracovaných zakázek a NDA (D-T16, jen připomínka „Bez NDA"), Vypnout / Zapnout se Zpět. V detailu zakázky karta **Tým** (`components/admin/team/project-team-card.tsx`, vlastní dotaz v Suspense): kdo zakázku dělá, Přidělit / Přeřadit se Zpět (jeden člověk na zakázku, D-T8).
- **Data:** migrace 195 — schéma `team`: `members` (e-mail malými písmeny a unikátní, `auth_user_id` po uplatnění pozvánky, stav `invited|active|disabled`, `nda_on`), `invites` (HMAC kódu, e-mail, 7 dní, `used_at`, `revoked_at`), `assignments` (historie přidělení, kdo a kdy), `audit` (akce člověka z týmu, zapisuje jen `team.log` a `redeem_invite`, admin jen čte); `public.projects.team_member_id` (FK `ON DELETE SET NULL`). RLS na všech tabulkách `team`, politika `admin_all` jen pro `admin_app`; práva pro `admin_app` dává sama migrace.
- **Přístup člověka z týmu:** role `team_app` (`DATABASE_URL_TEAM`, `scripts/team-create-role.js`, `scripts/team-grants.sql`) smí jen funkce `team.current_member`, `member_lookup`, `redeem_invite`, `me`, `my_projects`, `project`, `log`. Člověk z `app.member_id` (`lib/team/db.ts` → `teamDb({ memberId })`); funkce vrací jen aktivnímu člověku a jen přidělené zakázky, bez peněz (D-T2). Vypnutí a přeřazení platí hned (D-T11). DECISIONS #105.
- **Pozvánka:** `lib/team/invite.ts` (kód `zt_…`, HMAC s `TEAM_INVITE_PEPPER`, odkaz `/tym/pozvanka/<kód>`), `lib/admin/team/service.ts` (`inviteTeamMember` založí člověka nebo použije čekajícího pozvaného a zruší jeho starší pozvánky; aktivního, vypnutého ani `ADMIN_EMAIL` nepozve), e-mail `lib/admin/team/invite-email.ts` z krystof@vizeon.cz přes frontu odkladu `team_invite` (13 s, Zpět v toastu 10 s; `undoTeamInvite` zruší záměr, pozvánku a nově založeného člověka). Bez `VIZEON_RESEND_API_KEY` ukáže formulář odkaz ke zkopírování. Neodeslaná pozvánka = zvonek `team_invite_failed`. Hook registrace pustí účet s `zakaziq_team_invite` jen na e-mail platné pozvánky (`teamInviteEmailByHash`).
- **Kód:** `lib/admin/team/{model,service,invite-email}.ts`, akce `app/team-actions.ts`, stránka `app/dashboard/tym/page.tsx`, komponenty `components/admin/team/`. Test `lib/__tests__/tym-oddeleni.test.ts` (19, PGlite).
- **Prostor `/tym` (TM02, DECISIONS #106):** přihlášení `/tym/prihlaseni` (e-mail, heslo), pozvánka `/tym/pozvanka/<kód>` (nastavení hesla, účet přes hook s `zakaziq_team_invite`, pak `team.redeem_invite`), zapomenuté heslo `/tym/zapomenute-heslo` → odkaz `/tym/auth/potvrzeni` → `/tym/nove-heslo`, ověřovací aplikace `/tym/overeni` (při prvním přihlášení zapnutí s QR, pak kód; povinná, D-T10), bez členství `/tym/bez-pristupu`. Akce `app/tym/actions.ts`, formuláře `components/team/auth-forms.tsx`, limity `lib/team/auth-limits.ts`. `lib/team/context.ts`: `requireTeam()` v každé stránce (session ≤ 12 h, ne admin, aktivní člověk podle `member_lookup`, `aal2`), `getTeamContext()` v akcích a API. Cesty a rozhodnutí proxy `lib/team/paths.ts` (`teamProxyDecision`): `/tym` bez session na přihlášení, admin na `/dashboard`, účet se značkou `app_metadata.zakaziq_team` (`lib/team/marker.ts`, nastaví `lib/supabase/team-marker.ts` klíčem service role po uplatnění pozvánky) z `/klient` a `/w` zpět do `/tym`, `/api/ws` 403. Kostra `components/team/team-shell.tsx` (tmavý panel, na telefonu spodní lišta; jen Přehled, Zakázky, Profil, R-043). Stránky `app/tym/{page,zakazky,zakazky/[id],profil}`, data `lib/team/projects.ts`, detail `components/team/project-detail.tsx`, profil `components/team/profile-forms.tsx` + `app/tym/profil/actions.ts`. Soubory `/api/tym/dokumenty/[id]`, `/api/tym/media/[id]`, `/api/tym/foto` (GET, POST do 2 MB, DELETE; cesta `tym/<id>/foto-…` v bucketu `chat-prilohy`).
- **Migrace 196:** `team.members.photo_path`, `photo_mime` (CHECK tvaru cesty); funkce `team.update_profile`, `set_photo`, `my_photo`, `project_phases`, `project_work_items`, `project_media`, `project_documents` (jen `dokument` a `podklad`, viditelné; smlouvy ne), `document_file` (zapíše `document.download` do `team.audit`), `media_file`; nové tvary `me`, `my_projects` (+ rozpracovaná etapa a termín), `project` (stav `paid` → `done`). Vnitřní `team.owns_project` `team_app` nemá. Tabulky jiných migrací se čtou v plpgsql (`EXECUTE … USING`), migrace projde i bez nich. Práva `scripts/team-grants.sql`. Testy `tym-zakazky` (10), `tym-pristup` (17).
- **Chat s klientem (TM03, migrace 197, DECISIONS #107):** člověk z týmu píše do téhož vlákna jako Kryštof (`portal.messages`), pisatel `team` + `team_member_id`, `author_name` = jméno v chatu (jinak jméno) v době odeslání. Strana `team` v `portal.thread_state` (+ `team_member_id`; jiný člověk po přeřazení začíná „nic nepřečteno"), u strany `admin` `unanswered_notified_for`. Funkce `team.chat_threads`, `chat_head`, `chat_messages`, `chat_requests`, `post_message` (text a hlas, ke schválení jen Kryštof; 60 zpráv za hodinu, 30 příloh za den; zápis `message.post` do `team.audit`), `touch_thread`, `attachment_file` (zápis `attachment.download`), `chat_stamp`, `badges`, `my_notifications`, `read_notifications`; zvonek `team.notifications` (admin_app jen SELECT a INSERT). Klient: `portal.team_photo` (fotka jen klientovi, kterému člověk psal), routa `/api/klient/tym-foto/[id]`. `/tym/zpravy` a `/tym/zpravy/[id]` (stejná komponenta `components/chat/chat-thread.tsx`, `viewer="team"`, `selfTeamMemberId`), `/tym/upozorneni` (zvonek), akce `app/tym/zpravy/actions.ts`, data `lib/team/chat.ts`, routy `/api/tym/{zpravy,zpravy/stav,prilohy/[id],transcribe}`. Admin › Zprávy: u zprávy z týmu jméno a „z týmu", jemně modrá bublina, v pravém panelu „Na zakázce z týmu". Upozornění (`notifyNewMessage`): zpráva klienta → zvonek a e-mail (jen když chat nemá otevřený, nejvýš jednou za hodinu) člověku na zakázce; zpráva člověka → klientovi e-mail podepsaný jeho jménem a „VIZEON". Kryštofovi zvonek `team_unanswered`, když klientovi u zakázky s člověkem z týmu nikdo neodpověděl 24 h (`lib/team/unanswered.ts`, minutový spouštěč `meeting-reminders`, jednou na zprávu klienta, starší 7 dní ne). Test `tym-chat` (16).
- **Úkoly (TM04, migrace 198, DECISIONS #108):** `team.tasks` (komu, zakázka nepovinně — jen přidělená tomuto člověku, název, zadání, termín, plán na den, stav `assigned|accepted|in_progress|submitted|returned|approved|cancelled`, poslední důvod vrácení `feedback`, zábor připomínek `due_reminded_for`, `overdue_notified_for`), `team.task_events` (historie: kdo `admin|member|system`, co, kdy), `team.deliveries` (co, jak, odkazy https) a `team.delivery_files` (bucket `chat-prilohy`, složka `tym-ukoly/<úkol>/`). Funkce pro `team_app`: `my_tasks`, `task`, `task_history`, `task_deliveries`, `accept_task`, `plan_task` (nový úkol tím přijme; den dnes až za rok), `start_task`, `submit_task`, `delivery_file`; `badges` vrací i `open_tasks` (nové a vrácené). `/tym/ukoly` (skupiny: vrácené, nové, na dnes, naplánované, bez plánu, čeká na Kryštofa, hotové za měsíc), `/tym/ukoly/[id]` (Přijmout → Začít → Odevzdat, plán Dnes / Zítra / jiný den, odevzdání s odkazy a soubory, historie), úkoly na Přehledu a v detailu zakázky; akce `app/tym/ukoly/actions.ts`, odevzdání `/api/tym/ukoly/odevzdat`, soubory `/api/tym/ukoly/soubory/[id]`. Admin: Tým › Ke kontrole (Schválit / Vrátit s důvodem), Zadat úkol, Úkoly v práci (po termínu nahoře, hotové za 14 dní), detail `/dashboard/tym/ukoly/[id]` (historie, odevzdání, Zrušit), karta Tým u zakázky (úkoly zakázky a Zadat úkol), karta Tým na Dnes (`components/admin/team/today-card.tsx`); soubory pro Kryštofa `/api/tym-ukoly/soubory/[id]`. Služba `lib/admin/team/tasks.ts`, akce v `app/team-actions.ts`; vše se Zpět (zadání smaže úkol, dokud s ním člověk nic neudělal; schválení, vrácení a zrušení vrátí předchozí stav). Upozornění člověku přes frontu `team_task_notice` (zvonek `task_*` a e-mail `sendBrandedEmail`), Kryštofovi zvonek `team_task_submitted` a e-mail po odevzdání, `team_task_overdue` po termínu; denní připomínky `runDailyTaskReminders` v cronu `send-reminders`. Test `tym-ukoly` (19).
- **Zápis práce a hotová práce přes Kryštofa (TM05, migrace 199, DECISIONS #109):** `team.work_log` (kdo, zakázka nebo aspoň úkol, úkol, položka Procesu, den nejvýš 30 dní zpátky, co, jak, kde `place`, odkaz https, minuty, vazba na záznam času) a `team.work_log_files` (bucket `chat-prilohy`, složka `tym-prace/<zápis>/`). Čas člověka je v `public.work_time_entries` se sloupci `team_member_id` a `team_task_id`; unikátní index `work_time_entries_one_running_each` = jedny běžící stopky na člověka (Kryštof má prázdné `team_member_id`). Kryštofův výkaz, sazba, běžící stopky, připomínka po 4 h i úpravy záznamů (`lib/admin/work-time.ts`, `app/work-time-actions.ts`) berou jen `team_member_id IS NULL`; čas týmu je v záložce Proces v kartě **Práce týmu** (`components/admin/team/team-work-card.tsx`). Trigger `portal.sync_work_note` záznamy týmu klientovi nepromítá. „Čeká na Kryštofa" = `portal.work_items.team_review_at/_member/_log`, vrácení `team_returned_at` a `team_return_note`; stav pro klienta mění až „Schválit a poslat" (`portal_admin_work_item_set(…, 'review')`). Funkce pro `team_app`: `add_work_log`, `request_review`, `cancel_review`, `undo_work_log` (do 15 min), `my_timer`, `start_timer` (úkol tím začne; stopky u ztracené zakázky zahodí), `stop_timer` (zápis s délkou od–do, nejvýš 24 h), `discard_timer`, `restore_timer`, `work_log_list`, `my_hours`, `work_log_file`; `project_work_items` vrací i stav „čeká na Kryštofa". `/tym`: Zapsat práci v menu a na telefonu plovoucí tlačítko (`components/team/work-log-dialog.tsx`), pruh běžících stopek nahoře (`work-timer.tsx`), u zakázky Zápisy práce, Spustit stopky a u rozpracované položky Poslat ke schválení (`work-review.tsx`), stopky a zápis u úkolu, Přehled s hodinami a posledními zápisy, zvonek `work_approved`, `work_returned`, `timer_running`. Akce `app/tym/prace/actions.ts`, zápis `/api/tym/prace` (multipart, `stopky=1` zastaví stopky), soubory `/api/tym/prace/soubory/[id]` a Kryštofovi `/api/tym-prace/soubory/[id]`. Admin: Tým › Ke kontrole › Hotová práce pro klienta (`work-review-list.tsx`: Schválit a poslat / Vrátit s poznámkou, Zpět dokud klient neodpověděl), karta Tým na Dnes, zvonek a e-mail `team_work_review`. Služba `lib/admin/team/work.ts`, zapomenuté stopky týmu `remindTeamTimers` v cronu `meeting-reminders`. Test `tym-prace` (19).
- **Kryštofův přehled (TM06, migrace 200):** Tým › **Co se děje** (`/dashboard/tym/deje`): jeden proud zápisů práce, odevzdaných úkolů, zpráv klientům od lidí z týmu a hotové práce poslané ke schválení (`lib/admin/team/activity.ts`, `ACTIVITY_SQL` jako UNION nad `team.work_log`, `team.deliveries`, `portal.messages` s `author = 'team'` a `team.audit` `work.review_request`), filtr v adrese `?clovek=&zakazka=&druh=` (Zod, nesmysl = bez filtru), obnova bez načtení stránky po 5 s (`ChatLive` s `intervalMs`, otisk `GET /api/tym-aktivita/stav`, ETag a 304). Proud + volby filtru jedním kolem (`activityPageQueries`). Posledních 8 i na `/dashboard/tym` (karta Co se děje). **Detail člověka** `/dashboard/tym/clovek/[id]` (odkaz ze seznamu lidí): stav, NDA, Vypnout, čísla, Ke kontrole, Zadat úkol jen jemu, zakázky, úkoly, výkaz času po týdnech (`WeekChart`), chaty u rozpracovaných zakázek (kdo psal naposledy, „Klient čeká“), poslední práce; vlastní dotazy jednou dávkou (`lib/admin/team/member-detail.ts`), úkoly a práci ke kontrole dočte `tasks.ts` a `work.ts`. Karta Tým na Dnes má navíc „Dnes zapsali N zápisů · čas“ s odkazem na Co se děje; zůstává ve vlastním Suspense mimo dávku Dnes (jako cold calling, CC05). Zvonky Kryštofa už byly (`team_task_submitted`, `team_work_review`, `team_unanswered`); nově člověk dostane `work_client_ok` / `work_client_changes`, když klient u jeho položky klikne Sedí nebo Ještě upravit (`notifyTeamOfClientReview` z `app/klient/proces/actions.ts`). Hovory a schůzky do proudu přidá TM07 a TM08. Test `tym-prehled` (8).
- **Hovory, kalendář a harmonogram (TM07, migrace 201, DECISIONS #110):** `team.calls` (člověk, zakázka, kdy, kdo volal `out`/`in`, minuty, co se domluvilo, další krok s termínem `next_on`, hotovo `next_done_at`). Funkce pro `team_app`: `add_call` (jen přidělená zakázka, nejvýš 90 dní zpátky, ne v budoucnu, krok jen s termínem od dneška do roka), `undo_call` (vlastní, do 15 min), `set_call_step`, `call_list` (u zakázky všechny hovory k ní; bez zakázky vlastní za 90 dní a otevřené kroky; jen zakázky, které člověk má teď; s telefonem klienta), `my_calendar(od, do)` (nejvýš 400 dní: úkoly `task_due`/`task_planned`, etapy `phase` se začátkem den po předchozí etapě, termín zakázky `project`, nehotový krok `call_step`, schůzka k zakázce `meeting` jen s časem a názvem „Schůzka s klientem“). `/tym`: **Kalendář** (`/tym/kalendar`, mřížka měsíce, na telefonu seznam dnů, `?mesic=YYYY-MM`) a **Harmonogram** (`?pohled=harmonogram`, deset týdnů od pondělí, etapy jako pruhy, termíny úkolů, kroky a schůzky jako značky, „co se kryje“ = týden, kdy končí etapa nebo termín u dvou a víc zakázek; `buildSchedule` v `lib/team/calls-model.ts`), **Hovory** (`/tym/hovory`: Další kroky, Moje hovory, Zapsat hovor), u zakázky sekce Hovory se Zavolat a Zapsat hovor, na Přehledu „Po hovorech: co je na řadě“ (kroky na dnes a po termínu) a na telefonu rychlé odkazy Kalendář a Hovory (v liště jsou jen na počítači). Akce `app/tym/hovory/actions.ts`, formulář `components/team/call-dialog.tsx`. Admin: hovory u zakázky v kartě Práce týmu (`components/admin/team/call-list.tsx`, `lib/admin/team/calls.ts`), v detailu člověka (karta Hovory s klienty, v téže dávce) a v Co se děje (druh `call`). Test `tym-hovory` (12).
- **Schůzky z Google účtu člověka (TM08, migrace 202, DECISIONS #111):** `team.google_oauth` (obnovovací token zašifrovaný `GOOGLE_TOKEN_KEY`, jeden na člověka; admin vidí jen `member_id`, `email`, `connected_at`; vypnutí člověka ho triggerem smaže). Propojení v `/tym/profil` přes `/api/tym/google/connect` a `/callback` (stejný klient OAuth jako Kryštof, cookie `tg_oauth`, PKCE; přesměrování `…/api/tym/google/callback` musí být v Google Cloud). `lib/admin/google/oauth.ts` a `calendar.ts` berou token jako parametr (`AccessTokenSource`, `sendUpdates`, `inviteGoogleAttendees`), Kryštofovo chování beze změny. `lib/team/google.ts` (stav, propojení, přístupový token na člověka, `invalid_grant` propojení zahodí), `lib/team/meetings.ts` (jediná služba schůzek týmu: událost bez hostů → `team.add_meeting` → pozvánka hostovi; přesun u nás, pak v Googlu, při chybě se čas vrátí; zrušení), akce `app/tym/schuzky/actions.ts`. Funkce pro `team_app`: `save_google`, `my_google`, `forget_google`, `add_meeting` (přidělená zakázka, propojený Google, ≤ 12 h, odkaz jen meet.google.com, 30 za hodinu), `move_meeting`, `cancel_meeting`, `my_meetings`; `my_calendar` ukazuje vlastní schůzky s názvem, cizí schůzky týmu ne. `calendar_events.organizer_member_id`: schůzka týmu se kryje jen se schůzkami téhož člověka (hlídače kolizí z 184 nahrazené), Kryštofa neblokuje; trigger `team.guard_team_meeting` nepustí `admin_app`/`portal_app` k přesunu, přejmenování ani smazání (anonymizace výmazem kontaktu projde). V `/tym`: Naplánovat schůzku v kartě Klient u zakázky, seznam Schůzky s klienty v Kalendáři (Připojit se, Posunout, Zrušit s potvrzením, protože Google klientovi pošle zprávu), Google účet v Profilu. Kryštof: kalendář ukáže schůzku týmu jen ke čtení s popiskem „Schůzka týmu: jméno“ (`organizer_name` v `loadCalendarWindow`), výpis Schůzky, Dnes a přiřazení nahrávek ji vynechají. Pozvánky a změny posílá Google, připomínky R-137 a účast R-174 se na ně nevztahují. Test `tym-schuzky` (11).
- **Čísla a novinky (TM09, migrace 203):** `team.member_stats(člověk)` (jen `admin_app`) a `team.my_stats()` (člověk za sebe): hotové zakázky celkem a tento měsíc (podle `projects.team_member_id` při uzavření, takže po přeřazení novému člověku), rozpracované podle první nehotové etapy (bez etap „Bez etap“), úkoly hotové včas a po termínu (podle posledního `submitted_at` proti `due_on`, bez termínu se nepočítají), úkoly teď po termínu a otevřené, minuty tento týden a měsíc z výkazu času (jako `team.my_hours`). `lib/team/stats-model.ts` (převod, `onTimeShare`), `lib/team/stats.ts`, `lib/admin/team/stats.ts`. V `/tym` Přehled › Vaše čísla (`components/team/stats-grid.tsx`), v adminu karta Čísla týmu na Tým (`components/admin/team/team-stats.tsx`) a táž mřížka v detailu člověka. Novinky: publikum `tym` v `ws.product_news` (CHECK rozšířený, jen když sloupec z 182 existuje), `team.news()` vydá zveřejněné za rok; `/tym/novinky`, na Přehledu „Co je nového“ (14 dní), v adminu › Novinky volba Pro koho › Tým, soubory `novinky/` s `pro: tym` (hook je nevynucuje). Test `tym-statistiky` (8).
- **GDPR a odchod člověka (TM10, migrace 204):** výmaz kontaktu klienta (`eraseContact`) volá v téže dávce před `admin_erase_contact` funkci `team.erase_for_contact` (jen `admin_app`): hovory týmu u zakázek kontaktu pryč, zápisy práce a úkoly bez textu, odkazů a souborů (soubory do `storage_deletions`, čas a čísla zůstanou), upozornění týmu k zakázce pryč; vrátí schůzky týmu a server je v Googlu smaže tokenem člověka (`deleteTeamGoogle`). Export kontaktu: `tym_hovory`, `tym_zapisy_prace`, `tym_ukoly`, `tym_schuzky`. Zprávy lidí z týmu v chatu s klientem zůstávají jako Kryštofovy odpovědi. **Odchod člověka:** Vypnout v admin › Tým — přístup končí hned (funkce `team.*` vypnutému nic nevrátí), propojení s Googlem se smaže, zakázky zůstanou přidělené, dokud je Kryštof nepřeřadí; zápisy práce, hovory, úkoly a zprávy zůstávají jako záznam o zakázkách. Tři roky po vypnutí anonymizuje denní cron `client-retention` jméno („Bývalý člen týmu“), e-mail, telefon, NDA, účet a fotku a smaže pozvánky (`team.purge_departed_members`, jen `admin_app`, migrace 205, `lib/admin/team/retention.ts`); anonymizovaného nejde zapnout, vrátí se jen novou pozvánkou. Texty pro klienty o týmu schválené 2026-12-24 (`docs/admin/TYM-TEXTY-KE-SCHVALENI.md`, v `/klient/soukromi`). Testy `tym-gdpr` (4), `tym-odchod` (4).
- **Dál:** volno pro klienty člověka a konzultace z `/klient` (D-T14, TM08b); ostrý průchod, migrace 195–204 na produkci a nasazení se souhlasem (TM10); plán `docs/admin/TYM-PLAN.md`.

## E-maily (R-216)

- **Co to je:** Marketing › E-maily (`/dashboard/mailing`): vlny e-mailů lidem, kteří s nimi souhlasili, a co z nich vzešlo. Pohledy Vlny a čísla a Lidé (`?pohled=lide`), detail vlny `/dashboard/mailing/<id>` (rozepsaná = formulář, jinak čísla a příjemci), nová `/dashboard/mailing/nova` (`?po=<id>` = navazující).
- **Souhlas (R-220, migrace 214):** e-mail dostane jen adresa s platným řádkem v `mailing_consents` (`permitted` v `PEOPLE_CTE`): `basis = 'consent'` (otázka, odpověď, kdy, kde) nebo `'client'` (výjimka pro klienty, jen s potvrzenou zakázkou s cenou). Zapisuje `components/admin/mailing/consent.tsx` v Hovorech, na kartě kontaktu a v Lidech, akce `app/mailing-consent-actions.ts`, dotazy `lib/admin/mailing/consents.ts`. Souhlas patří adrese, ne kontaktu. Zákaz a odhlášení mají přednost. Bez migrace 214 neodejde nic. `mailing_messages.consent_id` = podle čeho zpráva odešla.
- **Komu:** `lib/admin/mailing/people.ts` (`PEOPLE_CTE`) skládá lidi z `outreach_leads` (mají ukázku nebo o ni řekli), `client_leads` podle `lead_status` a z lidí se souhlasem (skupiny `souhlas`, `klienti`), jeden e-mail = jeden člověk. `blocked` = odhlášení, ruční Neposílat, odmítnutí nebo Nevolat, nefunkční adresa. Nová skupina se přidává tam a do `SEGMENTS` v `model.ts`. Totéž SQL platí pro náhled, spuštění i kontrolu těsně před odesláním.
- **Stavy vlny:** `draft` → `scheduled` → `sending` ⇄ `paused` → `done`. Příjemci se určí až při spuštění; navazující vlna čeká, až předchozí doběhne, a jde lidem bez kliknutí, odpovědi a schůzky. Text jde měnit jen v `draft`, měřené odkazy z něj čtou cíl.
- **Odesílání:** `processMailing()` z minutového spouštěče `meeting-reminders`, 3 e-maily za běh, pracovní dny 8–18, `daily_limit` počítá e-maily všech vln za pražský den. Dočasná chyba 3 pokusy. `{firma}` a `{ukazka}` v textu omezí vlnu na lidi, u kterých údaj je. Odesílatel `VIZEON_MAILING_FROM`, jinak krystof@vizeon.cz.
- **Měření:** doručení z webhooku Resendu (`email_deliveries`), kliknutí přes `/m/<token>/<n>` (prvních 20 s po odeslání se nepočítá, klikají kontroly serverů), odpověď ručně tlačítkem Odpověděl, schůzka z `meeting_guests` do 30 dní a zakázka z `projects.client_email` do 90 dní, vždy jen poslednímu e-mailu před ní. Otevření se neměří.
- **Data:** migrace 208 `mailing_waves`, `mailing_messages`, `mailing_optouts`, migrace 214 `mailing_consents` (výmaz kontaktu ji maže, export `souhlasy_s_emaily`, 3 roky po odvolání ji smaže `client-retention`). Výmaz kontaktu smaže zprávy, zákaz posílání nechá; export má sekci `emaily_z_vln`; zprávy starší 3 let maže `client-retention`.

## Newsletter (R-215)

- **Co to je:** Marketing › Newsletter (`/dashboard/newsletter`): kdo se na vizeon.cz přihlásil a potvrdil to odkazem v e-mailu, odkud přišel a komu jsme slíbili hovor (prvních 30 odběratelů má 20 minut zdarma). ZakazIQ newsletter neposílá, píše a odesílá se v Ecomailu (R-217, níž).
- **Příjem:** server webu volá `POST /api/public/vizeon-newsletter` až po potvrzení (dvojí souhlas hlídá web, `docs/newsletter.md` v jeho repu). Tělo ověří `types/newsletter-subscriber.ts`. Jiná odpověď než 200 znamená, že web pošle odběratele e-mailem na info@vizeon.cz; z něj se zapíše přes **Přidat z e-mailu** (`parseFallbackMail`, čte názvy řádků z e-mailu webu).
- **Data:** migrace 207 `newsletter_subscribers`, jeden řádek na e-mail (malá písmena). Drží znění a verzi souhlasu, časy přihlášení a potvrzení; nové přihlášení odloží starý souhlas do `consent_history`. Odhlášeného vrátí jen souhlas novější než odhlášení. Slíbený hovor zůstává slíbený i po odhlášení.
- **Hovor:** stav se nikam nezapisuje, počítá se z kalendáře: schůzka, kde je hostem e-mail odběratele a která začíná po potvrzení odběru (`meeting_guests` + `calendar_events`). **Domluvit hovor** otevře běžný formulář schůzky předvyplněný na 20 minut a s textem pozvánky. Hovor domluvený jinak se označí ručně (`call_done_at`).
- **Odhlášení a výmaz:** Odhlásit nechá doklad o souhlasu 3 roky (pak ho smaže cron `client-retention`, výstup `newsletter`). Zpátky jde jen přes Zpět v oznámení, jinak se člověk musí přihlásit sám. Smazat údaje je výmaz na žádost bez návratu. `eraseContact` smaže odběr pod kteroukoli adresou kontaktu (sdílenou s jiným kontaktem ne), export má sekci `newsletter`.
- **Vývoz:** Stáhnout seznam = CSV jen s těmi, kdo právě odebírají. Do Ecomailu se lidé předávají sami, tohle je záloha.
- **Upozornění:** zvonek `newsletter_subscriber` bez e-mailu člověka, e-mail na `ADMIN_EMAIL` jen u nově slíbeného hovoru (`lib/admin/newsletter/announce.ts`).
- **Ecomail (R-217, migrace 209):** ZakazIQ je hlavní, Ecomail jen rozesílá. `lib/admin/newsletter/ecomail.ts` je jediné místo, které s ním mluví (API v2, hlavička `key`, volání na odeslání kampaně tam schválně není). Připojení na záložce Ecomail najde nebo založí seznam „Newsletter VIZEON“ a nastaví oznámení (`admin_settings.newsletter_settings`).
  - **Tam:** každá změna nastaví `ecomail_state = 'pending'` a `pushNewsletter` ji pošle hned po odpovědi, jinak hodinový běh. Výmaz jde přes frontu `newsletter_ecomail_erase`, řádek zmizí po potvrzení.
  - **Zpět** (`syncNewsletter`): odhlášení, spam, nedoručitelní, rozesílky se statistikami (`newsletter_sends`) a záznam po lidech (`newsletter_events`). Běží z `/api/cron/meeting-reminders` jednou za hodinu, po oznámení z Ecomailu nejvýš jednou za minutu a tlačítkem Načíst teď; zábor `newsletter-sync` v `cron_runs`.
  - **Pořadí je závazné:** nejdřív se čtou odhlášení, až pak se posílají lidé. Obráceně by opožděný zápis vrátil člověka, který se mezitím odhlásil. Odhlášení přebije jen novější souhlas z webu.
  - **Co se nebere:** IP adresa, poloha a zařízení čtenáře. Události lidí, které tady nemáme, se zahodí; počet takových lidí v seznamu ukáže záložka Ecomail.
  - **Retence:** události 2 roky, u odhlášených 30 dní (cron `client-retention`), souhrnná čísla zůstávají.
  - **Obrazovky:** `/dashboard/newsletter/rozesilky` (čísla, růst, kdo má zájem), `…/rozesilky/r-<id>` (na co klikali a kdo; `a-<id>` automatizace), `/dashboard/newsletter/<id>` (jeden člověk a doklad souhlasu), `…/ecomail`; na kartě kontaktu blok Newsletter. Podíly se počítají z doručených (`analytics.ts`).
- **Převod kontaktů (R-222, migrace 215):** zatržítka a **Přidat do newsletteru** v Kontaktech, v Hovorech (i Od asistenta) a v AI asistent › Kontakty, tlačítko i na kartě kontaktu, v detailu firmy a v rozbaleném hovoru. Kontakt zůstává v Kontaktech, `newsletter_contacts` je jen vazba (jméno a e-mail se čtou z kontaktu); firma od asistenta a řádek z Hovorů kontakt dostanou, když ho nemají.
  - **Kdo odebírá:** jen převedený s platným řádkem v `mailing_consents` (R-220) a bez zákazu. `promoteContacts` ho zapíše do `newsletter_subscribers` (`consent_version = 'zapsany-souhlas'`, `mailing_consent_id`), běží po převodu, po zápisu souhlasu a před synchronizací. Ostatní jsou v pohledu **Čekají na souhlas** (`?pohled=souhlas`) a do Ecomailu ani do vývozu se nedostanou.
  - **Konec souhlasu:** odvolání nebo smazání řádku v `mailing_consents` zruší odběr triggerem `newsletter_consent_ended` a zařadí ho k výmazu v Ecomailu. Odhlášeného a toho, kdo se přihlásil sám na webu, se netýká.
  - **Vynechaní:** bez e-mailu, odmítnutí a Nevolat, zákaz, odhlášení (`blocked` z `PEOPLE_CTE`). Smazat údaje odběratele smaže i vazbu a zapsaný souhlas, stejně úklid 3 roky po odhlášení (`purgeTransferred`).
- **Kód:** `lib/admin/newsletter/{model,store,announce,ecomail,sync,sends,analytics,contacts,transfer-model}.ts`, `app/newsletter-actions.ts`, `components/admin/newsletter/`. Testy `lib/__tests__/newsletter-ecomail.test.ts` (podvržený Ecomail `helpers/fake-ecomail.ts`), `newsletter-analytics`, `newsletter-prevod` (PGlite), `lib/__tests__/newsletter.test.ts` (PGlite) a `app/api/public/vizeon-newsletter/__tests__/route.test.ts`.
