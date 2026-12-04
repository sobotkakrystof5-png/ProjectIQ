# CC04 — Přehled a čísla

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

## Cíl jednou větou

Přehled, který na jedné obrazovce řekne, kolik hovorů vede ke schůzce a ke klientovi, které obory fungují
a kdy se vyplatí volat.

## Než začneš

1. Skill `zakaziq-memory`, pak `zakaziq-design-dilky` a `dataviz`.
2. Přečti plán oddíl 6 (každé číslo a jeho výpočet) a stav CC01–CC03.
3. Projdi kód: `components/admin/ai-asistent/overview-view.tsx` (`Stat`, `Bar`), `lib/admin/outreach-analysis.ts`
   (`analyze`, segmenty), `app/dashboard/finance/FinanceHealthSection.tsx` (`RatioBar`), `lib/ws/time.ts`.

## Rozsah

- `lib/admin/cold/metrics.ts`: čistá funkce nad řádky hovorů a firem → dlaždice, trychtýř, obory se značkou
  (prahy v jedné konstantě), mřížka den × hodina, vývoj po týdnech, po seznamech a volajících.
- Načtení jednou dávkou za období (7 / 30 / 90 dní / vše) a filtry volající a seznam v URL.
- Sdílené `components/admin/stats/` (`Stat`, `Bar`, `Heatmap`), `overview-view.tsx` je převezme beze změny vzhledu.
- Pohled **Přehled** jako výchozí pohled sekce; u každého procenta i počet; „málo dat" pod prahem.

## Testy

- `lib/__tests__/cold-metrics.test.ts`: známá data → známá čísla pro každý řádek tabulky v plánu oddíl 6
  (dovolatelnost, book rate, show rate, hovorů na schůzku), značky oborů na hranách prahů, hodina v Europe/Prague
  přes přechod letního času, prázdné období.

## Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty (300 hovorů, 6 oborů): 390, 768, 1280 a 1440 px, tmavé písmo na světlém,
čitelné bez barvy, konzole bez chyby.

## Hotovo, když

- Čísla sedí s ručním přepočtem na zkušebních datech, testy prochází.
- AI asistent vypadá stejně jako před sezením.
- `tsc`, `npm test`, build prošly; `AGENTS-ADMIN.md` doplněný.

## Konec sezení

Skill `zakaziq-memory`. Stav CC04 v plánu. Commit `feat: cold calling přehled`.
