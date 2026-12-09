# SW03 — PageSpeed, poptávky z webu a grafy

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/sprava-webu`, větev `admin/sprava-webu`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/SPRAVA-WEBU-PLAN.md`.

## Cíl jednou větou

U každého webu vidím rychlost (PageSpeed), poptávky z webu a grafy dostupnosti.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-design-dilky`, `web-security-review`.
2. Přečti `docs/admin/SPRAVA-WEBU-PLAN.md` oddíly 1, 2, 3, 5, 6, 7 (SW03), 8, 9 a stav SW02 v oddílu 9.
3. Projdi: `lib/admin/sites/checks.ts` (z SW02), `components/admin/sites/` (grafy a karta), `app/dashboard/sprava/[id]/page.tsx`,
   `lib/portal/web-leads.ts` (`web_lead_months`), migrace 126 (`project_web_keys`, `project_web_events`).
4. Zkontroluj, že SW02 je v oddílu 9 hotové; když ne, řekni to a skonči.
5. Projdi s Kryštofem rozhodnutí D-SW8 (u doporučení jedna věta proč), zapiš R-xxx a uprav plán oddíl 2.

## Rozsah

- PageSpeed jednou týdně přes `PAGESPEED_API_KEY`: mobil a počítač, skóre a LCP, CLS, INP. Ukládá se do `last_pagespeed`
  (v `lib/admin/sites/checks.ts`). Bez klíče se PageSpeed přeskočí bez chyby.
- Env `PAGESPEED_API_KEY` do `.env.example` a `docs/AGENTS-REFERENCE.md`.
- Poptávky z webu (`project_web_events` přes zakázku webu) do Přehledu v detailu webu.
- Grafy v detailu: dostupnost za 30 a 90 dní, PageSpeed za 12 týdnů. Jednoduché SVG, bez nové knihovny.

## Mimo rozsah

Měsíční zpráva (SW04), nasazení a registrace `pg_cron` (SW05).

## Testy

- Zpracování odpovědi PageSpeed (podvržená).
- Týdenní rytmus.
- Bez klíče se PageSpeed přeskočí bez chyby.
- Výpočet dostupnosti v % z kontrol.

## Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty na 390 a 1280 px, plochy ≥ 44 px, konzole bez chyb; grafy v obou tématech. Za přihlášením co nešlo, napiš.
Dočasnou stránku smaž.

## Hotovo, když

- Testy z oddílu Testy prošly, build prošel.
- Grafy ověřené na dočasné stránce v obou tématech.
- R-xxx zapsané (D-SW8).
- Zápis do `.claude/security/` (odchozí požadavky na PageSpeed API), pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav SW03 v plánu oddíl 9. Commit `feat: správa PageSpeed poptávky a grafy`.
