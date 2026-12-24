# Náklady z přijatých faktur (AI) — plán

> Oblast NA z [ROZVOJ-PLAN.md](ROZVOJ-PLAN.md). Sezení NA01–NA02, prompty `new - area of zakaziq/prompty/rozvoj/NA0x-*.md`.
> Větev `admin/naklady-ai`, worktree `.claude/worktrees/naklady-ai`.

## 1. Co stavíme a co bude vidět

V Nákladech tlačítko **Nahrát doklady**: přetáhnu jedno nebo víc PDF nebo fotek účtenek. AI přečte dodavatele, IČO,
číslo dokladu, datum, splatnost, částku, měnu a variabilní symbol a navrhne kategorii. Doklady čekají v seznamu
**Ke kontrole** s vyplněným formulářem; jedním klepnutím **Uložit náklad**. Soubor zůstane u nákladu.
V NA02 přibude druhá cesta: doklad přeposlaný e-mailem (n8n) skončí ve stejném seznamu, a export nákladů s doklady za rok.

## 2. Rozhodnutí (přijato 2026-12-10 → R-202)

| # | Návrh | Proč |
|---|---|---|
| D-NA1 | Doklad se **nikdy neuloží jako náklad sám**, vždy přes Ke kontrole | AI se splete; peníze a daně se nehádají |
| D-NA2 | Model `vision` z `lib/ai/models.ts` (dnes Haiku), druhý pokus `smart` jako u `lib/invoice-ai.ts`; denní strop `COSTS_AI_DAILY_LIMIT` (výchozí 40 dokladů) | Placené API už se tu na faktury používá; strop drží cenu |
| D-NA3 | Kategorie: nejdřív podle historie stejného IČO (bez AI), jinak návrh AI z pevného seznamu kategorií v adminu | Opakovaný dodavatel = stejná kategorie, zadarmo a přesně |
| D-NA4 | Duplicita = stejné IČO + číslo dokladu, nebo stejný dodavatel + částka + datum; ukáže „Tohle už máte“ s odkazem, uložit jde jen vědomě | Přeposlaný e-mail dvakrát nesmí zdvojit náklad |
| D-NA5 | Soubory v Supabase Storage (bucket `chat-prilohy`, cesta `naklady/<rok>/<uuid>.<ext>`), PDF, JPG, PNG, HEIC, max 10 MB | Úložiště a helpery už jsou (`lib/chat/storage.ts`) |
| D-NA6 | Doklady se drží **10 let** od konce roku (bezpečná horní mez pro daňové doklady); `[DOPLNIT]` ověření s účetní | Daňová evidence; raději déle než méně |
| D-NA7 | Dodavatel z ARES podle IČO doplní název a adresu (`lib/ares.ts`), AI hodnota se jen porovná | ARES je pravda, AI jen čte |
| D-NA8 | Cizí měna se uloží v měně dokladu, nepřepočítává se (pravidlo „měny nesčítej“) | Shodně s Financemi |

## 3. Dnešní stav (průzkum 2026-12-09)

- **Náklady:** tabulka `costs` (`migrations/011:15`; později `category` 012, `project_id` 060, `incurred_on/starts_on/ends_on/archived_at` 109:74-77),
  propis do `finance_transactions.source_cost_id` (028:13). Opakované náklady `generate_recurring_costs()` (109:100), `lib/recurring-transactions.ts:64`.
  Zápis `createCost` `app/costs-actions.ts:27`. UI `app/dashboard/naklady/page.tsx`, `components/admin/costs/cost-dialog.tsx`,
  data `lib/admin/costs.ts:64` (`loadCostsScreen`), `lib/admin/cost-queries.ts`.
- **AI čtení faktur:** `extractInvoiceFromPdf(pdfBase64)` `lib/invoice-ai.ts:95` — `messages.parse` se Zod schématem, PDF jako `document`
  blok (`:84`), `aiModel('vision')`, druhý pokus `smart`. **Čte stranu odběratele** (vydané faktury); pro přijaté je potřeba schéma dodavatele.
  Použito v `app/api/invoices/parse/route.ts` (admin upload) a `app/api/public/invoices/route.ts:125`.
- **Příjem z n8n:** `app/api/public/invoices` — Bearer `INVOICES_API_KEY`, limit 10/min, JSON + `pdf_base64` (max 4 MB), zapisuje
  **vydanou** fakturu (`insertInvoice`). Pro náklady nová routa, stávající se nemění.
- **Úložiště:** `lib/chat/storage.ts` (`putObject` :109, `downloadFile` :118, `sniffMime` :28, `chatStorageConfigured`);
  vzor nahrání z adminu `addAdminDocument` (`lib/admin/project-documents.ts:99`).
- **Cizí text pro model** jen přes `lib/ai/untrusted.ts` (B13, `prompt-guard`).

## 4. Datový model a migrace (číslo ověř, v den plánu poslední 173)

Nová tabulka `cost_documents` (doklady), migrace idempotentní:
- `id`, `status` (`pending`|`confirmed`|`rejected`), `source` (`upload`|`email`), `storage_path`, `mime`, `size_bytes`, `sha256` (UNIQUE → stejný soubor dvakrát),
  `original_name`, `extracted jsonb` (co přečetla AI), `extract_error text`, `supplier_name`, `supplier_ico`, `supplier_dic`, `document_number`,
  `issued_on`, `due_on`, `amount numeric(12,2)`, `currency`, `variable_symbol`, `category`, `cost_id uuid NULL REFERENCES costs(id) ON DELETE SET NULL`,
  `created_at`, `confirmed_at`, `retain_until date`.
- `costs.document_id uuid NULL REFERENCES cost_documents(id) ON DELETE SET NULL` + `costs.supplier_ico text NULL` (pro D-NA3).
- Index pro duplicity (`supplier_ico, document_number`), index `status, created_at`.
- Práva `admin_app` (SELECT/INSERT/UPDATE/DELETE) a záznam v katalogu tabulek `docs/admin/AGENTS-ADMIN.md`.
- Výmaz po `retain_until` v cronu `client-retention` (smaže soubor i řádek, náklad zůstane bez přílohy).

## 5. Služby

- `lib/admin/costs/extract.ts` — `extractReceivedDocument(file)`: PDF jako `document`, obrázek jako `image` blok; schéma dodavatele
  (Zod), `aiModel('vision')` → při neplatném výstupu `smart`; počítadlo denního stropu (vzor Voice `daily_cost_cap`).
- `lib/admin/costs/documents.ts` — nahrání (`putObject`, `sniffMime`, hash), vytvoření `pending`, kategorizace D-NA3, ARES D-NA7,
  hledání duplicit D-NA4, `confirmDocument(id, fields)` = `createCost` + propojení, `rejectDocument`, „Zpět“ do 10 s.
- Route `app/api/costs/documents/route.ts` (multipart, `getAdminSession`, limit velikosti a počtu) — nahrávání mimo server action kvůli velikosti.
- NA02: `app/api/public/naklady/route.ts` — Bearer `COSTS_API_KEY`, limit, JSON `{ filename, mime, file_base64 }`, max 10 MB,
  zapíše `pending` se `source='email'`. Návod pro n8n (Gmail label „Náklady“ → HTTP Request) do `docs/admin/AGENTS-ADMIN.md`.

## 6. Rozhraní

- **Náklady:** hlavní akce **Nahrát doklady** (přetažení i výběr z telefonu, víc souborů), seznam **Ke kontrole (N)** nad výpisem,
  u každého dokladu náhled souboru, předvyplněný formulář (pole, která AI nepřečetla, zvýrazněná), štítek „Tohle už máte“, Uložit náklad / Zahodit.
- **Výpis nákladů:** ikona přílohy, otevření dokladu.
- **Dnes:** řádek „N dokladů čeká na kontrolu“, jen když nějaký čeká.
- NA02: **Export** v Nákladech — rok → CSV nákladů + ZIP dokladů (bez nového balíčku: ZIP už umí `lib/ws/zip.ts`, převzít do `lib/admin/`).

## 7. Sezení

### NA01 — nahrání, čtení a kontrola
**Skilly:** `zakaziq-memory`, `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`, `claude-api`.
**Rozsah:** potvrdit D-NA1–D-NA8 → R-xxx; migrace; `extract.ts`, `documents.ts`, routa nahrávání; UI Ke kontrole; řádek na Dnes.
Odhad ceny jednoho dokladu (počet tokenů z testovacího volání × ceník ze skillu `claude-api`) zapsat do plánu.
**Testy:** schéma a čištění výstupu (podvržená odpověď modelu), duplicity, kategorie z historie, strop, odmítnutí špatného typu
a velikosti, potvrzení vytvoří náklad i transakci, Zpět; migrace dvakrát; `prompt-guard` a `sql-guard` prochází.
**Ověření:** jedna skutečná faktura (od Kryštofa, ne z repa) proti modelu, výsledek bez osobních údajů do plánu; UI na dočasné stránce 390 a 1280 px.
**Hotovo, když:** testy, `tsc`, `npm test`, `npm run build:check` prošly; zápis v `.claude/security/` (nový upload a nová tabulka).

### NA02 — doklady z e-mailu, export a nasazení
**Skilly:** `zakaziq-memory`, `zakaziq-workspace-backend`, `web-security-review`, `web-security-audit`.
**Rozsah:** veřejná routa pro n8n, export roku, retence v `client-retention`; se souhlasem: migrace na produkci, `COSTS_API_KEY`
a `COSTS_AI_DAILY_LIMIT` do Vercelu, nastavení n8n (Kryštof), push, ostrý průchod: 3 skutečné doklady nahrát, 1 přeposlat e-mailem,
uložit, export.
**Testy:** routa 401/413/429, idempotence podle hashe, export (CSV hlavička, součty po měnách, ZIP), retence maže jen prošlé.
**Hotovo, když:** oddíl 10 splněný a zapsaný v oddílu 9.

## 8. Rizika

| Riziko | Pojistka |
|---|---|
| Model špatně přečte částku | D-NA1 kontrola, zvýraznění nejistých polí, součet řádků vs. celkem jako kontrola |
| Prompt injection v PDF | text z dokladu jen přes `untrusted.ts`, výstup jen přes Zod schéma, model nic nevolá |
| Cena API | strop D-NA2, D-NA3 šetří volání, odhad v plánu |
| Velké fotky z telefonu | limit 10 MB, zmenšení obrázku na serveru jen pokud to jde bez nového balíčku, jinak odmítnout s hláškou |
| Osobní údaje v dokladech | soubory v privátním bucketu, stažení jen přes admin route, retence D-NA6 |

## 9. Stav sezení

| # | Stav | Datum | Poznámka |
|---|---|---|---|
| plán | hotovo | 2026-12-09 | tento dokument |
| NA01 | v kódu | 2026-12-10 | R-202, migrace 179 na produkci od 2026-12-18; odchylky a cena v oddílu 9.1; skutečný doklad dodá Kryštof |
| NA02 | v kódu | 2026-12-22 | doklad z e-mailu (n8n), export za rok, retence; bez migrace, DECISIONS #116; odchylky v oddílu 9.2; čeká `COSTS_API_KEY`, n8n a průchod naostro |

### 9.1 Odchylky NA01 a cena

- Složka `lib/admin/cost-docs/` místo `lib/admin/costs/` (soubor `lib/admin/costs.ts` už existuje).
- Jeden soubor na požadavek do 4 MB, ne 10 MB: Vercel pustí tělo nejvýš 4,5 MB. Fotky prohlížeč zmenší na 2000 px JPEG; PDF nad 4 MB odmítne s hláškou. Najednou nejvýš 20 souborů.
- HEIC se uloží, ale AI ho nečte (API bere JPEG, PNG, WebP, GIF a PDF); vyplní se ručně. V prohlížeči ho zmenšení obvykle převede na JPEG.
- `costs.currency` (CZK/EUR): výdaje ve Financích umí jen tyto dvě (migrace 109). Doklad v jiné měně ukáže nápovědu a uloží se v korunách podle výpisu. Součty v Nákladech sčítají jen CZK.
- Navíc „Patří k fixnímu nákladu": přiloží doklad k opakovanému nákladu bez nového výdaje (jinak by měsíční předplatné bylo dvakrát).
- Zpět 60 s místo 10 s (stejně jako jiné peněžní akce v adminu); výdaj má datum vystavení dokladu.
- Úklid zahozených dokladů a výmaz po `retain_until` patří do NA02 (hotové, oddíl 9.2).
- **Cena (odhad):** doklad ~5 000 vstupních a ~300 výstupních tokenů na Haiku 5.5 ($0,10 / $0,50 za MTok) ≈ $0,00065, tedy asi 0,015 Kč; druhý pokus na Sonnet 5.5 ≈ 0,3 Kč. Strop 40 dokladů denně drží horní mez kolem 12 Kč. Ověřit skutečným dokladem (spotřeba se píše do logu `[naklady-ai] tokeny`).

### 9.2 Odchylky NA02

- Doklad z e-mailu nejvýš **3 MB** (ruční nahrání 4 MB): base64 v JSONu je o třetinu větší a tělo musí projít strop Vercelu 4,5 MB. Větší příloha dostane 413 s radou nahrát ručně.
- Export po částech: přehled CSV je samostatný soubor, doklady v ZIP po částech do 4 MB (`splitExportParts`), protože Vercel nepošle odpověď větší než 4,5 MB. Dialog ukáže, kolik částí a jak velkých.
- Přehled v CSV = výdaje z nákladů ve Financích s datem v roce (fixní náklad tolikrát, kolikrát se zapsal); doklady v ZIP = uložené doklady vystavené v roce. Částka s desetinnou čárkou, součet za každou měnu zvlášť.
- CSV a ZIP přes `lib/ws/csv.ts` a `lib/ws/zip.ts` přímo, ne kopií do `lib/admin/` (jsou to čisté funkce bez vazby na Workspace).
- Zahozený doklad se smaže i se souborem po **30 dnech** (`COST_DOC_REJECTED_KEEP_DAYS`), doklad po `retain_until` (10 let, `[DOPLNIT]` lhůta s účetní). Náklad zůstane, jen bez dokladu. Nejvýš 500 za běh cronu.
- Upozornění do zvonku pro doklad z e-mailu není; čekající doklad ukáže řádek na Dnes a seznam Ke kontrole (NA01).
- Nastavení n8n krok za krokem je v `docs/admin/AGENTS-ADMIN.md` → Doklady k nákladům.

## 10. Hotovo celé, když

- Nahraju tři různé doklady (PDF faktura, fotka účtenky, cizí měna) → všechny v Ke kontrole se správnými údaji, uložím je jedním klepnutím.
- Stejný doklad podruhé hlásí „Tohle už máte“.
- Doklad přeposlaný e-mailem se objeví v Ke kontrole do pár minut.
- Export za rok dá CSV a ZIP dokladů.

## 11. Mimo rozsah

Párování nákladů s bankou, DPH (Kryštof není plátce), účetní systémy (Pohoda, iDoklad), schvalování víc lidmi.
