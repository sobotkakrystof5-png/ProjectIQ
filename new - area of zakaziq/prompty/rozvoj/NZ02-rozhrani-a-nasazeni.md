# NZ02 — rozhraní, ověření a nasazení

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/nabidka-zakazka`, větev `admin/nabidka-zakazka`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/NABIDKA-ZAKAZKA-PLAN.md`.

## Cíl jednou větou

Po výběru variant klient uvidí jasnou větu, já v adminu najdu zakázku, koncept zálohy a na Dnes akci Poslat zálohu, a vše běží naostro.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`, `web-security-audit`.
2. Přečti `docs/admin/NABIDKA-ZAKAZKA-PLAN.md` oddíly 1, 2, 3, 6, 7 (NZ02), 8, 9, 10 a stav NZ01 v oddílu 9.
3. Projdi: `app/nabidka/[token]/page.tsx`, `app/nabidka/[token]/actions.ts`, `lib/admin/offers/accept.ts` (z NZ01),
   `lib/admin/offers/proposals.ts`, `lib/admin-today.ts` (`pickFocus`), detail zakázky a detail nabídky v adminu (cesty plán neuvádí, najdi je v kódu).
4. Zkontroluj, že NZ01 je v oddílu 9 hotové; když ne, řekni to a skonči.
5. Ověř IBAN v profilu dodavatele (`/dashboard/faktury/dodavatel`). Když chybí, připomeň to a pokračuj, záloha bez něj nemá QR.

## Rozsah

- Detail zakázky: štítek „Z nabídky · Doporučená · 24 000 Kč“ s odkazem na nabídku; karta Platby ukáže koncept zálohy.
- Dnes: fokus „Klient přijal nabídku → Poslat zálohu“ (jedna akce = `Schválit a poslat` konceptu, R-117), vložit do `pickFocus`
  (`lib/admin-today.ts:125`) za požadavky klientů.
- Nabídky › detail: u přijaté nabídky odkaz „Otevřít zakázku“.
- `/nabidka/<token>`: po výběru věta „Děkujeme. Do 24 hodin vám pošleme zálohovou fakturu.“; když záloha už odešla, místo přepínače
  variant věta „Variantu teď změníme spolu, napište nám“.
- Texty projdou `zakaziq-ux-texty-cs`.

## Mimo rozsah

Elektronický podpis, platba kartou, smlouva k nabídce, automatické odeslání zálohy (plán oddíl 11). Ostatní oblasti (RP, NA, SW, PV) beze změny.

## Testy

Plán pro toto sezení nemá vlastní testy. Testy z NZ01 zůstanou zelené (`npm test`).

## Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty na 390 a 1280 px, plochy ≥ 44 px, konzole bez chyb; za přihlášením co nešlo, napiš. Dočasnou stránku smaž.

## Hotovo, když

- Oddíl 6 hotový a ověřený na dočasné stránce.
- Oddíl 10 splněný a zapsaný v oddílu 9; co nešlo ověřit, je v Otevřených problémech v `memory/memory.md`.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Se souhlasem Kryštofa

- Migrace na produkci (NZ01).
- Práva `admin_app` (`node scripts/admin-create-role.js`).
- Sloučení do `main`.
- Push.
- Ostrý průchod: zkušební nabídka na vlastní e-mail → vybrat variantu z telefonu → zakázka a koncept v adminu → Poslat zálohu na vlastní e-mail → PDF s QR.

Každý krok jen po výslovném ano v konverzaci.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav NZ02 v plánu oddíl 9. Commit `feat: nabídka zakázka rozhraní a nasazení`.
