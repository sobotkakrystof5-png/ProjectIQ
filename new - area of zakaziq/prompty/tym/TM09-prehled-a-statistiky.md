# TM09 — Přehled člověka, novinky pro tým, statistiky

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/tym`, větev `admin/tym`.
> Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Člověk z týmu vidí, kolik zakázek pro VIZEON udělal a v jakém jsou stavu, a Kryštof vidí totéž za celý tým.

## Než začneš

1. Skill `zakaziq-memory` (začátek) a skilly z tabulky v `00-README.md`.
2. Přečti `docs/admin/TYM-PLAN.md` (oddíly 2, 4, 5 a stav v oddílu 11) a `memory/rozhodnuti.md` → R-214.
3. Projdi `novinky/NAVOD.md`, `lib/novinky/`, `ws.product_news.audience` (R-195).

## Rozsah

- `/tym` › Přehled: Dnes (úkoly, zprávy, schůzky, vrácené) a čísla (hotové zakázky celkem a tento měsíc, rozpracované podle fáze,
  úkoly včas a po termínu, hodiny tento týden a měsíc).
- Novinky s publikem Tým (`pro: tym` v `novinky/`, publikum `team`) a oznámení od Kryštofa z adminu.
- Admin › Tým: statistiky po lidech (stejná čísla, porovnání).

## Mimo rozsah

Odměna (plán oddíl 10).

## Testy

- Čísla počítají jen zakázky a úkoly daného člověka; hraniční případy (přeřazená zakázka, vrácený úkol).
- Novinka s `pro: tym` se nezobrazí klientům ani ve Workspace.

## Hotovo, když

Čísla sedí proti testovacím datům, novinky se ukazují správnému publiku, vzhled 390 a 1280 px.

Na konci: stav v plánu (oddíl 11), changelog v `memory/memory.md`, skill `zakaziq-memory` (konec).
