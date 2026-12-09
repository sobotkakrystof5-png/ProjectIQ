# Provize za doporučení (partnerský program) — plán

> Oblast PV z [ROZVOJ-PLAN.md](ROZVOJ-PLAN.md). Sezení PV01–PV05, prompty `new - area of zakaziq/prompty/rozvoj/PV0x-*.md`.
> Větev `admin/provize`, worktree `.claude/worktrees/provize`. Potřebuje NZ01 (zakázka z nabídky) před PV03.

## 1. Co stavíme a co bude vidět

**Partneři** jsou lidé, kteří mi přivedou klienta: dosavadní klienti, známí, účetní, fotografové, jiné firmy.
Každý dostane **kód** (např. `PETRA25`) a odkaz `vizeon.cz/?kod=PETRA25`.

- **Nový klient** kód zadá (ve formuláři na webu, na stránce nabídky, nebo mi ho řekne do telefonu) a dostane **slevu**.
- **Partner** dostane **provizi**, až klient zaplatí zakázku. Provize projde stavy *Čeká na zaplacení → K výplatě → Vyplaceno*.
- **V adminu** nová sekce **Partneři**: seznam partnerů, kódy, kolik přivedli, kolik vydělali, provize k výplatě.
  Kód jde přiřadit i ručně ke kontaktu, poptávce, hovoru nebo firmě z cold callingu.
- **Partner** má vlastní stránku `/partner/<token>` (bez přihlášení), kde vidí svůj kód a stav svých provizí.
- Vyplacená provize se zapíše jako náklad, partnerovi jde (po odklepnutí) potvrzení o výplatě.

## 2. Rozhodnutí (návrh — **všechna potvrdí Kryštof na začátku PV01**, některá jsou obchodní, ne technická)

| # | Návrh | Proč / otázka pro Kryštofa |
|---|---|---|
| D-PV1 | Partner může být kdokoli; v adminu je to **kontakt + partnerský profil** (číslo účtu, výchozí sazba, poznámka) | Kontakt už má jméno, e-mail, telefon a GDPR |
| D-PV2 | Kód: generovaný z křestního jména + 2 číslice, velká písmena, bez záměnných znaků (0/O, 1/I), upravitelný; hledání bez ohledu na velikost | Snadno se diktuje do telefonu |
| D-PV3 | **Sleva pro nového klienta: 5 % z ceny první zakázky**, nastavitelná u kódu (0 = bez slevy) | *Otázka:* procento, pevná částka (1 000 Kč), nebo nic? |
| D-PV4 | **Provize: 10 % z ceny zakázky po slevě**, jen z **první** zakázky nového klienta; nastavitelná u partnera | *Otázka:* 10 %? Z každé zakázky v prvním roce? |
| D-PV5 | Ze **správy** (999 Kč/měsíc) provize **ne**; volitelně u partnera „i ze správy, prvních 12 měsíců“ | *Otázka:* chceš dávat i z opakovaných plateb? |
| D-PV6 | Nárok vzniká až po **zaplacení celé zakázky** (finální faktura zaplacená nebo „Peníze dorazily“). Zrušená nebo nezaplacená zakázka = provize storno | Nevyplácím z peněz, které nemám |
| D-PV7 | Atribuce: **první platný kód** u kontaktu vyhrává, platí 12 měsíců od přiřazení; kontakt, který už měl zakázku, se za nového nepočítá | Férové a jednoduché |
| D-PV8 | Výplata ručně převodem; **Vyplaceno** = náklad v Nákladech (kategorie „Provize“, vazba na zakázku) + koncept potvrzení partnerovi | *Otázka daní:* provize fyzické osobě je u ní jiný příjem; doklad a zdanění ověřit s účetní `[DOPLNIT]` |
| D-PV9 | Stránka partnera `/partner/<token>` ukáže kód, odkaz, počet doporučení a provize **bez jmen klientů** (jen „Doporučení 1 · zaplaceno · 2 400 Kč“) | GDPR: partner nemusí vidět, kdo je můj klient |
| D-PV10 | Podmínky programu: krátký text na stránce partnera (sazba, kdy se platí, storno, jak dlouho platí kód). Text napíše agent, **schvaluje Kryštof** (vzor R-079) | Bez podmínek se špatně řeší spor |
| D-PV11 | Kód z formulářů webů: veřejné endpointy přijmou volitelné pole `referralCode`; úprava formulářů vizeon.cz / alteno / prvotka je **práce v jejich repech** (zadání do `new - area of zakaziq/prompty/rozvoj/podklady/`) | ZakazIQ jen přijme a uloží |
| D-PV12 | Nový zdroj leadu „Doporučení“ v přehledech (vedle webu, cold callingu, Growth OS), aby šlo vidět, kolik program vydělává | Měření programu |

## 3. Dnešní stav (průzkum 2026-12-09)

- **Nic pro kódy, kupóny, provize ani affiliate neexistuje.** Jen štítek `referral: 'doporučení'` (`lib/admin/memory/facts.ts:272`) a otázka NPS
  „Doporučili byste mě…“ (`lib/admin/survey-email.ts:29`).
- **Zdroje leadů:** `lib/lead-origins.ts` (`vizeon|alteno|prvotka|jiny`), `projects.source` + `lead_origin`, `contacts.source`
  (`backfill|lead|project|web|manual`, 104:39), `client_leads` bez zdroje (010).
- **Veřejné poptávky:** `webLeadPostHandler(origin)`, schéma `types/web-lead.ts:12-24` (bez kódu, `z.object` nestriktní → cizí klíče se zahodí),
  INSERT `lib/web-leads.ts:545`.
- **Nabídka:** `app/nabidka/[token]/page.tsx`, `loadPublicOffer`, `chooseVariant` (`lib/admin/offers/proposals.ts:372`); ceny v `variants`
  a `sent_variants`, `deposit_percent`, `final_price_czk`, `reference_price` (sleva za referenci). Pole pro slevový kód chybí.
- **Kontakty:** `contacts` (104:29) + `portal_client_id` (:92), `address` (140), `vat_payer` (169). GDPR výmaz/export `lib/admin/contact-gdpr.ts`.
- **Výdaj:** `costs` (`project_id`, `cost_type='one_time'`, `incurred_on`) → `finance_transactions` (expense). Zápis `app/costs-actions.ts:40`.
- **Zaplacení zakázky:** `projects.paid` / `paid_on`, zaplacená faktura (R-125, `lib/admin/project-payments.ts`), `insertProjectIncome` (`app/actions.ts:~111`).

## 4. Datový model (migrace číslo ověř; PV01 a PV03)

**PV01**
- `referral_partners`: `id`, `contact_id` (NOT NULL, UNIQUE), `commission_percent numeric(5,2)` (výchozí 10), `include_management bool` (výchozí false),
  `bank_account text NULL`, `portal_token_hash text NULL`, `terms_accepted_at`, `note`, `active bool`, `created_at`.
- `referral_codes`: `id`, `partner_id`, `code citext` UNIQUE, `discount_kind` (`percent`|`fixed`|`none`), `discount_value numeric(12,2)`,
  `valid_until date NULL`, `max_uses int NULL`, `active bool`, `created_at`.
- `referral_attributions`: `id`, `code_id`, `contact_id` UNIQUE (D-PV7 první vyhrává), `source` (`web`|`offer`|`manual`|`cold`), `attributed_at`,
  `expires_at`, `note`.
- `referral_commissions`: `id`, `attribution_id`, `project_id` UNIQUE, `base_amount numeric(12,2)`, `percent`, `amount numeric(12,2)`, `currency`,
  `status` (`pending`|`payable`|`paid`|`cancelled`), `payable_at`, `paid_at`, `cost_id NULL`, `created_at`.

**PV03**
- `offer_proposals.referral_code_id NULL`, `discount_amount numeric(12,2) NULL` (sleva zapsaná při použití kódu; `sent_variants` se nemění, cena
  po slevě se počítá na serveru a ukládá do výběru).
- `client_leads.referral_code text NULL`, `projects.referral_code_id NULL` (rychlé čtení).
- Zdroj „Doporučení“ do výčtů (D-PV12) podle toho, kde výčet žije (CHECK nebo kód).

Všechno: práva `admin_app`; katalog tabulek; GDPR výmaz kontaktu partnera smaže partnera a kódy, provize zůstanou anonymizované kvůli účetnictví;
export kontaktu zahrne partnerský profil a provize.

## 5. Služby

- `lib/admin/referrals/model.ts` — generátor kódu (D-PV2), normalizace, výpočet slevy a provize (haléře, zaokrouhlení na celé Kč), přechody stavů.
- `lib/admin/referrals/service.ts` — partner (založit z kontaktu), kódy, `attribute(contactId, code, source)` (D-PV7), `commissionForProject`
  (vznik při zakázce → `pending`), `markPayable` (hook na zaplacení), `markPaid` (náklad + koncept potvrzení), `cancel`.
- Háčky: vznik zakázky (`acceptOfferToProject` z NZ, `convertLeadToProject`, ruční zakázka s kontaktem) → provize `pending`;
  zaplacení zakázky (místo, kde se zapisuje `paid`/zaplacená finální faktura) → `payable`; smazání zakázky → `cancelled`.
- Veřejné: `lib/admin/referrals/public.ts` — ověření kódu pro `/nabidka` (rate limit jako `offer_choose`), stránka partnera podle hashe tokenu.

## 6. Rozhraní

- **Menu:** položka **Partneři** ve skupině s Kontakty (ověř v `lib/admin-nav.ts`, kde jsou obchodní sekce).
- **Partneři:** výpis (jméno, kód, přivedení, zaplaceno, k výplatě), detail partnera (kódy, doporučení, provize, odkaz na stránku partnera,
  Zkopírovat odkaz), **Nový partner** z existujícího kontaktu nebo nového.
- **K výplatě:** pohled s provizemi `payable`, u každé **Vyplaceno** (se Zpět), součet.
- **Kontakt / poptávka / Hovory / cold firma:** pole „Doporučil(a)“ s našeptávačem kódu.
- **Nabídka (veřejná):** „Máte kód od známého?“ → ověří kód, ukáže sníženou cenu u variant, výběr uloží slevu.
- **Dnes:** řádek „N provizí k výplatě“, jen když nějaká je.
- **Stránka partnera** `/partner/<token>`: kód, odkaz, podmínky (D-PV10), tabulka provizí bez jmen.

## 7. Sezení

### PV01 — rozhodnutí, model a výpočty
**Skilly:** `zakaziq-memory`, `grilling` (krátce, jen otázky D-PV3–D-PV8), `zakaziq-workspace-backend`, `web-security-review`.
**Rozsah:** projít D-PV1–D-PV12 s Kryštofem, zapsat R-xxx a upravit tento plán; migrace PV01; `model.ts`, `service.ts` bez háčků do zakázek;
GDPR výmaz a export.
**Testy:** generátor (unikát, bez záměnných znaků), výpočty (procento, pevná, nula, zaokrouhlení, sleva > cena), atribuce první vyhrává
a vyprší, stávající klient není nový, přechody stavů, GDPR; migrace dvakrát.
**Hotovo, když:** testy, `tsc`, `npm test` prošly; R-xxx zapsané.

### PV02 — sekce Partneři a ruční přiřazení kódu
**Skilly:** `zakaziq-memory`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`.
**Rozsah:** menu, výpis a detail partnerů, nový partner, kódy (upravit, vypnout), pole „Doporučil(a)“ u kontaktu, poptávky, Hovorů a cold firmy,
pohled K výplatě (zatím bez háčků, data z testů), řádek na Dnes.
**Testy:** server actions (Zod, `requireAuth`, `Result`), výpis jedním kolem, ruční přiřazení respektuje D-PV7.
**Ověření:** dočasná stránka s vymyšlenými daty 390 a 1280 px.
**Hotovo, když:** testy a build prošly.

### PV03 — kód na nabídce, ve formulářích a u zakázek
**Skilly:** `zakaziq-memory`, `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`.
**Předpoklad:** NZ01 v `main` (zakázka z nabídky).
**Rozsah:** migrace PV03; pole kódu na `/nabidka/<token>` (ověření, sleva v cenách, uložení při výběru, `acceptOfferToProject` počítá s cenou po slevě);
`referralCode` ve `types/web-lead.ts` a v `lib/web-leads.ts` (uložit k poptávce a kontaktu, neplatný kód nic nerozbije); háček vzniku provize
při založení zakázky; zdroj Doporučení (D-PV12); zadání pro repa webů (`?kod=` z adresy do skrytého pole) do `prompty/rozvoj/podklady/`.
**Testy:** neplatný/vypršený/vyčerpaný kód, sleva se nepočítá dvakrát, cena po slevě v zakázce i v záloze, poptávka s kódem → atribuce, poptávka
s cizími klíči dál prochází, rate limit ověření kódu.
**Hotovo, když:** testy a build prošly; zápis do `.claude/security/` (nový veřejný vstup).

### PV04 — životní cyklus provize a stránka partnera
**Skilly:** `zakaziq-memory`, `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `humanize-text-cs`, `web-security-review`.
**Rozsah:** háček zaplacení → `payable` (všechna místa, kde se zakázka stane zaplacenou), storno při smazání a zrušení; Vyplaceno → náklad
(kategorie Provize, `project_id`) + koncept e-mailu partnerovi s potvrzením; stránka `/partner/<token>` (hash tokenu, noindex, bez jmen klientů),
podmínky programu (text ke schválení Kryštofem); upozornění „provize k výplatě“.
**Testy:** zaplacení zálohy nestačí, finální ano; dvojí zaplacení nezdvojí provizi; Vyplaceno + Zpět smaže i náklad; stránka partnera neukáže
cizí data a jména (test nad PGlite); token po deaktivaci partnera 404.
**Hotovo, když:** testy a build prošly; zápis do `.claude/security/` (veřejná stránka s tokenem).

### PV05 — nasazení a ostrý průchod
**Skilly:** `zakaziq-memory`, `web-security-review`, `web-security-audit`.
**Rozsah (se souhlasem Kryštofa):** migrace na produkci, práva `admin_app`, push; průchod: partner z vlastního kontaktu → kód → zkušební nabídka
na vlastní e-mail → kód na stránce nabídky → výběr → zakázka se slevou → Peníze dorazily → provize K výplatě → Vyplaceno → náklad → stránka partnera;
390 a 1280 px; schválený text podmínek nasazený.
**Hotovo, když:** oddíl 10 splněný a zapsaný v oddílu 9.

## 8. Rizika

| Riziko | Pojistka |
|---|---|
| Hádání kódů přes nabídku | rate limit, kód jen sleva (žádná data), krátké kódy jen u aktivních partnerů |
| Dvojí provize (dva partneři, jeden klient) | UNIQUE `contact_id` v atribucích, UNIQUE `project_id` v provizích |
| Provize z nezaplacené zakázky | D-PV6, stav `payable` jen po zaplacení |
| Daně a doklady výplat | D-PV8 `[DOPLNIT]` ověření s účetní před první výplatou |
| GDPR partnera i klienta | stránka partnera bez jmen, výmaz kontaktu zahrne partnera |
| Kód se nedostane z webu (jiné repo) | ruční přiřazení v adminu funguje vždy, weby se dopojí zvlášť |

## 9. Stav sezení

| # | Stav | Datum | Poznámka |
|---|---|---|---|
| plán | hotovo | 2026-12-09 | tento dokument |
| PV01 | nezačato | | |
| PV02 | nezačato | | |
| PV03 | nezačato | | |
| PV04 | nezačato | | |
| PV05 | nezačato | | |

## 10. Hotovo celé, když

- Partner s kódem přivede klienta, ten dostane slevu na nabídce a po zaplacení zakázky má partner provizi K výplatě.
- Vyplaceno zapíše náklad a připraví potvrzení; partner na své stránce vidí stav bez jmen klientů.
- V adminu vidím, kolik program přinesl (zdroj Doporučení) a kolik stál (provize).

## 11. Mimo rozsah

Automatické výplaty (banka, Stripe Connect), víceúrovňové provize, přihlášení partnerů, kódy pro Workspace (SaaS), veřejná registrace partnerů.
