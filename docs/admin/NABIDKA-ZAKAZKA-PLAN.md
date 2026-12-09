# Přijatá nabídka → zakázka a záloha — plán

> Oblast NZ z [ROZVOJ-PLAN.md](ROZVOJ-PLAN.md). Dva sezení NZ01–NZ02, prompty `new - area of zakaziq/prompty/rozvoj/NZ0x-*.md`.
> Větev `admin/nabidka-zakazka`, worktree `.claude/worktrees/nabidka-zakazka`.

## 1. Co stavíme a co bude vidět

Klient na `/nabidka/<token>` vybere variantu. **V tu chvíli vznikne zakázka** s cenou a rozsahem té varianty,
s etapami ze šablony služby a navázaná na kontakt, a k ní **koncept zálohové faktury** (30 % nebo `deposit_percent` nabídky).
Kryštof dostane upozornění „Klient přijal nabídku, záloha je připravená“ a na Dnes jednu akci **Poslat zálohu**.
Nic neodchází klientovi samo (R-147 bod 6).

Dnes se tu řetěz láme: `chooseVariant` jen označí nabídku `accepted` a pošle upozornění. Zakázku zakládá Kryštof ručně
a cena z nabídky do ní neteče (trigger z migrace 142 jde opačně: kopíruje cenu zakázky *do* nabídky).

## 2. Rozhodnutí (Kryštof 2026-12-09 přijal všechna, zapsáno jako R-188)

| # | Návrh | Proč |
|---|---|---|
| D-NZ1 | Zakázka vzniká **hned při výběru varianty**, stav `new`, `source='manual'`, `lead_origin` z kontaktu/poptávky (jinak `vizeon`) | Přesně to Kryštof chce; stav `new` neznamená, že se začalo pracovat |
| D-NZ2 | Cena zakázky = cena vybrané varianty z `sent_variants` (to, co klient viděl), ne z `variants` | Klient souhlasil s odeslanou cenou |
| D-NZ3 | Název zakázky „firma · druh práce“ (R-156), popis = `includes[]` vybrané varianty jako odrážky | Rozsah z nabídky se neztratí |
| D-NZ4 | Etapy ze šablony služby podle druhu nabídky (web / e-shop); když šablona chybí, zakázka bez etap | Šablony už existují (`service_templates`) |
| D-NZ5 | Koncept zálohy: `invoice_drafts` se `source='offer_accepted'`, druh `deposit`, `share_percent = deposit_percent` (výchozí 30) | Faktury po procentech už umíme (R-143); koncept = nic neodejde samo |
| D-NZ6 | Klient může variantu **změnit, dokud záloha není vystavená**: zakázka a koncept se přepočítají. Po vystavení zálohy změna jen přes Kryštofa | Dnes jde změna, dokud nevznikne zakázka; tohle zachová stejnou volnost |
| D-NZ7 | Když klient vybral i správu (`chosen_management`), zakázka nese poznámku „Klient chce správu za N Kč/měsíc“. Po SW01 vznikne i web ve správě ve stavu „čeká na spuštění“ | Navazuje na oblast SW, nic se nefakturuje dopředu |
| D-NZ8 | Na `/nabidka` po výběru věta „Děkujeme. Do 24 hodin vám pošleme zálohovou fakturu.“ (text projde `zakaziq-ux-texty-cs`) | Klient ví, co se děje, a slib drží Kryštof |

## 3. Dnešní stav (průzkum 2026-12-09, `main` po `1c5a070`)

- **Výběr varianty:** `app/nabidka/[token]/actions.ts:24` `chooseOfferVariantAction` (Zod, limit `offer_choose` 10/20 min) →
  `chooseVariant` `lib/admin/offers/proposals.ts:372`: zapíše `chosen_variant`, `chosen_management`, `chosen_at`, `status='accepted'`,
  `outcome_source='client'`, jen když `status<>'draft' AND project_id IS NULL` a nabídka neprošla. Pak `createNotification({type:'offer_chosen'})` (`:389`).
- **Varianty:** klíče `zaklad|doporucena|plus` (`lib/admin/offers/pricing.ts:20`), tvar `{key,name,includes[],price,proposed,needsConfirmation}`
  (`proposal-model.ts:46`). Sloupce `offer_proposals` v migraci 142:25-87 (`variants`, `sent_variants`, `deposit_percent`, `management_monthly`,
  `contact_id`, `research_id`, `project_id`, `final_price_czk`, `opened_at`, `last_opened_at`, `open_count`).
- **Trigger** `trg_projects_offer_proposals` (142:111-161): po INSERT/UPDATE `contact_id`, `price` na `projects` naváže nejnovější nabídku kontaktu
  bez `project_id` (do 120 dní) a zkopíruje cenu zakázky do `final_price_czk`. Když nabídka už `project_id = NEW.id` má, jen synchronizuje cenu.
- **Založení zakázky:** `createProjectRecord` `app/actions.ts:181` volá `requireAuth()` a **nevkládá `contact_id`** (`:212`). `convertLeadToProject`
  `app/calls-actions.ts:320` `contact_id` vkládá, ale je vázaný na `client_leads`. Trigger `projects_contact_snapshot` (104:160) doplní jméno,
  e-mail a telefon z `contact_id`.
- **Etapy:** `loadServices()` `lib/admin/phases.ts:77`, `initProjectPhases(projectId, PhaseDraft[])` `:216`.
- **Koncepty faktur:** `createDraft(source, DraftFields)` `lib/admin/invoice-drafts.ts:179`, `saveDraftKind` (migrace 132), vzor
  `prepareProjectDoneDraft` `:275` (`loadIssueDraft`, `loadIssuerProfile`, `ON CONFLICT`). `invoice_drafts.source` CHECK jen
  `project_done|manual|assistant|recurring` (117:48). Druhy faktur `lib/admin/invoice-kinds.ts:16`, `kindItemDescription` `:247`, `amountForPercent` `:158`.
- **Upozornění:** `createNotification` `lib/notifications.ts:71`, typy v unii `NotificationType` a `TYPE_META` v `components/NotificationList.tsx`.

## 4. Datový model a migrace (číslo ověř `ls migrations`, v den plánu poslední 173)

Jedna migrace, idempotentní a aditivní:

- `invoice_drafts.source` CHECK rozšířit o `offer_accepted` (DROP/ADD constraint `IF EXISTS`).
- UNIQUE částečný index `invoice_drafts (project_id) WHERE source='offer_accepted'` (jeden koncept zálohy na zakázku; zakázka a nabídka jsou 1:1,
  takže sloupec `offer_proposal_id` u konceptu není potřeba — změna proti původnímu návrhu, NZ01).
- `projects.offer_proposal_id uuid NULL REFERENCES offer_proposals(id) ON DELETE SET NULL` + UNIQUE částečný index (jedna zakázka na nabídku).
- **Trigger 142 upravený** (NZ01): zakázka s `offer_proposal_id` se naváže přesně na svou nabídku, ne na nejnovější nabídku kontaktu.
- Neon HTTP nemá interaktivní transakci, proto místo `FOR UPDATE` drží „jednou" tyhle unikátní indexy (oddíl 5 tomu odpovídá v kódu).
- Práva `admin_app` (`node scripts/admin-create-role.js` po nasazení, nic nového, jen ověřit).

## 5. Služba `lib/admin/offers/accept.ts`

- `acceptOfferToProject(proposalId, { tx })` — **bez `requireAuth`**, volá ji jen server (z `chooseVariant` za ověřeným tokenem
  a rate limitem). V jedné transakci:
  1. zamkne nabídku `FOR UPDATE`; když má `project_id` a záloha je vystavená → jen vrátí stav (D-NZ6);
  2. když zakázka z této nabídky neexistuje → INSERT `projects` (cena D-NZ2, `contact_id`, `offer_proposal_id`, název D-NZ3, popis,
     `lead_origin`, `deposit_amount` = `amountForPercent`), nastaví `offer_proposals.project_id`;
     když existuje a záloha nevystavená → UPDATE ceny, popisu a `deposit_amount`;
  3. etapy přes `initProjectPhases` jen při vzniku (ne při změně varianty);
  4. koncept zálohy: UPSERT podle `offer_proposal_id` (`createDraft` + `saveDraftKind('deposit', pct)`), popis položky `kindItemDescription`;
  5. upozornění `offer_accepted_project` s odkazem na zakázku (nahrazuje `offer_chosen` pro tuhle cestu).
- `chooseVariant` zavolá službu po úspěšném zápisu výběru. **Když služba selže, výběr klienta zůstane uložený** a upozornění řekne
  „Zakázku se nepodařilo založit, založ ji ručně“ (selhání nesmí klientovi ukázat chybu).
- Podmínka `project_id IS NULL` v `chooseVariant` se změní na „zakázka neexistuje, nebo její záloha není vystavená“.
- Zrušení: když Kryštof zakázku z nabídky smaže, koncept zálohy se smaže s ní (FK `ON DELETE CASCADE` přes `project_id` u konceptu,
  ověř dnešní chování `invoice_drafts.project_id`) a nabídka se vrátí na `sent` jen ručně (nemění se automaticky).

## 6. Rozhraní

- **Detail zakázky:** štítek „Z nabídky · Doporučená · 24 000 Kč“ s odkazem na nabídku; karta Platby ukáže koncept zálohy.
- **Dnes:** fokus „Klient přijal nabídku → Poslat zálohu“ (jedna akce = `Schválit a poslat` konceptu, R-117), vložit do `pickFocus`
  (`lib/admin-today.ts:125`) za požadavky klientů.
- **Nabídky › detail:** u přijaté nabídky odkaz „Otevřít zakázku“.
- **`/nabidka/<token>`:** po výběru věta D-NZ8; když záloha už odešla, místo přepínače variant věta „Variantu teď změníme spolu, napište nám“.

## 7. Sezení

### NZ01 — služba, migrace a napojení výběru
**Skilly:** `zakaziq-memory`, `zakaziq-workspace-backend`, `web-security-review`.
**Rozsah:** potvrdit D-NZ1–D-NZ8 s Kryštofem a zapsat R-xxx; migrace (oddíl 4); `lib/admin/offers/accept.ts` (oddíl 5);
napojení v `chooseVariant`; nový typ upozornění.
**Testy (Vitest + PGlite):** výběr → jedna zakázka s cenou ze `sent_variants`, kontaktem, popisem a etapami; koncept zálohy 30 %
se zdrojem `offer_accepted`; dvojí výběr téže varianty = pořád jedna zakázka a jeden koncept; změna varianty před vystavením
přepočítá cenu i koncept, po vystavení nic nezmění; selhání služby (podvržené) nechá výběr uložený; trigger 142 nenaváže
na zakázku jinou nabídku; migrace dvakrát po sobě.
**Hotovo, když:** testy, `npx tsc --noEmit`, `npm test` prošly; R-xxx zapsané; plán oddíl 9 aktualizovaný.

### NZ02 — rozhraní, ověření a nasazení
**Skilly:** `zakaziq-memory`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`, `web-security-audit`.
**Předpoklad:** IBAN v Údajích dodavatele (bez něj záloha nemá QR). Když chybí, sezení ho připomene a pokračuje.
**Rozsah:** oddíl 6 celý; dočasná stránka s vymyšlenými daty na 390 a 1280 px; se souhlasem Kryštofa migrace na produkci,
práva `admin_app`, sloučení do `main`, push, ostrý průchod: zkušební nabídka na vlastní e-mail → vybrat variantu z telefonu →
zakázka a koncept v adminu → Poslat zálohu na vlastní e-mail → PDF s QR.
**Hotovo, když:** oddíl 10 splněný a zapsaný v oddílu 9; co nešlo ověřit, je v Otevřených problémech.

## 8. Rizika

| Riziko | Pojistka |
|---|---|
| Klient klikne dvakrát / dvě karty | zámek `FOR UPDATE` + UNIQUE na `offer_proposal_id` v `projects` i `invoice_drafts` |
| Trigger 142 naváže zakázku na jinou nabídku téhož kontaktu | zakázka vzniká s už nastaveným `offer_proposals.project_id` → větev „už navázaná“ |
| Spam výběrů přes veřejný token | token je náhodný, limit `offer_choose`, služba nic neposílá ven |
| Zakázka bez kontaktu (stará nabídka bez `contact_id`) | služba zakázku nezaloží a upozornění řekne proč |
| Kryštof mezitím založil zakázku ručně | služba najde zakázku kontaktu navázanou triggerem a jen doplní koncept zálohy |

## 9. Stav sezení

| # | Stav | Datum | Poznámka |
|---|---|---|---|
| plán | hotovo | 2026-12-09 | tento dokument |
| NZ01 | hotovo | 2026-12-09 | Větev `admin/nabidka-zakazka`. Migrace 174 (jen PGlite, Neon ne), `lib/admin/offers/accept.ts`, `upsertOfferDepositDraft`, `chooseVariant` volá službu, zvonek `offer_accepted_project`, R-188, DECISIONS #084. 11 testů `admin-nabidka-zakazka`, celá sada zelená, `tsc`, `npm run build`. Bez UI; v prohlížeči nic |
| NZ02 | nasazeno, čeká průchod | 2026-12-09 | Migrace 174 na produkci, `main` `da5a388`. Rozhraní: Dnes „Přijatá nabídka … Poslat zálohu“ (`deposits` v `TodayData`, za požadavky), štítek „Z nabídky“ v detailu zakázky (odkaz na náhled nabídky), stránka nabídky drží volbu otevřenou do odeslání zálohy (`offerChoiceOpen`) a slibuje zálohovou fakturu (`autoDeposit`). Odkaz z karty nabídky na zakázku už byl. Vzhled na dočasné stránce 390 a 1280 px (bez přetečení, plochy ≥ 44 px, konzole čistá). Text pro klienta v hlasu stránky („pošlu“), ne „pošleme“ z D-NZ8. Zbývá ostrý průchod (oddíl 10) a IBAN v Údajích dodavatele |

## 10. Hotovo celé, když

- Zkušební nabídka → výběr varianty na telefonu → do pár sekund zakázka se správnou cenou, rozsahem a etapami a koncept zálohy.
- Druhý výběr jiné varianty přepočítá obojí; po odeslání zálohy už ne.
- Dnes ukazuje „Poslat zálohu“ a odeslání dorazí s PDF a QR.
- Klientovi neodešlo nic, co Kryštof neodklepl.

## 11. Mimo rozsah

Elektronický podpis, platba kartou, smlouva k nabídce, automatické odeslání zálohy, změna ceníku nebo navrhovače.
