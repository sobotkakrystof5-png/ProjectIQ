# SP08 — pilot s prvním klientem

> Dvě části: **A — příprava a start** (první den), **B — vyhodnocení po 14 dnech** (stejný
> prompt znovu, podle paměti poznáš, kde jsi). Mezitím denně SPD.

## Cíl jednou větou

První skutečná firma používá ZakazIQ 14 dní, Kryštof jí pomůže začít a víme, co ji brzdí,
než pustíme registraci všem.

## Než začneš

Společná pravidla z `00-README.md`. SP06 hotové. Přečti `LAUNCH-PLAN.md` Fáze 7,
`LAUNCH-RUCNI-KROKY.md` K11, `docs/klientsky-prostor/KONVERZE-PLAN.md` oddíly 2, 3.6 a 7,
R-066, R-134. Skilly `zakaziq-workspace-backend`, `zakaziq-ux-texty-cs`.

## A — příprava a start

1. Kryštof řekne, kterou firmu vybral (K11). Z adminu zjisti, co o ní víme (kontakt, zakázky,
   web, obor). **Data klienta neopisuj do paměti**, jen název firmy.
2. Připrav seznam na 20minutovou schůzku: šablona oboru, služby a ceny, otevírací doba,
   pracovníci, odkaz `/r` nebo napojení webu (`docs/workspace/API.md`, skill `zakaziq-napojeni`),
   první poptávka „naostro" na zkoušku. Co může Kryštof nastavit dopředu a co má udělat
   klient sám, aby se to naučil.
3. Kryštof pošle pozvánku typu Pilot. Po registraci zkontroluj (čtením): účet, zdroj `pilot`,
   zkušební doba 90 dní, byznys, žádná chyba v logu.
4. Po schůzce zapiš do paměti (Aktuální stav): datum startu pilotu, co se nastavilo, co
   klienta zaskočilo. Naplánuj SPD na každý den (připomeň Kryštofovi, nebo `/loop`).

## B — vyhodnocení po 14 dnech

5. Z SPD zpráv a databáze (čtením, jen počty): kolik poptávek přišlo, kolik potvrdil sám,
   termíny, faktury, chyby, e-maily, jestli se přihlašuje.
6. Zeptej se Kryštofa, co říkal klient (co mu pomohlo, co chybí, co nepochopil).
7. Rozhodni s Kryštofem podle podmínky z plánu: 14 dní bez blokující chyby, klient sám přijal
   a potvrdil aspoň jednu poptávku, žádný problém s daty mezi účty. Když ne, co opravit
   před SP09 (seznam do Otevřených problémů).

## Hotovo, když

- A: pilot běží a je zapsaný start.
- B: vyhodnocení je v paměti a je jasné, jestli jde SP09, nebo nejdřív opravy.

## Konec sezení

Odškrtni `LAUNCH.md` Fáze 7, changelog. Commit `docs: pilot — start` / `docs: pilot — vyhodnocení`.
