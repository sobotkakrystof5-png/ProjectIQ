# Analýza SaaS vrstvy: ZakazIQ Workspace (249 Kč/měsíc)

Stav k 2026-11-28. Postup: balík `founder-skill` (board, konkurence, panel kupujících, ceny, čísla). Podklady jsou v této složce `founder/`.

## Verdikt

**Zatím ne (Not yet).** Počítaný verdikt balíku: jednotková ekonomika prochází, rok 1 vychází v plusu, ale simulovaný panel koupilo **2 z 20 (10 %)** při laťce 25 %.

Co z toho plyne v jedné větě: **produkt je hotový a levný na provoz, ale nikdo dosud nedoložil, že ho firmy chtějí platit samy od sebe. Nejlépe vypadá jako pokračování webu, který jim stavíte, ne jako samostatné předplatné.**

Všichni tři členové boardu hlasovali „financovat s podmínkami" (skóre 5, 4 a 5 z 10). Nikdo nehlasoval pro zastavení.

## 1. Co je a komu to prodáváte

Česká aplikace pro malé servisní firmy: poptávky z webu, kalendář s pracovníky, zákazníci a věrnost, zakázky, faktury s QR platbou, příjmy, výdaje a odhad daní. Jeden tarif 249 Kč měsíčně, neomezeně pracovníků, 14 dní zdarma s kartou (klienti webu a pilot 30 dní). Stav: nasazeno, nelze koupit (Stripe live neprošel ověřením totožnosti), 0 platících zákazníků.

## 2. Konkurence

Prošel jsem 12 konkurentů a 2 náhražky z veřejných zdrojů (čteno 28. 11. 2026, celé v `competitors.md`).

| Co | Zjištění |
|---|---|
| Cena | 249 Kč je **na spodní hraně trhu**. Srovnatelný tým 3 lidí: Reservanto 499 Kč bez DPH, myFox 659, Fresha ~567, Bookio 969, SumUp 1 199. Jen SimplyBook Basic stojí stejně (249 Kč), ale má strop 100 rezervací. |
| Co nikdo nemá | Rezervace + faktura s QR + odhad daní OSVČ v jednom balíku a za jednu cenu bez příplatku za pracovníka. Rezervační systémy jsou na jedné straně, Fakturoid a iDoklad na druhé. |
| Nejčastější stížnosti trhu | Pády aplikací, odhlašování, poplatky za každého člověka a zdražování, po skončení předplatného nejsou vidět vlastní faktury (7 recenzí iDokladu). |
| Největší hrozba | **Reservanto** (už má rezervace, faktury, věrnost, chybí mu QR, výdaje a daně) a **Fakturoid** (stačí mu propojit se s rezervačním systémem). |

**Poctivý limit:** mezera je doložená tím, co konkurenti nenabízejí, ne tím, že by to zákazníci chtěli. V žádné recenzi nikdo nepíše „chci rezervace i faktury v jednom". Řemeslníky zmiňuje jediná recenze. Bez pilotu je to hypotéza. Rychlost a spolehlivost jsou největší stížnosti trhu, a vy zatím nemáte žádný doklad, že jste v nich lepší, takže je neslibujte.

Velikost trhu (jen co jsem našel): přes 1,17 milionu OSVČ (ČSSZ, konec 2025). Počty firem po oborech ani podíl těch, kdo používají diář místo systému, jsem nenašel.

## 3. Simulovaný panel (20 majitelů firem)

**2 koupí, 18 ne.** Berte to jako horní odhad (jazykové modely jsou povolné) a použijte ho jen k hledání námitek.

| Skupina | Koupí |
|---|---|
| Řemeslníci na zakázky (7) | 2 z 7 |
| Salony na termíny (8) | 0 z 8 |
| Týmy 3–10 lidí (5) | 0 z 5 |
| Klienti vašeho studia (3) | 1 ze 3 (tenký vzorek) |

Proč ne: **zvyk 14×** („diář a telefon mi stačí", „už platím jiný systém"), **důvěra 4×** („jeden člověk, co když skončí a data zmizí").

Co by otočilo „ne" (opakovalo se v odpovědích):
1. **Zkouška bez karty.** Kartu zmiňuje všech 20 odpovědí. Pozor: námitku „proč chtějí kartu hned" jsem do profilu kupujících sám vložil, takže ji panel mohl nafouknout. Ber to jako varování, ne jako měření.
2. **Někdo to nastaví a převede zákazníky za ně.** Přesně to u klientů webu plánujete osobně.
3. **Export dat kdykoli a co se stane, když služba skončí** (6 odpovědí).
4. **Doporučení od někoho z oboru.**

## 4. Cena

Van Westendorp z odpovědí panelu: přijatelné rozmezí **99–448 Kč**, bod nejmenšího odporu ~100 Kč, „výhodné/drahé" se protíná na ~200 Kč. Mediány: příliš levné 79, výhodné 149, začíná být drahé 350, příliš drahé 600.

Závěr: **249 Kč je uvnitř rozmezí a cena není to, co kupující zastavuje.** Zastavuje je zvyk, karta a důvěra. Slevu nedělejte. Jestli je prostor jít nahoru (350 Kč je „začíná být drahé"), pověřte to testem na skutečných lidech, ne panelem. Pozn.: `PRODUCT.md` zakazuje vymýšlet tarify a slevy, takže jakákoli změna ceny je vaše samostatné rozhodnutí.

## 5. Jednotková ekonomika

Vstupy v `numbers.json`, výstupy v `cfo.md` (nástroj píše „$", myslete Kč). Odhady jsou moje a ověřit je musíte u skutečných faktur:

- Stripe karta 1,5 % + 6,50 Kč ([Stripe EHP](https://support.stripe.com/questions/pricing-updates-for-businesses-based-in-the-european-economic-area-(eea))), Stripe Billing 0,7 % (odhad), e-maily ~1 Kč.
- Fixní: Resend Pro ~460 Kč (20 USD, **cenu jsem neověřil**), Cloudflare Workers Paid 115 Kč (5 USD, [ověřeno](https://developers.cloudflare.com/workers/platform/pricing/)), AI 50 Kč, doména 21 Kč = **646 Kč měsíčně**.

| Scénář (zákazníků v 12. měsíci) | Zisk roku 1 | Poznámka |
|---|---|---|
| Pesimistický: 5 | **−671 Kč** | nepokryje fixní náklady |
| Základní: 12 | **8 061 Kč** | při tržbách 16 683 Kč za rok |
| Optimistický: 40 | 38 272 Kč | ~10 000 Kč tržeb měsíčně |

- Z každé platby zbývá **236 Kč (95 %)**, vyrovnání nákladů je **3 platící firmy**, hotovost potřebná předem ~1 200–2 500 Kč.
- Čísla růstu jsou **moje předpoklady, ne data.** Panel ani pilot je nepotvrdil.

**Co z toho plyne:** i ve slušném scénáři jde o desítky tisíc Kč ročně. Samostatně to není byznys, který uživí, ale je to opakovaný příjem a důvod, proč klient zůstane u vás. Jeden dobře prodaný web má tržbu v tisících až desítkách tisíc Kč, jedna firma na předplatném 3 000 Kč ročně.

## 6. Silné a slabé stránky (shoda boardu)

**Silné:** vlastní kanál (klienti studia), nulové úsilí na straně klienta když to nastavíte vy, široký hotový produkt s nízkým provozním nákladem, jádro vysvětlitelné jednou větou (poptávka z webu → termín jedním klikem), pečlivé řemeslo (oddělení dat, GDPR export a výmaz, kolize hlídá databáze).

**Největší rizika:**
1. Nulový důkaz, že to firmy zaplatí.
2. Příliš široký záběr: kadeřnice, studnař a likvidace azbestu pracují úplně jinak, žádný obor nemá „svůj" nástroj.
3. Distribuce končí na hranici studia VIZEON.
4. Snadná kopie (Reservanto, Fakturoid) a bez technologického náskoku.
5. Neuzavřené švy provozu: Stripe live, hosting Vercel Hobby (jen nekomerční), obnova Neonu jen 6 hodin, doručení e-mailů naostro neověřené.

## 7. Doporučení v pořadí

1. **Vyberte jeden obor.** Podle panelu a vašich klientů nejspíš řemeslo na zakázky. Pro něj šablona, texty, ukázka a pitch na jednu větu. Ostatní funkce ve výchozím stavu skryjte.
2. **Prodávejte balík „web + napojení + Workspace" s jedním měřitelným výsledkem**, ne holé předplatné. Co přesně dostane (např. „každá poptávka z webu je do minuty v kalendáři a zákazník dostane e-mail"), a případně záruku vázanou na to.
3. **Zkouška bez karty pro klienty webu.** Rozhodnutí R-038/R-134 chce kartu; panel i board ukazují, že je to hlavní zábrana, zvlášť u zvyku „diář mi stačí". Je to vaše produktové rozhodnutí, ne moje; stojí za malý test na 5 pilotních klientech.
4. **Slib dat napsat nahlas:** export kdykoli (už existuje jako ZIP z GDPR), po zrušení režim jen pro čtení, žádný výmaz kvůli neplacení. Na landing page u ceny. Nikdo z konkurence to takhle neřekne a je to přesně obava „jeden člověk, co když skončí".
5. **Pilot 5 klientů s čísly před a po**: poptávky, zmeškané termíny, čas na fakturaci. Sledovat jejich prvních 5 minut a prvního týdne. Bez toho neotevírat veřejnou registraci.
6. **Uzavřít švy před prvním platícím klientem**: Stripe live, přesun na Cloudflare, ověřit doručení e-mailů, vyzkoušet obnovu.
7. **Po 60 dnech vyřadit funkce, na které nikdo nesáhl.**
8. **Pojmenovat obranu proti kopii:** propojení web + aplikace, historie dat, znalost oboru. Ne další obecné funkce.

Nenašel jsem v kódu import zákazníků z diáře/Excelu. Panel ho opakovaně žádal jako přechod z jiného nástroje; zkontrolujte, jestli ho firma při přechodu potřebuje (vyhledávání v `app/w`, `lib/ws`, `components/ws`, jen nepřímé shody).

## 8. Co jsem neudělal a co je odhad

- **Neběžela** pravá vrstva balíku: nabídka (`/founder-offer`), marketing, značka, provoz, spuštění a sestavení celého plánu. Verdikt „Zatím ne" je spočítaný z toho, co proběhlo.
- Panel je simulace. Jeho výsledek je horní odhad a profil kupujících jsem navrhl já (včetně námitky o kartě).
- Čísla CFO obsahují odhady (Resend, Stripe Billing, růst zákazníků).
- Konkurenti: ceny Reservia jsem nepřečetl, hodnocení u pěti produktů chybí, Capterra a G2 blokují čtení.
- Není to finanční, daňové ani právní poradenství.

**Jedna věc na tento týden:** vyberte obor a oslovte 5 klientů webu s osobní konzultací, kde jim účet nastavíte, a zapište si, co jim to ušetří.
