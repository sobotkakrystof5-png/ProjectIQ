# RP01 — ranní přehled

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/ranni-prehled`, větev `admin/ranni-prehled`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/RANNI-PREHLED-PLAN.md`.

## Cíl jednou větou

Každé ráno v 7:00 dostanu e-mail a na Dnes stejný přehled: schůzky dne, komu volat, horké nabídky a peníze.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`.
2. Přečti `docs/admin/RANNI-PREHLED-PLAN.md` oddíly 1, 2, 3, 4, 5, 6, 7 (RP01), 8, 9.
3. Projdi: `app/api/cron/send-reminders/route.ts`, `lib/admin/ops-summary.ts`, `app/dashboard/page.tsx`,
   `lib/admin-today-queries.ts`, `lib/admin-today.ts`, `components/admin/cold/today-card.tsx`, `lib/admin/cold/today.ts`, `lib/email.ts`.
4. Založ worktree a větev z `main` podle `ROZVOJ-PLAN.md` oddíl 3.
5. Projdi s Kryštofem rozhodnutí D-RP1, D-RP2, D-RP3 a D-RP7 (u každého doporučení jedna věta proč), zapiš R-xxx a uprav plán oddíl 2.

## Rozsah

- `lib/admin/briefing/load.ts`: `briefingQueries(today)` jednou dávkou (R-092); schůzky dne, komu volat (D-RP3), horké a bez reakce nabídky (D-RP2),
  faktury po splatnosti a dnes splatné, koncepty, požadavky klientů, včerejší cold výkon.
- `lib/admin/briefing/model.ts`: čisté funkce, prázdné sekce se vynechají, `isEmpty`.
- `lib/admin/briefing/email.ts`: text přes `sendBrandedEmail` (`lib/email.ts`), odkazy absolutní z `NEXT_PUBLIC_APP_URL`.
- Route `app/api/cron/ranni-prehled/route.ts`: GET/POST, `verifyBearerApiKey(req,'MORNING_BRIEF_SECRET') || verifyCronSecret(req)`,
  odešle jen jednou denně přes `claimToday('morning_brief')` v `cron_runs` (ověř, že `claimToday` bere klíč), jen po 7:00 Praha.
  Registrace v `pg_cron` až v RP02.
- Blok „Ranní přehled“ nad dnešním obsahem na Dnes, sbalitelný. Nesmí zdvojit kartu cold callingu ani seznam schůzek.
- Vypínač ranního e-mailu v Profilu (`admin_settings`, klíč `briefing`), výchozí zapnuto (D-RP7).
- Env `MORNING_BRIEF_SECRET` do `.env.example` a `docs/AGENTS-REFERENCE.md`.

## Mimo rozsah

Podklady ke schůzce, e-mail s podklady a nasazení včetně `pg_cron` (RP02). AI shrnutí a web push nejsou v oblasti (plán oddíl 11).

## Testy

- Model: prázdný den = žádný e-mail, pořadí sekcí, horká vs. bez reakce, letní čas a půlnoc Praha.
- Dávka nad PGlite v jednom kole (`admin-db-rounds`).
- Route vrátí 401 bez klíče.
- Druhé volání týž den nic neodešle (podvržený Resend).

## Ověření v prohlížeči

E-mail vykreslený do HTML souboru a otevřený v prohlížeči; Dnes na dočasné stránce na 390 a 1280 px. Dočasnou stránku smaž.

## Hotovo, když

- Testy z oddílu Testy prošly.
- R-xxx zapsané (D-RP1, D-RP2, D-RP3, D-RP7).
- Registrace `pg_cron` je v plánu popsaná krok za krokem (provede se v RP02 se souhlasem).
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav RP01 v plánu oddíl 9. Commit `feat: ranní přehled e-mail a blok na Dnes`.
