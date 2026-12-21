# WhatsApp Business API pro zprávy o schůzce (R-209)

Admin připraví zprávu o schůzce (pozvánka, připomínka, začínáme, přesun, zrušení). Kryštof ji v panelu schůzky,
v potvrzení přesunu nebo zrušení nebo na Dnes schválí kliknutím „Odeslat přes WhatsApp" a admin ji pošle přes
WhatsApp Business Platform (Cloud API) od Mety na číslo hosta. Samo nic neodchází. Bez nastavení níž admin nabízí
jen ruční zprávu přes `wa.me` z Kryštofova WhatsAppu (R-208).

**Cena:** Meta účtuje každou zprávu ze šablony. Pro Česko (kategorie Utility) podle přehledů ceníku zhruba 0,02 USD,
tedy asi 0,45 Kč za zprávu, od 2026-10-01 i v 24hodinovém okně. Aktuální sazbu ukáže WhatsApp Manager › Přehled.

**Proč šablony:** první zprávu klientovi Meta pustí jen jako předem schválenou šablonu. V adminu proto zprávu
přes API nejde přepsat, mění se jen termín a odkazy. Upravený text jde poslat ručně („Upravit a poslat ručně").

## Kód

| Co | Kde |
|---|---|
| Texty šablon (jediný zdroj), proměnné, náhled | `lib/admin/meetings/whatsapp.ts` (`WHATSAPP_TEMPLATES`) |
| Odeslání přes Graph API, chyby česky | `lib/admin/whatsapp-api.ts` |
| Serverová akce (text skládá server z dat schůzky) | `app/whatsapp-actions.ts` (`sendMeetingWhatsapp`) |
| Panel schůzky, Dnes, přesun a zrušení | `components/admin/meetings/whatsapp-compose.tsx`, `components/admin/today/whatsapp-reminder.tsx`, `components/admin/meeting-reschedule.tsx` |
| Záznam odeslání (bez telefonu a textu) | migrace 191, tabulka `whatsapp_messages` |
| Env | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, volitelně `WHATSAPP_APP_SECRET` |

**Když se změní text v `WHATSAPP_TEMPLATES`, musí se stejně upravit šablona v Metě** a znovu schválit, jinak
Meta odeslání odmítne („Šablona … v Metě má jiný počet nebo tvar proměnných"). Test `admin-schuzka-whatsapp`
hlídá, že náhled a odeslané proměnné dávají stejný text.

## Nastavení u Mety (Kryštof)

1. **WhatsApp účet ve firmě Vizeon.** business.facebook.com › Vizeon › Nastavení › Účty › WhatsApp účty › Přidat.
   Zobrazované jméno „VIZEON" (Meta ho schvaluje).
2. **Telefonní číslo.** WhatsApp Manager › Telefonní čísla › Přidat, ověření SMS nebo hovorem. Číslo zaregistrované
   v Cloud API nejde zároveň používat v běžné aplikaci WhatsApp. Pokud Meta u registrace nabídne propojení
   s aplikací WhatsApp Business na stejném čísle (coexistence), jde ponechat vaše číslo; jinak druhé číslo.
3. **Platební metoda.** WhatsApp Manager › Přehled › Přidat platební metodu (bez ní Meta zprávy neodešle, chyba 131042).
4. **Pět šablon.** WhatsApp Manager › Šablony zpráv › Vytvořit. U každé: kategorie **Utility**, jazyk **čeština (cs)**,
   název přesně podle tabulky níž, tělo přesně podle textu níž (včetně prázdných řádků), bez záhlaví, zápatí a tlačítek.
   Meta chce ke každé proměnné ukázkovou hodnotu. Počkat na stav „Schváleno".
5. **Aplikace a token.** developers.facebook.com › aplikace Vizeonu (stejná jako u Reklam, nebo nová typu Business) ›
   Přidat produkt WhatsApp a vybrat WhatsApp účet z bodu 1. Business Manager › Systémoví uživatelé › stávající
   (nebo nový) › Přiřadit aktiva › WhatsApp účet (plná kontrola) › Vygenerovat token bez vypršení s oprávněním
   `whatsapp_business_messaging`. Token Reklam (`ads_read`) se nerozšiřuje, je to samostatný token (DECISIONS #101).
6. **Do Vercel Production:** `WHATSAPP_TOKEN` (token z bodu 5), `WHATSAPP_PHONE_NUMBER_ID` (WhatsApp Manager ›
   Telefonní čísla › ID telefonního čísla, ne samotné číslo). Pokud má aplikace zapnuté „Vyžadovat app secret",
   i `WHATSAPP_APP_SECRET` (tajný klíč té aplikace). Pak nové nasazení.
7. **Migrace 191** na produkci (agent se souhlasem). Bez ní zprávy odcházejí, jen admin neukáže, co odešlo,
   a nehlídá dvojí odeslání.
8. **Zkouška:** schůzka s vlastním telefonem jako hostem › panel › Poslat přes WhatsApp › Odeslat. Zpráva má
   přijít do minuty a u hosta se objeví „WhatsApp: … odešla".

## Šablony pro Metu

### Pozvánka — `schuzka_pozvanka`

Tělo:

```
Dobrý den,
děkuji za domluvu. Schůzku máme {{1}} přes Google Meet.

Připojíte se tady: {{2}}

Účast mi prosím potvrďte tady: {{3}}

Těším se na vás.
Kryštof Sobotka, VIZEON
```

Ukázkové hodnoty: {{1}} = `ve středu 23. prosince v 15:00`, {{2}} = `https://meet.google.com/abc-defg-hij`, {{3}} = `https://www.zakaziq.cz/schuzka/ukazka`

### Připomínka — `schuzka_pripominka`

Tělo:

```
Dobrý den,
připomínám naši schůzku {{1}} přes Google Meet.

Připojíte se tady: {{2}}

Kdyby vám čas nevyhovoval, napište mi a domluvíme jiný.
Kryštof Sobotka, VIZEON
```

Ukázkové hodnoty: {{1}} = `zítra v 15:00`, {{2}} = `https://meet.google.com/abc-defg-hij`

### Začínáme — `schuzka_zaciname`

Tělo:

```
Dobrý den,
naše schůzka začíná {{1}}.

Připojte se tady: {{2}}
Kryštof Sobotka, VIZEON
```

Ukázkové hodnoty: {{1}} = `za 10 minut`, {{2}} = `https://meet.google.com/abc-defg-hij`

### Přesun — `schuzka_presun`

Tělo:

```
Dobrý den,
naši schůzku přesouváme na {{1}}.

Odkaz na připojení zůstává stejný: {{2}}

Kdyby vám nový čas nevyhovoval, napište mi.
Kryštof Sobotka, VIZEON
```

Ukázkové hodnoty: {{1}} = `čtvrtek 24. prosince v 10:00`, {{2}} = `https://meet.google.com/abc-defg-hij`

### Zrušení — `schuzka_zruseni`

Tělo:

```
Dobrý den,
naši schůzku {{1}} rušíme.

Kdybyste chtěli domluvit jiný termín, stačí mi odepsat.
Kryštof Sobotka, VIZEON
```

Ukázkové hodnoty: {{1}} = `zítra v 15:00`

