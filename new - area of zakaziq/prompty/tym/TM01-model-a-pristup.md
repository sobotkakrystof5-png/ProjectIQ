# TM01 — Model a přístup, admin › Tým

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/tym`, větev `admin/tym`.
> Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Data týmu mají kam se ukládat, nikdo neuvidí cizí zakázku a Kryštof v adminu pozve člověka a přidělí mu zakázku.

## Než začneš

1. Skill `zakaziq-memory` (začátek) a skilly z tabulky v `00-README.md`.
2. Přečti `docs/admin/TYM-PLAN.md` (oddíly 2, 4, 5 a stav v oddílu 11) a `memory/rozhodnuti.md` → R-214.
3. Worktree: když `.claude/worktrees/tym` neexistuje, vytvoř ho z větve `admin/tym` (zkopíruj `node_modules`, `.env.local`).
4. Projdi vzor klientského prostoru: `migrations/095_portal_schema.sql`, `scripts/portal-create-role.js`, `lib/portal/{db,context,invite}.ts`,
   `lib/supabase/signup-hook.ts`, `lib/auth.ts`, `proxy.ts`, `lib/admin-nav.ts`, detail zakázky `components/admin/project-detail-view.tsx`.
5. Podívej se do `docs/UKOLY-KRYSTOF.md` → oddíl 4, Tým, co už Kryštof k D-T10–D-T16 doplnil.

## Rozsah

- Co Kryštof v `UKOLY-KRYSTOF.md` nedoplnil z D-T10–D-T16, se zeptej krátkými otázkami (AskUserQuestion). Výsledek do R-214
  a do tabulky v plánu (oddíl 2), v `UKOLY-KRYSTOF.md` odškrtni.
- **Migrace** (jedna, idempotentní) podle plánu oddíl 5: schéma `team`, `team.members`, `team.invites`, `team.assignments`,
  `public.projects.team_member_id`, `team.audit`; ostatní tabulky (úkoly, zápisy, hovory) jen pokud je jednoduché je přidat
  hned, jinak v jejich sezení. Funkce `team.*` pro čtení přidělených zakázek (bez peněz) a kontrolu stavu člověka.
- Role `team_app` skriptem `scripts/team-create-role.js` (jako `portal-create-role.js`, kontrola: bez BYPASSRLS, bez přístupu
  do `public`), `lib/team/db.ts`, env `DATABASE_URL_TEAM`, `TEAM_INVITE_PEPPER` do `.env.example` a reference.
- **Admin › Tým** (menu Práce, `/dashboard/tym`): seznam lidí se stavem, Pozvat (jméno, e-mail; e-mail z Resendu s odkazem
  `/tym/pozvanka/<kód>`, Zpět 15 s přes frontu odkladu), Vypnout se Zpět. Detail zakázky: „Na zakázce pracuje“ s Přidělit / Přeřadit
  (historie do `team.assignments`).
- Hook `before_user_created` pustí e-mail s platnou pozvánkou do týmu.
- `.claude/security/` (DECISIONS nový záznam, STATE), synchronizace do `.agents/`.

## Mimo rozsah

Přihlášení a stránky `/tym` (TM02), chat, úkoly, zápisy práce. Odměna (plán oddíl 10).

## Testy

- PGlite, migrace dvakrát po sobě; role `team_app` nemá přístup do `public`.
- Člověk A nevidí zakázku B; vypnutý člověk nevidí nic; po přeřazení starý člověk nevidí nic.
- Hlídací test: výsledek žádné funkce `team.*` neobsahuje sloupec s cenou, platbou, fakturou ani nabídkou.
- Pozvánka: otisk s pepřem, platnost, jednorázové použití; hook pustí jen pozvaný e-mail.

## Hotovo, když

Testy oddělení zelené, Kryštof v adminu (ověřeno na dočasné stránce, 390 a 1280 px) pozve člověka a přidělí mu zakázku, D-T10–D-T16 rozhodnuté a zapsané.

Na konci: stav v plánu (oddíl 11), changelog v `memory/memory.md`, skill `zakaziq-memory` (konec).
