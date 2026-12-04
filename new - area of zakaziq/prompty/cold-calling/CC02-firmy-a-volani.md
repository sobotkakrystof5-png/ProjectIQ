# CC02 — Firmy a volací režim

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

## Cíl jednou větou

Obvolávat firmy jednu po druhé: výsledek jedním klikem, Zpět, příští termín a hned další firma;
plus výpis všech firem s detailem a doplněním údajů.

## Než začneš

1. Skill `zakaziq-memory` (začátek), pak `zakaziq-design-dilky` a `zakaziq-ux-texty-cs`.
2. Přečti plán oddíly 4 (přechody stavů, Zpět), 7, 8 a stav CC01 v oddílu 12.
3. Projdi kód z CC01 (`lib/admin/cold/`), `components/admin/data-table.tsx`, `lib/admin-table.ts`,
   `components/ui/{sheet,toast}.tsx`, `lib/ares.ts`, `components/LeadsTable.tsx` (jak se dnes zapisuje hovor),
   `lib/admin/batch-parts.ts`.

## Rozsah

- `lib/admin/cold/queue.ts`: fronta podle plánu oddíl 7 (Zavolat znovu → Nové → Nedovoláno po termínu), filtr obor
  a seznam, vynechané stavy.
- `app/cold-calling-actions.ts`: `recordColdCall` (výsledek, poznámka, příští termín, volající, délka) zapíše
  `cold_calls` s `lead_before` a přepne stav firmy podle tabulky přechodů v jedné dávce; `undoColdCall`;
  `saveColdLead` (doplnění údajů); `giveUpColdLead`; `lookupColdLeadAres`.
- Pohled **Volat**: firma, minulé pokusy, Zavolat (`tel:`), sedm výsledků (zkratky 1–7), poznámka, termín u Zavolat
  znovu, toast se Zpět 10 s, hned další firma, výběr volajícího (pamatuje se). Warm a Schůzka zatím jen zapíší stav,
  předání do Hovorů a formulář schůzky dodá CC03 (tlačítko Schůzka do té doby skryté, R-043).
- Pohled **Firmy**: `DataTable` s filtry (obor, seznam, stav, volající) a řazením, pravý panel s historií hovorů,
  úpravou údajů a ARES podle IČO.
- Hlavní akce v hlavičce **Začít volat**, odznak v menu = dnešní Zavolat znovu (`lib/admin-counts.ts`).

## Mimo rozsah

Schůzky, Hovory, Kontakty (CC03), čísla (CC04).

## Testy

- `lib/__tests__/cold-calls.test.ts` (PGlite): každý výsledek → správný stav a `next_call_at`; Zpět vrátí stav
  i počet pokusů; po 5 × Nezvedl návrh Vzdát; pořadí fronty; vynechané stavy; Nevolat se už neobjeví.

## Ověření v prohlížeči

Volací režim a Firmy na 390 a 1280 px: klávesnice (zkratky, viditelný focus), Zpět, panel, ARES. Bez přihlášení
přes dočasnou stránku s vymyšlenými daty; jinak napiš, co nešlo.

## Hotovo, když

- Volání od začátku fronty do konce funguje bez myši i na telefonu.
- Testy prochází, `tsc`, `npm test`, build prošly.
- `docs/admin/AGENTS-ADMIN.md` doplněný (akce, fronta).

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav CC02 v plánu. Commit `feat: cold calling volací režim a firmy`.
