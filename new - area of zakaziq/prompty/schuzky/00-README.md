# Prompty pro Claude Code — jednotné schůzky s Google Meet

Šest sezení (SC01–SC06). **Jedno sezení = jedna nová konverzace v Claude Code** v kořeni repa
ZakazIQ. Pracuje se ve worktree na větvi `admin/schuzky-jednotne` (vznikne v SC01 z `main`).
Každé sezení začíná přečtením paměti a končí jejím zápisem, takže na sebe navazují i bez kontextu
z minula. Zdroj pravdy je plán `docs/admin/SCHUZKY-PLAN.md` (rozhodnutí v oddílu 2, stav v oddílu 11)
a rozhodnutí R-177.

## Jak spustit sezení

1. Otevři Claude Code v repu ZakazIQ, nová konverzace (`/clear`).
2. Zkopíruj celý obsah souboru `SCxx-….md` jako první zprávu.
3. Na otázky odpovídej hned, Claude je klade jen tam, kde by odhad stál za přepracování.
4. Na konci zkontroluj body „Hotovo, když", že je zapsaná paměť (`memory/memory.md`)
   a stav v plánu (oddíl 11).
5. Teprve pak další sezení.

Kdyby sezení nestihlo vše: napiš „ukonči sezení podle zakaziq-memory" a v novém sezení dej
stejný prompt znovu. Pokračuje podle `memory/memory.md` a tabulky v plánu.

## Pořadí a závislosti

| # | Sezení | Hlavní skilly | Potřebuje |
|---|---|---|---|
| SC01 | Model a služba: migrace, `lib/admin/meetings/`, testy, Kalendář na službě | zakaziq-workspace-backend, web-security-review | — |
| SC02 | Všechny vstupy na službu: formulář schůzky, Hovory, Kontakt, AI asistent, okno e-mailu | zakaziq-design-dilky, zakaziq-ux-texty-cs | SC01 |
| SC03 | Sekce Schůzky: Nadcházející, Kalendář, Proběhlé, panel všude, Připojit se, Přidat kontakt | zakaziq-design-dilky, zakaziq-ux-texty-cs | SC02 |
| SC04 | Konzultace z klientského prostoru v systému | zakaziq-workspace-backend | SC01 |
| SC05 | Úklid starých cest, Dnes, hlídací test, dokumentace | — | SC02–SC04 |
| SC06 | Nasazení a ostrý průchod | web-security-review, web-security-audit | vše |

**Nejkratší cesta k „jedné schůzce všude":** SC01 → SC02 → SC03.
**Souběžně jde:** SC04 se SC03 (jiné soubory; UI konzultace v panelu se napojí v SC05).

## Společná pravidla (platí v každém sezení)

- Česky, stručně. Na začátku řekni záměr, na konci výsledek, skutečné ověření a co zbývá.
- **Tohle je výslovné zadání změny adminu** (R-177). Mění se jen to, co sezení jmenuje;
  Workspace, landing a ostatní obrazovky adminu beze změny. Klientský prostor jen v SC04.
- Worktree `.claude/worktrees/schuzky-jednotne`, větev `admin/schuzky-jednotne`. Worktree má vlastní
  `node_modules` (kopie, ne odkaz) a `.env.local` se nekopíruje sám. **Commit na téhle větvi po
  uceleném kroku Kryštof povoluje tímto promptem**, zpráva česky `feat: schůzky …` / `fix: schůzky …`
  / `docs: schůzky …`. Push, merge do `main` a deploy jen s výslovným souhlasem v konverzaci.
- Stageuj jen konkrétní soubory, nikdy `git add -A`. Cizí neuložené změny nepřepisuj,
  nevracej ani nestaguj (na `main` často běží jiné sezení).
- **Migrace jen připravit**: idempotentní, aditivní, test v PGlite dvakrát po sobě, číslo ověř
  `ls migrations` (v době plánu poslední 160). Na testovací Neon jen se souhlasem, na produkci až v SC06.
- **Žádný nový npm balíček.** Google přes `lib/admin/google/calendar.ts`, e-mail přes Resend (`lib/email.ts`),
  SMS přes `lib/admin/sms.ts`, odklady přes `admin_deferred` (`lib/admin/deferred.ts`).
- Data adminu přes `adminDb` a dávky (R-092), server actions se Zodem a `requireAuth`, výsledek `Result`.
  E-mail a telefon hosta vždy z kontaktu (R-141). Údaje hostů v payloadu odkladu jen zašifrované (DECISIONS #077).
- Jen Dílky (R-081, R-103), schůzka zůstává fialová (R-140). Modál a panel jen přes
  `components/ui/{dialog,sheet}.tsx` (R-104). Plochy ≥ 44 px. Texty podle `zakaziq-ux-texty-cs`.
  Žádné vymyšlené údaje.
- Každé sezení drží chování R-137 (připomínky), R-174 (účast) a R-175 (rychlý přesun a zrušení):
  stávající testy `admin-schuzky`, `admin-schuzky-google`, `admin-schuzka-presun`, `admin-ucast-schuzka`,
  `admin-fronta-odkladu`, `admin-odklad-guard` musí projít.
- Po sezení: `npx tsc --noEmit`, `npm test`, `npm run build:check` (při běžícím dev), jinak `npm run build`.
  Co jsi neověřil (v prohlížeči, s přihlášením, naostro), napiš. Neoznačuj neověřené za hotové.
- Bezpečnostní změna (nová tabulka s e-maily a telefony, tokeny, veřejná stránka) = zápis do
  `.claude/security/` ve stejném commitu, pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- Technická fakta do `docs/admin/AGENTS-ADMIN.md` (oddíl „Schůzky s Google Meet"), katalog tabulek tamtéž.

## Skilly

- `zakaziq-memory` — začátek a konec každého sezení.
- `zakaziq-workspace-backend` — vzory dotazů, migrací a testů (admin je ve schématu `public`, ale vzory platí).
- `zakaziq-design-dilky`, `zakaziq-ux-texty-cs` — formulář, panel, sekce Schůzky.
- `web-security-review` před commitem, `web-security-memory` při zápisu, `web-security-audit` po nasazení.
