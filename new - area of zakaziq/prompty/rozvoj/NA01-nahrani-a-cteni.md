# NA01 — nahrání, čtení a kontrola

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/naklady-ai`, větev `admin/naklady-ai`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/NAKLADY-AI-PLAN.md`.

## Cíl jednou větou

Nahraju PDF nebo fotku dokladu, AI vyplní dodavatele, částku a splatnost, a já to jedním klepnutím uložím jako náklad.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`, `claude-api`.
2. Přečti `docs/admin/NAKLADY-AI-PLAN.md` oddíly 1, 2, 3, 4, 5, 6, 7 (NA01), 8, 9.
3. Projdi: `lib/invoice-ai.ts` (`extractInvoiceFromPdf`), `lib/ai/models.ts`, `lib/ai/untrusted.ts`, `app/api/invoices/parse/route.ts`,
   `app/costs-actions.ts` (`createCost`), `app/dashboard/naklady/page.tsx`, `components/admin/costs/cost-dialog.tsx`,
   `lib/admin/costs.ts` (`loadCostsScreen`), `lib/admin/cost-queries.ts`, `lib/chat/storage.ts`, `lib/admin/project-documents.ts`
   (`addAdminDocument`), `lib/ares.ts`.
4. Založ worktree a větev z `main` podle `ROZVOJ-PLAN.md` oddíl 3.
5. Projdi s Kryštofem rozhodnutí D-NA1 až D-NA8 (u každého doporučení jedna věta proč), zapiš R-xxx a uprav plán oddíl 2.

## Rozsah

- Migrace (oddíl 4, číslo ověř `ls migrations` na `main` i ve větvi): nová tabulka `cost_documents` (sloupce podle plánu,
  `sha256` UNIQUE, `retain_until`), `costs.document_id` a `costs.supplier_ico`, indexy na duplicity a na `status, created_at`.
  Práva `admin_app`; záznam v katalogu tabulek `docs/admin/AGENTS-ADMIN.md`.
- `lib/admin/costs/extract.ts`: `extractReceivedDocument(file)`. PDF jako `document`, obrázek jako `image`; Zod schéma dodavatele;
  `aiModel('vision')`, při neplatném výstupu `smart`; denní strop `COSTS_AI_DAILY_LIMIT` (výchozí 40, D-NA2).
- `lib/admin/costs/documents.ts`: nahrání (`putObject`, `sniffMime`, hash), vznik `pending`, kategorie z historie IČO (D-NA3),
  ARES (D-NA7), duplicity (D-NA4), `confirmDocument(id, fields)` = `createCost` + propojení, `rejectDocument`, Zpět do 10 s.
- Soubory: PDF, JPG, PNG, HEIC, max 10 MB, bucket `chat-prilohy`, cesta `naklady/<rok>/<uuid>.<ext>` (D-NA5).
- Route `app/api/costs/documents/route.ts`: multipart, `getAdminSession`, limit velikosti a počtu.
- UI v Nákladech: Nahrát doklady (přetažení i výběr z telefonu, víc souborů), seznam Ke kontrole (N), náhled souboru,
  předvyplněný formulář, štítek „Tohle už máte“, Uložit náklad / Zahodit.
- Dnes: řádek „N dokladů čeká na kontrolu“, jen když nějaký čeká.
- Odhad ceny jednoho dokladu (počet tokenů z testovacího volání × ceník ze skillu `claude-api`) zapsat do plánu.

## Mimo rozsah

E-mailový příjem, export a retence s výmazem (NA02). Párování s bankou, DPH, účetní systémy, schvalování (plán oddíl 11).

## Testy

- Schéma a čištění výstupu (podvržená odpověď modelu).
- Duplicity.
- Kategorie z historie.
- Strop.
- Odmítnutí špatného typu a velikosti.
- Potvrzení vytvoří náklad i transakci; Zpět.
- Migrace dvakrát po sobě.
- `prompt-guard` a `sql-guard` prochází.

## Ověření v prohlížeči

Jedna skutečná faktura (od Kryštofa, ne z repa) proti modelu; výsledek bez osobních údajů zapiš do plánu. UI na dočasné stránce
na 390 a 1280 px. Dočasnou stránku smaž.

## Hotovo, když

- Testy z oddílu Testy prošly.
- Zápis v `.claude/security/` (nový upload a nová tabulka), pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- R-xxx zapsané (D-NA1 až D-NA8).
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav NA01 v plánu oddíl 9. Commit `feat: náklady nahrání a čtení dokladů`.
