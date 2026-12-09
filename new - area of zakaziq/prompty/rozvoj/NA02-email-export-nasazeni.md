# NA02 — doklady z e-mailu, export a nasazení

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/naklady-ai`, větev `admin/naklady-ai`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/NAKLADY-AI-PLAN.md`.

## Cíl jednou větou

Doklad přeposlaný e-mailem se objeví v Ke kontrole a za rok vyexportuju náklady s doklady.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-workspace-backend`, `web-security-review`, `web-security-audit`.
2. Přečti `docs/admin/NAKLADY-AI-PLAN.md` oddíly 1, 2, 3, 4, 5, 6, 7 (NA02), 8, 9, 10 a stav NA01 v oddílu 9.
3. Projdi: `lib/admin/costs/documents.ts` a `lib/admin/costs/extract.ts` (z NA01), `app/api/public/invoices/route.ts` (vzor Bearer
   a limitu), `lib/ws/zip.ts`, `lib/admin/costs.ts`, `docs/admin/AGENTS-ADMIN.md` (návod pro n8n), cron `client-retention` (cestu najdi v kódu).
4. Zkontroluj, že NA01 je v oddílu 9 hotové; když ne, řekni to a skonči.

## Rozsah

- Veřejná routa `app/api/public/naklady/route.ts`: Bearer `COSTS_API_KEY`, limit, JSON `{ filename, mime, file_base64 }`, max 10 MB.
  Zapíše `pending` se `source='email'`. Duplicity podle hashe (D-NA4).
- Návod pro n8n (Gmail label „Náklady“ → HTTP Request) do `docs/admin/AGENTS-ADMIN.md`.
- Export v Nákladech: rok → CSV nákladů + ZIP dokladů. Bez nového balíčku: `lib/ws/zip.ts` převzít do `lib/admin/`.
- Retence (D-NA6) v cronu `client-retention`: doklady 10 let od konce roku; smaže soubor i řádek, náklad zůstane bez přílohy
  (`costs.document_id` NULL). Lhůta zůstává označená `[DOPLNIT]`, dokud ji účetní neověří.
- Env `COSTS_API_KEY` a `COSTS_AI_DAILY_LIMIT` do `.env.example` a `docs/AGENTS-REFERENCE.md`.

## Mimo rozsah

Párování s bankou, DPH, účetní systémy (plán oddíl 11). Ostatní oblasti beze změny.

## Testy

- Routa vrátí 401, 413 a 429 podle situace.
- Idempotence podle hashe.
- Export: CSV hlavička, součty po měnách, ZIP.
- Retence maže jen prošlé doklady.

## Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty na 390 a 1280 px, plochy ≥ 44 px, konzole bez chyb; za přihlášením co nešlo, napiš. Dočasnou stránku smaž.

## Hotovo, když

- Testy z oddílu Testy prošly.
- Oddíl 10 splněný a zapsaný v oddílu 9.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Se souhlasem Kryštofa

- Migrace na produkci (tabulka `cost_documents`, sloupce v `costs`).
- Env `COSTS_API_KEY` a `COSTS_AI_DAILY_LIMIT` do Vercelu.
- Nastavení n8n (dělá Kryštof).
- Push.
- Ostrý průchod: 3 skutečné doklady nahrát, 1 přeposlat e-mailem, uložit, export.

Každý krok jen po výslovném ano v konverzaci.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav NA02 v plánu oddíl 9. Commit `feat: náklady doklady z e-mailu a export`.
