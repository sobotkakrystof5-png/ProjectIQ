# TM08 — Schůzky z vlastního Google účtu a volno pro klienty

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/tym`, větev `admin/tym`.
> Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Člověk z týmu zakládá schůzky s klientem ze svého Google účtu a Kryštof je vidí ve svém kalendáři.

## Než začneš

1. Skill `zakaziq-memory` (začátek) a skilly z tabulky v `00-README.md`.
2. Přečti `docs/admin/TYM-PLAN.md` (oddíly 2, 4, 5 a stav v oddílu 11) a `memory/rozhodnuti.md` → R-214.
3. Ověř v `UKOLY-KRYSTOF.md` rozhodnutí D-T13 (účty @vizeon.cz, nebo External). Bez něj nezačínej Google část.
4. Projdi `lib/admin/google/{oauth,crypto,calendar}.ts`, `lib/admin/meetings/`, `lib/admin/consultations.ts` (R-126, R-177).

## Rozsah

- Propojit Google v Profilu `/tym` (OAuth, token šifrovaný v `team.google_oauth`, odpojení).
- Služba schůzek s organizátorem (`calendar_events.organizer_member_id`): Nová schůzka z `/tym` (klient jako host, Meet z účtu člověka),
  přesun, zrušení, připomínky; chování R-137, R-174, R-175 beze změny pro Kryštofovy schůzky.
- Volno pro klienty člověka a konzultace z `/klient` u přidělené zakázky do jeho volna (D-T14).
- Kryštof vidí schůzky týmu ve svém kalendáři (filtr Tým) a může se připojit.
- DECISIONS a STATE (nové tokeny).

## Mimo rozsah

Prodejní schůzky, Kryštofův Google beze změny.

## Testy

- Stávající testy schůzek (`admin-schuzky*`, `admin-schuzka-presun`, `admin-ucast-schuzka`) projdou.
- Token jednoho člověka nejde použít pro jiného; po vypnutí člověka se token smaže.
- Konzultace klienta jde do volna správného člověka.

## Hotovo, když

Schůzka z účtu člověka se založí a objeví u Kryštofa (s podvrženým Googlem v testech, naostro až v TM10).

Na konci: stav v plánu (oddíl 11), changelog v `memory/memory.md`, skill `zakaziq-memory` (konec).
