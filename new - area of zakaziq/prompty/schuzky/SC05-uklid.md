# SC05 — Úklid, Dnes a hlídací test

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/schuzky-jednotne`,
> větev `admin/schuzky-jednotne`. Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Smazat staré cesty ke schůzkám, aby nemohly vzniknout znovu, srovnat Dnes a napojit konzultace do panelu.

## Než začneš

1. Skill `zakaziq-memory` (začátek). Stav SC02–SC04 v `docs/admin/SCHUZKY-PLAN.md` oddíl 11 — když něco
   z nich není hotové, řekni to a dělej jen to, co na něm nezávisí.
2. Projdi plán oddíl 5 (co zanikne) a `lib/__tests__/admin-odklad-guard.test.ts` (vzor hlídacího testu).

## Rozsah

- Smazat nebo přesměrovat: `lib/admin/lead-meeting.ts` (`sendLeadMeetingEmail`, `applySchedule`), staré funkce
  v `lib/admin/meetings.ts`, `ensureMeet` v `lib/admin/consultations.ts`, CTE přesunu v `updateCalendarEvent`,
  `admin_lead_reschedule` u schůzek (funkce v DB zůstává pro hovory bez Meetu), mazání Meetu v `deleteLead`.
- Hlídací test `lib/__tests__/admin-schuzky-guard.test.ts`: `createMeetEvent`, `moveGoogleEvent` a `deleteGoogleEvent`
  se volají jen z `lib/admin/meetings/` (a `lib/admin/google/`); žádné `DELETE FROM client_leads` vázané na schůzku.
- **Dnes** (`lib/admin-today-queries.ts`): „Nejbližší schůzky“ z `listMeetings`, konzultace jednou, s Připojit se.
- Konzultace v `MeetingPanel` (Posunout a Zrušit přes SC04).
- Kalendář (`lib/admin/calendar.ts`): zrcadlová událost konzultace a lead se ukážou jednou.
- Dokumentace: `docs/admin/AGENTS-ADMIN.md` oddíl „Schůzky s Google Meet“ celý (vstupy, služba, panel, Schůzky,
  připomínky, účast, konzultace), `memory/index.md` řádek „Schůzky“ v tabulce „Kde co najít“.

## Mimo rozsah

Nasazení (SC06), nové funkce.

## Testy

Hlídací test; Dnes bez duplicit (konzultace + lead + událost = jeden řádek); celá sada `npm test`.

## Ověření v prohlížeči

Dnes, Kalendář a Schůzky na 390 a 1280 px proti testovacímu Neonu nebo dočasné stránce. Co nešlo, napiš.

## Hotovo, když

- Žádný starý zakladatel Meetu v kódu, hlídací test zelený.
- Dnes a Kalendář ukazují každou schůzku jednou.
- `npx tsc --noEmit`, `npm test`, `npm run build` (ne jen `build:check`) prošly.
- Dokumentace a index aktualizované.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav SC05 v plánu oddíl 11. Commit `refactor: schůzky úklid starých cest`.
