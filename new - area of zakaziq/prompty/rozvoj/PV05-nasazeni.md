# PV05 — nasazení a ostrý průchod

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/provize`, větev `admin/provize`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/PROVIZE-PLAN.md`.

## Cíl jednou větou

Program Provize běží naostro a jedním zkušebním partnerem ověřím celý řetěz od kódu po výplatu.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `web-security-review`, `web-security-audit`.
2. Přečti `docs/admin/PROVIZE-PLAN.md` oddíly 1, 2, 3, 4, 7 (PV05), 8, 9, 10 a stav PV04 v oddílu 9.
3. Projdi: `app/nabidka/[token]/page.tsx`, `lib/admin/referrals/public.ts`, `lib/admin/referrals/service.ts`,
   stránka `/partner/<token>` (z PV04), `docs/admin/AGENTS-ADMIN.md` (katalog tabulek).
4. Zkontroluj, že PV04 je v oddílu 9 hotové; když ne, řekni to a skonči.

## Rozsah

- Průchod: partner z vlastního kontaktu → kód → zkušební nabídka na vlastní e-mail → kód na stránce nabídky → výběr →
  zakázka se slevou → Peníze dorazily → provize K výplatě → Vyplaceno → náklad → stránka partnera.
- Kontrola na 390 a 1280 px. Schválený text podmínek nasazený.

## Mimo rozsah

Nový kód nad rámec plánu. Když průchod najde chybu, popiš ji Kryštofovi a oprav ji jen po jeho souhlasu.

## Testy

Plán pro toto sezení nemá vlastní testy. Ověřuje se průchodem níže a testy z PV01–PV04.

## Ověření v prohlížeči

Průchod výše na 390 a 1280 px, plochy ≥ 44 px, konzole bez chyb. Co nešlo, napiš.

## Hotovo, když

- Oddíl 10 splněný a zapsaný v oddílu 9.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.
- Schválený text podmínek nasazený.
- Co nešlo ověřit, je zapsané.

## Se souhlasem Kryštofa

- Migrace na produkci (PV01 a PV03).
- Práva `admin_app`.
- Push.
- Ostrý průchod podle oddílu Rozsah.

Každý krok jen po výslovném ano v konverzaci.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav PV05 v plánu oddíl 9. Commit `feat: provize nasazení a ověření`.
