# Prompty pro Claude Code — rozvoj adminu 2026-12

Šestnáct sezení v pěti oblastech. **Jedno sezení = jedna nová konverzace v Claude Code** v kořeni repa ZakazIQ.
Každé sezení čte jen svůj prompt, plán své oblasti a paměť, takže šetří kontext. Na sebe navazují přes paměť
(`memory/memory.md`) a tabulku „Stav sezení“ v plánu oblasti.

Přehled a pořadí: [`docs/admin/ROZVOJ-PLAN.md`](../../../docs/admin/ROZVOJ-PLAN.md).

## Jak spustit sezení

1. Otevři Claude Code v repu ZakazIQ, nová konverzace (`/clear`).
2. Zkopíruj celý obsah souboru `XX0n-….md` jako první zprávu.
3. Na otázky odpovídej hned. První sezení každé oblasti se ptá na rozhodnutí z plánu (oddíl 2).
4. Na konci zkontroluj „Hotovo, když“, zápis v `memory/memory.md` a stav v plánu oblasti.
5. Teprve pak další sezení.

Kdyby sezení nestihlo vše: napiš „ukonči sezení podle zakaziq-memory“ a v nové konverzaci dej stejný prompt znovu.

## Sezení

| # | Sezení | Plán | Potřebuje |
|---|---|---|---|
| NZ01 | Přijatá nabídka → zakázka a koncept zálohy: služba a migrace | NABIDKA-ZAKAZKA-PLAN | — |
| NZ02 | Rozhraní, ověření a nasazení | NABIDKA-ZAKAZKA-PLAN | NZ01, IBAN v Údajích dodavatele |
| RP01 | Ranní přehled (e-mail v 7:00 a blok na Dnes) | RANNI-PREHLED-PLAN | — |
| RP02 | Podklady ke schůzce a nasazení | RANNI-PREHLED-PLAN | RP01 |
| NA01 | Náklady: nahrání dokladu, čtení AI, Ke kontrole | NAKLADY-AI-PLAN | — |
| NA02 | Doklady z e-mailu, export a nasazení | NAKLADY-AI-PLAN | NA01 |
| SW01 | Správa: model, sekce v Zakázkách, detail klienta | SPRAVA-WEBU-PLAN | (NZ01 pro správu z nabídky) |
| SW02 | Hlídání dostupnosti, SSL a domény | SPRAVA-WEBU-PLAN | SW01 |
| SW03 | PageSpeed, poptávky z webu, grafy | SPRAVA-WEBU-PLAN | SW02 |
| SW04 | Měsíční zpráva pro klienta | SPRAVA-WEBU-PLAN | SW03 |
| SW05 | Nasazení Správy a ostrý průchod | SPRAVA-WEBU-PLAN | SW04 |
| PV01 | Provize: rozhodnutí, model, výpočty | PROVIZE-PLAN | — |
| PV02 | Sekce Partneři a ruční přiřazení kódu | PROVIZE-PLAN | PV01 |
| PV03 | Kód na nabídce, ve formulářích a u zakázek | PROVIZE-PLAN | PV02, NZ01 |
| PV04 | Životní cyklus provize a stránka partnera | PROVIZE-PLAN | PV03 |
| PV05 | Nasazení Provizí a ostrý průchod | PROVIZE-PLAN | PV04 |

**Doporučené pořadí:** NZ → RP → NA → SW → PV. RP a NA jdou souběžně (jiné soubory). Každá oblast má vlastní větev.

## Společná pravidla (platí v každém sezení)

- Česky, stručně. Na začátku řekni záměr, na konci výsledek, skutečné ověření a co zbývá.
- **Tohle je výslovné zadání změny adminu** (Kryštof 2026-12-09, `docs/admin/ROZVOJ-PLAN.md`). Mění se jen to, co sezení jmenuje;
  Workspace, landing a ostatní obrazovky adminu beze změny.
- **Větev a worktree podle oblasti** (tabulka v `ROZVOJ-PLAN.md` oddíl 3). První sezení oblasti je založí z `main`. Worktree má vlastní
  `node_modules` (kopie, ne odkaz) a `.env.local` se nekopíruje sám. **Commit na větvi oblasti po uceleném kroku Kryštof povoluje tímto promptem**,
  zprávy česky `feat: <oblast> …` / `fix: …` / `docs: …`. Push, merge do `main` a deploy jen s výslovným souhlasem v konverzaci.
- Stageuj jen konkrétní soubory, nikdy `git add -A`. Cizí neuložené změny nepřepisuj, nevracej ani nestaguj.
- **Rozhodnutí z plánu jsou návrhy.** V prvním sezení oblasti je projdi s Kryštofem (stručně, s doporučením), zapiš jako R-xxx do
  `memory/rozhodnuti.md` + řádek do rejstříku v `memory/memory.md` a uprav plán. Číslo R ověř (v den plánu poslední R-187).
- **Migrace jen připravit**: idempotentní, aditivní, test v PGlite dvakrát po sobě, číslo ověř `ls migrations` na `main` i ve větvi
  (v den plánu poslední 173). Na testovací Neon jen se souhlasem, na produkci až v nasazovacím sezení. Po nové tabulce práva `admin_app`
  (`node scripts/admin-create-role.js`).
- **Nic neodchází klientovi ani partnerovi samo** (R-147 bod 6, R-169): koncept + jedno klepnutí + Zpět.
- **Žádný nový npm balíček.** E-mail `lib/email.ts` (Resend z vizeon.cz), SMS `lib/admin/sms.ts`, odklady `admin_deferred`, úložiště `lib/chat/storage.ts`,
  ARES `lib/ares.ts`, upozornění `lib/notifications.ts`, AI jen přes `lib/ai/models.ts` a cizí text přes `lib/ai/untrusted.ts`.
- Častější spouštění než 1× denně jen přes Supabase `pg_cron` (R-006, R-137, vzor `app/api/cron/meeting-reminders`). Registrace jobu je změna
  externí služby → jen se souhlasem.
- Data adminu přes `adminDb` a dávky (R-092), server actions se Zodem a `requireAuth`, výsledek `Result`. SQL jen parametry (`sql-guard`).
- Jen Dílky (R-081, R-103), modál a panel přes `components/ui/{dialog,sheet}.tsx` (R-104), plochy ≥ 44 px, texty podle `zakaziq-ux-texty-cs`.
  Žádné vymyšlené údaje, chybějící údaj `[DOPLNIT]`.
- Po sezení: `npx tsc --noEmit`, `npm test`, `npm run build:check` (při běžícím dev), jinak `npm run build`. Co jsi neověřil (v prohlížeči,
  s přihlášením, naostro), napiš. Neoznačuj neověřené za hotové.
- Bezpečnostní změna (nová tabulka s osobními údaji, token, veřejná stránka nebo vstup, odchozí požadavky na cizí adresy, upload) = zápis
  do `.claude/security/` ve stejném commitu, pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- Technická fakta do `docs/admin/AGENTS-ADMIN.md` (nová sekce oblasti + katalog tabulek), nová env do `.env.example` a `docs/AGENTS-REFERENCE.md`.

## Skilly

- `zakaziq-memory` — začátek a konec každého sezení.
- `zakaziq-workspace-backend` — vzory dotazů, migrací a testů (admin je ve schématu `public`, vzory platí).
- `zakaziq-design-dilky`, `zakaziq-ux-texty-cs` — každé UI a text.
- `web-security-review` před commitem, `web-security-memory` při zápisu, `web-security-audit` po nasazení.
- Podle oblasti: `claude-api` (NA01), `humanize-text-cs` (SW04, PV04), `grilling` (PV01).
