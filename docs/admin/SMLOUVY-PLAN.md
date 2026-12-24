# Smlouvy — generování, úprava, podpis, archiv a povinnosti (R-205)

> Plán oblasti v jednom dokumentu: rozhodnutí, data, sezení SM01–SM07 se startovacími prompty, rizika a stav.
> Rozhodnutí v plném znění: `memory/rozhodnuti.md` → R-205. Stav sezení: oddíl 9. Dohodnuto s Kryštofem 2026-12-20.

## 1. Proč

Kryštof dnes smlouvy píše mimo systém. U zakázky jde smlouva jen nahrát jako soubor (KP24, `project_documents.kind = 'smlouva'`).
Chce v adminu jedno místo, kde:

1. **vygeneruje smlouvu** podle svých pravidel, z nabídky, zakázky, kontaktu nebo úplně samostatně,
2. **upraví ji kdykoli**: kolonky, jednotlivé články, nebo AI chat přímo u smlouvy, s historií verzí,
3. **podepíše ji svým podpisem** jedním zaškrtnutím (podpis z papíru převedený na SVG),
4. **pošle ji klientovi** a má ji v **archivu** (platné, neplatné, končící, dodatky, staré nahrané smlouvy),
5. nechá si **hlídat, co ze smlouvy musí dodržet a odevzdat**, s připomínkami před termínem,
6. smlouvu **převede a vyexportuje** do běžných formátů a staré smlouvy **nahraje** z PDF, Wordu nebo fotky.

## 2. Rozhodnutí (potvrzená 2026-12-20)

| # | Co platí |
|---|---|
| D-SM1 | Druhy: **smlouva o dílo** (web), **správa webu**, **mlčenlivost (NDA)**. Navíc „Vlastní smlouva“ bez šablony. Smlouvy, kde je Kryštof odběratel, se jen nahrávají do archivu (D-SM9) |
| D-SM2 | Smlouva vzniká z přijaté nabídky (předvyplní klienta, IČO, cenu, rozsah, etapy, termíny), ze zakázky, z kontaktu, nebo úplně samostatně a ručně |
| D-SM3 | AI pracuje vždy ze stejného kontextu: stránka **Smlouvy › Pravidla** (obchodní podmínky Kryštofa, oddíl 3), šablona druhu smlouvy, Kryštofovy vzorové smlouvy a data zakázky. Celou smlouvu nepíše pokaždé znovu, vyplňuje kolonky a upravuje články. Co chybí, napíše `[DOPLNIT]` a nevymýšlí |
| D-SM4 | Úprava: kolonky + živý náhled + úprava jednotlivých článků + **AI chat u smlouvy** („přidej smluvní pokutu 0,05 % denně“) + verze (kdo, kdy, co, proč). Každá změna = nová verze, Zpět vrátí předchozí. Podepsaná verze je neměnná, změna jen **dodatkem** |
| D-SM5 | Ruční opravy si systém pamatuje a navrhne z nich pravidlo do Pravidel. Kryštof návrh přijme nebo zahodí (vzor učení ve Voice, R-150) |
| D-SM6 | **Podpis Kryštofa**: jednou se podepíše na papír, agent z fotky udělá SVG. Po zaškrtnutí „Podepsat smlouvu“ server vloží SVG do PDF s datem, časem a otiskem dokumentu. Žádné samovolné podepisování bez kliknutí |
| D-SM7 | **Klient v systému nepodepisuje.** Kryštof podepíše a pošle PDF (e-mailem z krystof@vizeon.cz a do klientského prostoru). Co klient udělá potom, systém neřeší; podepsanou kopii od klienta jde volitelně nahrát |
| D-SM8 | Stavy: **Koncept → Podepsaná (odeslaná) → Platná → Skončila / Vypovězená / Nahrazená dodatkem**. Platnost od–do, automatické prodloužení, výpovědní lhůta, vazba na kontakt, zakázku a nabídku |
| D-SM9 | Archiv přijme i **staré smlouvy**: nahrání PDF, Wordu, textu nebo fotky. AI vytáhne strany, platnost, výpověď a povinnosti jako návrh k potvrzení. Smlouvu jde převést na upravitelnou a kdykoli se k ní vrátit |
| D-SM10 | **Export**: PDF, Word (DOCX), Markdown, HTML, prostý text, tisk. **Import**: PDF, DOCX, TXT/MD, fotka (JPG, PNG, HEIC převedené v prohlížeči). DOCX potřebuje nové závislosti `docx` (export) a `mammoth` (import), obě čistý JavaScript bez nativních částí |
| D-SM11 | **Povinnosti**: AI je navrhne z článků (termín odevzdání, lhůta na připomínky, splatnost, měsíční report u správy, konec platnosti, výpovědní lhůta), Kryštof potvrdí. Připomínky do **ranního přehledu** (R-190) a do **zvonku** týden a den předem; u konce platnosti i podle výpovědní lhůty |
| D-SM12 | AI úpravy, chat a rozbor přes **Claude API** (haléře za smlouvu, odpověď hned). Výjimka z preference předplatného (R-149) kvůli rychlosti; denní strop `CONTRACTS_AI_DAILY_LIMIT` |
| D-SM13 | **Klientský prostor**: klient vidí svou podepsanou smlouvu (PDF) a svoje povinnosti s termíny, jen u smluv, které se ho týkají. Koncepty nikdy |
| D-SM14 | Smluvní strana na straně Kryštofa = Údaje dodavatele (VIZEON / Kryštof Sobotka, IČO), uložené do smlouvy jako snímek v okamžiku podpisu. Jen čeština. Samostatná sekce **Smlouvy** v menu (skupina Práce, za Nabídkami) |

## 3. Pravidla — obsah, který AI čte vždy

Stránka **Smlouvy › Pravidla** je jeden text s nadpisy, verzovaný (každá smlouva si pamatuje, se kterou verzí vznikla).
Hodnoty nadiktoval Kryštof v SM01 (2026-12-21), plné znění je výchozí text v `lib/admin/contracts/rules-text.ts`
(první verze Pravidel v DB). Co je `[DOPLNIT]`, AI nedoplní.

| Téma | Co doplnit | Hodnota |
|---|---|---|
| Platby | záloha (%) a kdy, doplatek, splatnost faktur, úrok / pokuta z prodlení | 50 % předem, 50 % po spuštění (podle dohody i částečná / finální); splatnost 7 dní; práce až po záloze, po 3 upozorněních odstoupení; záloha po zahájení nevratná; správa měsíčně / ročně podle dohody; zákonný úrok z prodlení, bez smluvní pokuty |
| Kola úprav | kolik v ceně, cena dalšího kola | 3 kola v ceně, další individuálně; kolo = souhrnný seznam nebo schůzka k fázi; fáze se potvrdí ve zvoleném kanálu |
| Autorská práva a kód | komu patří web, grafika a zdrojový kód po zaplacení; licence; sjednotit s vizeon.cz („kód zůstává VIZEONu“) a s cenovými pravidly R-147 | kód klientovi po úplném zhotovení (správa podle R-147); práva k designu VIZEONu, klient ho smí na svém webu užívat natrvalo, ne prodat ani jinde; fotobanky pod licencí autora; reference a propagace bez dalšího souhlasu |
| Součinnost klienta | do kdy dodá texty a fotky, co když nedodá (posun termínu, příplatek, propadnutí) | do 14 dní, není-li jinak; termín se posune; po 30 dnech vyúčtovat odvedenou práci |
| Záruka a reklamace | jak dlouho opravy chyb zdarma, co se za chybu nepovažuje | 14 dní od spuštění, pak správa; výjimky: změna zadání, zásah klienta/třetích, prohlížeče a služby třetích stran, cizí hosting; se správou po celou dobu |
| Odstoupení | u díla vyúčtování rozpracované práce, záloha | klient platí rozpracovanost (procentem), záloha se započte; zhotovitel smí odstoupit i při poškozování značky; rozpracované se nepředává |
| Správa webu | co je v měsíční ceně (aktualizace, zálohy, hodiny úprav), reakční doba, výpovědní lhůta | 999 Kč jen po dohodě; hosting, aktualizace, zabezpečení, zálohy, 1 h úprav (nepřevádí se), články nejvýš 4; hotovo do 24 h v pracovní dny; výpověď měsíc; náhrada škody do 3 měsíců správy |
| NDA | délka trvání, smluvní pokuta, jednostranná / oboustranná | oboustranná, po dobu spolupráce + 1 rok, bez pokuty (jen škoda) |
| Rozhodné právo a spory | české právo, soud podle sídla dodavatele (návrh) | české právo, soud podle sídla zhotovitele; komunikační kanál volený u smlouvy (kolonka), dohody v něm platí; cena a rozsah jen dodatkem |
| Styl | tykání / vykání, délka článků, co do smlouvy nikdy nepatří | vykání, Objednatel / Zhotovitel; přirozený tón s nutnou právní přesností; nic nevymýšlet, neslibovat výsledky, žádná hodinová sazba |

**Vzory:** Kryštof pošle smlouvy, které už použil (o dílo, NDA, cokoli). Uloží se jako vzory (`contract_examples`),
AI z nich bere tvar a styl, ne údaje cizích lidí. Osobní údaje ze vzorů se před uložením nahradí zástupnými.

## 4. Data (migrace 190; 188 a 189 drží `admin/reklamy`)

Jeden admin, bez `account_id`, schéma `public`, práva jen pro `admin_app` (žádné `anon`/`authenticated`, výchozí práva R-200).
Aditivní a idempotentní, nová tabulka i do výmazu a exportu GDPR kontaktu (`lib/admin/contact-gdpr.ts`).

- `contract_rules` — verze Pravidel: `id`, `body` (≤ 20 000), `created_at`, `source` manual/learned, `note`.
- `contract_rule_suggestions` — návrh z ruční opravy: `text`, `from_contract_id`, `status` suggested/accepted/dropped.
- `contract_templates` — `kind` dilo/sprava/nda/vlastni, `title`, `articles` jsonb (pořadí, `key`, nadpis, text s `{{kolonka}}`),
  `fields` jsonb (název, typ, povinná, zdroj předvyplnění), `version`, `active`.
- `contract_examples` — vzorové smlouvy (text, druh, poznámka).
- `contracts` — `number` (návrh `S2026001`, potvrdí SM01), `kind`, `title`, `status`, `contact_id`, `project_id`,
  `offer_proposal_id`, `parent_contract_id` (dodatek), `replaced_by_id`, `counterparty` jsonb (snímek: jméno, IČO, DIČ, sídlo,
  zástupce, e-mail), `our_party` jsonb (snímek Údajů dodavatele při podpisu), `valid_from`, `valid_to`, `auto_renew`,
  `notice_days`, `current_version_id`, `signed_version_id`, `signed_at`, `sent_at`, `sent_provider_id` (doručení R-146),
  `client_visible`, `source` generated/uploaded, `rules_version_id`, `template_id`.
- `contract_versions` — `contract_id`, `n`, `articles` jsonb, `fields` jsonb, `author` krystof/ai/import, `instruction`
  (pokyn pro AI), `summary` (co se změnilo), `created_at`. Podepsaná verze má `pdf_path` a `content_sha256`.
- `contract_signatures` — `contract_id`, `version_id`, `signed_at`, `content_sha256`, `pdf_sha256`, `ip`, `user_agent`,
  `auth_user_id`. Záznam pro případný spor; jen se přidává, nemění ani nemaže (trigger).
- `contract_files` — originál nahrané smlouvy, kopie podepsaná klientem, vyrobené exporty: `kind`, `storage_path`
  (bucket `chat-prilohy`, prefix `smlouvy/`), `mime`, `size_bytes`, `sha256`.
- `contract_obligations` — `contract_id`, `party` my/klient, `title`, `detail`, `due_at` nebo `recurrence` (měsíčně, den),
  `remind_days` int[] výchozí `{7,1}`, `status` suggested/active/done/dropped, `article_key`, `done_at`, `client_visible`,
  `last_reminded_for`.
- `contract_chat` — zprávy AI chatu u smlouvy: `role`, `text`, `patch` jsonb (navržené změny článků), `applied_version_id`.
- `signature_assets` — podpis Kryštofa: `svg` (text, ≤ 200 kB, vyčištěný), `sha256`, `active`, `created_at`.
  Nikdy přes veřejnou adresu, nikdy do prohlížeče kromě náhledu v Profilu za přihlášením.

## 5. Jak to funguje

**Vznik.** Tlačítko „Připravit smlouvu“ u přijaté nabídky, v detailu zakázky a na kartě kontaktu; v sekci Smlouvy „Nová smlouva“
(druh, nebo vlastní). Předvyplnění serverem z dat (nabídka R-188, zakázka, kontakt, ARES), bez AI. AI pak doplní jen to,
co z dat neplyne, a označí `[DOPLNIT]`.

**Editor** (`/dashboard/smlouvy/[id]`): vlevo kolonky a články (rozbalit, přepsat, přesunout, přidat, odebrat), vpravo živý
náhled stránky smlouvy. Pod tím AI chat: Kryštof napíše nebo nadiktuje pokyn, AI vrátí **návrh změn po článcích** (Zod schéma,
rozdíl vidět před použitím), „Použít“ udělá novou verzi, Zpět ji vrátí. Panel Verze: seznam, porovnání dvou verzí, obnovit.

**Podpis.** „Podepsat smlouvu“ je zablokované, dokud chybí povinná kolonka nebo je v textu `[DOPLNIT]`. Po zaškrtnutí
„Rozumím, že podepisuji tuto verzi“ server: zamrazí verzi, spočítá otisk obsahu (SHA-256 kanonického JSON), vyrobí PDF
přes Chromium (`renderPdf`) se SVG podpisem, datem, časem a otiskem v patičce, uloží PDF a záznam do `contract_signatures`.
Volba „Podepsat a poslat klientovi“ rovnou odešle e-mail s PDF (Resend, doručení podle webhooku R-146) a zveřejní smlouvu
v klientském prostoru. Zpět do 15 s přes frontu `admin_deferred` (jako ostatní e-maily).

**Dodatek.** U podepsané smlouvy „Udělat dodatek“ založí smlouvu s `parent_contract_id`, předvyplněnou a s články jen
pro změnu. Po podpisu dodatku původní smlouva ukazuje „Ve znění dodatku č. 1“; „Nahradit novou smlouvou“ dá stav Nahrazená.

**Archiv** (`/dashboard/smlouvy`): pohledy Platné, Koncepty, Končí do 60 dní, Neplatné (skončené, vypovězené, nahrazené),
Všechny; filtr druh, klient, zakázka; hledání v textu. Stavy Platná a Skončila se mění samy podle dat (denní cron).

**Import.** „Nahrát smlouvu“: PDF a fotka → Claude (dokument / obrázek), DOCX → `mammoth` na text, TXT/MD rovnou. Originál
se uloží, AI navrhne strany, druh, platnost, výpověď a povinnosti, Kryštof potvrdí. „Převést na upravitelnou“ rozdělí text
na články (nová verze s `author = import`). Cizí text jde modelu jen přes `lib/ai/untrusted.ts`.

**Export.** U každé verze: PDF (podepsaná verze vždy ta uložená, ne nově vyrobená), DOCX (`docx`), Markdown, HTML, text, tisk.
Jedna funkce `articles → dokument` pro všechny formáty, aby se obsah nerozcházel.

**Povinnosti.** Po podpisu AI projde články a navrhne povinnosti (kdo, co, do kdy, opakování). Kryštof je potvrdí v kartě
smlouvy. Denní kontrola (stávající cron `send-reminders`, R-006) pošle do zvonku `contract_obligation_due` týden a den předem,
ranní přehled dostane blok „Ze smluv“, karta na Dnes ukáže povinnosti na 7 dní. Hotovo jedním klepnutím, Zpět. Konec platnosti:
připomínka X dní před koncem výpovědní lhůty („Správu pro … jde vypovědět do 30. 1.“).

**Klient.** V `/klient` u zakázky Dokumenty → Smlouvy: podepsané PDF a povinnosti klienta s termíny. Volitelně e-mail klientovi
den před jeho termínem (vypínač u smlouvy, výchozí vypnuto). Přístup přes `portal_app` jen ke smlouvám jeho zakázek.

## 6. Bezpečnost a právo

- **Podpis** je prostý elektronický podpis (eIDAS čl. 3 bod 10). U smluv mezi podnikateli platí, jako důkaz je slabší;
  proto záznam (čas, otisk obsahu i PDF, IP, uživatel) a neměnná podepsaná verze. Zaručený nebo kvalifikovaný podpis
  se nedělá (D-SM6), kdyby byl potřeba, je to samostatné rozhodnutí.
- **SVG podpisu** jen v DB (`signature_assets`), ne v gitu, ne ve `public/`, ne v bucketu s odkazem. Vyčištěné (jen `path`,
  žádné skripty, odkazy, `foreignObject`), vkládá ho jen server do PDF. Změna podpisu jen v Profilu po druhém faktoru.
- **AI není právník.** Pravidla a tři šablony doporučuji jednou nechat zkontrolovat právníkem `[DOPLNIT — Kryštof rozhodne]`;
  AI pak jen vyplňuje a upravuje v jejich mezích. V editoru věta „Návrh od AI, zkontrolujte před podpisem.“
- Nový záznam v `.claude/security/DECISIONS.md` (podpis, soubory, AI nad cizím textem, přístup klienta), synchronizace `.agents/`.
- GDPR: smlouva je smluvní dokument, retence 10 let od konce platnosti (účetní a daňové lhůty, ověření s účetní `[DOPLNIT]`);
  výmaz kontaktu na žádost podepsané smlouvy nemaže, jen to v exportu uvede.

## 7. Sezení

Každé sezení = jedna konverzace, větev `admin/smlouvy` (worktree `.claude/worktrees/smlouvy`), commit po uceleném kroku,
push na `main` jen se souhlasem. Na konci sezení: testy (Vitest + PGlite), `npx tsc --noEmit`, `npm run build:check`,
vzhled na 390 a 1280 px (Dílky, R-081), changelog a stav v oddílu 9.

| Sezení | Obsah | Závisí na |
|---|---|---|
| SM01 | Pravidla a šablony: dialog o hodnotách, vzory, migrace modelu, stránka Pravidla | — |
| SM02 | Editor: nová smlouva, kolonky, články, náhled, PDF, verze | SM01 |
| SM03 | AI: vyplnění z kontextu, AI chat u smlouvy, učení z oprav | SM02 |
| SM04 | Podpis a odeslání: SVG podpis, Podepsat, PDF se záznamem, e-mail, dodatek | SM02 |
| SM05 | Archiv, import a export | SM04 |
| SM06 | Povinnosti a připomínky | SM04 (import ze SM05 je výhoda) |
| SM07 | Klientský prostor, GDPR, bezpečnostní kontrola, ostrý průchod | SM04–SM06 |

### SM01 — Pravidla a šablony

**Cíl:** AI má z čeho pracovat a data mají kam se ukládat.
1. Dialog s Kryštofem po tématech z oddílu 3 (krátké otázky, on diktuje). Zapsat do Pravidel, nic nevymýšlet.
2. Kryštofovy vzorové smlouvy: přečíst, osobní údaje nahradit, uložit jako vzory. Nemá-li žádné, navrhnout osnovu
   článků pro tři druhy a schválit ji s ním článek po článku.
3. Migrace celého modelu z oddílu 4 (jedna migrace) + test nad PGlite (dvakrát, práva `admin_app`).
4. Šablony tří druhů: články s kolonkami, seznam kolonek a odkud se předvyplní.
5. Sekce Smlouvy v menu, prázdný seznam s užitečným prázdným stavem, stránka **Pravidla** (text, verze, uložit, Zpět).
6. Číslování smluv potvrdit (návrh `S2026001`).
**Hotovo, když:** Pravidla mají všechna témata vyplněná nebo vědomě prázdná, tři šablony v DB, testy zelené.

### SM02 — Editor bez AI

**Cíl:** smlouvu jde ručně založit, vyplnit, upravit a vyrobit z ní PDF.
1. „Nová smlouva“ (druh / vlastní, klient z našeptávače sítě kontaktů R-199), „Připravit smlouvu“ u nabídky, zakázky, kontaktu.
2. Předvyplnění serverem (nabídka R-188, zakázka, kontakt, ARES, Údaje dodavatele).
3. Editor: kolonky, články (přepsat, přesunout, přidat, odebrat), živý náhled, hlídání `[DOPLNIT]` a povinných kolonek.
4. Verze: každá uložená změna = verze, seznam, porovnání, obnovit, Zpět.
5. PDF náhledu přes `renderPdf` (bez podpisu, s vodoznakem „Koncept“).
**Hotovo, když:** smlouva o dílo z přijaté zkušební nabídky má správně cenu, rozsah, etapy a strany; verze jdou vrátit.

### SM03 — AI

**Cíl:** AI smlouvu vyplní a upravuje na pokyn, opakovaně stejně.
1. Sestavení kontextu: Pravidla (verze), šablona, vzory, data smlouvy; cizí text přes `untrusted.ts`.
2. „Doplnit pomocí AI“: jen prázdná místa a články označené k dopsání; výstup Zod, `[DOPLNIT]` místo domněnek.
3. AI chat u smlouvy: pokyn → návrh změn po článcích s rozdílem → Použít (nová verze, `instruction` uložená) → Zpět. Diktování
   přes ZakazIQ Voice funguje samo (vkládá do pole).
4. Učení: po ruční opravě článku, který napsala AI, návrh pravidla do `contract_rule_suggestions`; přijetí přidá větu do Pravidel.
5. Denní strop `CONTRACTS_AI_DAILY_LIMIT` (nová env do `.env.example` a reference), měření tokenů a ceny do plánu.
6. Testy s podstrčeným modelem, `prompt-guard`.
**Hotovo, když:** tři různé pokyny dají předvídatelné změny jen v dotčených článcích; nic není vymyšlené.

### SM04 — Podpis a odeslání

**Cíl:** jedno zaškrtnutí = podepsaná smlouva u klienta.
1. Kryštof pošle fotku podpisu; agent udělá SVG (vektorizace, vyčištění), Kryštof schválí náhled. Nahrání a výměna v Profilu
   za druhým faktorem, uložení do `signature_assets`.
2. „Podepsat smlouvu“: kontrola úplnosti, zamrazení verze, otisk, PDF se SVG podpisem a patičkou, záznam `contract_signatures`
   (trigger: jen přidat).
3. „Podepsat a poslat“: e-mail z krystof@vizeon.cz s PDF (šablona textu jako u faktur R-139), doručení R-146, Zpět 15 s.
4. Dodatek a „Nahradit novou smlouvou“.
5. Volitelné nahrání kopie podepsané klientem.
6. Záznam v DECISIONS, `web-security-review`.
**Hotovo, když:** podepsaná zkušební smlouva přijde na vlastní e-mail, PDF má podpis a otisk, podepsanou verzi nejde změnit.

### SM05 — Archiv, import a export

1. Seznam s pohledy a filtry z oddílu 5, hledání, stavy podle dat (denní cron).
2. Nahrání starých smluv (PDF, DOCX, TXT/MD, fotka) → originál uložený → AI návrh metadat → potvrdit; převod na upravitelnou.
3. Export PDF / DOCX / MD / HTML / TXT / tisk z jedné funkce; nové závislosti `docx` a `mammoth` (R-205).
4. Detail zakázky a karta kontaktu ukážou jejich smlouvy.
**Hotovo, když:** stará NDA z PDF je v archivu se správnou platností a jde ji stáhnout jako Word.

### SM06 — Povinnosti a připomínky

1. Po podpisu (a po importu) AI navrhne povinnosti z článků; karta Povinnosti v detailu smlouvy (potvrdit, upravit, zahodit).
2. Opakované povinnosti (správa: měsíční report), konec platnosti a výpovědní lhůta.
3. Zvonek `contract_obligation_due` týden a den předem, blok v ranním přehledu, karta na Dnes, Hotovo + Zpět.
4. Volitelně „Přidat do Efektivity“ (úkol na den termínu).
**Hotovo, když:** zkušební smlouva o dílo vytvoří povinnosti z etap a připomínka přijde ve správný den (test s pevným časem).

### SM07 — Klientský prostor a dokončení

1. `/klient` › zakázka › Smlouvy: podepsané PDF a povinnosti klienta; volitelná připomínka klientovi e-mailem.
2. Přístup `portal_app` jen ke smlouvám jeho zakázek (test oddělení dvou klientů).
3. GDPR: export kontaktu se smlouvami, výmaz na žádost podepsané smlouvy ponechá, retence.
4. `web-security-review`, ostrý průchod s vlastním e-mailem na 390 a 1280 px, nasazení se souhlasem.
**Hotovo, když:** klient v prostoru vidí jen svou podepsanou smlouvu a svoje termíny; průchod naostro prošel.

## 8. Startovací prompty (vložit do nové konverzace)

> **SM01:** Sezení SM01 Smlouvy podle `docs/admin/SMLOUVY-PLAN.md` (R-205). Načti plán celý, `rozhodnuti.md` → R-205 a skill
> `zakaziq-memory`. Začni dialogem o Pravidlech (oddíl 3): ptej se po jednom tématu, krátce, já diktuju. Pak vzory, migrace
> modelu, šablony a stránka Pravidla. Větev `admin/smlouvy` ve worktree.

> **SM02–SM07:** Sezení SM0X Smlouvy podle `docs/admin/SMLOUVY-PLAN.md` (R-205), oddíl 7 → SM0X. Navaž na stav v oddílu 9,
> přečti dotčený kód, dodělej „Hotovo, když“, ověř a zapiš stav. Větev `admin/smlouvy`.

## 9. Stav

| Sezení | Stav |
|---|---|
| SM01 | rozpracované: migrace 190 a test `smlouvy-schema` (2026-12-20); dialog o Pravidlech hotový 2026-12-21 (výchozí text v `rules-text.ts`, vzory verze 2 s kolonkou Komunikační kanál a článkem o sporech); Pravidla úplná (úrok zákonný); vzorové smlouvy uložené 2026-12-21 (dvě skutečné, bez údajů klientů, v `contract_examples` na produkci) a podle nich šablony verze 3 (dílo a správa: výsledky, odpovědnost, náklady po předání, osobní údaje, převzetí, hesla, vícepráce, vyšší moc); SM01 hotové |
| SM02 | v kódu 2026-12-21 (`97098cb`), v prohlížeči neověřené |
| SM03 | v kódu 2026-12-21 (`97098cb`), se skutečným modelem neověřené |
| SM04 | v kódu 2026-12-21 (`1197c7e`), naostro neověřené |
| SM05 | v kódu 2026-12-21 (`8db1dc2`; filtry archivu Klient a Zakázka a „Otevřít PDF k tisku“ vešly do commitu SM06 `ac2f052`); ověřeno testy nad PGlite (`smlouvy-store`, `smlouvy-archiv`) a `tsc`, v prohlížeči a se skutečnou NDA z PDF neověřené |
| SM06 | v kódu 2026-12-21 (`ac2f052`): karta Povinnosti a termíny (návrhy z etap zakázky a z článků, Platí / Zahodit, Hotovo se Zpět, ručně, do Efektivity), konec platnosti a poslední den výpovědi, zvonek `contract_obligation_due` týden a den předem v denním cronu, ranní přehled „Ze smluv“, Dnes „Ze smlouvy“; testy +7; naostro neověřené |
| SM07 | v kódu 2026-12-21: `/klient` › zakázka › Smlouvy (podepsané PDF přes `portal.contract_pdf`, povinnosti klienta), připomínka klientovi e-mailem (přepínač v kartě Povinnosti, týden a den předem), GDPR (export `smlouvy` a `povinnosti_ze_smluv`, výmaz smaže koncepty a AI chat, podepsané nechá; koncepty po 3 letech v cronu `client-retention`), `web-security-review` (AUDIT-LOG, #096 doplněné), test `smlouvy-portal` (8, oddělení dvou klientů); vzhled karty na dočasné stránce 390 a 1280 px. Zbývá ostrý průchod s vlastním e-mailem a nasazení se souhlasem |

## 10. Otevřené

- ~~Pravidla proti nabídkám~~ — srovnáno R-207 (2026-12-21): nabídky, koncept zálohy a výchozí splatnost faktur podle Pravidel.
- ~~Vzorové smlouvy~~ (uložené 2026-12-21). Podpis: SVG z fotky připravené 2026-12-21, nahraje Kryštof v Profilu › Podpis na smlouvy › Nahrát SVG (SM04).
- Kontrola Pravidel a šablon právníkem ano / ne — rozhodne Kryštof.
- vizeon.cz („kód zůstává VIZEONu“, správa 480 Kč) neodpovídá Pravidlům: kód patří klientovi, VIZEONu jen práva k designu — úprava webu vizeon.cz.
- Retence podepsaných smluv 10 let — ověřit s účetní. Do rozhodnutí se podepsané smlouvy nemažou nikdy (koncepty po 3 letech ano).
