# VIZEON — kontext o firmě

> Pro každého, kdo v tomhle repu píše nebo kreslí něco, co uvidí klient VIZEONu (nabídka, e-maily, faktury, smlouvy).
> Vzhled je v [`DESIGN.md`](DESIGN.md). Stav k 2026-12-28.
>
> **Zdroje:** živý web `vizeon.cz` (hlavně `/pro-ai`, kde má web všechna fakta pohromadě, a `/tvorba-webu`) a repo webu
> `VIZEON  - new website. ` (`PRODUCT.md`, `DESIGN.md`, `memory/memory.md`). Když se rozcházejí, platí **živý web**.
> Před použitím ceny nebo slibu ho ověř na webu, tenhle soubor se sám neaktualizuje.

## Kdo je VIZEON

- Česká webová agentura. Malá, začínající firma, vede ji Kryštof Sobotka, klient mluví přímo s ním.
- Dělá weby pro firmy, systémy na míru a vlastní rezervační systém ZakazIQ. E-shopy web nenabízí.
- IČO 29977231, neplátce DPH. Kontakt na webu `info@vizeon.cz`, osobní pošta klientům chodí z `krystof@vizeon.cz`.
- Claim: „VIZEON, volba pro podnikatele, kteří to myslí vážně.“
- Nová verze webu i nové logo běží od prosince 2026. Červená identita, cílovka řemeslníci a odpověď do 24 hodin patří ke starému webu.

## Pro koho

- Menší a středně velké firmy (2 až 50 lidí), kterým zákazníci svěřují větší zakázky. Jádro: topenáři a tepelná čerpadla,
  příbuzné obory (fotovoltaika, rekuperace, klimatizace), stavební firmy a rekonstrukce.
- Čtenář nabídky je majitel firmy. Čte často na telefonu a chce vědět, co dostane, kolik to stojí, kdy to bude a kdo za tím stojí.
- ZakazIQ míří jinam: na salony a obory péče o tělo (R-168). Tyhle dvě cílovky nemíchej.

## Nabídka a ceny na webu

| Služba | Cena | Termín |
|---|---|---|
| Landing page (jedna stránka, jedna hlavní služba) | od 14 999 Kč | do 7 dní |
| Business web (každá služba má vlastní stránku) | od 25 000 Kč | do 14 dní |
| Systémy na míru (CRM, rezervace, automatizace, AI asistent) | od 29 990 Kč | podle rozsahu |
| Správa webu (volitelná) | 999 Kč měsíčně, u business webu první měsíc zdarma | |
| Viditelnost na Googlu, Seznamu a v AI | v ceně každého webu, samostatně se neprodává | |
| ZakazIQ | 249 Kč měsíčně, 14 dní zdarma, s webem první měsíc zdarma | |
| Návrh webu, Skóre webu | zdarma | |

Dny se počítají od zálohy a podkladů (fakta o firmě, fotky, logo).

**Ceny v nabídkách se z téhle tabulky neberou.** Počítá je navrhovač podle hodnoty pro klienta (R-147, R-157,
`lib/admin/offers/pricing.ts`). Tabulka je tu proto, aby nabídka webu neodporovala.

## Co web slibuje

- Odpověď na poptávku do 60 minut, každý den od 8 do 20.
- Návrh webu zdarma předem, ukázaný na půlhodinovém hovoru přes Google Meet. Odkaz na návrh platí 30 dní.
- Polovina ceny předem (až když se návrh líbí), polovina po spuštění.
- Úpravy designu, dokud není klient spokojený, v domluveném rozsahu. Stránky a funkce navíc se nejdřív nacení.
- Texty píše VIZEON, klient dodá fakta a fotky.
- Web, zdrojový kód, doména, texty i fotky patří klientovi. Hosting je zdarma, web běží na účtu klienta, se správou na účtu
  VIZEONu. Po konci správy ho VIZEON do 14 dnů zdarma převede.
- **Neslibuje** první místo na Googlu, zmínku v ChatGPT ani návratnost.

## Jak se mluví

- Vykání, běžná čeština, krátké konkrétní věty. Bez frází, superlativů a dlouhých pomlček. Texty na závěr přes `humanize-text-cs`.
- Web mluví za firmu („my“). **Nabídky, e-maily a smlouvy z tohohle repa píše Kryštof osobně („já“)**, protože jdou konkrétnímu
  člověku od konkrétního člověka. V jednom textu se to nemíchá.
- VIZEON velkými písmeny a neskloňuje se na webu. Logo je malými písmeny a nikdy se nesází písmem.
- Žádná vymyšlená čísla, recenze ani reference. Chybějící údaj je `[DOPLNIT]`.
- Výsledky klientů uvedené na webu (U Cerhů, 10+ klientů, objem zakázek) cituj jen přesně tak, jak tam stojí. Do nabídek se samy nevkládají.

## Kde se web a nabídky rozcházejí

Zjištěno 2026-12-28 při převodu vzhledu. Texty ani ceny se neměnily, rozhodne Kryštof.

| Téma | vizeon.cz | Nabídka v ZakazIQ |
|---|---|---|
| Cena vícestránkového webu | business web od 25 000 Kč | varianty podle výpočtu, prostřední může vyjít i pod 25 000 Kč |
| Správa | první měsíc zdarma u business webu | 999 Kč měsíčně bez zmínky o měsíci zdarma |
| Kdy se ozveme | do 60 minut, denně 8–20 | „Do 24 hodin“ po výběru varianty |
| Kola úprav | dokud není klient spokojený, v domluveném rozsahu | 3 kola připomínek (R-207) |
| E-shop | nenabízí se | varianta Plus zmiňuje e-shop |
