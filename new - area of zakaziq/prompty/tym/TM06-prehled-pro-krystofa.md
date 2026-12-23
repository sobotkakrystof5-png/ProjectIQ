# TM06 — Kryštofův přehled (admin › Tým)

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/tym`, větev `admin/tym`.
> Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Kryštof na jednom místě vidí, co tým dělá, průběžně a bez načítání stránky.

## Než začneš

1. Skill `zakaziq-memory` (začátek) a skilly z tabulky v `00-README.md`.
2. Přečti `docs/admin/TYM-PLAN.md` (oddíly 2, 4, 5 a stav v oddílu 11) a `memory/rozhodnuti.md` → R-214.
3. Projdi, jak se obnovuje chat bez načtení stránky (KP15) a `app/api/ws/[business]/zmeny` (vzor obnovy), Dnes adminu `lib/admin-today*.ts`.

## Rozsah

- Admin › Tým › **Co se děje**: zápisy práce, odevzdání, zprávy klientům, hovory a schůzky týmu (kdo, co, jak, kde, kdy, odkaz na živý
  web, obrázek), filtr podle člověka a zakázky, obnovení bez načtení stránky.
- **Detail člověka**: zakázky, úkoly, zápisy, hovory, výkaz času, chaty.
- Karta **Tým** na Dnes (ke kontrole, po termínu, nové zápisy) v téže dávce dotazů (R-092, strop v `admin-db-rounds`).
- Zvonky podle plánu oddíl 7.

## Mimo rozsah

Statistiky (TM09).

## Testy

- Přehled načte jedním kolem dávky; filtr nepustí cizí parametry do SQL.
- Nový zápis se objeví bez načtení stránky (test obnovy).

## Hotovo, když

Zápis člověka z jiného okna se Kryštofovi objeví do několika sekund; vzhled 390 a 1280 px.

Na konci: stav v plánu (oddíl 11), changelog v `memory/memory.md`, skill `zakaziq-memory` (konec).
