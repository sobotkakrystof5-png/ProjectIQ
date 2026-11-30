# Spuštění — co uděláte vy, krok za krokem

> Kroky, které agent udělat nemůže nebo nesmí: účty, platby, DNS, tajné klíče, rozhodnutí. Pořadí a důvody jsou v [`LAUNCH-PLAN.md`](LAUNCH-PLAN.md), odškrtává se v [`LAUNCH.md`](LAUNCH.md).
> Názvy tlačítek v dashboardech se občas mění. Když něco nenajdete, napište agentovi, co vidíte. Tajné klíče (`rk_live_…`, `whsec_…`, hesla) **nikdy neposílejte do chatu**, vkládáte je sami do Vercelu.
> Stav k 2026-11-28.

## Pořadí na první den

1. **K0** IBAN (5 minut, hned začnete dostávat peníze za weby)
2. **K1** Aktivace Stripe (trvá i dny, proto hned)
3. **K2** DNS u WEDOS (15 minut, SPF až později)
4. **K3** Supabase (10 minut)

Zbytek podle toho, jak agent postupuje se sezeními SP01–SP09.

---

## K0 — VIZEON: IBAN a faktura 2026001

1. www.zakaziq.cz/dashboard/faktury → **Údaje dodavatele**.
2. Vyplňte **IBAN** (tvar `CZ65 …`, mezery nevadí). DIČ jen tehdy, když ho máte přidělené.
3. **Uložit.** Otevřete náhled libovolné faktury: musí tam být číslo účtu a QR kód.
4. V Resendu (účet, kde je doména vizeon.cz) → **Emails** → najděte e-mail s fakturou 2026001 z 26. 11. → stav (Delivered, Bounced, Complained). Výsledek napište agentovi.
5. Admin → Faktury → 2026001 → **Opravit fakturu** → zkontrolovat → **Vystavit opravenou** → **Poslat e-mailem**.
6. Doporučené: webhook doručení (R-146). Resend → **Webhooks** → **Add endpoint** → `https://www.zakaziq.cz/api/resend/vizeon`, události `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`, `email.suppressed`. Podpisový klíč `whsec_…` vložte do Vercelu (postup K8) jako `VIZEON_RESEND_WEBHOOK_SECRET`, Production. Agentovi napište „hotovo", nasadí znovu.

## K1 — aktivace ostrého účtu Stripe

1. dashboard.stripe.com. **Pokud tento účet Stripe už používáte pro něco jiného**, založte vlevo nahoře **New account** s názvem „ZakazIQ". Popis na výpisu z karty a šablona faktur pak patří jen ZakazIQ. Sandbox „ZakazIQ" z vývoje zůstává, jak je.
2. **Activate payments** (Aktivovat platby). Vyplňte:
   - Typ podnikání: fyzická osoba podnikající (OSVČ), Česko
   - Kryštof Sobotka, IČO 29977231, Kamenice 64, 294 04 Dobšín
   - Web `https://www.zakaziq.cz`, popis: „Předplatné softwaru pro malé firmy, 249 Kč měsíčně"
   - Popis na výpisu (statement descriptor): `ZAKAZIQ`
   - E-mail a telefon podpory: info@vizeon.cz
   - Bankovní účet v CZK (IBAN), ověření totožnosti dokladem
3. Odeslat. Stripe může chtít doplnit údaje později, sledujte e-mail.
4. Agentovi napište, až uvidíte, že jsou platby povolené. Dál pokračuje K7.

## K2 — DNS u WEDOS (`zakaziq.cz`)

Před změnou si zkopírujte současný výpis záznamů (stačí screenshot). **Záznamy pro web (`A` na apexu, `CNAME www`) ani poštu (`MX` na apexu, záznamy `send` a `resend._domainkey` pro Resend) neměňte.**

Přidat:

| Typ | Název | Hodnota | Proč |
|---|---|---|---|
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:info@vizeon.cz` | přepsat stávající `v=DMARC1; p=none;`, ať chodí reporty |
| CAA | apex (prázdný název) | `0 issue "letsencrypt.org"` | certifikát smí vydat jen Let's Encrypt (Vercel) |
| TXT | apex | `v=spf1 -all` | z apexu nic neodesílá (Resend posílá přes `send.zakaziq.cz`, ověřeno 2026-11-28), jde přidat hned |

U domény **vizeon.cz** (tam, kde spravujete její DNS) přidat, jinak reporty DMARC pro cizí doménu nedorazí:

| Typ | Název | Hodnota |
|---|---|---|
| TXT | `zakaziq.cz._report._dmarc` | `v=DMARC1` |

Smazat (zbytky Clerku): CNAME `clerk`, `accounts`, `clkmail`, `clk._domainkey`, `clk2._domainkey`.

Zapnout **DNSSEC** u domény `zakaziq.cz` (v administraci WEDOS u domény, sekce DNSSEC).

Agentovi napište „DNS hotové". Za pár hodin ověří, že je všechno vidět.

## K3 — Supabase pro Workspace

1. supabase.com → projekt **zakaziq** → **Authentication** → **URL Configuration** → **Redirect URLs** → **Add URL** → `https://www.zakaziq.cz/w/auth/potvrzeni?**` → Save.
2. **Authentication** → **Emails** → **Templates** → **Magic Link**:
   - Předmět: `Kód pro přihlášení do ZakazIQ`
   - Obsah: celý soubor `docs/workspace/supabase-sablona-kod.html` od řádku `<div …` dál. Diakritika je v souboru jako HTML entity; když ji vkládáte ručně, dejte ji taky jako entity, jinak se rozbije kódování.
   - Save.
3. Agentovi napište „Supabase hotové". V SP01 vyzkouší přihlášení kódem a zapomenuté heslo.

## K4 — Clerk

dashboard.clerk.com → aplikace ZakazIQ → **Settings** → **Delete application**. Kód ani produkce už Clerk nepoužívají (R-154).

## K5 — hosting

Nic neměníte. Provoz zůstává na Vercel Hobby (R-133). Až zaplatí první klient, agent v sezení SP-CF napíše plán přesunu na Cloudflare (R-135).

## K6 — Neon

Nic neměníte, tarif Free zůstává. V SP05 s agentem jednou vyzkoušíte obnovu ze zálohy do dočasné větve.

## K7 — Stripe live: produkt, klíč, nastavení, webhook

Všechno v **ostrém režimu** (přepínač Test mode / Sandbox vypnutý).

1. **Product catalog** → **Add product**: název `ZakazIQ`, popis „Přehled podnikání pro malé firmy", cena **249 CZK**, **Recurring**, **Monthly**, bez daní (Tax behavior nenastavovat). Uložit a zkopírovat **ID ceny** (`price_…`), to není tajné, pošlete ho agentovi.
2. **Developers** → **API keys** → **Create restricted key**, název „ZakazIQ produkce", práva:
   - Customers: **Write** · Checkout Sessions: **Write** · Customer portal: **Write**
   - Subscriptions: **Write** (bez něj nejde zrušit účet) · Invoices: **Read**
   - vše ostatní **None**
   Klíč `rk_live_…` zkopírujte rovnou do Vercelu (K8), nikam jinam.
3. **Settings** podle tabulky:

| Kde | Co nastavit |
|---|---|
| Business → Public details | Kryštof Sobotka, Kamenice 64, 294 04 Dobšín, IČO 29977231, info@vizeon.cz, web www.zakaziq.cz |
| Branding | logo ZakazIQ, barva `#23478b` |
| Payment methods | karta, Apple Pay, Google Pay zapnuté |
| Billing → Customer portal | zapnout: změna karty, historie faktur, fakturační údaje, **zrušení předplatného ke konci období**; vypnout: změna tarifu; odkazy `https://www.zakaziq.cz/podminky` a `https://www.zakaziq.cz/ochrana-udaju` |
| Billing → Subscriptions and emails | **připomínka 7 dní před koncem zkušební doby: zapnout**; e-mail o neúspěšné platbě: zapnout; Smart Retries: zapnout; po vyčerpání pokusů: **zrušit předplatné** |
| Emails | účtenka po úspěšné platbě: zapnout |
| Billing → Invoice template | patička „Nejsem plátce DPH.", IČO a adresa, předčíslí `ZIQ` |

4. **Developers** → **Webhooks** → **Add endpoint**: `https://www.zakaziq.cz/api/stripe/webhook` (**s www**). Události:
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`, `invoice.paid`, `invoice.payment_failed`.
   Podpisový klíč `whsec_…` rovnou do Vercelu (K8).
5. Zkopírujte i **publishable key** `pk_live_…` (není tajný) do Vercelu.

## K8 — vložení klíčů do Vercelu

vercel.com → projekt **project-iq** → **Settings** → **Environment Variables**. U každé proměnné níž: najít řádek s prostředím **Production** → **Edit** → vložit novou hodnotu → zaškrtnout **Sensitive** → Save. **Preview nechte, jak je** (sandbox).

| Proměnná | Hodnota |
|---|---|
| `STRIPE_SECRET_KEY` | `rk_live_…` z K7 bod 2 |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` z K7 bod 4 |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `pk_live_…` z K7 bod 5 |
| `VIZEON_RESEND_WEBHOOK_SECRET` | `whsec_…` z K0 bod 6 (pokud jste ho dělali) |

`STRIPE_PRICE_MONTHLY` nastaví agent z ID ceny. Pak mu napište „klíče jsou ve Vercelu", nasadí znovu a pošle zkušební událost.

## K9 — Vercel WAF

Agent v SP05 připraví přesné příkazy (návrh je v `.claude/security/STATE.md` → Ochrana proti XSS a DDoS). Pustíte je v terminálu, kde jste přihlášení k Vercelu (`vercel login`). Pravidla nejdřív jen zapisují (`log`), po týdnu bez falešných zásahů je přepnete na blokování.

## K10 — GitHub

github.com → repo **ProjectIQ** → **Settings** → **Secrets and variables** → **Actions** → záložka **Variables** → **New repository variable**: název `SITE_URL`, hodnota `https://www.zakaziq.cz`. Bezpečnostní CI pak při každém pushi zkontroluje hlavičky živého webu.

## K11 — pilot

1. Vyberte firmu: obor, kterému ZakazIQ sedí (kadeřnictví, řemeslo, služby s termíny), klient, který vám dal v dotazníku 7 a víc.
2. Admin → **Klienti** → **Pozvat klienta** → typ **Pilot** (přibude v SP02) → e-mail klienta.
3. Domluvte 20 minut: projdete s ním první přihlášení, služby a otevírací dobu, ukážete, jak přijmout poptávku (R-134).
4. Během 14 dní: když klient napíše problém, přepošlete ho agentovi do denní kontroly (SPD).

## K12 — po veřejném spuštění

1. search.google.com/search-console → přidat `https://www.zakaziq.cz` (ověření DNS záznamem TXT, agent vám řekne hodnotu) → **Sitemaps** → `sitemap.xml`.
2. bing.com/webmasters → import ze Search Console.
3. Za 2–4 týdny pošlete agentovi, jestli chodí reporty DMARC na info@vizeon.cz. Podle nich se zpřísní na `p=quarantine`.
