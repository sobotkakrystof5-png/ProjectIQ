# TM05 — Zápis práce a hotová práce přes Kryštofa

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/tym`, větev `admin/tym`.
> Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Každá změna na webu klienta je popsaná (co, jak, kde) a hotová práce jde ke klientovi až po Kryštofově schválení.

## Než začneš

1. Skill `zakaziq-memory` (začátek) a skilly z tabulky v `00-README.md`.
2. Přečti `docs/admin/TYM-PLAN.md` (oddíly 2, 4, 5 a stav v oddílu 11) a `memory/rozhodnuti.md` → R-214.
3. Projdi `portal.work_items` (migrace 150), `lib/process/{model,time,board}.ts`, `work_time_entries` (151), Práce › Proces v adminu, obrázky živého webu (KP23).

## Rozsah

- Migrace: `team.work_log`, `work_time_entries.team_member_id`, stav „čeká na Kryštofa“ a `team_member_id` u `portal.work_items`.
- **Zapsat práci** v hlavičce `/tym` všude: zakázka, co, jak, kde (stránka, část webu, odkaz), obrázek, čas; vazba na úkol nebo položku Procesu.
- Stopky člověka u úkolu i zakázky (jedny běžící naráz).
- **Poslat klientovi ke schválení** u položky Procesu nebo zápisu → „čeká na Kryštofa“ → admin › Tým › Ke kontrole:
  Schválit a poslat (klient vidí Sedí / Ještě upravit) / Vrátit s poznámkou.
- Zápisy a stopky člověka v detailu zakázky v adminu (záložka Proces) se jménem.

## Mimo rozsah

Živý přehled pro Kryštofa (TM06).

## Testy

- Klient nevidí nic, co Kryštof neschválil.
- Zápis jde jen k přidělené zakázce; minuty a čas podle pravidel KP20.
- Stav položky Procesu se po schválení a vrácení mění správně.

## Hotovo, když

Zápis práce se objeví u zakázky v adminu, hotová práce dojde ke klientovi až po schválení, vzhled 390 a 1280 px.

Na konci: stav v plánu (oddíl 11), changelog v `memory/memory.md`, skill `zakaziq-memory` (konec).
