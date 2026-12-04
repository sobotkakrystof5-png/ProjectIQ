# CC01 — Model a import

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

## Cíl jednou větou

Připravit tabulky cold callingu a import seznamu firem z CSV nebo z tabulky vložené z Excelu,
s náhledem, duplicitami a sekcí v menu.

## Než začneš

1. Skill `zakaziq-memory` (začátek), pak `zakaziq-workspace-backend`.
2. Ve worktree `.claude/worktrees/cold-calling`: `git fetch` a `git merge origin/main` (jen když nic nekoliduje),
   zkopíruj `node_modules` z hlavní složky (ne odkaz) a `.env.local`.
3. Přečti `docs/admin/COLDCALLING-PLAN.md` oddíly 2–5, 8, 11 a R-179, R-141, R-177 v `memory/rozhodnuti.md`.
4. Projdi kód: `lib/contacts/normalize.ts`, `lib/admin/contacts.ts` (`ensureContact`, `findContact`), `lib/ws/csv.ts`,
   `lib/admin/db.ts`, `lib/admin/batch-parts.ts`, `lib/admin-nav.ts`, `components/admin/admin-icons.tsx`,
   `lib/admin-counts.ts`, `app/dashboard/calls/page.tsx` (vzor stránky), `app/api/invoices/archiv/` (vzor route
   pro soubor), migrace 104, 114, 162, `lib/__tests__/helpers/admin-pglite.ts`, `scripts/admin-create-role.js`.

## Rozsah

- **Migrace** podle plánu oddíl 4: `cold_callers` (seed „Kryštof"), `cold_lists`, `cold_leads`, `cold_calls`
  s CHECK stavů a výsledků, indexy, unikátní telefon; `calendar_events_source_check` DROP + ADD s `cold`
  a `MEETING_SOURCES` + `'cold'` (jen konstanta, kontext schůzky je CC03). Práva `admin_app` do skriptu role.
- `lib/admin/cold/csv-parse.ts`: kódování (BOM, UTF-8, jinak Windows-1250), oddělovač, uvozovky, zalomení v buňce.
- `lib/admin/cold/import.ts`: automatické přiřazení sloupců podle hlaviček, normalizace (telefon, e-mail, web, IČO,
  `industry_key` přes `nameKey`), kontrola duplicit v souboru a proti `cold_leads`, `contacts`, `client_leads`,
  `outreach_leads` a Nevolat, náhled (počty + prvních 20 řádků), zápis jednou dávkou.
- Route `POST /api/cold-calling/import` (`?nahled=1` jen náhled), `requireAuth`, strop 2 MB a 5 000 řádků, Zod.
  Vložený text jde stejnou route.
- Stránka `/dashboard/cold-calling` s `PillNav` (Přehled · Volat · Firmy · Importy); hotové jen **Importy**
  (seznam importů, nový import ve třech krocích), ostatní pohledy zatím schované (R-043, nehotové se neukazují),
  výchozí pohled je zatím Importy. Prázdný stav s ukázkou hlaviček.
- Položka menu **Cold calling** za Hovory, ikona `PhoneOutgoing`.

## Mimo rozsah

Volací režim a výpis firem (CC02), schůzky a Hovory (CC03), čísla (CC04).

## Testy

- `lib/__tests__/cold-csv-parse.test.ts`: středník, čárka, tabulátor, BOM, Windows-1250 (ěščřžýáíé), uvozovky,
  středník v uvozovkách, zalomení v buňce, prázdné řádky, jen hlavička, chybějící sloupce.
- `lib/__tests__/cold-import.test.ts` (PGlite): migrace dvakrát; přiřazení hlaviček (česky, bez diakritiky,
  anglicky); duplicita v souboru, v kontaktech, v Hovorech, u robota, Nevolat; nečitelný telefon; import zapíše seznam
  i firmy; druhý import téhož souboru přidá 0.

## Migrace na testovací Neon

Zeptej se Kryštofa. Bez souhlasu ať stránka na databázi bez migrace nespadne (chyba schématu → prázdný stav
s větou, že sekce čeká na nastavení) a zapiš to do Otevřených problémů.

## Ověření v prohlížeči

Dočasná stránka nebo přihlášený admin: import 20 řádků ze souboru i vložením ze Sheets, náhled, Importovat,
390 a 1280 px, konzole bez chyby CSP.

## Hotovo, když

- Migrace v repu, test v PGlite prochází dvakrát po sobě.
- Import CSV i vložené tabulky funguje s náhledem a duplicitami; testy parseru a importu prochází.
- Menu má Cold calling, stránka Importy funguje.
- `npx tsc --noEmit`, `npm test`, build prošly.
- `.claude/security/DECISIONS.md` nový záznam (číslo ověř): nahrávání seznamů, osobní údaje OSVČ, limity, ochrana
  proti vzorcům; řádek v `STATE.md`; sync `--write` a `--check`.
- `docs/admin/AGENTS-ADMIN.md` oddíl „Cold calling" (tabulky, route, import).

## Konec sezení

`web-security-review` na změnu. Skill `zakaziq-memory` (changelog: migrace aplikovaná: ne / testovací Neon ano-ne).
Stav CC01 v plánu oddíl 12. Commit `feat: cold calling model a import`.
