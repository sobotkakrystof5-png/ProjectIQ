# SW05 — nasazení a ostrý průchod

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/sprava-webu`, větev `admin/sprava-webu`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/SPRAVA-WEBU-PLAN.md`.

## Cíl jednou větou

Správa běží naostro: weby se hlídají, chodí upozornění a SMS a měsíční zprávy jdou klientům.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `web-security-review`, `web-security-audit`.
2. Přečti `docs/admin/SPRAVA-WEBU-PLAN.md` oddíly 1, 2, 3, 4, 7 (SW05), 8, 9, 10 a stav SW04 v oddílu 9.
3. Projdi: `app/api/cron/sprava-kontrola/route.ts` (SW02), `app/api/cron/meeting-reminders/route.ts` (vzor pg_cron),
   `docs/admin/AGENTS-ADMIN.md` (katalog tabulek a popis SQL jobu).
4. Zkontroluj, že SW04 je v oddílu 9 hotové; když ne, řekni to a skonči.

## Rozsah

- Nasazení migrací SW01–SW04, práv `admin_app` a `portal_app` a env (sekce Se souhlasem níže).
- Ostrý průchod: převést jednu skutečnou zakázku do správy; vypnout zkušební web (nebo neexistující subdoménu) → upozornění a SMS;
  obnovit; vygenerovat zprávu ručně; poslat ji na vlastní e-mail; otevřít odkaz a `/klient/sprava`.
- Kontrola na 390 a 1280 px.

## Mimo rozsah

Nový kód nad rámec plánu. Když průchod najde chybu, popiš ji Kryštofovi a oprav ji jen po jeho souhlasu.

## Testy

Plán pro toto sezení nemá vlastní testy. Ověřuje se průchodem níže a testy z SW01–SW04.

## Ověření v prohlížeči

Průchod výše na 390 a 1280 px, plochy ≥ 44 px, konzole bez chyb. Co nešlo, napiš.

## Hotovo, když

- Oddíl 10 splněný a zapsaný v oddílu 9.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.
- Co nešlo ověřit, je zapsané.

## Se souhlasem Kryštofa

- Migrace SW01–SW04 na produkci.
- Práva `admin_app` a `portal_app`.
- Env `SITE_CHECKS_SECRET` a `PAGESPEED_API_KEY` do Vercelu.
- Registrace `pg_cron` jobu `zakaziq-sprava-kontrola` (*/15) podle postupu z SW02.
- Push.
- Ostrý průchod podle oddílu Rozsah.

Každý krok jen po výslovném ano v konverzaci.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav SW05 v plánu oddíl 9. Commit `feat: správa nasazení a ověření`.
