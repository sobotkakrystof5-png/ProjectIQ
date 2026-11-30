# SP07 — vzhled, přístupnost a test s člověkem

> Kód (jen Workspace, `/r`, `/z`). Lokálně proti testovacímu Neonu s ukázkovými daty.
> Nahrazuje zbytek RD15 (`new - area of zakaziq/prompty/redesign/RD15-vizual-a-overeni.md`,
> ten ještě počítá s větví `ws/redesign-app`, která už neplatí).

## Cíl jednou větou

Workspace působí jako jeden celek ve světlém i tmavém režimu, jde ovládat klávesnicí
a člověk, který ho nikdy neviděl, do 3 minut od přihlášení potvrdí první poptávku.

## Než začneš

Společná pravidla z `00-README.md`. Přečti `RD15-vizual-a-overeni.md` (kroky 1–6),
`docs/workspace/REDESIGN-APP-PLAN.md` (stav a oddíl 9), `DESIGN.md`, `docs/AGENTS-REFERENCE.md`
B8–B11. Otevřené problémy „Tmavý režim — nové třídy" a „RD04–RD16 naostro". Skilly
`zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `frontend-a11y`, `impeccable` (detektor).

## Kroky

1. Ukázková data: `node scripts/ws-seed.mjs <slug> --ano` na testovacím účtu (R-041).
2. **Vizuální průchod** všech obrazovek z menu a Účtu, `/r`, `/z`: hustota, hlavičky,
   prázdné stavy, ikony, plochy ≥ 44 px, žádné barvy natvrdo. Opravuj odchylky od Dílků,
   nové vzory nevymýšlej.
3. **Tmavý režim:** nové třídy bez přemapování doplň do `app/ws-tokens.css`.
4. **Přístupnost:** jen klávesnicí (menu, kalendář, panel, ⌘K), viditelný focus, popisky,
   kontrast, `prefers-reduced-motion`.
5. **Šířky** 390, 768, 1280, 1440 px bez vodorovného posunu (kromě tabule zakázek).
6. **Test s člověkem:** připrav pro Kryštofa list se třemi úkoly (přidat službu, potvrdit
   poptávku, vystavit fakturu) a co sledovat (kde zaváhal, co hledal, kolik to trvalo).
   Testera sežene Kryštof; výsledek zapiš a oprav, co ho zastavilo.
7. Testy, build, `web-security-review`, sloučení se souhlasem.

## Hotovo, když

- Žádná obrazovka nemá rozbitý tmavý režim ani vodorovný posun.
- Test s člověkem proběhl, výsledek je zapsaný a největší brzda opravená.

## Konec sezení

Odškrtni `LAUNCH.md` (SP07), stav RD15 v `REDESIGN-APP-PLAN.md`, changelog, uzavřené Otevřené
problémy. Commit `ws/spusteni: vzhled a přístupnost před spuštěním`.
