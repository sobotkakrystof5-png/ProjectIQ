# PV04 — životní cyklus provize a stránka partnera

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/provize`, větev `admin/provize`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/PROVIZE-PLAN.md`.

## Cíl jednou větou

Po zaplacení zakázky mám provizi k výplatě, po výplatě náklad, a partner vidí svůj stav na své stránce bez jmen klientů.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `humanize-text-cs`, `web-security-review`.
2. Přečti `docs/admin/PROVIZE-PLAN.md` oddíly 1, 2, 3, 5, 6, 7 (PV04), 8, 9 a stav PV03 v oddílu 9.
3. Projdi: `lib/admin/referrals/service.ts` (`markPayable`, `markPaid`, `cancel`), `lib/admin/referrals/public.ts`,
   `lib/admin/project-payments.ts` (zaplacení zakázky, R-125), `app/actions.ts` (`insertProjectIncome`), `app/costs-actions.ts` (zápis nákladu),
   `lib/notifications.ts` (upozornění), `lib/email.ts` (`sendBrandedEmail`).
4. Zkontroluj, že PV03 je v oddílu 9 hotové; když ne, řekni to a skonči.

## Rozsah

- Háček zaplacení: provize přechází do `payable` na všech místech, kde se zakázka stane zaplacenou. Podle D-PV6 jen po zaplacené
  finální faktuře nebo po „Peníze dorazily“, záloha nestačí.
- Storno (`cancelled`) při smazání zakázky a při zrušení.
- Vyplaceno: zápis do `costs` (kategorie Provize, `project_id`) a koncept e-mailu partnerovi s potvrzením. Vyplaceno se dá vrátit (Zpět).
- Stránka partnera `/partner/<token>`: hash tokenu, noindex, kód, odkaz, tabulka provizí bez jmen klientů (např. „Doporučení 1 · zaplaceno · 2 400 Kč“),
  podmínky programu podle D-PV10. Text napíše agent, schvaluje Kryštof (vzor R-079).
- Upozornění „provize k výplatě“ přes `lib/notifications.ts`.
- Texty projdou `humanize-text-cs`.

## Mimo rozsah

Automatické výplaty (banka, Stripe Connect), víceúrovňové provize, přihlášení partnerů (plán oddíl 11). Nasazení je v PV05.

## Testy

- Zaplacení zálohy nestačí, zaplacení finální faktury ano.
- Dvojí zaplacení nezdvojí provizi.
- Vyplaceno a Zpět smaže i náklad.
- Stránka partnera neukáže cizí data a jména (test nad PGlite).
- Token po deaktivaci partnera vrátí 404.

## Ověření v prohlížeči

Stránka partnera a upozornění na 390 a 1280 px na dočasné stránce s vymyšlenými daty, plochy ≥ 44 px, konzole bez chyb. Za přihlášením co nešlo, napiš. Dočasnou stránku smaž.

## Hotovo, když

- Testy z oddílu Testy prošly, build prošel.
- Podmínky programu schválené Kryštofem (D-PV10).
- Zápis do `.claude/security/` (veřejná stránka s tokenem), pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav PV04 v plánu oddíl 9. Commit `feat: provize vyplacení a stránka partnera`.
