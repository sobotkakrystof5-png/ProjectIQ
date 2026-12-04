# Prompty pro Claude Code — cold calling

Šest sezení (CC01–CC06). **Jedno sezení = jedna nová konverzace v Claude Code** v kořeni repa
ZakazIQ. Pracuje se ve worktree `.claude/worktrees/cold-calling` na větvi `admin/cold-calling`
(vznikla 2026-12-04 z `origin/main`). Každé sezení začíná přečtením paměti a končí jejím zápisem.
Zdroj pravdy je plán `docs/admin/COLDCALLING-PLAN.md` (rozhodnutí v oddílu 2, stav v oddílu 12,
otázky k rozvoji v oddílu 13) a rozhodnutí R-179.

## Jak spustit sezení

1. Otevři Claude Code v repu ZakazIQ, nová konverzace (`/clear`).
2. Zkopíruj celý obsah souboru `CCxx-….md` jako první zprávu.
3. Na otázky odpovídej hned, Claude je klade jen tam, kde by odhad stál za přepracování.
4. Na konci zkontroluj body „Hotovo, když", paměť (`memory/memory.md`) a stav v plánu (oddíl 12).
5. Teprve pak další sezení.

Kdyby sezení nestihlo vše: napiš „ukonči sezení podle zakaziq-memory" a v novém sezení dej
stejný prompt znovu.

## Pořadí a závislosti

| # | Sezení | Hlavní skilly | Potřebuje |
|---|---|---|---|
| CC01 | Model a import: migrace, parser CSV, mapování sloupců, duplicity, obrazovka Importy, navigace | zakaziq-workspace-backend, web-security-review | — |
| CC02 | Firmy a volací režim: výpis s panelem, fronta, výsledky jedním klikem, Zpět, doplnění údajů | zakaziq-design-dilky, zakaziq-ux-texty-cs | CC01 |
| CC03 | Schůzky a Hovory: kontext `cold`, předání do Hovorů a Kontaktů, Proběhla?, klient | zakaziq-workspace-backend, zakaziq-design-dilky | CC02 |
| CC04 | Přehled: čísla, trychtýř, obory, nejlepší čas, vývoj, volající | zakaziq-design-dilky, dataviz | CC02 |
| CC05 | Srovnání s AI asistentem a jednotné obory, karta na Dnes | zakaziq-design-dilky | CC04 |
| CC06 | GDPR, retence, průchod a nasazení | web-security-review, web-security-audit | vše |

**Nejkratší cesta k volání:** CC01 → CC02. **Souběžně jde:** CC03 s CC04 (jiné soubory).

## Společná pravidla (platí v každém sezení)

- Česky, stručně. Na začátku řekni záměr, na konci výsledek, skutečné ověření a co zbývá.
- **Tohle je výslovné zadání změny adminu** (R-179). Mění se jen to, co sezení jmenuje. Hovory, Kontakty,
  služba schůzek a Dnes jen v místech, která sezení jmenuje. Workspace, landing a klientský prostor beze změny.
- Worktree `.claude/worktrees/cold-calling`, větev `admin/cold-calling`. Worktree má vlastní `node_modules`
  (kopie, ne odkaz) a `.env.local` se nekopíruje sám. **Commit na téhle větvi po uceleném kroku Kryštof povoluje
  tímto promptem**, zpráva česky `feat: cold calling …` / `fix: cold calling …` / `docs: cold calling …`.
  Push, merge do `main` a deploy jen s výslovným souhlasem v konverzaci.
- Stageuj jen konkrétní soubory, nikdy `git add -A`. Cizí neuložené změny nepřepisuj, nevracej ani nestaguj
  (v hlavní složce na `main` běží jiná sezení, např. R-178).
- **Migrace jen připravit**: idempotentní, aditivní, test v PGlite dvakrát po sobě, číslo ověř `ls migrations`
  i v hlavní složce (161 drží R-178, 162–164 obsazené). Na testovací Neon jen se souhlasem, na produkci až v CC06.
- **Žádný nový npm balíček** (ani pro CSV, ani pro grafy). E-mail přes Resend, schůzky jen přes
  `lib/admin/meetings/`, odklady přes `admin_deferred`.
- Data adminu přes `adminDb` a dávky (R-092, `lib/admin/batch-parts.ts`), server actions se Zodem a `requireAuth`,
  výsledek `Result`, žádné `any` ani tiché catch. Telefon a e-mail přes `lib/contacts/normalize.ts`, kontakt přes
  `ensureContact` (R-141). Čas přes `lib/ws/time.ts` (Europe/Prague).
- Data robota (`outreach_leads`, `outreach_calls`) **jen číst** (D-C8).
- Jen Dílky (R-081, R-103), schůzka fialová (R-140), modál a panel přes `components/ui/{dialog,sheet}.tsx` (R-104),
  plochy ≥ 44 px, jedna hlavní akce na obrazovce, Zpět místo potvrzování. Texty podle `zakaziq-ux-texty-cs`.
  Žádné vymyšlené údaje ani čísla.
- Po sezení: `npx tsc --noEmit`, `npm test`, `npm run build:check` (při běžícím dev), jinak `npm run build`.
  Co jsi neověřil (v prohlížeči, s přihlášením, naostro), napiš. Neoznačuj neověřené za hotové.
- Bezpečnostní změna (nová tabulka s telefony a e-maily, nahrávání souborů, nová route) = zápis do
  `.claude/security/` ve stejném commitu, pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- Technická fakta do `docs/admin/AGENTS-ADMIN.md` (nový oddíl „Cold calling"), katalog tabulek tamtéž.

## Skilly

- `zakaziq-memory` — začátek a konec každého sezení.
- `zakaziq-workspace-backend` — vzory dotazů, migrací a testů (admin je ve schématu `public`, vzory platí).
- `zakaziq-design-dilky`, `zakaziq-ux-texty-cs` — každá obrazovka a text.
- `dataviz` — přehled v CC04 a CC05 (barvy, dlaždice, mřížka).
- `web-security-review` před commitem, `web-security-memory` při zápisu, `web-security-audit` po nasazení.
