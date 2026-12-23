# TM04 — Úkoly

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/tym`, větev `admin/tym`.
> Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Kryštof zadá úkol s termínem a člověk z týmu ho dotáhne do konce s podklady.

## Než začneš

1. Skill `zakaziq-memory` (začátek) a skilly z tabulky v `00-README.md`.
2. Přečti `docs/admin/TYM-PLAN.md` (oddíly 2, 4, 5 a stav v oddílu 11) a `memory/rozhodnuti.md` → R-214.
3. Projdi vzory: `lib/process/` (stavy a historie), `lib/admin/diary/` (plánování na den), fronta odkladu `lib/admin/deferred.ts`, zvonek `lib/notifications.ts`.

## Rozsah

- Migrace: `team.tasks`, `team.task_events`, `team.deliveries`, soukromý bucket `tym-podklady` (pokud nejsou z TM01).
- Admin: Zadat úkol z detailu člověka, ze zakázky i z Dnes (komu, zakázka nebo bez ní podle D-T15, co, termín).
- `/tym` › Úkoly: Přijmout, Naplánovat na den, Začít, Odevzdat (co jsem udělal, jak, odkazy, soubory); vrácené s důvodem nahoře.
- Admin › Tým › Ke kontrole: Schválit / Vrátit s důvodem; historie úkolu u úkolu.
- Zvonek a e-mail: nový úkol, den před termínem, po termínu (denní cron), odevzdáno, vráceno, schváleno.

## Mimo rozsah

Stopky u úkolu (TM05), kalendář (TM07).

## Testy

- Celý tok zadáno → přijato → naplánováno → odevzdáno → vráceno → odevzdáno → schváleno, historie sedí.
- Člověk nevidí úkoly jiného člověka; soubor z odevzdání stáhne jen on a Kryštof.
- Termín a „po termínu“ podle Europe/Prague.

## Hotovo, když

Úkol projde zadáním, odevzdáním, vrácením i schválením, upozornění odcházejí, vzhled 390 a 1280 px.

Na konci: stav v plánu (oddíl 11), changelog v `memory/memory.md`, skill `zakaziq-memory` (konec).
