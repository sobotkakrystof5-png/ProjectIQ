# SC04 — Konzultace z klientského prostoru v jednom systému

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/schuzky-jednotne`,
> větev `admin/schuzky-jednotne`. Platí společná pravidla z `00-README.md`. Jde souběžně se SC03.

## Cíl jednou větou

Konzultace, kterou si klient zarezervuje sám, je normální schůzka: admin ji posune i zruší, klient dostane
zprávu a vidí změnu v prostoru, připomínky a potvrzení účasti fungují stejně jako u ostatních schůzek.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-workspace-backend`.
2. Přečti `docs/admin/SCHUZKY-PLAN.md` oddíly 2 (D-S5), 3.1 řádek 5, 7, 8 a R-126, R-162 (kalendář), R-156.
3. Projdi: migrace 123, 144, 153; `lib/admin/consultations.ts`, `lib/admin/upcoming-reminders.ts`,
   `app/klient/projekt/[id]/actions.ts`, `app/portal-actions.ts`, `lib/portal/` (události a konzultace),
   `lib/admin/meeting-email.ts` (`renderConsultationEmail`), funkce `admin_slot_ensure_event`, `consultation_move`,
   `consultation_cancel` v migracích.

## Rozsah

- Migrace (pokud SC01 ještě nemá): `admin_consultation_move`, `admin_consultation_cancel` — bez 24h pravidla
  klienta, s kontrolou kolize, zápis do `consultation_cancellations`, propis do `portal.events`.
- Rezervace klientem (`finishConsultationBooking`) zakládá Meet a hosta přes službu (`createMeeting` s `source = prostor`,
  host = člen prostoru), e-mail `renderMeetingEmail` s úvodem pro konzultaci, `.ics` a odkazem na účast.
- Přesun a zrušení klientem (`finishConsultationMove`, `finishConsultationCancel`) přes `moveMeeting` / `cancelMeeting`.
- `moveMeeting` a `cancelMeeting` u konzultace volají nové SQL; admin tak konzultaci posune i zruší z panelu.
- Připomínky: konzultace se schůzkou jen z `meeting_reminders`; `upcoming-reminders.ts` je přeskočí. Konzultace
  rezervované před nasazením dostanou plán připomínek jednorázově (bez dvojích zpráv).
- Lead u konzultace typ `meeting` (ne `call`), jeden lead na kontakt.

## Mimo rozsah

Pravidla volna klienta (R-126), vzhled klientského prostoru (jen data se mění), Workspace.

## Testy

- Rezervace klientem → událost, host, pozvánka s `.ics` a tokenem; žádná připomínka dvakrát (staré flagy + nové).
- Admin posune konzultaci → klient e-mail, `portal.events` nový čas, Google posunutý; admin zruší → záznam
  ve `consultation_cancellations`, klient zprávu, lead zůstane.
- Klient posune do 24 h dál nesmí; admin smí.
- Stávající testy KP14 a KP22 projdou.

## Ověření v prohlížeči

`/klient` konzultace na 390 a 1280 px proti testovacímu Neonu (pokud má migrace), jinak napiš, co nešlo.

## Hotovo, když

- Admin konzultaci posune i zruší a klient to vidí.
- Konzultace mají připomínky a odkaz na účast jako ostatní schůzky, nic nechodí dvakrát.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.
- DECISIONS doplněno (přesun konzultace adminem mimo pravidla klienta).

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav SC04 v plánu oddíl 11. Commit `feat: schůzky konzultace v systému`.
