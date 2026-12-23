# TM10 — Bezpečnost, GDPR, ostrý průchod a nasazení

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/tym`, větev `admin/tym`.
> Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Tým je bezpečný, v souladu s GDPR, prošel ho skutečný člověk a je na produkci.

## Než začneš

1. Skill `zakaziq-memory` (začátek) a skilly z tabulky v `00-README.md`.
2. Přečti `docs/admin/TYM-PLAN.md` (oddíly 2, 4, 5 a stav v oddílu 11) a `memory/rozhodnuti.md` → R-214.
3. Projdi `.claude/security/STATE.md` a DECISIONS k Týmu, `lib/admin/contact-gdpr.ts` (Z3), `app/klient/soukromi/`.

## Rozsah

- `web-security-review` celé oblasti, nálezy opravit, AUDIT-LOG a STATE.
- Export a výmaz kontaktu klienta zahrne zprávy, hovory, zápisy a podklady u jeho zakázek; odchod člověka (vypnout, co zůstává).
- Texty pro klienty (zásady ochrany údajů, zmínka o spolupracovnících) připravit ke schválení Kryštofem.
- Se souhlasem: migrace na produkci, role `team_app` a env ve Vercelu (`DATABASE_URL_TEAM`, `TEAM_INVITE_PEPPER`), push a nasazení.
- Ostrý průchod s jedním skutečným člověkem a zkušebním klientem: pozvánka, přihlášení, zakázka, chat, úkol, zápis, schválení, schůzka.
- Po nasazení `web-security-audit`.

## Mimo rozsah

Odměna (plán oddíl 10).

## Testy

- Celá sada testů, test oddělení, hlídací test peněz, testy GDPR.

## Hotovo, když

Ostrý průchod bez nálezu, nasazeno se souhlasem, otevřené body zapsané v Otevřených problémech.

Na konci: stav v plánu (oddíl 11), changelog v `memory/memory.md`, skill `zakaziq-memory` (konec).
