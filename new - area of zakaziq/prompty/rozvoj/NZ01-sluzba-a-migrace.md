# NZ01 — služba, migrace a napojení výběru

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/nabidka-zakazka`, větev `admin/nabidka-zakazka`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/NABIDKA-ZAKAZKA-PLAN.md`.

## Cíl jednou větou

Až klient na `/nabidka/…` vybere variantu, vznikne zakázka s cenou, rozsahem a etapami a koncept zálohy, který jen pošlu já.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-workspace-backend`, `web-security-review`.
2. Přečti `docs/admin/NABIDKA-ZAKAZKA-PLAN.md` oddíly 1, 2, 3, 4, 5, 7 (NZ01), 8, 9 a stav v oddílu 9.
3. Projdi: `app/nabidka/[token]/actions.ts`, `lib/admin/offers/proposals.ts` (`chooseVariant`), `lib/admin/offers/pricing.ts`,
   `lib/admin/phases.ts`, `lib/admin/invoice-drafts.ts`, `lib/admin/invoice-kinds.ts`, `lib/notifications.ts`,
   `components/NotificationList.tsx`, `app/actions.ts` (`createProjectRecord`), `app/calls-actions.ts` (`convertLeadToProject`),
   migrace 117 a 142 v `migrations/`.
4. Založ worktree a větev z `main` podle `ROZVOJ-PLAN.md` oddíl 3.
5. Projdi s Kryštofem rozhodnutí D-NZ1 až D-NZ8 (u každého doporučení jedna věta proč), zapiš R-xxx a uprav plán oddíl 2.

## Rozsah

- Jedna migrace (oddíl 4): `invoice_drafts.source` rozšířit o `offer_accepted`; `invoice_drafts.offer_proposal_id` s částečným UNIQUE
  indexem pro `source='offer_accepted'`; `projects.offer_proposal_id` s částečným UNIQUE indexem. Trigger 142 se nemění.
  Číslo migrace ověř `ls migrations` na `main` i ve větvi.
- Nová služba `lib/admin/offers/accept.ts`, funkce `acceptOfferToProject(proposalId, { tx })` podle oddílu 5: bez `requireAuth`,
  jedna transakce, zámek `FOR UPDATE`, zakázka se cenou ze `sent_variants` (D-NZ2), etapy jen při vzniku, koncept zálohy (`deposit`),
  upozornění `offer_accepted_project`.
- `chooseVariant` v `lib/admin/offers/proposals.ts` zavolá službu po zápisu výběru. Když služba selže, výběr zůstane uložený
  a upozornění řekne „Zakázku se nepodařilo založit, založ ji ručně“.
- Podmínka `project_id IS NULL` se mění na „zakázka neexistuje, nebo její záloha není vystavená“.
- Nový typ upozornění v `lib/notifications.ts` a v `TYPE_META` v `components/NotificationList.tsx`.

## Mimo rozsah

Rozhraní (`/nabidka`, detail zakázky, Dnes, detail nabídky) je v NZ02.

## Testy

- Vitest + PGlite: výběr vytvoří jednu zakázku s cenou ze `sent_variants`, kontaktem, popisem a etapami.
- Koncept zálohy 30 % se zdrojem `offer_accepted`.
- Dvojí výběr téže varianty dá pořád jednu zakázku a jeden koncept.
- Změna varianty před vystavením zálohy přepočítá cenu i koncept; po vystavení nic nezmění.
- Selhání služby (podvržené) nechá výběr uložený.
- Trigger 142 nenaváže na zakázku jinou nabídku.
- Migrace dvakrát po sobě.

## Ověření v prohlížeči

Není potřeba, sezení nemá UI.

## Hotovo, když

- Testy z oddílu Testy prošly.
- R-xxx zapsané, plán oddíl 9 aktualizovaný.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav NZ01 v plánu oddíl 9. Commit `feat: nabídka zakázka služba a migrace`.
