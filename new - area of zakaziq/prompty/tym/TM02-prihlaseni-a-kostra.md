# TM02 — Přihlášení a kostra `/tym`

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/tym`, větev `admin/tym`.
> Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Člověk z týmu přijme pozvánku, přihlásí se s ověřovací aplikací a vidí jen své zakázky.

## Než začneš

1. Skill `zakaziq-memory` (začátek) a skilly z tabulky v `00-README.md`.
2. Přečti `docs/admin/TYM-PLAN.md` (oddíly 2, 4, 5 a stav v oddílu 11) a `memory/rozhodnuti.md` → R-214.
3. Projdi `app/klient/` (přihlášení, pozvánka, kostra), `lib/portal/context.ts`, přihlášení adminu s TOTP (`lib/auth.ts`, `app/(auth)/`), `proxy.ts`.

## Rozsah

- `/tym/pozvanka/<kód>` → nastavení hesla → ověřovací aplikace (podle D-T10) → Přehled; `/tym/prihlaseni`, zapomenuté heslo, odhlášení.
- `lib/team/context.ts`: kdo je přihlášený (podpis tokenu, členství, stav aktivní); `requireTeam()` v každé stránce a akci.
- Proxy: `/tym` jen člen týmu; člen týmu nesmí do `/dashboard`, `/klient`, `/w`; admin a klient nesmí do `/tym`.
- Kostra `/tym` v Dílkách: menu podle plánu oddíl 6, na telefonu spodní lišta; nehotové části skryté (R-043).
- **Zakázky**: seznam přidělených (fáze, termín) a detail (zadání, etapy, Proces jen ke čtení, podklady, obrázky živého webu,
  dokumenty bez faktur, kontakt klienta). **Profil**: jméno v chatu, fotka, telefon (nepovinně), heslo, ověřovací aplikace.
- Přehled zatím jednoduchý (moje zakázky); čísla přijdou v TM09.

## Mimo rozsah

Chat (TM03), úkoly (TM04), zápis práce (TM05).

## Testy

- Dva testovací lidé, každý vidí svou zakázku a nic víc (PGlite + kontrola v akcích).
- Proxy: přesměrování pro admina, klienta a člena týmu na nepovolené cesty.
- Vypnutý člověk po dalším kliknutí skončí na přihlášení.

## Hotovo, když

Pozvánka → heslo → druhý faktor → Zakázky projde lokálně; dva lidé vidí každý svou zakázku; vzhled 390 a 1280 px.

Na konci: stav v plánu (oddíl 11), changelog v `memory/memory.md`, skill `zakaziq-memory` (konec).
