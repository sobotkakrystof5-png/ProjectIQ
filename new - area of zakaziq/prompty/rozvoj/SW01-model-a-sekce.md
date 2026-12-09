# SW01 — model, sekce Správa a detail klienta

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/sprava-webu`, větev `admin/sprava-webu`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/SPRAVA-WEBU-PLAN.md`.

## Cíl jednou větou

V Zakázkách vidím Správu, tedy weby, o které se starám, u každého klienta a s jeho stavem.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`.
2. Přečti `docs/admin/SPRAVA-WEBU-PLAN.md` oddíly 1, 2, 3, 4, 5, 6, 7 (SW01), 8, 9.
3. Projdi: `lib/admin-nav.ts` (skupina Práce), `app/dashboard/zakazky/page.tsx`, `components/admin/projects-list.tsx`, `lib/admin/projects.ts`,
   `lib/admin/invoice-drafts.ts` (`saveRecurring`, `setRecurringActive`), `lib/admin/contact-gdpr.ts`, `lib/notifications.ts`,
   `lib/admin/offers/proposals.ts` (`chosen_management`, `management_monthly`), `app/dashboard/kontakty/[id]/page.tsx`.
4. Založ worktree a větev z `main` podle `ROZVOJ-PLAN.md` oddíl 3.
5. Projdi s Kryštofem rozhodnutí D-SW1 až D-SW5, D-SW10 a D-SW12 (u každého doporučení jedna věta proč), zapiš R-xxx a uprav plán oddíl 2.

## Rozsah

- Migrace SW01 (oddíl 4, číslo ověř `ls migrations` na `main` i ve větvi): `managed_sites` (`contact_id` NOT NULL, `project_id` NULL,
  `invoice_recurring_id`, `offer_proposal_id`, UNIQUE `domain` kde `status <> 'ended'`) a `site_work_log` (`kind`, `minutes`, `visible_to_client`).
  Práva `admin_app`; katalog tabulek v `docs/admin/AGENTS-ADMIN.md`.
- `lib/admin/sites/model.ts` (stavy, odvození domény, tarif), `queries.ts` (výpis a detail jednou dávkou), `service.ts`
  (založit, převést ze zakázky, změnit stav, deník, vazba na `invoice_recurring`).
- Menu: položka Správa v `lib/admin-nav.ts` mezi Zakázky a Dokončené (D-SW2).
- Výpis `app/dashboard/sprava/page.tsx` převezme vzhled `components/admin/projects-list.tsx`; Správa není třetí scope zakázek (D-SW1).
- Detail `app/dashboard/sprava/[id]/page.tsx`: Přehled bez grafů, Deník prací, Platby. Nový web `app/dashboard/sprava/novy/page.tsx`.
- Převod do správy u zakázky (předvyplní `project_url`, kontakt, cenu; nabídne `invoice_recurring` 999 Kč) a ruční založení (D-SW3).
- Sekce Weby ve správě na kartě kontaktu (`app/dashboard/kontakty/[id]/page.tsx`).
- Deník prací s typem a počítáním článků v tarifu (D-SW10).
- Napojení nabídky se správou na stav `pending` (D-SW3c): jen když je NZ01 v `main`; jinak zapiš do Otevřených problémů v `memory/memory.md`.

## Mimo rozsah

Kontroly dostupnosti a SSL (SW02), PageSpeed a grafy (SW03), měsíční zpráva (SW04), nasazení (SW05).

## Testy

- Převod ze zakázky: předvyplnění, unikát domény.
- Ruční založení a stavy.
- Deník a počítání článků v tarifu.
- Opakovaná faktura vznikne a vypne se s ukončením správy.
- Výpis jedním kolem.
- GDPR výmaz kontaktu smaže web a deník.
- Migrace dvakrát po sobě.

## Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty na 390, 768, 1280 a 1440 px, plochy ≥ 44 px, konzole bez chyb; za přihlášením co nešlo, napiš.
Dočasnou stránku smaž.

## Hotovo, když

- Testy z oddílu Testy prošly.
- R-xxx zapsané (D-SW1–D-SW5, D-SW10, D-SW12).
- Zápis do `.claude/security/` (nová tabulka s osobními údaji), pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav SW01 v plánu oddíl 9. Commit `feat: správa model a sekce Správa`.
