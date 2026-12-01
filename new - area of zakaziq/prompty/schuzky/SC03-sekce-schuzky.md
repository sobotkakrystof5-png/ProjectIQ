# SC03 — Sekce Schůzky, panel schůzky všude, Připojit se

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/schuzky-jednotne`,
> větev `admin/schuzky-jednotne`. Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Sekce Schůzky ukáže všechny schůzky (nadcházející, kalendář, proběhlé s nahrávkou) a všude, kde schůzku
otevřu, je tentýž panel s Připojit se, hosty, Přidat kontakt, Posunout a Zrušit.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`.
2. **Větev `admin/schuzky-jedna-karta`** (commit `ac38491`, jedna karta „Shrnutí pro klienta“ u nahrávek) mění
   tutéž sekci. Zjisti, jestli je v `main`; když ne, zeptej se Kryštofa a se souhlasem ji slouč do své větve
   před prací.
3. Přečti `docs/admin/SCHUZKY-PLAN.md` oddíly 1, 6 a 11.
4. Projdi: `app/dashboard/schuzky/page.tsx`, `components/admin/voice/{meetings,meeting-summary-editor,meeting-share,
   meeting-controls}.tsx`, `lib/admin/voice/meetings.ts`, `components/SmartCalendar.tsx` (detail události, filtry),
   `lib/admin/calendar.ts`, `components/admin/meeting-reschedule.tsx`, `lib/admin-nav.ts`, `components/admin/card.tsx`,
   `components/ui/sheet.tsx`.

## Rozsah

- **`MeetingPanel`** (`components/admin/meetings/meeting-panel.tsx`) podle plánu oddíl 6.2: čas, Připojit se
  (nová karta, `rel="noopener"`), hosté s účastí a stavem pozvánky, **Přidat kontakt** (našeptávač → `addGuest`,
  pozvánka jen jemu se Zpět), Odebrat hosta, Poslat znovu, Posunout a Zrušit (`meeting-reschedule.tsx`),
  zakázka, kontakt; po schůzce nahrávka a shrnutí.
- Panel v detailu schůzky v `SmartCalendar` (hlavní kalendář i jeho kopie v Dnes a Hovorech), v Hovorech
  u leadu se schůzkou, v detailu kontaktu (karta Schůzky: nadcházející a proběhlé) a v AI asistentovi.
- **Sekce Schůzky** (`app/dashboard/schuzky/`, `?pohled=nadchazejici|kalendar|probehle`):
  - Nadcházející: Dnes / Tento týden / Později z `listMeetings`, Připojit se a účast u řádku, „Nová schůzka“.
  - Kalendář: `SmartCalendar` s filtrem jen schůzky; klik do volného času → `MeetingForm`; stejné akce jako hlavní kalendář.
  - Proběhlé: schůzky a jejich nahrávka a shrnutí (dnešní obsah Voice), „Nahrávky bez schůzky“ s Přiřadit ke
    schůzce (zapíše `voice_meetings.calendar_event_id`, návrh z `meetingContactSuggestions`).
- Detail nahrávky Voice odkazuje na svou schůzku a naopak.

## Mimo rozsah

Konzultace v panelu (napojí SC05 po SC04), Dnes (SC05), aplikace Voice na Macu.

## Testy

- `listMeetings` pro rozsah, kontakt a zakázku (jedno kolo dávky, strop v `admin-db-rounds.test.ts`, pokud pro stránku existuje).
- Přiřazení nahrávky ke schůzce a odpojení; cizí id odmítnuto.
- Přidání a odebrání hosta přes server action (jen jemu pozvánka / zrušení).

## Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty: tři pohledy a panel na 390, 768, 1280 a 1440 px, bez vodorovného přetečení,
plochy ≥ 44 px, focus v panelu, Escape zavírá, konzole bez chyb. Za přihlášením Schůzky, Kalendář, Kontakt,
Hovory; co nešlo, napiš. Dočasnou stránku smaž.

## Hotovo, když

- Schůzky mají tři pohledy a změna v kalendáři Schůzek je vidět v hlavním kalendáři.
- Panel je stejný v Kalendáři, Schůzkách, Hovorech, Kontaktu a AI asistentovi, s Připojit se a Přidat kontakt.
- Nahrávka Voice je u své schůzky.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav SC03 v plánu oddíl 11. Commit `feat: schůzky sekce a panel`.
