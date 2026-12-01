# SC06 — Nasazení a ostrý průchod

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md`.
> **Každý krok na produkci jen s výslovným souhlasem Kryštofa v konverzaci.**

## Cíl jednou větou

Dostat jednotné schůzky na produkci bez výpadku a projít je naostro na vlastním e-mailu a telefonu.

## Než začneš

1. Skill `zakaziq-memory` (začátek). Stav SC01–SC05 v `docs/admin/SCHUZKY-PLAN.md` oddíl 11; všechny musí být hotové.
2. `git log main..admin/schuzky-jednotne`, rebase na aktuální `main`, celá sada testů a `npm run build`.
3. Přečti `memory/memory.md` → Spuštění SP02 (admin běží rolí `admin_app`, migrace přes `DATABASE_URL_OWNER`
   nebo Neon MCP, po nové tabulce `node scripts/admin-create-role.js`).

## Kroky (každý potvrdí Kryštof)

1. **Migrace na produkci** (aditivní, smí před deployem): `scripts/apply-migration.js` s připojením vlastníka
   nebo Neon MCP, zápis do `public.schema_migrations`. Ověř čtením: tabulka `meeting_guests`, počet zkopírovaných
   hostů = počet schůzek s `invite_to`, tokeny přenesené, trigger zapnutý.
2. **Práva `admin_app`**: `node scripts/admin-create-role.js --env …`, ověř `INSERT` do `meeting_guests`.
3. **Merge a push** `admin/schuzky-jednotne` → `main`, sledovat nasazení ve Vercelu (Ready, bez běhových chyb 30 min,
   minutový spouštěč dál zapisuje `reminders_tick_at`).
4. **Veřejně:** `/`, `/login` 200, `/dashboard/schuzky` 307, `/schuzka/<nesmysl>` 404, starý odkaz na účast
   z některé odeslané pozvánky dál funguje.
5. **Ostrý průchod s Kryštofem** (vlastní e-mail a telefon):
   - Schůzky → Nová schůzka za ~70 min s vlastním kontaktem → za 15 s e-mail s Meetem a `.ics`, v Google Kalendáři událost.
   - Připojit se otevře Meet.
   - Přidat kontakt (druhý vlastní e-mail) → e-mail dorazí jen jemu.
   - Potvrdit účast z e-mailu → značka v panelu.
   - Posunout o 30 min → oba dostanou zprávu, Google má nový čas, starý odkaz na účast 404.
   - Zrušit → oba dostanou zrušení, lead v Hovorech zůstal s „Domluvit nový termín“.
   - Okno Poslat e-mail → šablona Schůzka otevře formulář, nic neodejde hned.
   - Konzultace v `/klient` (zkušební prostor) → přesun z adminu → klient vidí nový čas a dostal e-mail.
   - SMS 10 min před (u schůzky, která nezrušená doběhne).
6. `web-security-audit` po nasazení.

## Hotovo, když

- Migrace a kód na produkci, bez běhových chyb.
- Ostrý průchod zapsaný v plánu oddíl 11 (co prošlo, co ne).
- Otevřené problémy v `memory/memory.md` doplněné o to, co naostro neprošlo.

## Konec sezení

Skill `zakaziq-memory` (changelog: migrace aplikovaná na produkci ano, commit a nasazení). Stav SC06 v plánu.
Commit `docs: schůzky na produkci`.
