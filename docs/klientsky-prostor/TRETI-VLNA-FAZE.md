# Klientský prostor — třetí vlna po fázích (R-162)

> Jak se třetí vlna postaví: šest fází, osm sezení KP18–KP25. Každá fáze stojí na té předchozí a dá se
> nasadit sama. Co a proč se staví, je v [`TRETI-VLNA-PLAN.md`](TRETI-VLNA-PLAN.md); tenhle soubor říká,
> **v jakém pořadí, co přesně patří do které fáze a kdy je fáze hotová**. Stav sezení se odškrtává v oddílu 10.

## 1. Rozhodnutí, ze kterých fáze vycházejí

| # | Rozhodnutí | Zdroj |
|---|---|---|
| D-K21–D-K24 | Kalendář jen konzultace, termíny a vybrané události; stopky + ruční zápis; klient nevidí hodiny; obrázky ze snímku i nahrané | Kryštof 2026-11-28 |
| D-K26 | **Všechny návrhy N1–N10 berou.** N1 se mění: **shrnutí po každé schůzce**, ne páteční souhrn | Kryštof 2026-11-28 |
| D-K27 | Snímek živé verze se po schváleném hlášení z Claude Code obnoví sám, u zakázky jde vypnout | Kryštof 2026-11-28 |
| D-K28 | Zavolat je vidět vždy, mimo dostupnost s větou „Teď nejspíš nezvednu, napište zprávu" | Kryštof 2026-11-28 |
| D-K25 | „Co jsme si domluvili" = položky Procesu potvrzené oběma stranami + PDF. Kryštof potvrdil 2026-11-28 | rozhodnuto |

## 2. Pořadí a závislosti

```
F1 Kostra, kontakt, nový Přehled ── KP18
 │   (menu, karta Kryštof, Termíny ze stávajících dat, rychlé akce)
 ▼
F2 Proces ── KP19 položky a dohody ── KP20 záznam práce a výkaz
 │   (work_items je základ pro F3 a F5: shrnutí i komentáře z nich dělají položky)
 ▼
F3 Shrnutí po schůzce ── KP21
 │   (body dohody ze schůzky → položky Procesu k potvrzení)
 ▼
F4 Kalendář a odběr ── KP22
 │   (Termíny z F1 dostanou kalendář, události z adminu, .ics a webcal)
 ▼
F5 Obrázky a dokumenty ── KP23 snímky a galerie ── KP24 dokumenty, podklady, komentáře do obrázku
 │   (jedno úložiště souborů projektu pro obrázky i dokumenty)
 ▼
F6 Po spuštění a upozornění ── KP25
     (rychlost a dostupnost webu, milník „Web je venku", upozornění v telefonu)
```

Proč takhle:

- **F1 první**, protože je nejvíc vidět a skoro nepotřebuje nová data: Termíny, peníze, etapy a zprávy
  už v `portal` jsou. Klient hned dostane použitelný Přehled a každá další fáze do něj jen přidá kartu.
- **Proces (F2) před kalendářem a obrázky**, protože na položce Procesu stojí dvě pozdější věci:
  shrnutí schůzky (F3) z dohod dělá položky a komentář do obrázku (F5) taky. Kdyby šly obrázky první,
  komentáře by neměly kam padat.
- **F3 hned za Procesem**: schůzky ze ZakazIQ Voice (R-151) i konzultace (R-126) už existují, chybí
  jen cesta „shrnutí → klient" a „dohody → Proces". Je to krátké sezení s velkým užitkem.
- **F4 za F3**: kalendář potřebuje změnu okna události v adminu (zakázka, „Vidí klient"). Termíny už
  jsou z F1, takže F4 je hlavně zobrazení a odběr.
- **F5 až teď**: úložiště souborů, snímky přes Chromium a ochrana SSRF jsou nejrizikovější kus vlny.
  Jedno sezení postaví úložiště a obrázky, druhé na něm dokumenty, podklady od klienta a komentáře.
- **F6 poslední**: kontrola webu dává smysl, až je web venku, a upozornění v telefonu potřebují
  události, které vznikají v F2–F5 (nová zpráva, ke kontrole, blíží se termín).

F4 a F5 jdou prohodit, kdyby obrázky spěchaly víc než kalendář. Nic jiného se prohodit nedá.

## 3. Co platí pro všechny fáze

- **Větev a nasazení:** worktree `klient/treti-vlna` z `main`, commit po uceleném kroku, na `main` jen
  se souhlasem. Každá fáze jde na produkci sama; co ještě není hotové, v prostoru není vidět
  (položka menu se objeví až s fází, která ji naplní).
- **Data:** do `portal` jen to, co má klient vidět, triggerem nebo úzkou `SECURITY DEFINER` funkcí
  (zásada 4.1 z `PLAN.md`). Hodiny práce, interní popis události, cesty k souborům a přepisy schůzek
  do `portal` nikdy. Každá nová tabulka s údaji člena patří do `portal_export_member`,
  `portal_erase_member` a `purge_client_retention` (R-131, R-076).
- **Migrace:** nová idempotentní migrace na sezení, číslo = další volné v době sezení. KP18 má 149 (spuštění
  skončilo na 148, přečíslováno z 150 při sloučení); před sloučením vždy `ls migrations` na `main`.
  Na produkci až se souhlasem Kryštofa, testovací Neon a PGlite bez dalšího ptaní.
- **Bezpečnost:** test oddělení klientů nad PGlite v každé fázi (klient A nevidí B, `portal_app`
  nevidí hodiny ani cesty), cizí text pro model jen přes `lib/ai/untrusted.ts` (R-159), odkaz z databáze
  přes `safeHttpUrl`, `web-security-review` před commitem, zápis do `.claude/security/`.
- **Nic neodejde samo:** e-mail klientovi, shrnutí od AI i zadání pro Claude Code čekají na klepnutí
  Kryštofa (R-084, R-111).
- **Vzhled a texty:** Dílky, plochy ≥ 44 px, `prefers-reduced-motion`, kostlivce ve tvaru karet,
  texty podle `zakaziq-ux-texty-cs`. Ověření na 390 / 768 / 1280 / 1440 px.
- **Konec sezení:** `npx tsc --noEmit`, `npm test`, `npm run build`, vzhled, zápis do `memory/` a do
  tabulky v oddílu 10.

## 4. F1 — Kostra, kontakt a nový Přehled (KP18)

**Cíl:** klient po přihlášení do pěti vteřin ví, jak zakázka stojí, co se od něj čeká, kdy je další
termín a jak Kryštofovi zavolat.

**Admin**
- Profil › **Kontakt pro klienty**: telefon, e-mail, WhatsApp ano/ne, **dostupnost po dnech** (od–do,
  strukturovaně, ne volný text, aby šlo poznat „teď nezvednu"), fotka nebo iniciály.

**Klientský prostor**
- **Menu** Přehled, Zprávy, Kalendář (dnešní Konzultace), Faktury; Proces přibude v F2. Spodní lišta
  telefonu podle počtu položek, ikona telefonu v horní liště.
- **Karta Kryštof**: Zavolat (`tel:`), Napsat zprávu, WhatsApp, E-mail. Mimo dostupnost Zavolat zůstává
  a pod ním věta „Teď nejspíš nezvednu, napište zprávu a ozvu se." (D-K28).
- **Stavový řádek** místo „Teď od vás nic nepotřebujeme": skládá se z dat, např. „Web běží podle plánu.
  Další termín 12. 12.: Návrh úvodní stránky." Varianty: po termínu, čeká na vás, hotovo.
- **Na tahu jste vy** (dnešní „Čeká na vás" přeskládané), **Postup** jako osa etap, **Peníze**,
  **Co je nového** (aktivita a zprávy), **Termíny** z pohledu `portal.deadlines` nad stávajícími
  projekcemi (etapy, předání, úkoly klienta, splatnost faktur, konzultace; kdo je na tahu).
- **Rychlé akce** (N2): Mám dotaz (chat zakázky), Nahrát podklady (zatím chat s přílohou, v F5 složka
  podkladů), Domluvit konzultaci.
- **Odpočet do spuštění** (N7) z termínu předání zakázky, jen když termín je.
- Přepínač zakázek, když jich klient má víc.
- Oprava: odkaz na živou verzi v panelu O zakázce přes `safeHttpUrl` (dnes bez něj).

**Data** — migrace 149: `admin_settings.client_contact`, `portal.studio` (1 řádek) s triggerem, grant čtení
pro `portal_app`.

**Jak to dopadlo (2026-11-28):** Termíny se nakonec počítají v aplikaci z dat, která Přehled už načetl
(`lib/portal/dashboard.ts`), pohled `portal.deadlines` nebyl potřeba. Fotka v kartě Kryštofa přišla s KP24. „Nahrát podklady" zatím vede do chatu zakázky.

**Mimo:** kalendářní mřížka (F4), obrázky (F5), Proces (F2).

**Hotovo, když:** klient s jednou i se třemi zakázkami vidí nový Přehled; Zavolat funguje na telefonu;
mimo dostupnost je věta; Termíny ukazují správně „vy / my" a „po termínu"; bez kontaktu v Profilu karta
Kryštof nespadne (ukáže jen Napsat zprávu); test oddělení klientů prochází.

## 5. F2 — Proces (KP19, KP20)

### KP19 — Položky, stavy a dohody

**Cíl:** všechno, co klient chce, je na jednom místě se stavem a nikde se neztratí.

- **Vznik položky:** klient u své zprávy „Chci tohle udělat"; Kryštof v adminu „Přidat do Procesu"
  (i z více zpráv naráz) nebo ručně; položku od Kryštofa klient potvrdí „Ano, chci".
- **Stavy:** Čeká na potvrzení → Přijato → Pracuji na tom → Ke kontrole → Hotovo (klient „Sedí" nebo
  „Ještě upravit"), vedle toho Odloženo a Nebude s důvodem. Každá změna do časové osy.
- **Klient:** sekce Proces v menu, položky po stavech, osa „28. 11. přijato · 2. 12. ke kontrole",
  tlačítka Sedí / Ještě upravit; „Ke kontrole" se objeví v Na tahu jste vy.
- **Dohody** (D-K25): filtr potvrzených položek a PDF „Co jsme si domluvili" stejnou cestou jako
  předávací dokument. Text položky je neměnný snímek zprávy.
- **Admin:** záložka Proces v detailu zakázky, zvonek při nové položce a při „Ještě upravit".
- **Data** — migrace: `work_items`, `work_item_events`, projekce `portal.work_items`,
  `portal.work_item_events`, funkce `portal.request_work_item`, `portal.confirm_work_item`,
  `portal.review_work_item`.
  **Jak je to v kódu (2026-11-28):** migrace 150, položky leží rovnou v `portal.work_items` a
  `portal.work_item_events` bez projekce z `public` (nic interního v nich není, DECISIONS #066); hodiny
  práce z KP20 půjdou do `public`. Admin „Hotovo" nedává, jen „Poslat ke kontrole"; Hotovo je klientovo „Sedí".

**Hotovo, když:** zpráva → položka → stavy → Sedí projde u klienta i v adminu; klient nemůže měnit
stav za Kryštofa ani položku cizí zakázky; PDF dohod sedí s položkami.

### KP20 — Záznam práce a výkaz času

**Cíl:** Kryštof ví, kolik času mu která zakázka vzala a jestli se vyplatila; klient vidí jen co a kdy.

- **Stopky** u položky: Začít / Hotovo, běží vždy jen jedny, po 4 h se zvonek zeptá, jestli ještě
  běží; Hotovo se zeptá na jednu větu „co jsem udělal". **Ruční zápis**: datum, délka, věta.
- **Hlášení z Claude Code** (KP04) dostane volbu položky (`--polozka` ve skriptu a skillu
  `zakaziq-hlaseni`); po schválení vznikne záznam práce sám.
- **Výkaz času** (N4): hodiny po položkách, zakázkách a měsících, **efektivní hodinová sazba**
  zakázky (cena / hodiny), jen v adminu, podklad pro navrhovač nabídek (R-147, R-157).
- **Práce › Proces** (N10): sloupce Čeká / Přijato / Pracuji / Ke kontrole přes všechny klienty,
  běžící stopky nahoře; na Dnes karta „Rozpracované položky".
- **Klient:** u položky věty ze záznamů práce s datem, **bez délek** (D-K23).
- **Data** — migrace: `work_time_entries` jen v `public`, `portal_app` bez práv; do projekce jde jen
  věta a den.

**Hotovo, když:** dvoje stopky naráz nejdou; zapomenuté se ozvou; hlášení s položkou založí záznam;
test ověří, že `portal_app` délku ani minuty nepřečte.
**Jak je to v kódu (2026-11-28):** migrace 151, `public.work_time_entries` + projekce `portal.work_notes`
(věta a den), Začít posune přijatou položku na „Pracuji na tom", záznam z hlášení vzniká až po schválení,
smazání měkké se Zpět. Výkaz (12 měsíců) a sazba na `/dashboard/proces` a v záložce Proces. DECISIONS #067.

## 6. F3 — Shrnutí po schůzce (KP21)

**Cíl:** po každé schůzce má klient do hodiny v e-mailu, na čem jste se domluvili, a body dohody
leží v Procesu (N1 ve verzi „po každé schůzce").

- **Kdy:** skončí schůzka ve ZakazIQ Voice přiřazená ke kontaktu se zakázkou v prostoru (R-151), nebo
  skončí konzultace z kalendáře (R-126).
- **S přepisem (Voice):** AI (role `smart`, přepis přes `lib/ai/untrusted.ts`) připraví shrnutí pro
  klienta: o čem byla řeč, na čem jsme se domluvili, co udělám já, co uděláte vy, další termín.
  Poznámky jen pro Kryštofa jdou zvlášť a do e-mailu nikdy.
- **Bez přepisu (konzultace bez nahrávky):** v adminu výzva „Napište klientovi shrnutí" s předvyplněnou
  osnovou, Kryštof dopíše body sám.
- **Odeslání:** karta „Shrnutí pro klienta" u schůzky a na Dnes, úprava, **Poslat** jedním klepnutím
  (krystof@vizeon.cz přes Resend, 15 s na Zpět). Shrnutí se zároveň objeví jako Kryštofova zpráva
  v chatu zakázky, ať ho klient má i v prostoru.
- **Dohody do Procesu:** každý bod „co udělám já" se nabídne jako položka Procesu ve stavu Čeká na
  potvrzení; body „co uděláte vy" jako úkol klienta. Nic nevznikne bez klepnutí Kryštofa.
- **Data** — migrace: tabulka shrnutí schůzek (schůzka nebo konzultace, zakázka, text, stav, kdy
  odešlo), retence 3 roky.

**Mimo:** shrnutí osobní schůzky bez nahrávky od AI (není z čeho), automatické odeslání bez klepnutí.

**Hotovo, když:** zkušební schůzka ve Voice → shrnutí → úprava → e-mail a zpráva v chatu → dvě položky
v Procesu po potvrzení; AI nevymyslí bod, který v přepisu není (kontrola citací jako u N4 navrhovače).

## 7. F4 — Kalendář a odběr (KP22)

**Cíl:** klient má všechny termíny v kalendáři v prostoru i ve svém telefonu.

- **Admin:** v okně události výběr **Zakázka** a přepínač **Vidí klient** (výchozí vypnuto, konzultace
  vždy zapnuté), název a krátká poznámka pro klienta zvlášť od interního popisu.
- **Klient:** Kalendář s pohledy měsíc / týden / seznam (na telefonu výchozí seznam), nahoře Termíny
  z F1, v mřížce konzultace, viditelné události a termíny jako celodenní štítky, volná okna šrafovaně;
  **klik do volna = rezervace** (stávající `portal.book_consultation`), klik na konzultaci = přesunout
  nebo zrušit (R-126).
- **Do mého kalendáře** (N3): `.ics` u každé události a **odběr** celého kalendáře tajným odkazem
  (webcal, jen čtení, jde zneplatnit a vygenerovat nový), návod pro Google i Apple.
- **Data** — migrace: `calendar_events.client_visible`, `client_title`, `client_note`, projekce
  `portal.events`, `portal.calendar_feeds` (hash tokenu, kdy naposledy čten).

**Hotovo, když:** událost bez „Vidí klient" se v prostoru ani v odběru neobjeví; odběr funguje
v Google i Apple kalendáři; zneplatněný odkaz vrací 404; rezervace z mřížky dá totéž jako dnes z výběru.

## 8. F5 — Obrázky a dokumenty (KP23, KP24)

### KP23 — Úložiště, snímky živé verze a galerie

- **Jedno úložiště souborů projektu** (Supabase Storage, prefix `projekty/<zakázka>/…`, soubory jen
  přes náš server s kontrolou členství, CSP beze změny). Na něm stojí obrázky i dokumenty z KP24.
- **Vyfotit živou verzi:** počítač 1440 × 900 a telefon 390 × 844 přes stávající Chromium se semaforem;
  **ochrana SSRF**: jen `https`, jen veřejná IP i po přesměrování, 15 s, strop velikosti, bez cookies,
  nejvýš 1× za minutu na zakázku. Zápis do `.claude/security/DECISIONS.md`.
- **Sám po hlášení** (D-K27): schválené hlášení z Claude Code snímek obnoví; přepínač u zakázky,
  výchozí zapnutý.
- **Galerie:** nahrání PNG/JPEG/WebP (typ podle obsahu), popisek, druh Návrh / Hotové / Před, pořadí,
  skrýt před klientem.
- **Klient:** velký náhled živé verze na Přehledu a v detailu (Počítač / Telefon), datum snímku, galerie
  s lupou; **Před / Po** posuvník, když existuje obrázek „Před" (první část N6).
- **Data** — migrace: `project_files` (zakázka, druh, cesta, mime, rozměry, popisek, pořadí, viditelné),
  projekce bez cesty, `portal.project_file(id, member)` jako u příloh chatu.

**Hotovo, když:** snímek veřejného webu vznikne v obou šířkách; adresa na `localhost`, soukromou IP
nebo přesměrování na ni se odmítne (test); klient cizí soubor nestáhne ani se znalostí id.

### KP24 — Dokumenty, podklady od klienta a komentáře do obrázku

- **Dokumenty projektu** (N8): smlouva, nabídka (odkaz na `/nabidka/<token>`), předávací dokument,
  faktury a nahrané soubory na jednom místě; přístupy jen jako „předáno, viz předávací dokument",
  hesla do prostoru nepatří.
- **Nahrát podklady** (dokončení N2): klient nahraje texty, logo, fotky do složky Podklady; Kryštof
  dostane zvonek. Limity a kontrola typu jako u příloh chatu.
- **Komentář do obrázku** (N5): klient klikne do návrhu, napíše „tohle menší", vznikne položka Procesu
  s výřezem a bodem v obrázku; Kryštof vidí špendlíky přímo na návrhu.

**Hotovo, když:** klient nahraje podklad z telefonu; komentář do obrázku je v Procesu se správným
výřezem; dokumenty respektují „skrýt před klientem".

## 9. F6 — Po spuštění a upozornění v telefonu (KP25)

- **Web je venku** (dokončení N7): když zakázka přejde do provozu, milník na Přehledu a tlačítko
  Sdílet; odpočet zmizí.
- **Rychlost a dostupnost** (druhá část N6): jednou denně kontrola, že web odpovídá (cron 1× denně
  stačí, R-006), týdně PageSpeed Insights pro počítač i telefon; klient vidí „Web běží" a skóre
  v čase, Kryštof dostane zvonek při výpadku. Podklad pro správu 999 Kč.
- **Upozornění v telefonu** (N9): web push pro `/klient` na novou zprávu, Ke kontrole a blížící se
  termín; zapnutí jedním klepnutím, vypnutí v Profilu klienta. Potřebuje rozhodnutí o závislosti
  (knihovna pro web push, nebo vlastní podpis VAPID), nové env s klíči a kontrolu CSP
  a service workeru — rozhodne se na začátku sezení.
- **Data** — migrace: výsledky kontrol webu (zakázka, čas, stav, skóre), odběry upozornění (člen,
  endpoint, klíče), obojí v retenci a výmazu člena.

**Hotovo, když:** vypnutý web se do dne ukáže jako výpadek; upozornění dorazí na Android i iPhone
(iPhone jen s webem přidaným na plochu); odhlášený člen přestane upozornění dostávat.

## 10. Sezení a stav

| Fáze | Sezení | Obsah | Vel. | Migrace | Stav |
|---|---|---|---|---|---|
| F1 | **KP18** | Menu, kontakt pro klienty, karta Kryštof, stavový řádek, Na tahu jste vy, Postup, Peníze, Co je nového, Termíny, rychlé akce, odpočet | L | 149 | **na produkci 2026-11-28** (`c5adad1`, migrace 149); za přihlášením neověřeno |
| F2 | **KP19** | Proces: položky, stavy, časová osa, potvrzení, Sedí / Ještě upravit, Dohody a PDF | L | 150 | **na produkci 2026-11-28** (migrace 150); za přihlášením neověřeno |
| F2 | **KP20** | Záznam práce: stopky, ruční zápis, hlášení s položkou, výkaz a hodinová sazba, Práce › Proces, karta na Dnes | M | 151 | **na produkci 2026-11-28** (`0dcc713`, migrace 151); za přihlášením neověřeno |
| F3 | **KP21** | Shrnutí po schůzce: návrh od AI, úprava, e-mail a zpráva v chatu, dohody do Procesu | M | 152 | **na produkci od 2026-11-30** (`35cdbdf`, migrace 152 aplikovaná); za přihlášením a s opravdovým modelem neověřeno |
| F4 | **KP22** | Kalendář: zakázka a „Vidí klient“ v adminu, mřížka v prostoru, rezervace kliknutím, `.ics`, odběr | L | 153 | **na produkci 2026-11-30**, migrace 153 aplikovaná; za přihlášením neověřeno |
| F5 | **KP23** | Úložiště souborů, snímky živé verze se SSRF ochranou, obnova po hlášení, galerie, Před / Po | L | 154 | **na produkci 2026-11-30**, migrace 154 aplikovaná; za přihlášením neověřeno |
| F5 | **KP24** | Dokumenty projektu, podklady od klienta, komentáře do obrázku | M | 155 | v kódu 2026-11-30 (větev `klient/treti-vlna`), **migrace 155 na produkci 2026-11-30**, kód zatím ne; za přihlášením neověřeno |
| F6 | **KP25** | Web je venku, rychlost a dostupnost, upozornění v telefonu | M | 1 | nezačato |

Po F1 a po F2 je dobré pustit prostor jednomu klientovi (pilot, `PILOT.md`) a podle jeho zkušenosti
upravit pořadí dalších fází.

**Jak je KP21 v kódu (2026-11-30):** migrace 152, shrnutí je koncept, který Kryštof upraví a pošle (e-mail, zpráva v chatu,
zaškrtnuté položky Procesu); návrh od AI jen s ověřenými citacemi. Odchylka: „co uděláte vy" je jen v textu, ne jako
samostatný úkol klienta (Proces takový druh položky nemá). Karta u schůzky ve Voice, v záložce Proces a na Dnes.

**Jak je KP24 v kódu (2026-11-30):** migrace 155, `public.project_documents` (smlouva, dokument, podklad) + projekce `portal.documents`
bez cesty, soubory v bucketu `chat-prilohy` pod `projekty/<zakázka>/dokumenty|podklady/…`; cestu podkladu skládá databáze
(`portal.add_upload`). Klient: sekce Dokumenty (smlouvy, nabídka `/nabidka/<token>`, předávací dokument jen vystavený, odkaz na Faktury,
další soubory) a Podklady od vás s nahráním z telefonu (fotky zmenší prohlížeč) v detailu zakázky; „Nahrát podklady" na Přehledu vede
na `#podklady`, když je zakázka jedna. Komentář do obrázku: v lupě galerie klik (nebo šipky) do návrhu a text → položka Procesu od
klienta se špendlíkem (`portal.work_item_pins`); Kryštof vidí očíslované špendlíky v kartě Obrázky a výřez u položky v Procesu, klient
výřez ve svém Procesu; komentovat jde každý obrázek včetně snímku živé verze (u něj tlačítko „Napsat, co změnit"), okomentovaný snímek se při
obnově nesmaže a admin ho vidí jako „Starší snímky s komentáři klienta". Admin: karta Dokumenty a podklady (nahrát, skrýt před klientem,
smazat), zvonek `client_upload`. Podklady i dokumenty: Word (DOCX bez maker), PDF, prostý text a obrázky. Fotka v kartě Kryštofa: Profil ›
Kontakt pro klienty › Nahrát fotku, klient ji vidí na Přehledu i v levém sloupci (bez fotky iniciály). Odchylka jen jedna: přístupy se do
prostoru nepíšou, jen věta odkazující na předávací dokument (tak to chce i plán).

**Jak je KP23 v kódu (2026-11-30):** migrace 154, `public.project_media` + projekce `portal.media` bez cesty a adresy webu, soubory
v bucketu `chat-prilohy` pod `projekty/<zakázka>/…`, klient je dostane jen přes `/api/klient/media/<id>`. Snímek: Chromium za sdíleným
semaforem PDF, ochrana SSRF v `lib/project-media/url-guard.ts` (DECISIONS #070), 1× za minutu na zakázku. Odchylky: (1) pořadí
v galerii tlačítky Výš / Níž, ne přetažením; (2) „jedno úložiště" je stávající bucket chat-prilohy, ne nový; (3) Před / Po se páruje
podle pořadí (první „Před" s prvním „Hotové"); (4) fotka v kartě Kryštofa (KP18) přišla s KP24; (5) snímek je
jen viditelná část stránky (1440 × 900 a 390 × 844), ne celá stránka.

**Jak je KP22 v kódu (2026-11-30):** migrace 153, `portal.events` jen z událostí s „Vidí klient" a zakázkou v prostoru (text pro klienta
zvlášť od interního), odběr přes tajný odkaz `zkal_…` (otisk, jeden na člena), `.ics` jedné události pro přihlášeného člena. Odchylky:
(1) pohled `portal.deadlines` se nedělal, Termíny jsou už od KP18 v TypeScriptu z přehledu (`buildDeadlines`); (2) týden je svislý
seznam dní, ne časová mřížka; (3) „Vidí klient" nastavuje samostatná akce vedle uložení události, velké SQL úpravy události zůstalo
beze změny; (4) výchozí zobrazení je na telefonu seznam, jinde měsíc.
