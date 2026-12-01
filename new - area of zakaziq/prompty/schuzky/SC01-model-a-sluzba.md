# SC01 — Model a služba schůzek

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

## Cíl jednou větou

Připravit datový model jedné schůzky s víc hosty (migrace) a jednu službu `lib/admin/meetings/`,
přes kterou se schůzka zakládá, posouvá, ruší a přeposílá; Kalendář už jede přes ni.

## Než začneš

1. Skill `zakaziq-memory` (začátek), pak `zakaziq-workspace-backend`.
2. Založ worktree: `git worktree add .claude/worktrees/schuzky-jednotne -b admin/schuzky-jednotne main`,
   zkopíruj `node_modules` (ne odkaz) a `.env.local`. Ověř `git status` v hlavní složce, cizí změny nech být.
3. Přečti `docs/admin/SCHUZKY-PLAN.md` oddíly 2–5, 7, 8 a R-177, R-137, R-174, R-175 v `memory/rozhodnuti.md`.
4. Projdi kód: `lib/admin/meetings.ts` (celý), `lib/admin/{meeting-reminders,meeting-email,meeting-ics,attendance,
   deferred,deferred-jobs,lead-mail-target,contacts}.ts`, `lib/admin/google/calendar.ts`, `app/calendar-actions.ts`
   (`createCalendarMeeting`, `makeEventMeeting`, `moveCalendarEvent`, `updateCalendarEvent`, `deleteCalendarEvent`),
   migrace 115, 128, 157, 158, 159, testy `lib/__tests__/admin-schuzk*.test.ts`, `admin-ucast-schuzka.test.ts`,
   pomocník `lib/__tests__/helpers/admin-pglite.ts`.

## Rozsah

- **Migrace** (číslo ověř `ls migrations`) podle plánu oddíl 7: `meeting_guests`, kopie dnešních schůzek do hostů
  (token účasti se přenese), `calendar_events.source` a `contact_id` s doplněním, `meeting_reminders.guest_id`,
  `voice_meetings.calendar_event_id` (doplnit jen při jednoznačné shodě), trigger účasti z 157 pro hosty.
  Idempotentní, aditivní, staré sloupce se nemažou.
- **Služba** `lib/admin/meetings/` (rozděl dnešní `meetings.ts`, starý soubor nech jako přesměrování, ať nic
  nespadne): `createMeeting`, `addGuest`, `removeGuest`, `moveMeeting`, `cancelMeeting`, `resendInvite`,
  `undoMeeting`, `listMeetings` podle plánu oddíl 5. Pozvánky, zprávy o změně a zrušení per host přes
  `admin_deferred` (15 s, Zpět). `cancelMeeting` **lead nemaže**, přepíše příští akci na „Domluvit nový termín“.
  Jeden lead na kontakt (D-S8).
- `renderMeetingEmail` a `.ics` per host (odkaz `/schuzka/<token hosta>`); připomínky per host.
- `lib/admin/attendance.ts` a `app/schuzka/[token]/`: token nejdřív v hostech, pak na události (staré odkazy).
- **Kalendář na službě:** `createCalendarMeeting`, `makeEventMeeting`, `moveCalendarEvent`, `deleteCalendarEvent`
  a přesun v `updateCalendarEvent` volají službu. Formulář zatím beze změny vzhledu (jeden host z dnešního pole).

## Mimo rozsah

Nový formulář a panel (SC02, SC03), Hovory, okno e-mailu, AI asistent (SC02), konzultace z prostoru (SC04),
mazání starého kódu (SC05).

## Testy

- `lib/__tests__/admin-schuzky-jednotne.test.ts` (PGlite, podstrčený Google a Resend):
  migrace dvakrát po sobě; kopie staré schůzky do hosta se stejným tokenem; `createMeeting` se dvěma hosty →
  jedna událost, dva hosté, jeden lead na kontakt, dvě pozvánky ve frontě; Zpět do 15 s nic nepošle a smaže Meet;
  `addGuest` pošle jen novému; `moveMeeting` dá oběma nový token a zprávu; `cancelMeeting` lead nechá
  a příští akci přepíše; selže-li zápis, Meet se smaže; starý token na události dál otevře stránku účasti.
- Stávající testy schůzek, účasti a fronty odkladů projdou beze změny očekávání (kromě mazání leadu, D-S6 —
  test uprav a napiš proč).

## Migrace na testovací Neon

Zeptej se Kryštofa. Se souhlasem `node scripts/apply-migration.js migrations/<číslo>_….sql`. Bez souhlasu
ať admin na databázi bez migrace nespadne (chyba schématu → stará cesta, jako u 105) a zapiš to do Otevřených problémů.

## Ověření v prohlížeči

Kalendář: nová schůzka s Meetem, přesun +15 min, zrušení. Ověř, že vzhled i chování jsou jako před sezením.
Bez přihlášení přes dočasnou stránku s vymyšlenými daty, jinak napiš, co nešlo.

## Hotovo, když

- Migrace je v repu a test v PGlite prochází dvakrát po sobě.
- Služba má všechny funkce z plánu oddíl 5 s testy a Kalendář přes ni zakládá, posouvá i ruší.
- Zrušení schůzky nesmaže lead.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.
- `.claude/security/DECISIONS.md` má nový záznam (číslo ověř, v době plánu poslední #077): hosté schůzky,
  jejich e-maily a telefony, token účasti per host, staré tokeny. `STATE.md` řádek. Sync `--write` a `--check`.
- `docs/admin/AGENTS-ADMIN.md` má oddíl „Schůzky s Google Meet“ (model, služba) a katalog tabulek.

## Konec sezení

`web-security-review` na změnu. Skill `zakaziq-memory` (changelog: migrace aplikovaná: ne / testovací Neon
ano-ne). Stav SC01 v plánu oddíl 11. Commit `feat: schůzky model a služba`.
