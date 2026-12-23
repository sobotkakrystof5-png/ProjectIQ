# Prompty pro Claude Code — Tým (prostor pro zaměstnance a spolupracovníky)

Deset sezení (TM01–TM10). **Jedno sezení = jedna nová konverzace v Claude Code** v kořeni repa
ZakazIQ. Pracuje se ve worktree `.claude/worktrees/tym` na větvi `admin/tym`. Každé sezení začíná
přečtením paměti a končí jejím zápisem, takže na sebe navazují i bez kontextu z minula. Zdroj pravdy
je plán `docs/admin/TYM-PLAN.md` (rozhodnutí v oddílu 2, stav v oddílu 11) a rozhodnutí R-214.

## Jak spustit sezení

1. Otevři Claude Code v repu ZakazIQ, nová konverzace (`/clear`).
2. Zkopíruj celý obsah souboru `TMxx-….md` jako první zprávu.
3. Na otázky odpovídej hned, Claude je klade jen tam, kde by odhad stál za přepracování.
4. Na konci zkontroluj body „Hotovo, když", že je zapsaná paměť (`memory/memory.md`)
   a stav v plánu (oddíl 11).
5. Teprve pak další sezení.

Kdyby sezení nestihlo vše: napiš „ukonči sezení podle zakaziq-memory" a v novém sezení dej
stejný prompt znovu. Pokračuje podle `memory/memory.md` a tabulky v plánu.

## Než začneš (Kryštof)

Odpověz na D-T10–D-T16 v `docs/UKOLY-KRYSTOF.md` → oddíl 4, Tým. TM01 se jinak zeptá sám.
Před TM08 musí být rozhodnuté, jestli lidé z týmu dostanou účty @vizeon.cz (D-T13).

## Pořadí a závislosti

| # | Sezení | Hlavní skilly | Potřebuje |
|---|---|---|---|
| TM01 | Model a přístup: migrace, role `team_app`, testy oddělení, admin › Tým (lidé, pozvat, přidělit) | zakaziq-workspace-backend, web-security-memory | — |
| TM02 | Přihlášení a kostra `/tym`: pozvánka, heslo, ověřovací aplikace, Zakázky, Profil | zakaziq-design-dilky, zakaziq-ux-texty-cs | TM01 |
| TM03 | Chat s klientem jménem | zakaziq-design-dilky, zakaziq-workspace-backend | TM02 |
| TM04 | Úkoly: zadat, naplánovat, odevzdat, schválit / vrátit | zakaziq-design-dilky, zakaziq-ux-texty-cs | TM02 |
| TM05 | Zápis práce, stopky, hotová práce přes Kryštofa | zakaziq-design-dilky | TM03, TM04 |
| TM06 | Kryštofův přehled: Co se děje, detail člověka, Dnes | zakaziq-design-dilky | TM05 |
| TM07 | Kalendář, harmonogram, hovory | zakaziq-design-dilky | TM04 |
| TM08 | Schůzky z vlastního Google účtu, volno pro klienty | zakaziq-workspace-backend, web-security-review | TM07 |
| TM09 | Přehled člověka s čísly, novinky pro tým, statistiky | zakaziq-design-dilky | TM06 |
| TM10 | Bezpečnost, GDPR, ostrý průchod, nasazení | web-security-review, web-security-audit | vše |

**Nejkratší cesta k prvnímu člověku v týmu:** TM01 → TM02 → TM03 → TM04 → TM05 (pak jde pozvat a pracovat).
**Souběžně jde:** TM07 s TM05 a TM06 (jiné soubory).

## Společná pravidla (platí v každém sezení)

- Česky, stručně. Na začátku řekni záměr, na konci výsledek, skutečné ověření a co zbývá.
- **Tohle je výslovné zadání změny adminu** (R-214): sekce Tým v adminu a přidělení u zakázky; ostatní obrazovky
  adminu beze změny. Klientský prostor jen tam, kde to sezení jmenuje (jména v chatu, kdo na zakázce, konzultace).
- Worktree `.claude/worktrees/tym`, větev `admin/tym` (vznikla 2026-12-23 s plánem). Worktree má vlastní
  `node_modules` (kopie, ne odkaz) a `.env.local` se nekopíruje sám. **Commit na téhle větvi po uceleném kroku
  Kryštof povoluje tímto promptem**, zpráva česky `feat: tým …` / `fix: tým …` / `docs: tým …`, s `[bez novinky]`,
  když klient nic nepozná. Push, merge do `main` a deploy jen s výslovným souhlasem v konverzaci.
- Stageuj jen konkrétní soubory, nikdy `git add -A`. Cizí neuložené změny nepřepisuj, nevracej ani nestaguj.
- **Oddělení dat je tvrdé pravidlo**: role `team_app` bez přístupu do `public`, data jen přes funkce `team.*`,
  které ověří přidělení zakázky; člověk ze session, nikdy z URL ani formuláře. Peníze (cena, faktury, platby)
  žádná funkce pro tým nevrací (D-T2). Každé sezení pustí test oddělení dvou lidí a dvou zakázek nad PGlite.
- **Migrace jen připravit**: idempotentní, aditivní, test v PGlite dvakrát po sobě, číslo ověř `ls migrations`
  (v době plánu poslední 194). Na testovací databázi jen se souhlasem, na produkci až v TM10 nebo se souhlasem.
- **Žádný nový npm balíček** bez rozhodnutí v paměti. E-mail přes Resend (`lib/email.ts`), Google přes
  `lib/admin/google/`, soubory do Supabase Storage (soukromý bucket), odklady přes `admin_deferred`.
- Server actions se Zodem včetně délek, výsledek `Result`, žádné `any` ani tiché catch. Čas Europe/Prague.
- Jen Dílky (R-081, R-103), modál a panel přes `components/ui/{dialog,sheet}.tsx` (R-104), plochy ≥ 44 px,
  jedna hlavní akce, Zpět místo potvrzování. Texty podle `zakaziq-ux-texty-cs`, žádné vymyšlené údaje.
- Po sezení: `npx tsc --noEmit`, `npm test`, `npm run build:check` (při běžícím dev), jinak `npm run build`.
  Vzhled na 390 a 1280 px. Co jsi neověřil (v prohlížeči, s přihlášením, naostro), napiš.
- Bezpečnostní změna (role, tabulka s osobními údaji, tokeny, přihlášení) = zápis do `.claude/security/`
  ve stejném commitu, pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- Změna, kterou uvidí klient v `/klient`, nese novinku `novinky/…` (R-195).
- Technická fakta do `docs/admin/AGENTS-ADMIN.md` (nový oddíl „Tým") a `docs/AGENTS-REFERENCE.md` (env, role).

## Skilly

- `zakaziq-memory` — začátek a konec každého sezení.
- `zakaziq-workspace-backend` — vzory migrací, rolí, funkcí a testů oddělení.
- `zakaziq-design-dilky`, `zakaziq-ux-texty-cs` — `/tym`, admin › Tým, texty.
- `web-security-memory` při zápisu, `web-security-review` před commitem, `web-security-audit` po nasazení.
