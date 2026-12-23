# TM03 — Chat s klientem jménem

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/tym`, větev `admin/tym`.
> Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Člověk z týmu píše klientovi svým jménem, klient vidí, kdo píše, a Kryštof vidí všechno.

## Než začneš

1. Skill `zakaziq-memory` (začátek) a skilly z tabulky v `00-README.md`.
2. Přečti `docs/admin/TYM-PLAN.md` (oddíly 2, 4, 5 a stav v oddílu 11) a `memory/rozhodnuti.md` → R-214.
3. Projdi `lib/portal/chat.ts`, `migrations/124*.sql` (`author`, `author_name`, `portal.insert_message`), chat v adminu (Zprávy) a v `/klient`, přílohy a hlas (KP15).

## Rozsah

- Pisatel `team` a `team_member_id` v `portal.messages` (migrace), `author_name` = jméno v době odeslání.
- `/tym` › Zprávy: chaty s klienty přidělených zakázek, psaní, přílohy, hlas, přečteno; jen přidělené zakázky.
- `/klient`: u zprávy jméno, fotka a „VIZEON“ (D-T12); admin › Zprávy: u každé zprávy, kdo psal (Kryštof / jméno).
- Upozornění: člověku na zprávu od klienta (zvonek v `/tym`, e-mail, když chat nemá otevřený); Kryštofovi zvonek, když klientovi
  nikdo neodpověděl do 24 h.
- Novinka pro klienty (R-195).

## Mimo rozsah

Hotová práce ke schválení (TM05), schůzky.

## Testy

- Člověk nepošle zprávu do cizí zakázky (funkce i akce odmítnou).
- Po přeřazení zakázky nový člověk vidí celou historii, starý nic.
- Klient vidí správné jméno u zpráv Kryštofa i člověka z týmu.

## Hotovo, když

Klient, člověk z týmu a Kryštof si píšou v jednom chatu a každý vidí, kdo co napsal; vzhled chatu 390 a 1280 px ve všech třech prostorech.

Na konci: stav v plánu (oddíl 11), changelog v `memory/memory.md`, skill `zakaziq-memory` (konec).
