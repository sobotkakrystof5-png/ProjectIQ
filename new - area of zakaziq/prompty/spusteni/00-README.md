# Prompty pro Claude Code — spuštění ZakazIQ do ostrého provozu

Devět sezení (SP01–SP09), denní kontrola (SPD) a SP-CF až s prvním platícím klientem. **Jedno sezení = jedna nová
konverzace v Claude Code** v kořeni repa ZakazIQ. Každé začíná přečtením paměti a končí jejím
zápisem, takže na sebe navazují i bez kontextu z minula.

Zdroj pravdy: plán [`docs/workspace/LAUNCH-PLAN.md`](../../../docs/workspace/LAUNCH-PLAN.md),
odškrtává se [`docs/workspace/LAUNCH.md`](../../../docs/workspace/LAUNCH.md), Kryštofovy kroky
[`docs/workspace/LAUNCH-RUCNI-KROKY.md`](../../../docs/workspace/LAUNCH-RUCNI-KROKY.md) (K0–K12).

## Jak spustit sezení

1. Otevři Claude Code v repu ZakazIQ, nová konverzace (`/clear`).
2. Zkopíruj celý obsah souboru `SPxx-….md` jako první zprávu.
3. Na otázky odpovídej hned. Kde sezení čeká na tvůj krok (K1, K3, K7…), udělej ho podle
   `LAUNCH-RUCNI-KROKY.md` a napiš „hotovo".
4. Na konci zkontroluj body „Hotovo, když", odškrtnutý `LAUNCH.md` a zápis v `memory/memory.md`.

Kdyby sezení nestihlo vše: „ukonči sezení podle zakaziq-memory" a v novém sezení dej stejný
prompt znovu. Pokračuje podle paměti a odškrtnutého `LAUNCH.md`.

## Pořadí a závislosti

| # | Sezení | Hlavní skilly | Potřebuje | Kryštof během sezení |
|---|---|---|---|---|
| SP01 | Úklid a nastavení produkce, Return-Path a SPF | zakaziq-workspace-backend, web-security-memory | K3 | souhlasí s mazáním |
| SP02 | Zdroj účtu: klient webu 30 dní, pilot, volba v „Pozvat klienta" | zakaziq-workspace-backend, zakaziq-ux-texty-cs | — | souhlas s migrací |
| SP03 | Platby v sandboxu: 6 scénářů přes Test clocks | stripe-best-practices, zakaziq-workspace-backend | SP02 | — |
| SP04 | Hlídání provozu: denní souhrn, hlášení CSP | zakaziq-workspace-backend, web-security-memory | — | — |
| SP05 | Bezpečnost: role `admin_app`, WAF, review, test obnovy Neonu | web-security-review, web-security-memory, database-migrations | SP01 | pouští WAF, souhlasí s větví |
| SP07 | Vzhled a test s člověkem (zbytek RD15) | zakaziq-design-dilky, zakaziq-ux-texty-cs, frontend-a11y | — | sežene testera |
| SP06 | Stripe live a ostrý průchod | stripe-best-practices, web-security-audit | K1, K7, K8, SP02–SP05 | karta, Safari, telefon |
| SP08 | Pilot: příprava, nastavení, vyhodnocení po 14 dnech | zakaziq-workspace-backend, zakaziq-ux-texty-cs | SP06, K11 | vede schůzku s klientem |
| SPD | Denní kontrola provozu (opakovaně) | — | SP06 | čte zprávu |
| SP09 | Veřejné spuštění | web-security-audit, seo | pilot úspěšný | schvaluje |
| SP-CF | Plán přesunu na Cloudflare (R-135) | vercel-optimize, nextjs-turbopack | první platící klient | — |

SP01, SP02, SP04, SP05 a SP07 nečekají na Stripe live, pusť je, zatímco Stripe ověřuje účet (K1).
SP07 jde kdykoli souběžně.

## Společná pravidla (platí pro každé sezení)

- **Začátek:** skill `zakaziq-memory` (začátek), `AGENTS.md`, `memory/memory.md`,
  `docs/workspace/LAUNCH-PLAN.md` a `LAUNCH.md`, `git status` a větev. Skilly ze sloupce výš.
- **Větev:** kód na vlastní větvi `ws/spusteni-spXX` z aktuálního `main` ve worktree
  `.claude/worktrees/spusteni-spXX` (vlastní `node_modules`, `.env.local` zkopírovat).
  Commit česky `ws/spusteni: co a proč`. Čistě dokumentační sezení (SPD, SP-CF) commitují
  na `main`. **Sloučení do `main` a push = produkční nasazení, jen se souhlasem.**
- **Produkce a služby:** čtení produkční databáze a výpisy (bez hodnot) smíš. Cokoli, co
  mění produkční databázi, Vercel, Stripe, Resend, Supabase nebo DNS, jen se souhlasem
  Kryštofa pro konkrétní krok v konverzaci. Napřed řekni, co přesně se stane a jak to vrátit.
- **Tajné klíče** zadává Kryštof sám do Vercelu. Nikdy je nevypisuj, nežádej do chatu
  a nepiš do repa. `.env.local` nevypisuj.
- **Migrace** jen nové, idempotentní, sekvenčně, další volné číslo (`ls migrations`). Na produkci až se souhlasem,
  zapsat do `public.schema_migrations` s otiskem souboru jako dřív.
- **Ověření:** `npx tsc --noEmit`, `npm test`, `npm run build` (při běžícím dev
  `npm run build:check`), nová byznysová pravidla Vitestem, UI na 390 a 1280 px.
  Co ověřit nešlo, napiš.
- **Bezpečnost:** změna v `.claude/security/` ve stejném commitu, pak
  `node scripts/sync-agent-context.mjs --write` a `--check`. Před commitem `web-security-review`.
- **Admin** se mění jen tam, kde to sezení výslovně říká (SP02 Pozvat klienta, SP04 souhrn,
  SP05 role).
- **Konec:** odškrtnout `LAUNCH.md` (datum a čím ověřeno), changelog v `memory/memory.md`,
  Aktuální stav „Spuštění: hotovo SPxx, další SPyy", nová rozhodnutí jako `R-xxx`,
  otevřené věci do Otevřených problémů.
