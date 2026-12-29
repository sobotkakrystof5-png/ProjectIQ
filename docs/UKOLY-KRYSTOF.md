# Co musí udělat Kryštof

> Stav k 2026-12-24. Tady jsou jen věci, které agent udělat nemůže: přihlášení do cizích služeb, klíče, rozhodnutí,
> zkoušky naostro a zápisy do produkce, které agentovi nepustí oprávnění. Podrobnosti ke každé položce jsou
> v `memory/memory.md` → Otevřené problémy. Co odškrtneš, napiš agentovi, ten to zapíše do paměti.

Pořadí: **1** odemyká práci agenta, **2** blokuje prodej Workspace, **3–5** jsou nastavení a rozhodnutí,
**6** je průchod naostro.

---

## 1. Odpověz agentovi (5 minut)

- [x] ~~Zápis ranního přehledu do Supabase~~ (2026-12-21: klíč ve Vault `zakaziq_morning_brief_secret`, úloha
  `zakaziq-ranni-prehled` v 5:00 a 6:00 UTC). Zítra v 7:00 zkontroluj, že ranní e-mail přišel.
- [x] ~~Push na `main`~~ (2026-12-21, `59b2cef` na produkci).
- [x] ~~Smlouvy SM01–SM07 a R-207 v `main`, pushnuté a nasazené, migrace 190 v aktuální verzi na produkci~~
  (sezení „Nedokončené reklamy a smlouvy“ s tvým souhlasem, 2026-12-21).
- [x] ~~Připojení vlastníka produkční databáze z `.migrace/role.env` do Klíčenky~~ (2026-12-23, položky
  `zakaziq-db-owner-url` a `zakaziq-db-admin-app-url`, soubor smazaný). Ve worktree `supabase-db/.migrace/`
  zůstaly `heslo`, `zaloha.env`, CA a veřejný klíč zálohy; worktree nemazat, dokud je nepřesuneš taky.

---

## 2. Blokuje prodej Workspace

- [ ] **Stripe live (K1).** Dořešit s podporou Stripe ověření totožnosti. Do jejich odpovědi ve formuláři nic
  neměň. Po aktivaci K7 (produkt, cena, omezený klíč, portál, e-maily, šablona faktury s IČO a „Nejsem plátce DPH")
  a K8 (live klíče do Vercel Production, podpisový klíč webhooku `we_1Ugt0o…`). Kdyby Stripe odmítl, rozhodni:
  jiný majitel účtu, jiná brána, nebo odklad.
- [ ] **Stripe sandbox (SP03).**
  - `stripe login --project-name zakaziq` v terminálu (párování dvakrát vypršelo),
  - omezenému klíči přidat Subscriptions Write,
  - zrušit předplatné `sub_1UOv…` smazaného účtu „ahoj".
- [ ] **Přesun na Cloudflare (SP-CF, R-164).** Podle rozhodnutí musí proběhnout před pilotem. Řekni, kdy začít.
  Agent potřebuje přístup k účtu Cloudflare.
- [ ] **Supabase › Authentication.**
  - Ověřit Redirect URL `https://www.zakaziq.cz/w/auth/potvrzeni?**`.
  - Ověřit šablonu Magic Link podle `docs/workspace/supabase-sablona-kod.html` s předmětem „Kód pro přihlášení do ZakazIQ".
  - Zapnout kontrolu uniklých hesel (Policies).
- [ ] **Test s člověkem (SP07).** Sežeň testera, který Workspace neviděl (úkoly v `docs/workspace/REDESIGN-APP-PLAN.md`).
- [ ] **DNS u WEDOS:** SPF pro apex `zakaziq.cz`, CAA záznam, `rua` do DMARC.
- [ ] **Vercel WAF:** pravidla podle `.claude/security/STATE.md` (strop `/api/public`, přihlášení, celý web).
  Nejdřív v režimu `log`. MCP pro firewall agentovi vrací 404.

---

## 3. Klíče a nastavení ve službách

### Meta (sekce Reklamy, R-206)
- [ ] V Business Manageru Vizeonu aplikace a systémový uživatel jen s `ads_read`. Do Vercel Production:
  - `META_SYSTEM_USER_TOKEN`,
  - `META_APP_SECRET`

  Postup v `docs/admin/REKLAMY-PLAN.md` oddíl 17. Pak v adminu Reklamy › Nastavení › Připojit účet.
- [ ] Oprávnění `leads_retrieval` a stránka pro systémového uživatele, nový token. ~~`META_WEBHOOK_VERIFY_TOKEN`
  do Vercelu~~ (agent 2026-12-23, hodnota v Klíčence `zakaziq-meta-webhook-verify-token`). V Metě webhook Page › `leadgen` na
  `https://www.zakaziq.cz/api/public/reklamy/meta-leady` s tímto ověřovacím tokenem (oddíl 19).
- [ ] Značky `utm_*` do odkazů reklam. Na webu vizeon.cz pustit zadání
  `new - area of zakaziq/prompty/admin/vizeon-web-znacky-reklam.md`.
- [ ] Conversions API:
  - datová sada a token do Vercelu (`META_CAPI_DATASET_ID`, `META_CAPI_TOKEN`),
  - zmínka v zásadách ochrany údajů na vizeon.cz,
  - pak Zapnout v Reklamy › Nastavení (oddíl 21).
- [ ] Týdenní rozbor reklam:
  - ~~`ADS_REVIEW_API_KEY` do Vercel Production~~ (agent 2026-12-23, Klíčenka `zakaziq-ads-review-api-key`),
  - cloudová úloha „Rozbor reklam" na claude.ai/code se stejným klíčem jako network secret (oddíl 18).

### Meta (WhatsApp u schůzek, R-209)
- [ ] Podle `docs/admin/WHATSAPP-API.md`:
  - WhatsApp účet ve Vizeonu, telefonní číslo a platební metoda,
  - pět šablon (Utility, čeština, text přesně z návodu), počkat na schválení,
  - token systémového uživatele jen s `whatsapp_business_messaging`,
  - do Vercel Production `WHATSAPP_TOKEN` a `WHATSAPP_PHONE_NUMBER_ID`,
  - zmínka o Metě (WhatsApp) jako zpracovateli v zásadách ochrany údajů VIZEONu.
- [x] ~~Dovolit agentovi pustit migraci 191 na produkci.~~ (2026-12-22)

### Vercel (Production)
- [x] ~~`PRVOTKA_API_KEY` a `PRVOTKA_LEAD_WEBHOOK_SECRET`~~ (agent 2026-12-23): ve Vercelu ZakazIQ i projektu `prvotka-landing`
  pod stejnými názvy, Klíčenka `zakaziq-prvotka-api-key` a `zakaziq-prvotka-lead-webhook-secret`. Web Prvotky je zatím nevolá,
  napojení formuláře a rezervace je práce v repu `prvotka-landing`.
- [x] ~~`PAGESPEED_API_KEY`~~ (agent 2026-12-23): klíč „PageSpeed Insights API." z projektu Google Cloud `vizeon-leads`
  (omezený jen na PageSpeed), zkouška 200, Klíčenka `zakaziq-pagespeed-api-key`.
- [ ] Smazat nepoužívané `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `VIZEON_GMAIL_USER`, `VIZEON_GMAIL_APP_PASSWORD`
  a zbylé `CLERK_*`.
- [ ] **Doklady z e-mailu (R-202):** `COSTS_API_KEY` do Vercel Production a v n8n uzel podle `docs/admin/AGENTS-ADMIN.md` →
  Doklady k nákladům (Gmail štítek „Náklady" → HTTP Request).
- [ ] Po každé změně proměnných nové nasazení (Redeploy).

### Growth OS (repo autopilota)
- [ ] Push větve `claude/zakaziq-postavit-znovu` (Postavit a poslat znovu, R-193).
- [ ] Push větve `claude/zakaziq-ukazka` a `ZAKAZIQ_DEMO_KEY` do Cloudflare Pages. Hodnota je v Klíčence
  `zakaziq-growth-os-demo-key`.
- [ ] Push `claude/zakaziq-admin-sync` a jednou workflow „Synchronizace do ZakazIQ" s volbou „všechny".
- [ ] Zadání `new - area of zakaziq/prompty/admin/growth-os-email-z-hovoru.md` (e-mail nadiktovaný v hovoru).
- [ ] Top-System.cz: doplnit e-mail `info@top-system.cz` v Kontaktech.

### Weby klientů a vlastní weby
- [ ] **vizeon.cz.** Server webu posílá `x-api-key` a `x-visitor-ip` (rezervace i formulář, R-203). Zadání
  `new - area of zakaziq/prompty/admin/vizeon-web-podminky-a-sprava.md` (správa 999 Kč, kód, copywriting, kola).
- [ ] **prvotka.cz.** Formulář na `/api/public/prvotka-leads` s podpisem a rezervace se stejným klíčem jako výš.
- [ ] **Volno pro klienty v kalendáři adminu:**
  - po 15 nebo 30 minutách pro vizeon.cz,
  - aspoň hodina souvislého volna pro Prvotku.

### Ostatní
- [ ] **IBAN (a případně DIČ)** v Faktury › Údaje dodavatele. Bez něj faktury nemají účet ani QR. Pak
  2026001 „Opravit fakturu" a poslat znovu.
- [ ] **Resend:** ověřit, že webhook `https://www.zakaziq.cz/api/resend/vizeon` existuje se všemi šesti událostmi
  (`delivered`, `delivery_delayed`, `bounced`, `complained`, `failed`, `suppressed`). Pak se zkušební e-mail
  ukáže jako „Doručeno".
- [ ] **Neon:**
  - otočit heslo databáze waitlistu (R5),
  - po 2027-01-01 smazat projekt `Projectiq`.
- [ ] **Clerk:** smazat aplikaci a 5 CNAME Clerku u WEDOS.
- [ ] **claude.ai/code:** smazat vypnutou úlohu `trig_013Y7qZxCW55vP1K6THsPR55` a přejmenovat prostředí
  „ZakazIQ most Wispr" (nese rozbory firem, nemazat).
- [ ] **Profil v adminu:**
  - kontakt pro klienty (KP18),
  - odkaz na recenzi z Google profilu (R-119),
  - Propojit Google účet (Meet),
  - nakreslit podpis (Smlouvy).
- [ ] **Stripe:** provozovatel v Public details a v šabloně faktury.
- [ ] **Smlouvy o zpracování (DPA):** ověřit v účtech Supabase, Googlu a OpenAI. Schválit text
  `/klient/soukromi` a zpracovatele ve smlouvě s klientem.
- [ ] **ZakazIQ Voice:**
  - `AGENT_KEY_PEPPER` do lokálního `.env.local` (libovolný řetězec ≥ 32 znaků),
  - ~10 vět vlastním hlasem do `~/ZakazIQ-voice-test/` (`*.m4a` + `*.txt`), pak `node scripts/voice-stt-test.mjs ~/ZakazIQ-voice-test`,
  - `node scripts/voice-eval.mjs --ano` (stojí pod 1 Kč).

---

### Tým (R-214)

- [ ] Zřídit lidem z týmu účty @vizeon.cz v Google Workspace (Admin konzole Googlu, D-T13). Potřeba pro schůzky z `/tym` (TM08).
- [ ] Google Cloud, projekt `zakaziq-admin` › APIs & Services › Credentials › klient „ZakazIQ admin web“ › Authorized redirect URIs: přidat
  `https://www.zakaziq.cz/api/tym/google/callback` (propojení Googlu lidí z týmu, TM08). Bez něj Propojit Google v `/tym/profil` skončí chybou Googlu.
- [ ] NDA s každým člověkem před pozvánkou (Smlouvy › Nová smlouva › NDA).
- [ ] Na TM10: jeden skutečný člověk a zkušební klient na ostrý průchod.
- [x] ~~Schválit texty o týmu a lhůtu po odchodu~~ (2026-12-24: schváleno, 3 roky).
- [x] ~~Souhlas s nasazením Týmu~~ (2026-12-24: migrace 195–204, role, env, `main` a push hotové).
- [x] ~~Supabase › Redirect URLs: `https://www.zakaziq.cz/tym/auth/potvrzeni?**`~~ (agent 2026-12-24).
- [x] ~~Povolit migraci 205~~ (2026-12-24, na produkci).
- [ ] Odstavec o týmu do zásad ochrany údajů na vizeon.cz: spusťte zadání `new - area of zakaziq/prompty/admin/vizeon-web-tym-v-zasadach.md` v Claude Code v repu webu (text schválený, `docs/admin/TYM-TEXTY-KE-SCHVALENI.md` oddíl 2).

---

## 4. Rozhodnutí, na která agent čeká

- [ ] **Smlouvy:**
  - ~~hodnoty Pravidel po tématech~~ (nadiktované 2026-12-21, Pravidla úplná),
  - ~~osnova článků tří šablon~~ (vzory verze 2 s kolonkou Komunikační kanál a článkem o sporech),
  - ~~číslování `S2026001`~~ (v kódu, `lib/admin/contracts/model.ts`),
  - ~~vzorové smlouvy~~ (uložené 2026-12-21, šablony verze 3 podle nich),
  - podpis: nahrát připravené SVG v Profilu › Podpis na smlouvy,
  - kontrola Pravidel a šablon právníkem ano/ne,
  - lhůta uchování podepsaných smluv: návrh 10 let od konce platnosti, ověřit s účetní. Do té doby se podepsané
    smlouvy nemažou nikdy, koncepty po 3 letech.
- [x] ~~**Tým (R-214): D-T10–D-T16**~~ (potvrzené 2026-12-23 v TM01, všechny podle návrhu: druhý faktor povinně, konec přístupu hned, jméno + fotka + VIZEON, účty @vizeon.cz, konzultace do volna člověka, úkoly i mimo zakázku, NDA před pozvánkou). Procentuální odměna zatím neřešíme (plán oddíl 10).
- [ ] **Workspace, ceny služeb v šablonách oborů:** teď 0 Kč. Doplníš, nebo nechat ruční?
- [ ] **Workspace, zdravotní údaje** (masáže, fyzio, tetování): kolonky a souhlas před ošetřením, čl. 9 GDPR.
- [ ] **Workspace, klienti webu:** Workspace zdarma, nebo se slevou (kupón ve Stripe)?
- [ ] **Workspace, sloupec `ws.accounts.trial_ends_at`:** nepoužívá se. Nechat, nebo odstranit migrací?
- [ ] **Workspace, další byznys na účtu:** cena a kdy ho zapnout. Dál poskytovatel SMS a zálohy přes Stripe
  Connect teď, nebo po spuštění.
- [ ] **Hlídání chyb (Sentry):** nová závislost a záznam v CSP. Ano, nebo ne?
- [ ] **ZakazIQ Voice:** nad násobkem denního stropu odmítat i přepis (ochrana proti ukradenému klíči)?
- [ ] **Cold calling:** ověřit telemarketing právníkem (§ 96 ZEK), nebo nechat jako přijaté riziko?
- [ ] **Navrhovač nabídek:**
  - pět zkušebních konceptů nabídek nechat, nebo smazat,
  - Kovarson má špatný obor (výrobce kotlů).
- [ ] **Pozvánka na schůzku:** co jsi myslel „mít otevřený direktor"?
- [ ] **Landing:**
  - skutečná fotka z provozu salonu (s licencí),
  - oborové podstránky `/pro/…` ano/ne.

---

## 5. Pustit na produkci (nebo dovolit agentovi)

Agent produkční databázi jen čte a zápisy mu oprávnění nepouští. Připojení vlastníka je
v Klíčence (`zakaziq-db-owner-url`), použití:
`DATABASE_URL_OWNER="$(security find-generic-password -a zakaziq -s zakaziq-db-owner-url -w)" node scripts/apply-migration.js …`.

- [x] ~~`node scripts/admin-contacts-backfill.mjs`~~ (agent 2026-12-24): 95 starých záznamů má kontakt. Zbylo 66 řádků
  v Hovorech a 3 zakázky bez e-mailu a telefonu; u těch zakázek vyber klienta ručně v Editaci.
- [ ] `node scripts/admin-stav-produkce.mjs`: zbytek kontrol po starých migracích (`lead_pending`, duplicitní
  příjmy u 109).
- [ ] Doplnit evidenci starších migrací 001–119 v `public.schema_migrations`, až bude jasné, co na produkci je.
  Migrace 100 a 101 nepouštět, mažou tabulky.
- [ ] Po pilotu smazat testovacího uživatele `+rd15` v Supabase (id `68040753-…`).

---

## 6. Vyzkoušet naostro za přihlášením

Skoro nic od listopadu za přihlášením na produkci nikdo neviděl. Buď projdi sám (390 a 1280 px), nebo agentovi
dovol projít admin v prohlížeči s tvým přihlášením. U každé položky je v `memory/memory.md` přesný postup.

Pořadí podle důležitosti:

0. [ ] **Správa webů (R-210–R-213, na produkci od 2026-12-22):** Zakázky › Správa › převést jednu skutečnou zakázku
   do správy, zkušební web s nefunkční adresou (po 30 min zvonek a SMS, pak oprava), Zprávy › Připravit zprávu › Poslat
   na vlastní e-mail, odkaz na telefonu, `/klient/sprava`.

1. [ ] **Admin po přesunu do Supabase:**
   - Dnes, Zakázky, Kontakty,
   - vystavení faktury s PDF a odeslání na vlastní e-mail,
   - hledání ⌘K.
2. [ ] **Schůzky s Meetem (SC06):**
   - nová schůzka na vlastní e-mail a telefon,
   - Potvrdit účast, Posunout, Zrušit, Zavolat později,
   - SMS 10 minut předem.
3. [ ] **Faktury:**
   - záloha 30 %, částečná a finální,
   - Opravit fakturu, Smazat nezaplacenou,
   - Finance › Připomínky,
   - DPH u kontaktu.
4. [ ] **Přijatá nabídka → zakázka a koncept zálohy:** zkušební nabídka na vlastní e-mail, výběr varianty na telefonu.
5. [ ] **Cold calling:**
   - Zvedl / Nezvedl, Zavolat jindy, Warm,
   - rychlá schůzka, portfolio,
   - Historie, Přehled › Výkon.
6. [ ] **Klientský prostor:**
   - pozvánka → heslo → zakázka,
   - chat se screenshotem, „Mám hotovo",
   - peníze a QR, Proces, dokumenty a podklady, kalendář, Smlouvy.
7. [ ] **Workspace (SP01):**
   - pozvánka z adminu → přihlášení heslem i kódem,
   - zapomenuté heslo,
   - Zpět po „Hotovo, zaplaceno", faktura za návštěvu.
8. [ ] **Reklamy** (po tokenu Mety): Přehled, Kampaně, Leady, Deník, Rozbory, Klienti.
9. [ ] **Doklady k nákladům:** skutečná faktura (PDF i fotka) → Ke kontrole → Uložit.
10. [ ] **Efektivita, ranní přehled a podklady ke schůzce, AI asistent** (Poslat ukázku znovu, Postavit a poslat znovu).
11. [ ] **ZakazIQ Voice na Macu:**
    - diktování v Mailu, Slacku, Claude a Terminálu,
    - zkušební schůzka v Meetu (10+ minut) → přepis, shrnutí, Poslat shrnutí klientovi.

### Newsletter z vizeon.cz (R-215)

- [x] ~~Souhlas s nasazením: migrace 207, `VIZEON_NEWSLETTER_SECRET` ve Vercelu ZakazIQ, `main`~~ (2026-12-24).
- [ ] Až bude nový web ve Vercelu: `ZAKAZIQ_NEWSLETTER_SECRET` se stejnou hodnotou (Klíčenka `zakaziq-vizeon-newsletter-secret`).
- [ ] Zkušební přihlášení vlastním e-mailem na webu, domluvit si hovor a údaje zase smazat.
- [ ] **Ecomail (R-217):**
  - založit účet na ecomail.cz (zdarma do 200 kontaktů a 200 e-mailů měsíčně, API i v tarifu zdarma) a ověřit doménu vizeon.cz:
    e-mail vpravo nahoře › Domény › Nová odesílací doména › 2. řádu; u WEDOS jen TXT `ecomail._domainkey` (`_dmarc` už existuje, SPF se nemění),
  - uzavřít smlouvu o zpracování osobních údajů,
  - klíč (Správa účtu › Pro vývojáře) vložit do Vercel Production jako `ECOMAIL_API_KEY` a nasadit znovu,
  - v adminu Marketing › Newsletter › Ecomail › Připojit.

### E-mailové vlny (R-216)

- [ ] Resend: ověřit tarif a denní limit e-mailů (sdílí ho faktury, připomínky, AI asistent i vlny).
- [ ] První vlna: Marketing › E-maily › Nová vlna → upravit text → náhled → Poslat zkušebně sobě → Odeslat (nejdřív v pondělí 28. 12., svátky systém nezná).
- [ ] Doplnit v Kontaktech e-maily firem, které u AI asistenta chtěly ukázku a e-mail nemáme (16 k 2026-12-24).
