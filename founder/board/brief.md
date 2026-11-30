# ZakazIQ Workspace

- **Co to je:** česká webová aplikace (počítač i telefon), ve které malá servisní firma má na jednom místě poptávky z webu, kalendář s pracovníky, zákazníky s historií a věrnostními kartami, zakázky, faktury s QR platbou, příjmy a výdaje a odhad daní.
- **Pro koho:** české mikrofirmy a živnostníci se službami na termín nebo na zakázku, 1–10 lidí: kadeřnictví, kosmetika, zámečnictví, studnařství, likvidace azbestu, autoservis, úklid. První zákazníci: klienti, kterým zakladatel (studio VIZEON) staví web a rovnou ho napojí na Workspace.
- **Co prodává a za kolik:** jeden tarif 249 Kč měsíčně (konečná cena, zakladatel je neplátce DPH), v ceně všechny funkce, 1 byznys a neomezeně pracovníků. 14 dní zdarma s kartou při registraci; klienti webu a pilot 30 dní. Zrušení ke konci zaplaceného období. Platby přes Stripe.
- **Kde a jak:** online, www.zakaziq.cz (landing page, aplikace na /w). Prvních 5 klientů webu převádí zakladatel osobně (20min konzultace, účet připraví za ně), nabídka v klientském prostoru webu, ne e-mailem. Veřejná registrace z landing page je zatím zavřená, otevře se po pilotu. Poptávky do Workspace chodí z webu firmy přes API, z objednávací stránky ZakazIQ, widgetu nebo QR kódu.
- **Rozpočet a omezení:** jeden zakladatel (OSVČ, vedlejší činnost), staví sám s pomocí AI. Produkt je hotový a nasazený, ale zatím se nedá koupit: ostrý účet Stripe ještě neprošel ověřením totožnosti. Hosting Vercel Hobby (podle podmínek jen nekomerční), při prvním platícím klientovi přesun na Cloudflare; databáze Neon Free, přihlášení Supabase Free, e-maily Resend. Zatím 0 platících zákazníků, žádná data o poptávce. Rozpočet na marketing neuveden.

## Co už je postavené (ověřeno v kódu a v paměti projektu)

- Příjem poptávek: veřejné API s klíčem pro web firmy, objednávací stránka `/r/<firma>`, vložitelný widget, QR kód; zkušební poptávka „Ověřit napojení".
- Poptávka se potvrzuje jedním klikem (nebo jiný čas / odmítnutí se Zpět), v kalendáři se ukazuje jako čárkovaný blok; kolize termínů hlídá databáze.
- Kalendář s pracovníky, směnami, otevírací dobou, dovolenými, skupinovými lekcemi s kapacitou.
- Zákazníci: historie, skupiny (noví, stálí, spící…), věrnostní karty s razítky a odměnami, panel „Komu napsat".
- Zakázky se stavy, faktury s QR platbou (SPAYD) a PDF, příjmy, výdaje, odhad daní pro OSVČ (sazby 2026).
- E-maily zákazníkům (potvrzení, připomínky den předem, změny), klientský portál zákazníka bez přihlášení.
- Šablony podle oboru, nastavení služeb a pracovníků, GDPR (export, výmaz, zrušení účtu), PWA, tmavý režim, ⌘K.
- Kolem toho zakladatelův vlastní admin (CRM studia VIZEON), AI asistent pro obvolávání firem (Growth OS), který firmám nabízí ukázku webu.

## Obchodní model podle plánu

Zakladatel postaví klientovi web (tisíce až desítky tisíc Kč jednorázově, správa webu 999 Kč měsíčně), napojí ho na Workspace a klient platí 249 Kč měsíčně předplatné. Později i firmy, které přijdou samy přes landing page a SEO.

## Doplnění pro board

- Trh: Česká republika, čeština, ceny v Kč. Zákazníci jsou lidé bez technických znalostí, dnes často používají papírový diář, Excel, telefon a WhatsApp, případně rezervační systém.
- Zakladatel je zároveň webové studio VIZEON: má vlastní kanál ke klientům (weby, které staví a spravuje) a AI asistenta, který obvolává firmy s nabídkou ukázky webu.
- Cílová cena se nemění bez rozhodnutí zakladatele; jeden tarif bez slev a doplňků.
