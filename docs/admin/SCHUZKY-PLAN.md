# Jednotné schůzky s Google Meet — plán

> Zdroj pravdy pro sezení **SC01–SC06** (prompty `new - area of zakaziq/prompty/schuzky/`).
> Rozhodnutí **R-177** (`memory/rozhodnuti.md`). Vznikl 2026-12-01 z průzkumu kódu a odpovědí Kryštofa.
> Stav sezení se zapisuje do oddílu 11 po každém sezení.

---

## 1. Co stavíme jednou větou a co bude vidět

**Jednou větou:** každá schůzka s Google Meet je v adminu **jeden záznam** od domluvení po shrnutí. Ať ji
založím kdekoli (Kalendář, Schůzky, Hovory, Kontakt, AI asistent, okno Poslat e-mail) nebo si ji klient
zarezervuje sám, vznikne stejně a jde s ní všude dělat totéž.

Co Kryštof uvidí:

- **Sekce Schůzky** má tři pohledy: *Nadcházející* (seznam), *Kalendář* (týden a měsíc jen se schůzkami,
  propojený s hlavním kalendářem) a *Proběhlé* (nahrávka a shrnutí z Voice u schůzky, ze které vznikly).
- U každé schůzky tlačítko **Připojit se**, které Kryštofovi otevře Meet.
- **Přidat kontakt** ke schůzce (jeden i víc). Každý přidaný kontakt dostane automaticky e-mail s odkazem
  na Meet, pozvánkou do kalendáře (`.ics`) a odkazem na potvrzení účasti. Pozvánka čeká 15 s, toast nabízí Zpět.
- Stejný **detail schůzky** (panel) v Kalendáři, Schůzkách, Hovorech, Kontaktu, AI asistentovi a na Dnes:
  čas, hosté a jejich účast, Připojit se, Posunout, Zrušit, Poslat znovu, Přidat kontakt.
- **Konzultace z klientského prostoru** jsou normální schůzky: admin je posune i zruší, klient dostane
  zprávu a vidí změnu ve svém prostoru.
- Zrušení schůzky **nesmaže kontakt v Hovorech**. Příští akce se změní na „Domluvit nový termín“.

---

## 2. Rozhodnutí (Kryštof 2026-12-01, zapsáno jako R-177)

| # | Rozhodnutí |
|---|---|
| D-S1 | Schůzka = řádek `calendar_events` s `meet_url`. Žádná druhá tabulka schůzek. Konzultace z prostoru se stávají plnohodnotnou schůzkou přes svou zrcadlovou událost. |
| D-S2 | Ke schůzce patří **víc kontaktů** (`meeting_guests`). Každý host má vlastní pozvánku, připomínky a potvrzení účasti. Přidání hosta pošle pozvánku jen jemu, odebrání pošle zrušení jen jemu. |
| D-S3 | Jedna služba `lib/admin/meetings/` zakládá, posouvá, ruší a přeposílá. Google Meet se zakládá **jen v ní** (hlídací test). |
| D-S4 | Šablona „Schůzka s Google Meet“ v okně Poslat e-mail jde **stejnou cestou jako kalendář**: schůzka v kalendáři, pozvánka za 15 s se Zpět, `.ics`, účast, připomínky. Mění R-132 (okamžité odeslání bez Zpět končí). |
| D-S5 | Konzultace z klientského prostoru **plně** v systému: admin je posune a zruší, připomínky z `meeting_reminders`, odkaz na potvrzení účasti v e-mailu. Pravidla klienta (R-126: jen ve volnu, změna do 24 h) platí dál jen pro klienta. |
| D-S6 | Zrušení schůzky **lead nemaže**, přepíše příští akci na „Domluvit nový termín“. Upřesňuje R-010 a R-096 (pár událost–lead se maže spolu jen u ruční události bez Meetu). |
| D-S7 | Sekce Schůzky = **kalendář + nahrávky**: nadcházející, kalendář jen se schůzkami (stejná data a stejné akce jako hlavní kalendář), proběhlé s Voice. Nahrávka Voice se váže na schůzku (`voice_meetings.calendar_event_id`). |
| D-S8 | Jeden lead na kontakt: nová schůzka použije otevřený lead kontaktu, nový zakládá jen tam, kde žádný není. Kalendář přestane zakládat duplicity. |

Navazuje na R-176 (poptávka → schůzka). Vychází z R-114, R-137, R-140, R-141, R-174, R-175; jejich chování (fialová barva, 15 s Zpět, připomínky
24 h / 1 h / 10 min, odkaz `/schuzka/<token>`, rychlý přesun) zůstává a rozšiřuje se na všechny cesty.

---

## 3. Dnešní stav (průzkum 2026-12-01, `main` po `58763a6`)

### 3.1 Sedm cest, jak schůzka vzniká

| # | Kde | Kód | Co zapíše | Co chybí nebo je jinak |
|---|---|---|---|---|
| 1 | Kalendář, nová událost „Schůzka přes Google Meet? Ano“ | `components/AdminEventModal.tsx` → `createCalendarMeeting` → `scheduleCalendarMeeting` (`lib/admin/meetings.ts:560`) | `calendar_events` (Meet, pozvánka, telefon, připomínky), **vždy nový** `client_leads` (`cold`, typ `meeting`) | duplicity v Hovorech; zakázka jen přes „Vidí klient“ |
| 2 | Kalendář, existující událost → schůzka | `makeEventMeeting` → `convertEventToMeeting` (`meetings.ts:657`) | jen UPDATE události | — |
| 3 | AI asistent, „Domluvit schůzku“ / „Schůzka domluvena“ | `components/admin/schedule-meeting-dialog.tsx` → `scheduleOutreachMeeting`/`writeMeeting` (`meetings.ts:59,156`); `recordArrangedMeeting` | událost s `outreach_lead_id`, lead `new` nebo stávající | připomínky volitelné; délka 15–180 min (jinde až 12 h) |
| 4 | Okno **Poslat e-mail** → šablona Schůzka (Hovory, Kontakty, detail kontaktu, AI asistent) | `components/LeadEmailDialog.tsx` → `sendLeadEmail` (`app/lead-mail-actions.ts`) → `sendLeadMeetingEmail` (`lib/admin/lead-meeting.ts:118`) | jen `client_leads.next_action*` přes `admin_lead_reschedule`; **událost nevloží**, jen přepíše existující (`:239`) | Meet jen v Googlu a v poznámce; bez Připojit se, připomínek, `.ics`, účasti; odchází hned bez Zpět; `invite_status='sent'` bez předmětu → falešné „Klient nepotvrdil“ a prázdné Poslat znovu; AI asistent schůzku nevidí |
| 5 | Klientský prostor `/klient` a portál `/p` | `consultation_book` (migrace 123) → `admin_slot_ensure_event`; `finishConsultationBooking` / `ensureMeet` (`lib/admin/consultations.ts:85`) | `consultation_slots` + zrcadlová událost + lead (`hot`, typ **`call`**) | vlastní Meet a e-mail `renderConsultationEmail` bez `.ics`; staré připomínky (`lib/admin/upcoming-reminders.ts`); token účasti vznikne, ale klientovi se nepošle |
| 7 | Poptávky → „Naplánovat schůzku“ (R-176, souběžné sezení 2026-12-01) | `components/LeadCard.tsx` → `AdminEventModal` s `prefill` → po uložení `finishWebLeadMeeting` (`lib/admin/web-lead-handoff.ts`) | jako cesta 1 + přesun poptávky do Hovorů | Zpět ruší jen Meet a pozvánku, událost a lead zůstanou; v SC02 převést na `MeetingForm` se `source = poptavka` |
| 6 | Bez Meetu: asistent v adminu, rezervace z webu | `lib/admin/suggestion-apply.ts:109`, `lib/web-leads.ts:126` | událost | mimo rozsah, jen se nesmí rozbít |

### 3.2 Přesun a zrušení

| Kde | Kód | Chování |
|---|---|---|
| Kalendář, Posunout (R-175) | `components/admin/meeting-reschedule.tsx` → `moveCalendarEvent` (`app/calendar-actions.ts:441`) → `syncMeetingAfterEdit` | Google, připomínky, zpráva volitelná, Zpět |
| Kalendář, úprava formulářem | `updateCalendarEvent` (vlastní CTE) | totéž, zpráva jen zaškrtnutím |
| Hovory, úprava | `updateLead` → `admin_lead_reschedule` + `syncMeetingAfterEdit` | zpráva **natvrdo**, bez Zpět; konzultaci odmítne („přesuňte v kalendáři“, tam to ale nejde) |
| Okno e-mailu, nový termín | `applySchedule` | nový Meet, starý smaže |
| Klientský prostor | `consultation_move` + `finishConsultationMove` | vlastní e-mail |
| Asistent v adminu | `updateCalendarEvent` | klientovi nic nepošle |
| Kalendář, Zrušit schůzku | `deleteCalendarEvent` (`app/calendar-actions.ts:341`) | zpráva se zrušením (R-175), ale **smaže i lead** (`:356`) |
| Hovory, smazat | `deleteLead` (`app/calls-actions.ts:262`) | smaže událost i Meet, **klientovi nic** |
| Konzultace z adminu | — | **nejde** posunout ani zrušit |

### 3.3 Kde se schůzky ukazují

- Kalendář (a jeho kopie v Dnes a Hovorech): `lib/admin/calendar.ts:131` skládá `calendar_events`, leady bez
  události (jako hovory) a `consultation_slots`.
- Dnes „Nejbližší schůzky a hovory“ (`lib/admin-today-queries.ts:58-70`): sloty + leady → **konzultace dvakrát**,
  události bez leadu chybí.
- AI asistent jen podle `calendar_events.outreach_lead_id`. Hovory podle `next_action*`. Detail kontaktu jen
  konzultace (`lib/admin/contacts.ts`), schůzky s Meetem ne.
- `/dashboard/schuzky` jen nahrávky Voice (`components/admin/voice/meetings.tsx`); s kalendářem ho spojuje
  jen návrh kontaktu ±15 min (`lib/admin/voice/meetings.ts`, `meetingContactSuggestions`).

### 3.4 Duplicity v kódu

Čtyři zakladatelé Meetu (`scheduleCalendarMeeting`, `convertEventToMeeting`, `scheduleOutreachMeeting`,
`sendLeadMeetingEmail`, `ensureMeet`), čtyři SQL přesunu (`admin_lead_reschedule`, CTE v `moveCalendarEvent`
a `updateCalendarEvent`, `consultation_move`), dva systémy připomínek, tři různé e-maily, různé stavy a typy
leadu (`cold`/`new`/`hot`, `meeting`/`call`) a různé názvy („Schůzka: X“, vlastní, „Konzultace: X“).

---

## 4. Cílový model

```
calendar_events (schůzka = meet_url IS NOT NULL)
 ├─ source          kalendar | schuzky | hovory | kontakt | asistent | email | poptavka | prostor | web
 ├─ contact_id      hlavní kontakt (pro seznamy a Kontakt)
 ├─ project_id, lead_id, outreach_lead_id, consultation_slot_id   (beze změny)
 ├─ meeting_guests  1..n hostů ─┬─ pozvánka, účast, token
 │                              └─ meeting_reminders (guest_id)
 └─ voice_meetings.calendar_event_id   nahrávka a shrnutí po schůzce
```

- Staré sloupce na události (`invite_to`, `meeting_phone`, `invite_status`, `invite_*`, `attendance*`) migrace
  zkopíruje do prvního hosta. **Nemažou se**; po SC02 se přestanou zapisovat a čtou se jen jako záloha pro
  staré odkazy `/schuzka/<token>`.
- `client_leads.calendar_event_id` zůstává (Hovory ukazují „má schůzku“), ale lead už není podmínkou schůzky.

---

## 5. Služba `lib/admin/meetings/`

Dnešní `lib/admin/meetings.ts` (~800 řádků) se rozdělí; každá funkce bere `deps` (Google, e-mail) jako dnes, ať jdou
testy nad PGlite s podstrčenými službami.

| Funkce | Co dělá |
|---|---|
| `createMeeting(input)` | `{ title, startsAt, durationMin (15–720), note, guests: GuestRef[], projectId?, source, reminders, sendInvites }`. Google `createMeetEvent` → jedna transakce: událost + hosté + lead na kontakt (`ensureLeadFor`, `lib/admin/lead-mail-target.ts`) → pozvánky do `admin_deferred` (15 s, Zpět) → `planReminders`. Selže-li zápis, Meet se smaže. |
| `addGuest(eventId, guest)` / `removeGuest(guestId, { notify })` | pozvánka nebo zrušení jen tomu jednomu; Zpět |
| `moveMeeting(eventId, { startsAt, endsAt, notify })` | jádro z dnešního `moveCalendarEvent` + `syncMeetingAfterEdit`; Google, nový token každému hostu, připomínky, zpráva se Zpět. U konzultace `admin_consultation_move`. |
| `cancelMeeting(eventId, { notify })` | jádro z `deleteCalendarEvent` (R-175, `meeting_cancel_notice`) **bez mazání leadu**; u konzultace `admin_consultation_cancel` + `consultation_cancellations` |
| `resendInvite(guestId)` | znovu pozvánka s uloženým předmětem a textem |
| `undoMeeting(eventId)` | Zpět do 15 s: smaže Meet, událost, hosty; lead vrátí do stavu před |
| `listMeetings({ from, to, contactId?, projectId? })` | jeden dotaz pro Schůzky, Kontakt, Dnes, AI asistenta (dávka `adminDb.batch`, R-092) |

**GuestRef:** `{ contactId }` nebo `{ name, email, phone }` (nový kontakt přes `ensureContact`, R-141: e-mail
a telefon vždy z kontaktu).

Zanikne nebo se přesměruje: `scheduleCalendarMeeting`, `convertEventToMeeting`, `scheduleOutreachMeeting`,
`writeMeeting`, `sendLeadMeetingEmail` (`lib/admin/lead-meeting.ts`), `ensureMeet` (`lib/admin/consultations.ts`),
CTE přesunu v `updateCalendarEvent`, `admin_lead_reschedule` u schůzek, mazání Meetu v `deleteLead`.

---

## 6. Rozhraní (Dílky v adminu, R-081, R-103; schůzka fialová R-140)

1. **`MeetingForm`** (`components/admin/meetings/meeting-form.tsx`): název, den a čas, délka, **kontakty**
   (víc, našeptávač `components/admin/contact-picker.tsx`, nový kontakt přímo z pole), poznámka, zakázka
   (volitelně), „Poslat pozvánku“ (zapnuté, když host má e-mail), připomínky. Jedna hlavní akce
   „Domluvit schůzku“. Otevírá se z: Kalendáře (`AdminEventModal`, větev Meet = Ano), Schůzek (Nová schůzka,
   klik do volného času), Hovorů, Kontaktu (nové tlačítko), AI asistenta (`schedule-meeting-dialog.tsx`)
   a okna Poslat e-mail (šablona Schůzka otevře formulář předvyplněný kontaktem).
2. **`MeetingPanel`** (`components/admin/meetings/meeting-panel.tsx`): čas, **Připojit se** (nová karta),
   hosté s účastí (Potvrdil / Chce jiný termín / Nepotvrdil) a stavem pozvánky, **Přidat kontakt**, Poslat
   znovu, Posunout a Zrušit (`meeting-reschedule.tsx`), zakázka, kontakt; po schůzce nahrávka a shrnutí.
   Používá se v detailu události `SmartCalendar`, ve Schůzkách, Hovorech, Kontaktu, AI asistentovi a na Dnes.
3. **Sekce Schůzky** (`app/dashboard/schuzky/`, záložky v URL `?pohled=`):
   - *Nadcházející* — Dnes, Tento týden, Později; Připojit se a účast u řádku.
   - *Kalendář* — `SmartCalendar` s filtrem „jen schůzky“; stejné akce jako hlavní kalendář.
   - *Proběhlé* — schůzky s nahrávkou a shrnutím (dnešní obsah `components/admin/voice/meetings.tsx`);
     „Nahrávky bez schůzky“ s volbou Přiřadit.
4. **Kontakt** (`app/dashboard/kontakty/[id]`): karta Schůzky (nadcházející, proběhlé) a Domluvit schůzku.
5. **Dnes**: „Nejbližší schůzky“ z `listMeetings`, bez dvojích konzultací, s Připojit se.

Texty podle `zakaziq-ux-texty-cs` (oslovení vy jen směrem ke klientovi, v adminu krátké popisky).

---

## 7. Datový model a migrace (číslo ověř `ls migrations`, teď poslední 160)

Jedna migrace v SC01 (případně druhá v SC04 pro SQL konzultací), idempotentní, aditivní, test v PGlite dvakrát:

- `meeting_guests` (`id`, `event_id` → `calendar_events` ON DELETE CASCADE, `contact_id` → `contacts`
  ON DELETE SET NULL, `name`, `email`, `phone` E.164, `invite_status`, `invite_send_after`, `invite_sent_at`,
  `invite_provider_id`, `invite_error`, `attendance`, `attendance_at`, `attendance_token` uuid UNIQUE,
  `attendance_note` ≤500, `attendance_warned_at`, `removed_at`, `created_at`); UNIQUE (`event_id`, lower(`email`))
  kde `removed_at IS NULL`.
- Kopie dnešních schůzek do hostů (jeden host z `invite_to`, `meeting_phone`, stavu a účasti; **token se
  přenese**, ať staré odkazy fungují).
- `calendar_events.source`, `calendar_events.contact_id` (doplnit z leadu, slotu nebo kontaktu podle `invite_to`).
- `meeting_reminders.guest_id` (dosavadní řádky na prvního hosta).
- `voice_meetings.calendar_event_id` → ON DELETE SET NULL; doplnit jen při jednoznačné shodě (±15 min, stejný kontakt).
  Od R-196 (2026-12-12) se nová nahrávka přiřadí sama po konci schůzky ke schůzce s Meetem, která se s ní časem kryje nejvíc (±15 min, přednost má stejný kontakt), a převezme její kontakt; starší přiřadí tlačítko v Proběhlých se Zpět (`lib/admin/meetings/recordings.ts`).
- Trigger účasti z 157 přenést na hosty (nový token při přesunu, smazání stavu při zrušení Meetu).
- SC04: `admin_consultation_move`, `admin_consultation_cancel` (bez 24h pravidla klienta, s kontrolou kolize).
- Práva pro `admin_app` (`node scripts/admin-create-role.js` po nové tabulce, SP02); `portal_app` hosty nevidí.
- Katalog tabulek v `docs/admin/AGENTS-ADMIN.md`.

---

## 8. E-maily, připomínky, účast

- **Jedna šablona** `renderMeetingEmail` (`lib/admin/meeting-email.ts`) pro všechny druhy: termín, Připojit se,
  `.ics` (`lib/admin/meeting-ics.ts`), odkaz `/schuzka/<token hosta>`. Konzultace jen jiným úvodem.
- **Připomínky** jen `meeting_reminders` per host (24 h e-mail + SMS, 1 h e-mail, 10 min SMS, R-137).
  `lib/admin/upcoming-reminders.ts` přeskočí sloty, jejichž událost má hosty — nic nesmí přijít dvakrát.
- **Účast** per host: `app/schuzka/[token]/` a `lib/admin/attendance.ts` hledají token nejdřív v hostech,
  pak na události (staré odkazy). Zvonek 3 h před: „Nepotvrdil: Jana, Petr“.
- Všechny odklady přes `admin_deferred` (R-171 K1, DECISIONS #076); údaje hostů v payloadu jen zašifrované (#077).

---

## 9. Sezení

| # | Sezení | Hlavní skilly | Potřebuje |
|---|---|---|---|
| SC01 | Model a služba: migrace, `lib/admin/meetings/`, testy, Kalendář na službě | zakaziq-workspace-backend, web-security-review | — |
| SC02 | Všechny vstupy na službu: `MeetingForm`; Hovory, Kontakt, AI asistent, okno e-mailu; zrušení nemaže lead | zakaziq-design-dilky, zakaziq-ux-texty-cs | SC01 |
| SC03 | Sekce Schůzky: tři pohledy, `MeetingPanel` všude, Připojit se, Přidat kontakt, nahrávky Voice | zakaziq-design-dilky, zakaziq-ux-texty-cs | SC02, sloučená `admin/schuzky-jedna-karta` |
| SC04 | Konzultace z prostoru: přesun a zrušení adminem, připomínky, účast | zakaziq-workspace-backend | SC01 (UI po SC03) |
| SC05 | Úklid: smazat staré cesty, Dnes bez duplicit, hlídací test, dokumentace | — | SC02–SC04 |
| SC06 | Nasazení: migrace na produkci se souhlasem, push, ostrý průchod | web-security-review, web-security-audit | vše |

**Nejkratší cesta k „jedné schůzce všude“:** SC01 → SC02 → SC03. SC04 jde souběžně se SC03 (jiné soubory).

---

## 10. Rizika

| Riziko | Pojistka |
|---|---|
| Přechod připomínek pošle zprávu dvakrát (staré flagy + `meeting_reminders`) | test „žádná dvojí připomínka“; přepnutí konzultací až v SC04 jedním krokem |
| Staré odkazy `/schuzka/<token>` v rozeslaných e-mailech přestanou fungovat | token se při kopii přenese do hosta; čtení padá zpět na událost |
| Zrušení dosud mazalo lead a někdo s tím počítá (R-010) | D-S6 výslovně; test, že lead zůstane a ruční událost bez Meetu se maže jako dřív |
| Konzultace: admin posune čas mimo volno klienta | admin smí (je to jeho kalendář), kolize hlídá DB; klient dostane zprávu a změnu v `portal.events` |
| Víc hostů = víc e-mailů a SMS (cena Odoriku) | SMS jen hostům s telefonem a zapnutými připomínkami |
| `admin_app` nemá práva k nové tabulce → `permission denied` na produkci | po migraci `admin-create-role.js`, kontrola v SC06 |
| Google kvóty a výpadek | Meet se zakládá jednou na schůzku, ne na hosta; host se přidá jen do e-mailu, ne do Google události |
| Souběh se sezením na `admin/schuzky-jedna-karta` | SC03 začíná sloučením nebo rebasem |

---

## 11. Stav sezení

| # | Stav | Datum | Poznámka |
|---|---|---|---|
| plán | hotovo | 2026-12-01 | Tento dokument, prompty, R-177 |
| SC01 | hotovo | 2026-12-01 | Migrace 162 (testovací Neon, produkce ne; 161 má Workspace), služba `lib/admin/meetings/`, Kalendář na službě, 18 testů. Zrušení nemaže lead. Hlavní host jediný má lead (unikáty 051); `lead_before` pro Zpět. Prohlížeč neověřen |
| SC02 | hotovo | 2026-12-01 | `MeetingForm` + `domluvitSchuzku` → `scheduleFromContext`; Kalendář (nová), Hovory, Kontakt, Poptávky, AI asistent, okno e-mailu. Hovory posouvají/ruší službou, zpráva jen na přání. Okno e-mailu nic neposílá hned. Převod existující události v kalendáři zůstal na `makeEventMeeting`. 10 nových testů. Za přihlášením neověřeno, našeptávač s daty neověřen |
| SC03 | hotovo | 2026-12-01 | Nejdřív `admin/schuzky-jedna-karta` sloučená bez změny kódu (`-s ours`, nahradilo ji R-170, Kryštof 2026-12-01) a SC04 sloučené. `MeetingPanel` (Připojit se, hosté s účastí, Přidat kontakt / Odebrat / Poslat znovu se Zpět, Posunout a Zrušit, zakázka, kontakt, nahrávky) v kalendáři (i Dnes, Hovory), Hovorech, Kontaktu (sekce Schůzky) a AI asistentovi. Schůzky: Nadcházející, Kalendář (`meetingsOnly`), Proběhlé s nahrávkami a Přiřadit ke schůzce. `listMeetings` jedním kolem s nahrávkami. Bez migrace. 10 testů. Vzhled na dočasné stránce 390–1440 px; za přihlášením neověřeno. Konzultace v panelu bez Posunout/Zrušit (SC05) |
| SC04 | hotovo | 2026-12-01 | Větev `admin/schuzky-konzultace` (souběžně se SC03). Migrace 163 (jen PGlite, Neon ne): `admin_consultation_move`/`_cancel`/`_restore`, lead na kontakt a typ `meeting`, zrušení klientem lead nemaže. Rezervace klientem → `convertToMeeting` (host, pozvánka s `.ics` a účastí, `meeting_reminders`); přesun a zrušení adminem přes `moveMeeting`/`cancelMeeting`, „Zpět" ze snímku v DB; staré konzultace převezme minutový spouštěč, `upcoming-reminders` je přeskočí. 14 testů. Kalendář: karta konzultace nese zrcadlovou událost, v detailu Posunout a „Zrušit konzultaci" (i telefonem bez Meetu, Zpět vrátí rezervaci), připomínky a účast; ověřeno na dočasné stránce s vymyšlenými daty 390 a 1280 px, za přihlášením ne |
| SC05 | hotovo | 2026-12-02 | Smazané `lead-meeting.ts`, `scheduleCalendarMeeting`, `convertEventToMeeting`, `scheduleOutreachMeeting`, `undoMeetingSetup`, `createCalendarMeeting`, `scheduleMeeting`, `ensureMeet`; Meet jen přes službu, Google mimo ni jen `meetings/google.ts` (fronta, GDPR, konzultace bez hostů). `deleteLead` ruší schůzku `cancelMeeting`, `updateCalendarEvent` posouvá schůzku i konzultaci `moveMeeting` (i délku). Hlídací test `admin-schuzky-guard`. Dnes: schůzky z `meetingListQueries` v téže dávce, Připojit se, konzultace + lead + událost = jeden řádek; Kalendář nekreslí spárovaný lead podruhé. Konzultace v panelu Posunout/Zrušit (ze SC04). Bez migrace, ale **162 a 163 musí na produkci před kódem SC05**. `tsc`, build, celá sada (1 pád `ws-schema` kvůli 161 z `main`). Řádek Dnes na dočasné stránce 390 a 1280 px; Kalendář a Schůzky za přihlášením neověřené |
| SC06 | rozpracované | 2026-12-03 | Migrace 162 a 163 na produkci (15 hostů, 9 tokenů, 45 připomínek s hostem), práva `admin_app`, push `0a9bcca`, nasazení `dpl_35ps…` Ready, veřejné kontroly a starý odkaz na účast prošly, bez běhových chyb. Ostrý průchod s Kryštofem a `web-security-audit` zbývají |

---

## 12. Mimo rozsah

Workspace (schůzky salonů s jejich zákazníky) · aplikace Voice na Macu (jen přiřazení nahrávky na serveru)
· víc kalendářů Google nebo jiný účet než Kryštofův · Zoom a Teams · pozvánka hostům přímo z Google Kalendáře
(posílá ji ZakazIQ přes Resend) · opakované schůzky.

---

## 13. Hotovo celé, když

- Schůzku založím v Kalendáři, Schůzkách, Hovorech, Kontaktu, AI asistentovi i oknem Poslat e-mail a pokaždé
  vznikne totéž: událost s Meetem, host, lead, pozvánka za 15 s se Zpět, `.ics`, účast, připomínky.
- Přidám druhý kontakt → e-mail dorazí jen jemu. Posunu → oba dostanou zprávu, Google má nový čas.
  Zruším → oba dostanou zrušení, lead v Hovorech zůstane.
- Konzultaci z prostoru posunu z adminu → klient dostane e-mail a vidí nový čas v `/klient`.
- Schůzky: Nadcházející, Kalendář i Proběhlé fungují, u každé schůzky Připojit se; nahrávka z Voice je
  u své schůzky.
- `createMeetEvent` se nikde mimo `lib/admin/meetings/` nevolá (test), Dnes neukazuje nic dvakrát.
- Na produkci prošel ostrý průchod z oddílu SC06 a je zapsaný v oddílu 11.
