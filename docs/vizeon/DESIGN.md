# VIZEON — vzhled v tomhle repu

> Závazný pro všechno, co klient dostane pod značkou VIZEON (R-221). Kontext o firmě: [`KONTEXT.md`](KONTEXT.md).
> Předloha je `DESIGN.md` v repu webu vizeon.cz. Tady je jen to, co se používá v ZakazIQ, a kde to v kódu je.

## Kde platí VIZEON a kde Dílky

| Plocha | Vzhled |
|---|---|
| Nabídka `/nabidka/[token]` i její náhled v adminu | VIZEON |
| Dotazník `/h/[token]`, účast na schůzce `/schuzka/[token]`, zpráva o webu `/zprava/[token]`, odhlášení `/m/[token]/odhlasit` | VIZEON |
| E-maily klientům z `krystof@vizeon.cz` (nabídka, faktura, schůzky, etapy, dotazník, pozvánky, chat, shrnutí) | VIZEON |
| E-mailové vlny (R-216) | jen barvy, jinak záměrně prostý dopis bez loga |
| PDF: faktura s obchodním jménem VIZEON, předávací dokument, Co jsme si domluvili, smlouva | VIZEON |
| PDF Shrnutí schůzky (R-167), faktury zákazníků Workspace | Dílky |
| Admin, Workspace `/w`, klientský prostor `/klient`, Tým, portál `/p`, landing page | Dílky |
| Upozornění Kryštofovi, ranní přehled, podklady ke schůzce | Dílky |

Pravidlo: mluví-li ke klientovi Kryštof za VIZEON, je to VIZEON. Je-li to aplikace, je to ZakazIQ.

## Charakter

Redakční klid. Hodně místa, patkové nadpisy, jedna teplá barva a čtvereček z loga. Sebevědomé, ne luxusní.
Plocha má vypadat jako pokračování webu, ze kterého klient přišel.

## Barvy

| Role | Hodnota | Token | Použití |
|---|---|---|---|
| Pozadí | `#F7F6F2` | `--ground` | stránka |
| Text | `#1B1C1A` | `--ink` | veškerý text; odstavec nikdy šedý |
| Drobné popisky | `#504F49` | `--quiet` | jen popisky, ne odstavce |
| Linky | `#E2E0D8` | `--vz-line` | linky a rámečky |
| Karta | `#FFFFFF` | `--surface` | list, účtenka |
| Oranžová | `#F4875A` | `--vz-orange` | čtvereček, pruh vybrané záložky, zvýraznění |
| Tlačítko | `#F69973` + text `#4A2414` | `--vz-cta`, `--vz-on-cta` | jediná hlavní akce |
| Okraj pole | `#767671` | `--vz-field` | pole a volby, kontrast aspoň 3 : 1 |
| Vybraná volba | `#FEF3ED` | `--vz-tint` | nádech pozadí |

- **Oranžová nikdy není barva textu** (na teplé bílé má kontrast 2,3 : 1).
- Žádný gradient, stín ani druhá výrazná barva. Žlutá a malinová existují jen uvnitř slunce v logu.

## Písmo

- **Newsreader 500** (`font-vizeon`) na nadpisy od 20 px. **Hanken Grotesk** na všechno ostatní.
- Odstavce 17–18 px, drobný text od 14 px. Částky `tabular-nums`.
- Soubory: web `lib/vizeon/fonts/`, PDF `lib/invoice-pdf/assets/vizeon/`. V e-mailech náhradní řada (Georgia a systémové písmo).
- Písma nemají `✓`, `№` a úzkou mezeru U+202F, Newsreader ani `→`. Místo znaku použij `Pixel` nebo `Arrow`.

## Logo

- Vždy soubor z `public/vizeon/`, komponenta `VizeonLogo`. Do výšky 60 px `vizeon-logo-male.svg`, větší `vizeon-logo.svg`.
- E-mail: `logo-email.png` (390 × 108, vloží se jako 130 × 36), má pozadí `#F7F6F2`, takže patří jen na tuhle barvu.
- Nejmenší šířka 80 px. Nikdy nepřekresluj, nepřebarvuj, nesázej písmem a neodděluj čtvereček od slunce.
- Změní-li se logo na webu (`public/znacka/`), zkopíruj soubory sem i do `lib/invoice-pdf/assets/vizeon/`.

## Prvky

| Prvek | Kód | Poznámka |
|---|---|---|
| Kořen stránky | `VizeonRoot` | zapne `[data-brand="vizeon"]`; `embedded` pro náhled uvnitř adminu |
| Krátká stránka | `VizeonPage` | logo, linka, obsah do 36 rem, podpis |
| Čtvereček | `Pixel` | odrážka, oddělovač, značka volby; místo ikon |
| Redakční linka | `EditorialRule` | linka začínající čtverečkem |
| Tlačítka | `vizeonButton.cta / outline / link` | zaoblení 6 px, výška 48 px, jedno `cta` na obrazovku |
| Šipka | `Arrow` | vlastní SVG |
| Zvýraznění fixem | `.vz-marker` | nejvýš jednou na stránku |
| Účtenka | `.vz-receipt`, `.vz-tilt` | natržený spodní okraj, na počítači natočená o 1,2° |
| Razítko | `.vz-stamp` | jen po výběru varianty, jediný pohyb |
| Zaoblení ploch | `rounded-vz` 12 px, `rounded-vz-lg` 16 px | |

`app/vizeon.css` přepisuje tokeny Dílků (`--ink`, `--navy-*`, `--surface`…). Sdílená komponenta tak na ploše VIZEONu vypadá správně
bez vlastní kopie. Novou barvu přidej jako token, nepiš ji do třídy.

## Nabídka

`components/offers/offer-document.tsx` a `offer-choice.tsx`. Pořadí: pro koho nabídka je → úvod a platnost → výběr varianty →
co je v ceně každé varianty → co bude dál → Kryštof.

- Varianty jsou záložky na jednom listu, ne tři karty vedle sebe. Předvybraná je doporučená.
- Vedle listu účtenka: předem, po spuštění, správa, celkem. Mění se se záložkou i se správou. Zálohy počítá server.
- Stavy: vybráno (razítko), změna správy po výběru, prošlá platnost (bez výzvy k výběru), na webu se už pracuje, náhled v adminu.
- Záložky jdou ovládat šipkami. V tisku jsou všechny varianty pod sebou bez ovládání.
- Nový blok přidej, jen když pomůže rozhodnout. Loga klientů, recenze ani čísla sem bez Kryštofa nepatří.

## E-maily

`lib/vizeon/email.ts`: `vizeonMail` je kostra, `mailP`, `mailButton`, `mailOutlineButton`, `mailBox`, `mailFact` a `mailSignature` díly.

- `vizeonLetter(text)` udělá z prostého textu dopis. Odkaz na nabídku, zprávu o webu nebo ukázku na konci odstavce se změní v tlačítko.
  Cizí adresa zůstane vypsaná, aby bylo vidět, kam vede.
- Cizí text vždy přes `escapeHtml` nebo `linkifyHtml`. Textová podoba e-mailu nese adresy dál.
- Jediný obrázek je logo. E-mail musí dávat smysl i s vypnutými obrázky.
- Logo se načítá z cizí domény (webmail), proto má `/vizeon/logo-email.png` v `next.config.mjs` výjimku `Cross-Origin-Resource-Policy: cross-origin`.

## PDF

- `lib/invoice-pdf/render.ts`: `vizeonStyles()`, `vizeonLogo()`, `VIZEON_PAGE_BOX`. Faktura dostane vzhled VIZEON, jen když má snímek
  dodavatele obchodní jméno `VIZEON`. Ostatní faktury zůstávají v Dílkách.
- Barvy v okrajích stránky (`@page`) piš číslem, proměnné tam neplatí.
- Po změně vzhledu zvyš `PDF_LOOK`. Je součástí ETagu, jinak prohlížeč ukáže starou podobu faktury z cache.
- Koncept smlouvy nese „Koncept, není podepsaný“ v horním okraji každé strany.

## Než to odevzdáš

- 390, 768, 1280 a 1440 px: žádné vodorovné přetečení, plochy aspoň 44 px, vidět fokus.
- Nabídka: dlouhý název firmy, všechny stavy, tisk.
- E-mail na 390 px a s vypnutými obrázky, PDF otevřít a prohlédnout.
- Žádný Inter, Lucide v dlaždici, pilulka, emoji ani dlouhá pomlčka v textu.
