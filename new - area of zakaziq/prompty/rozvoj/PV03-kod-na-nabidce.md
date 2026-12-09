# PV03 — kód na nabídce, ve formulářích a u zakázek

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/provize`, větev `admin/provize`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/PROVIZE-PLAN.md`.

## Cíl jednou větou

Nový klient zadá kód na nabídce nebo ve formuláři, dostane slevu, a při založení zakázky vznikne partnerovi provize ve stavu `pending`.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`.
2. Přečti `docs/admin/PROVIZE-PLAN.md` oddíly 1, 2, 3, 4, 5, 6, 7 (PV03), 8, 9 a stav PV02 v oddílu 9.
3. Projdi: `app/nabidka/[token]/page.tsx`, `app/nabidka/[token]/actions.ts`, `lib/admin/offers/proposals.ts` (`chooseVariant`),
   `lib/admin/offers/accept.ts` (z NZ01), `lib/admin/offers/pricing.ts`, `types/web-lead.ts`, `lib/web-leads.ts`,
   `lib/admin/referrals/service.ts` a `lib/admin/referrals/public.ts` (z PV01–PV02).
4. Zkontroluj, že PV02 je v oddílu 9 hotové a že NZ01 je v `main` (zakázka z nabídky); když ne, řekni to a skonči.

## Rozsah

- Migrace PV03 (oddíl 4, číslo ověř `ls migrations` na `main` i ve větvi): `offer_proposals.referral_code_id` NULL,
  `offer_proposals.discount_amount` NULL, `client_leads.referral_code text NULL`, `projects.referral_code_id` NULL.
  Zdroj „Doporučení“ (D-PV12) do výčtů podle toho, kde žijí (CHECK nebo kód).
- Pole kódu na `/nabidka/<token>`: ověření kódu (rate limit jako `offer_choose`), sleva v cenách variant, uložení při výběru.
  `acceptOfferToProject` počítá s cenou po slevě. `sent_variants` se nemění; cena po slevě se počítá na serveru a ukládá do výběru.
- `referralCode` ve `types/web-lead.ts` a v `lib/web-leads.ts`: uložit k poptávce a ke kontaktu. Neplatný kód nic nerozbije.
- Háček vzniku provize při založení zakázky (`acceptOfferToProject`, `convertLeadToProject`, ruční zakázka s kontaktem): provize `pending`.
- Zadání pro repa webů (`?kod=` z adresy do skrytého pole, D-PV11) do `new - area of zakaziq/prompty/rozvoj/podklady/`. Úpravu formulářů webů nedělej, je to práce v jejich repech.

## Mimo rozsah

Stránka partnera, přechody `payable` a `paid` a výplaty (PV04), nasazení (PV05). Formuláře vizeon.cz, alteno a prvotka v jejich repech.

## Testy

- Neplatný, vypršený a vyčerpaný kód.
- Sleva se nepočítá dvakrát.
- Cena po slevě v zakázce i v záloze.
- Poptávka s kódem vytvoří atribuci.
- Poptávka s cizími klíči dál prochází.
- Rate limit ověření kódu.

## Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty na 390 a 1280 px, plochy ≥ 44 px, konzole bez chyb; pole kódu na nabídce a formulář poptávky. Za přihlášením co nešlo, napiš. Dočasnou stránku smaž.

## Hotovo, když

- Testy z oddílu Testy prošly, build prošel.
- Zápis do `.claude/security/` (nový veřejný vstup), pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav PV03 v plánu oddíl 9. Commit `feat: provize kód na nabídce a ve formulářích`.
