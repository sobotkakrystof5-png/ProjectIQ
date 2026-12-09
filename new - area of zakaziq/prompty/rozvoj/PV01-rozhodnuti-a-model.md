# PV01 — rozhodnutí, model a výpočty

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/provize`, větev `admin/provize`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/PROVIZE-PLAN.md`.

## Cíl jednou větou

Vím, jak program funguje (kód, sleva, provize, výplata), a mám model a výpočty připravené pro další sezení.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `grilling` (krátce, jen otázky D-PV3–D-PV8), `zakaziq-workspace-backend`, `web-security-review`.
2. Přečti `docs/admin/PROVIZE-PLAN.md` oddíly 1, 2, 3, 4, 5, 7 (PV01), 8, 9.
3. Projdi: `lib/lead-origins.ts`, `lib/admin/contact-gdpr.ts`, `lib/admin/offers/pricing.ts`, `lib/admin/project-payments.ts`,
   `app/costs-actions.ts`, `lib/admin/memory/facts.ts` (štítek `referral`).
4. Založ worktree a větev z `main` podle `ROZVOJ-PLAN.md` oddíl 3.
5. Projdi s Kryštofem všech D-PV1 až D-PV12 (u každého doporučení jedna věta proč). D-PV3, D-PV4, D-PV5 a D-PV8 jsou obchodní nebo daňové
   otázky, ať je Kryštof rozhodne. Zapiš R-xxx a uprav plán oddíl 2.

## Rozsah

- Projít D-PV1–D-PV12, zapsat R-xxx, upravit plán.
- Migrace PV01 (oddíl 4, číslo ověř `ls migrations` na `main` i ve větvi): `referral_partners`, `referral_codes`,
  `referral_attributions` (UNIQUE `contact_id`), `referral_commissions` (UNIQUE `project_id`), sloupce podle plánu.
  Práva `admin_app`; katalog v `docs/admin/AGENTS-ADMIN.md`.
- `lib/admin/referrals/model.ts`: generátor kódu (D-PV2), normalizace, výpočet slevy a provize (haléře, zaokrouhlení na celé Kč),
  přechody stavů.
- `lib/admin/referrals/service.ts`: partner, kódy, `attribute(contactId, code, source)` (D-PV7), `commissionForProject`,
  `markPayable`, `markPaid`, `cancel`. Bez háčků do zakázek (ty jsou v PV03 a PV04).
- GDPR výmaz a export kontaktu v `lib/admin/contact-gdpr.ts` zahrnou partnera (D-PV9, oddíl 4).

## Mimo rozsah

Rozhraní Partneři (PV02), kód na nabídce a ve formulářích (PV03), háčky provizí a stránka partnera (PV04), nasazení (PV05).

## Testy

- Generátor: unikát, bez záměnných znaků (0/O, 1/I).
- Výpočty: procento, pevná částka, nula, zaokrouhlení, sleva větší než cena.
- Atribuce: první vyhrává a vyprší.
- Stávající klient není nový.
- Přechody stavů.
- GDPR.
- Migrace dvakrát po sobě.

## Ověření v prohlížeči

Není potřeba, sezení nemá UI.

## Hotovo, když

- Testy z oddílu Testy prošly.
- R-xxx zapsané (D-PV1–D-PV12), plán upravený.
- Zápis do `.claude/security/` (nové tabulky s osobními údaji, včetně čísla účtu), pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav PV01 v plánu oddíl 9. Commit `feat: provize rozhodnutí model a výpočty`.
