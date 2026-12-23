# TM07 — Kalendář, harmonogram a hovory

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/tym`, větev `admin/tym`.
> Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Člověk z týmu vidí svůj čas a zakázky na časové ose a zapisuje hovory s klienty.

## Než začneš

1. Skill `zakaziq-memory` (začátek) a skilly z tabulky v `00-README.md`.
2. Přečti `docs/admin/TYM-PLAN.md` (oddíly 2, 4, 5 a stav v oddílu 11) a `memory/rozhodnuti.md` → R-214.
3. Projdi `components/SmartCalendar.tsx`, `lib/admin/phases.ts` (etapy a termíny), Hovory v adminu jen jako vzor (prodej se nepřebírá, D-T6).

## Rozsah

- `/tym` › Kalendář: úkoly (termín, naplánováno), etapy přidělených zakázek, schůzky (zatím jen ke čtení).
- **Harmonogram**: zakázky a etapy na časové ose, termíny úkolů, co se kryje.
- **Hovory** (migrace `team.calls`): zapsat hovor (kdy, kdo volal, délka, co se domluvilo, další krok s termínem), Zavolat (`tel:`).
- Kryštof vidí hovory v detailu člověka a u zakázky.

## Mimo rozsah

Zakládání schůzek (TM08).

## Testy

- Hovor jen k přidělené zakázce; další krok se ukáže v kalendáři.
- Časy podle Europe/Prague.

## Hotovo, když

Kalendář, harmonogram a hovory fungují na dočasných datech, vzhled 390 a 1280 px.

Na konci: stav v plánu (oddíl 11), changelog v `memory/memory.md`, skill `zakaziq-memory` (konec).
