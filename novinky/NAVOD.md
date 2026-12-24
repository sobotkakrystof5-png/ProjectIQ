# Novinky pro klienty (R-195)

Každá změna, kterou uvidí klient **Workspace** nebo **klientského prostoru**, nese ve stejném commitu
krátkou novinku. Píše ji ten, kdo změnu udělal (Claude Code, Codex, člověk). Po nasazení na produkci
se novinka sama zapíše do admin › Novinky a zveřejní:

- `pro: workspace` → zvonek „Co je nového“ v aplikaci `/w`,
- `pro: klient` → Přehled › Co je nového v klientském prostoru `/klient`,
- `pro: tym` → Přehled a Novinky v prostoru týmu `/tym` (R-214). Nepovinná: tým je interní, hook ji nevynucuje.
  Píše se lidem z týmu (vy), co teď v prostoru můžou.

E-mailem všem jde novinka pro Workspace jen po kliknutí v adminu (R-052). Upravit nebo skrýt ji jde
v adminu, smazat ne (po dalším nasazení by se vrátila).

Commit, který mění Workspace (`app/w`, `components/ws`, `lib/ws` mimo `lib/ws/admin`, `app/r`, `app/embed`,
`app/z`, `app/api/ws`, `app/api/public/v1`) nebo klientský prostor (`app/klient`, `components/portal`,
`lib/portal`, `app/api/klient`) bez novinky zastaví git hook `commit-msg`. Testy a `.md` se nepočítají.
Když klient změnu nepozná (refaktor, výkon, interní úprava, oprava testu), napiš do zprávy commitu
`[bez novinky]`.

## Soubor

`novinky/RRRR-MM-DD-kratky-nazev.md`, datum podle Prahy, název malými písmeny bez diakritiky,
slova oddělená pomlčkou. Jedna novinka = jeden soubor = jedno publikum. Mění-li commit obojí, patří
do něj dvě novinky.

```
---
pro: workspace
stitek: vylepseni
nadpis: Platbu po návštěvě jde vrátit
---
Klikli jste omylem na „Hotovo, zaplaceno“? Do dvou minut to vrátíte tlačítkem Zpět
a poděkování zákaznici neodejde.
```

| Klíč | Hodnoty |
|---|---|
| `pro` | `workspace`, nebo `klient` |
| `stitek` | `nove` (nová věc), `vylepseni` (to, co bylo, jde líp), `oprava` (něco nefungovalo) |
| `nadpis` | do 120 znaků, co se změnilo, ne jak |
| `odkaz` | nepovinné, jen `https://` |

Pod hlavičkou text do 2000 znaků, ideálně jedna až tři věty.

## Jak psát

- Pro člověka, který aplikaci používá: majitelka salonu, klient webu. Co teď může, co už nemusí,
  kde to najde. Oslovení **vy**, obyčejná čeština podle skillu `zakaziq-ux-texty-cs`.
- Žádné technické slovo: ne „migrace“, „komponenta“, „API“, „cache“, „refaktor“, „bug“. Název
  obrazovky nebo tlačítka přesně tak, jak ho klient vidí.
- Nic nevymýšlej: žádná čísla, rychlosti ani sliby, které změna nedělá.
- Bez emoji, vykřičníků a reklamních slov („revoluční“, „skvělé“). Bez dlouhých pomlček.
- Několik drobností z jednoho sezení klidně spoj do jedné novinky.

## Příklad pro klientský prostor

```
---
pro: klient
stitek: nove
nadpis: Komentář přímo do obrázku
---
V návrhu webu teď můžete kliknout na místo, které chcete změnit, a napsat k němu poznámku.
Uvidím ji i s přesným místem v obrázku.
```

Kontrola všech souborů ručně: `node --no-warnings scripts/novinky-check.mjs`.
