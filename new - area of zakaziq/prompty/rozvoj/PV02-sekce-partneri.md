# PV02 — sekce Partneři a ruční přiřazení kódu

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/provize`, větev `admin/provize`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/PROVIZE-PLAN.md`.

## Cíl jednou větou

V adminu najdu partnery a jejich kódy a kód můžu ručně přiřadit kontaktu, poptávce, hovoru nebo firmě z cold callingu.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`.
2. Přečti `docs/admin/PROVIZE-PLAN.md` oddíly 1, 2, 3, 5, 6, 7 (PV02), 8, 9 a stav PV01 v oddílu 9.
3. Projdi: `lib/admin-nav.ts` (kde jsou obchodní sekce), `lib/admin/referrals/service.ts` a `lib/admin/referrals/model.ts` (z PV01),
   `components/LeadCard.tsx`, `components/LeadsTable.tsx`, `lib/admin/cold/` (firma z cold callingu), `lib/admin-today.ts` (řádek na Dnes).
4. Zkontroluj, že PV01 je v oddílu 9 hotové; když ne, řekni to a skonči.

## Rozsah

- Položka menu Partneři ve skupině s Kontakty (ověř v `lib/admin-nav.ts`).
- Výpis partnerů: jméno, kód, přivedení, zaplaceno, k výplatě.
- Detail partnera: kódy, doporučení, provize, odkaz na stránku partnera, Zkopírovat odkaz.
- Nový partner z existujícího kontaktu, nebo nový kontakt.
- Kódy: upravit, vypnout.
- Pole „Doporučil(a)“ s našeptávačem kódu u kontaktu, poptávky, Hovorů a firmy z cold callingu. Ruční přiřazení respektuje D-PV7.
- Pohled K výplatě: provize ve stavu `payable`, u každé tlačítko Vyplaceno (se Zpět) a součet. Zatím bez háčků, data z testů.
- Server actions se Zodem, `requireAuth` a výsledkem `Result`.
- Řádek na Dnes „N provizí k výplatě“, jen když nějaká je.

## Mimo rozsah

Kód na nabídce a ve formulářích (PV03), háčky provizí a stránka partnera (PV04), nasazení (PV05).

## Testy

- Server actions: Zod, `requireAuth`, `Result`.
- Výpis se načte jedním kolem.
- Ruční přiřazení respektuje D-PV7.
- Migrace dvakrát po sobě, pokud sezení nějakou přidá.

## Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty na 390 a 1280 px, plochy ≥ 44 px, konzole bez chyb; za přihlášením co nešlo, napiš. Dočasnou stránku smaž.

## Hotovo, když

- Testy z oddílu Testy prošly, build prošel.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav PV02 v plánu oddíl 9. Commit `feat: provize sekce Partneři a ruční kód`.
