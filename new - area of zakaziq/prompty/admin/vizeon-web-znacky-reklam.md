# Zadání pro repo vizeon.cz: značky z reklam do poptávek (ZakazIQ R-205, RK06)

Spusť v Claude Code v repozitáři webu vizeon.cz. Nic v ZakazIQ neměň.

**Cíl:** když člověk přijde na web z reklamy na Facebooku nebo Instagramu, poptávka (kontaktní formulář i rezervace hovoru)
pošle do ZakazIQ značky z adresy, aby šlo spočítat, kolik stál skutečný klient.

1. Při prvním načtení stránky přečti z adresy `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` a `fbclid`.
   Ulož je do `sessionStorage` (klíč `zakaziq_utm`, jen když v adrese aspoň jeden je; nepřepisuj prázdnými). Žádné cookies, žádné
   posílání třetím stranám.
2. Kontaktní formulář (`POST /api/public/vizeon-leads`) i rezervace (`POST /api/public/booking/vizeon`): server webu přidá do
   těla JSON tatáž pole se stejnými názvy (`utm_source`, …, `fbclid`), každé řetězec nejvýš 200 znaků (`fbclid` 500), jen když jsou.
   Ostatní pole beze změny; ZakazIQ je bere jako nepovinná, starší tvar funguje dál.
3. Hodnoty nikde nevykresluj do HTML a nelogguj spolu s osobními údaji.
4. Ověř: otevři web s `?utm_source=meta&utm_campaign=123&utm_content=456&fbclid=test`, odešli zkušební poptávku na vlastní
   e-mail → v ZakazIQ › Reklamy › Leady je poptávka se zdrojem „Web z reklamy".
5. Doplň do zásad ochrany údajů webu větu, že u poptávky ukládáte, ze které reklamy jste přišli (značky z odkazu).
