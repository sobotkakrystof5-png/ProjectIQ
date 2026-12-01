# Zbývající funkce a nedostatky — plán dokončení

> Vznikl 2026-11-30 ze seznamu „Funkce, které ještě nejsou postavené". Pokrývá deset oblastí, rozdělených
> do sezení **Z0–Z11**. Každé sezení = jedna konverzace, jde nasadit samo a končí zápisem do paměti.
> Podrobné úkoly auditu zůstávají v [`ukoly-z-auditu.md`](ukoly-z-auditu.md); tady je jen to, kdy a v jakém
> pořadí je uděláme. Stav se odškrtává v oddílu 5.

## 1. Co se staví a v jakém pořadí

| Sezení | Oblast | Proč v tomhle pořadí | Migrace | Blokuje |
|---|---|---|---|---|
| **Z0** | Rozhodnutí (R1–R7 + D-Z1–D-Z8) | Bez nich polovina práce stojí | — | vše níž s odkazem na rozhodnutí |
| **Z1** | Faktury Workspace: údaj o zápisu, EUR u plátce | Faktura, která nesplní § 435 OZ, nesmí jít ven před pilotem | ne | pilot Workspace |
| **Z2** | Klientský prostor: limit pokusů o heslo, víc prostorů | Bezpečnost přihlášení klientů | možná 1 | — |
| **Z3** | GDPR adminu: výmaz a export kontaktu, retence | Žádost o výmaz dnes nemá cestu; data bez lhůty | 1 | — |
| **Z4** | Audit bez rozhodnutí: G2, G3, H2, F5, J2, J3, K2, K3 | Hotové zadání, nic nečeká | ne | — |
| **Z5** | Audit po rozhodnutí: C1/C2 zbytek, D1–D2, E2, E5, I2, J4, R5 | Až po Z0 | ne | — |
| **Z6** | K1: odklad kvůli „Zpět" se zápisem do DB | Ztracené dotazníky a upozornění | 1 | — |
| **Z7** | Potvrzení účasti na schůzce | Další krok R-137 | 1 | — |
| **Z8** | KP25: web venku, dostupnost, upozornění v telefonu | Poslední sezení 3. vlny | 1 | Z0 (D-Z6) |
| **Z9** | Growth OS: e-mail z hovoru, měření ukázky | Práce v repu autopilota | ne (tady) | — |
| **Z10** | RD15 vizuální audit Workspace + zbytek auditu landing | Před pilotem musí aplikace vypadat jako celek | ne | pilot Workspace |
| **Z11** | KP08: uzavřít jako pokryté KP15 a KP24 | Krátké, jen ověření a zápis | ne | — |

Doporučené pořadí: **Z0 → Z1 → Z3 → Z2 → Z4 → Z5 → Z6 → Z7 → Z10 → Z8 → Z9, Z11 kdykoli.**
Z1, Z3 a Z2 jdou první, protože jde o zákon a bezpečnost; Z10 před Z8, protože pilot Workspace potřebuje
uhlazenou aplikaci víc než klientský prostor upozornění v telefonu. Z9 neblokuje nic v tomhle repu.

## 2. Co platí pro všechna sezení

- **Větev:** admin a klientský prostor z `main` (worktree `.claude/worktrees/<název>`), Workspace a landing
  na `workspace`/worktree (B12). Commit po uceleném kroku, na `main` jen se souhlasem.
- **Migrace:** další volné číslo v době sezení (teď poslední 155 → od **156**), vždy `ls migrations`
  na `main` před sloučením. Na produkci jen se souhlasem; PGlite a testovací Neon bez ptaní.
- **Ověření:** `npx tsc --noEmit`, dotčené testy + celá sada, `npm run build`, vzhled na 390 a 1280 px.
  Co nešlo ověřit (přihlášení, naostro), jde do Otevřených problémů, ne do „hotovo".
- **Bezpečnost:** `web-security-review` před commitem, zápis do `.claude/security/`, test oddělení klientů
  nad PGlite u všeho, co sahá na `portal` nebo `ws`.
- **Paměť:** changelog, případně R-xxx a Otevřené problémy smazat/doplnit (`zakaziq-memory`).

---

## 3. Sezení

### Z0 · Rozhodnutí (Kryštof, jedna zpráva)

Odpovědět stačí „ano" nebo číslo varianty. Doporučení je vždy první.

**Z auditu** (podrobně v [`ukoly-z-auditu.md`](ukoly-z-auditu.md) → Rozhodnutí):

| # | Otázka | Doporučení |
|---|---|---|
| R1 | Rychlé „Zaplaceno" = i „Peníze dorazily" + doplatek; odškrtnutí doplatek smaže? | Ano na obojí |
| R2 | Asistent mění e-mail/telefon a „zapamatuj si" až po klepnutí? | Ano |
| R3 | Konzultaci z Hovorů nepřesouvat (hláška), zprávu o změně poslat jako z kalendáře? | Ano |
| R4 | Připomínky konzultací a hovorů do minutové fronty `meeting_reminders`? | Ano |
| R5 | Otočit hesla databází waitlistu v Neonu (dělá Kryštof) | Ano, hned |
| R6 | Rozhodnutí z `memory.md` do `memory/rozhodnuti.md` mimo import, v paměti rejstřík? | Ano |
| R7 | Smazat Gmail SMTP zálohu a `nodemailer`? | Ano, po prvním ověřeném odeslání přes Resend |

**Nová** (k sezením v tomhle plánu):

| # | Otázka | Varianty | Doporučení |
|---|---|---|---|
| D-Z1 | Plátce DPH a faktura v eurech ve Workspace | (a) plátci EUR zakázat, (b) ukládat kurz ČNB a daň tisknout v Kč | **(a)** — cílovka jsou salony (R-168), EUR skoro nikdo nepotřebuje; (b) až na žádost |
| D-Z2 | Výmaz kontaktu v adminu: co se zakázkami a doklady | (a) zakázky anonymizovat jako Workspace (R-054), faktury nechat, (b) smazat všechno kromě faktur | **(a)** — čísla v Podnikání a daních zůstanou |
| D-Z3 | Retence `outreach_leads` a kontaktů od Growth OS | 12 měsíců od posledního snímku / 6 / 24 | **12 měsíců** (DECISIONS #033), firma se souhlasem jen když nemá zakázku |
| D-Z4 | Výmaz a export kontaktu: tlačítko v adminu, nebo skript | (a) tlačítko v kartě kontaktu se Zpět 10 s, (b) skript jako `portal-gdpr.mjs` | **(a)** — žádost přijde e-mailem a má jít vyřídit z telefonu |
| D-Z5 | Potvrzení účasti: kanál | (a) odkaz v pozvánce a v připomínce den předem, (b) navíc odpověď SMS | **(a)** — SMS odpovědi Odorik nepřijímá do aplikace |
| D-Z6 | KP25 upozornění v telefonu: závislost | (a) balíček `web-push`, (b) vlastní podpis VAPID přes `crypto` | **(b)** — bez nové závislosti, kódu je na 150 řádků; jinak (a) s R-xxx |
| D-Z7 | KP25 PageSpeed: klíč Google API | (a) bez klíče (limit), (b) klíč v env | **(b)** `PAGESPEED_API_KEY`, týdně = pár desítek dotazů |
| D-Z8 | Člověk ve dvou klientských prostorech | (a) přepínač prostoru v `/klient`, (b) nechat jeden prostor na e-mail | **(a)** — agentura nebo účetní může pracovat pro dvě firmy |

**Hotovo, když:** odpovědi jsou zapsané jako R-xxx v `memory/memory.md` a v tabulce Rozhodnutí v
`ukoly-z-auditu.md` je u R1–R7 stav.

---

### Z1 · Faktury Workspace: údaj o zápisu a eura u plátce

**Proč:** faktury firem z Workspace nesplní § 435 OZ (chybí údaj o zápisu do rejstříku/evidence), u plátce
v EUR tiskneme daň v eurech, zákon o DPH ji chce v Kč. Admin to má od R-142.

**Kde:** `lib/ws/money/{schema,data}.ts` (profil `ws.accounts.invoice_profile`), Nastavení › Firma a fakturace
(`components/ws/settings/…`), formulář faktury (`currencySchema`), sdílený renderer `lib/invoice-pdf/render.ts`
(pole `registry` už zná), testy `lib/ws/__tests__/ws-money*.test.ts`.

**Kroky:**
1. Do schématu profilu `registry` (text do 300 znaků, `.default('')` kvůli starým profilům), formulář
   s nápovědou „Např. Zapsán v živnostenském rejstříku, Magistrát …".
2. Vystavení faktury bez vyplněného zápisu odmítnout českou hláškou s odkazem do Nastavení (uložení profilu
   bez něj povolit, ať firma neztratí rozpracované údaje; blokuje až vystavení).
3. Renderer: posílat `registry` z Workspace do PDF stejně jako admin.
4. D-Z1 (a): plátce DPH nevybere EUR (formulář i server, Zod `refine`), u existujících konceptů v EUR hláška.
5. Checklist na Dnes (RD13) doplnit o „Údaj o zápisu".

**Testy:** vystavení bez zápisu → chyba; s ním PDF obsahuje text; plátce + EUR → chyba na serveru i při
podvrženém formuláři; neplátce v EUR projde; starý profil bez pole se načte.

**Hotovo, když:** PDF z Workspace má údaj o zápisu, plátce nevystaví fakturu v EUR, otevřené problémy
„Workspace: údaj o zápisu" a „Plátce DPH a faktura v eurech" smazané.

---

### Z2 · Klientský prostor: limit pokusů o heslo a víc prostorů

**Proč:** `signInClient` (`app/klient/actions.ts:43`) jde do Supabase z našeho serveru, takže Supabase
vidí jen IP Vercelu a vlastní limit nepomůže. `portal.member_lookup` vrací první členství, člověk ve dvou
firmách vidí jen jednu.

**Část A — limit pokusů:**
1. Převzít vzor Workspace (`app/w/auth-actions.ts`, limit na IP i na e-mail): heslo 10/15 min na IP,
   5/15 min na e-mail; zapomenuté heslo 3/h na e-mail. Počítadlo přes `hitLimit` (paměťová předbrána + DB).
2. Při překročení obecná hláška „Moc pokusů. Zkuste to za chvíli." (neprozradit, jestli účet existuje).
3. Test: šestý pokus na stejný e-mail z jiné IP → odmítnut; IPv6 ze stejné /64 sdílí limit.

**Část B — víc prostorů (D-Z8 a):**
1. Migrace: `portal.member_lookup` vrátí všechna platná členství (nebo nová `portal.member_spaces`).
2. `lib/portal/context.ts`: vybraný prostor z HttpOnly cookie `klient_prostor` (jen `client_id`), vždy znovu
   ověřený proti členství; bez cookie první podle data. Vzor `ws_byznys` (R-040).
3. Přepínač v hlavičce `components/portal/client-shell.tsx` jen při 2+ prostorech, na telefonu v Profilu.
4. Pozvání (R-161) přestane stejný e-mail držet v jednom prostoru — nový prostor se jen přidá.

**Testy:** člen A+B přepne na B a vidí jen data B; podvržená cookie na cizí prostor → první vlastní prostor;
odebrané členství → přepínač zmizí.

**Hotovo, když:** oba otevřené problémy smazané, DECISIONS (nové číslo) zapsané, `/klient` na 390 a 1280 px.

---

### Z3 · GDPR adminu: výmaz a export kontaktu, retence

**Proč:** admin nemá cestu k výmazu kontaktu (otevřené od AD09), `outreach_leads` a kontakty od Growth OS
leží bez lhůty, předávací dokument (`projects.handover`) nezná retenci.

**Inventura (první krok, zapsat do `docs/admin/AGENTS-ADMIN.md` → GDPR):** kde všude jsou údaje kontaktu —
`contacts`, `client_leads`, `projects` (jméno, e-mail, telefon, `handover`), `calendar_events`
(`invite_to`, `meeting_phone`), `meeting_reminders`, `consultation_slots`, `outreach_leads`, `agent_leads`,
`project_surveys`, `project_memory` (trigger už je), `meeting_notes` (kaskáda), `voice_meetings` (přepis),
`offer_research`, `offer_proposals`, `offer_demos`, `email_deliveries`, `invoices` (zůstávají — doklad).

**Kroky:**
1. Migrace: `public.admin_erase_contact(contact_id)` a `public.admin_export_contact(contact_id)` (jedna
   funkce, rodina sloučených kontaktů podle R-095), podle D-Z2 (a): zakázky anonymizovat („Smazaný klient",
   bez kontaktů a poznámek, částky zůstanou), faktury beze změny, ostatní smazat.
2. Karta kontaktu (D-Z4 a): „Stáhnout údaje" (ZIP s JSON/CSV, vzor `lib/ws/{zip,csv}.ts` zkopírovat
   do `lib/admin/`) a „Smazat na žádost" s potvrzením v řádku (vypíše, co se smaže) a Zpět 10 s přes odklad.
3. Retence (D-Z3): `purge_outreach_retention` — `outreach_leads` 12 měsíců od posledního snímku, kontakt
   `source = 'growth-os'` bez zakázky a bez pohybu taky; volá cron `client-retention`.
4. `purge_client_retention` doplnit o `projects.handover` (3 roky jako R-076).
5. Klientský prostor: když má kontakt člena v `portal`, výmaz zavolá i `portal_erase_member` (R-131).

**Testy (PGlite):** výmaz kontaktu se zakázkou, fakturou, schůzkou a pamětí → faktura beze změny, zakázka
anonymní, součet příjmů za rok sedí na korunu, nikde jeho e-mail (`grep` přes `to_jsonb` všech tabulek);
sloučený kontakt smaže celou rodinu; export obsahuje každou tabulku z inventury; retence nesmaže firmu
se zakázkou.

**Hotovo, když:** tři otevřené problémy (výmaz kontaktu, `outreach_leads` bez retence, kontakty z Growth OS,
předávací dokument) smazané, DECISIONS #033, #051 a #027 doplněné, ochrana údajů (`components/marketing/legal.ts`)
zmiňuje lhůtu u oslovených firem.

---

### Z4 · Audit bez rozhodnutí

Zadání každého bodu je v [`ukoly-z-auditu.md`](ukoly-z-auditu.md). Pořadí podle rizika:

| Bod | Co | Pozor |
|---|---|---|
| K2 (malý) | `lib/portal/{money,overview}.ts` přestanou polykat `42501` | hned, jeden řádek |
| G3 | Uložení zakázky v jedné `adminDb.batch` | testy `admin-zalohy`, `admin-zakazka-jedina-pravda`, `admin-prijem-datum` |
| G2 | Detail zakázky v jedné dávce, strop v `admin-db-rounds.test.ts` | od KP19–KP24 přibyly karty Proces, Obrázky, Dokumenty — změřit znovu |
| H2 | Jedna funkce na peníze (admin + portál), vedoucí nula telefonu ve Workspace | Workspace kopie, ne import |
| F5 | Nahrání PDF faktury na route handler, globální strop server actions 1 MB | **ověřit všechna nahrávání**: KP23 obrázky, KP24 podklady a fotka jdou přes routy, ověřit |
| J2 | Pryč `legacy-peer-deps` | build na Preview, `npm ci` |
| J3 | `BookingModal` bez `react-hook-form` | rezervace na `/p` ručně |
| K3 | `get*` z `'use server'` do `lib/admin/*.ts` | po souborech, test že import funguje |

**Hotovo, když:** tabulka Stav v `ukoly-z-auditu.md` má G, H, J2–J3, K2–K3 a F5 HOTOVO s commitem.

---

### Z5 · Audit po rozhodnutí (po Z0)

| Bod | Rozhodnutí | Co |
|---|---|---|
| R5 | — | Kryštof otočí hesla waitlistu v Neonu, agent ověří, že editor startupu dál ukládá |
| C1/C2 zbytek | R1 | rychlé „Zaplaceno" = Peníze dorazily + doplatek, odškrtnutí doplatek smaže (ledger) |
| D1, D2 | R2 | `update_contact` s e-mailem/telefonem a `remember` → třída `confirm` |
| E2 | R3 | změna času v Hovorech přes `syncMeetingAfterEdit`, konzultace s hláškou |
| E5 | R4 | připomínky konzultací a hovorů do `meeting_reminders`; denní cron jen pojistka |
| I2 | R6 | `memory/rozhodnuti.md`, rejstřík v `memory.md`, `pravidla.md` a `index.md` upravit |
| J4 | R7 | jeden adaptér Resendu v adminu, pryč Gmail, `nodemailer`, env v `.env.example` + připomenout Vercel |

**Hotovo, když:** v `ukoly-z-auditu.md` jsou všechny balíky A–J HOTOVO a otevřený problém „Opravy z auditu"
má jen průchod naživo.

---

### Z6 · K1: odklad kvůli „Zpět" se zápisem do databáze

**Proč:** `after()` + uspání 13–23 s bez zápisu záměru — když funkce skončí, dotazník, upozornění na nízké
hodnocení ani e-mail o etapě neodejdou nikdy.

**Kroky:**
1. Migrace: obecná fronta `admin_deferred` (druh, odkaz, `send_after`, stav, pokusy) — nebo rozšířit
   `meeting_reminders` o další druhy, pokud se to po prvním čtení ukáže čistší (rozhodnout v sezení, zapsat).
2. Místa z auditu K1 (`app/actions.ts`, `portal-actions.ts`, `portal-admin-actions.ts`, `closed-actions.ts`,
   `phases-actions.ts`, `lib/admin/invoice-drafts.ts`, nově i `client-summary` KP21): zapsat záměr, `after()`
   jen zkusí doručit, „Zpět" záměr zruší.
3. Minutový spouštěč (pg_cron, R-137) dožene, co `after()` nestihl.

**Testy:** záměr bez `after()` odejde při dalším běhu spouštěče; „Zpět" před `send_after` → nic neodejde;
dvojí běh → jedno odeslání.

**Hotovo, když:** žádné `after(async () => { await sleep(...) })` bez zápisu záměru (hlídací test nad zdrojákem).

---

### Z7 · Potvrzení účasti na schůzce

**Proč:** R-137 posílá pozvánky a připomínky, ale nevíme, jestli klient přijde. V pozvánce je jen „odpovězte
na e-mail".

**Kroky:**
1. Migrace: `calendar_events.attendance` (`pending`/`confirmed`/`reschedule`), `attendance_at`,
   `attendance_token_hash` (HMAC jako pozvánky do prostoru), `attendance_note` (do 500 znaků).
2. Veřejná stránka `/schuzka/[token]` (vynucená CSP, `noindex`, rezervovat cestu): termín, Meet, „Potvrdit
   účast" a „Potřebuji jiný termín" s krátkou zprávou. Bez přihlášení, limit na token a IP.
3. Odkaz do pozvánky, zprávy o přesunu a připomínky den předem (D-Z5 a); SMS jen „potvrďte v e-mailu".
4. Admin: značka v kalendáři (vedle doručení R-146) — „Potvrdil", „Chce jiný termín", „Nepotvrdil";
   zvonek při „jiný termín" hned a při „nepotvrdil" 3 h před schůzkou („zavolejte mu").
5. Přesun schůzky vrátí stav na `pending` a vydá nový token.

**Testy:** token po přesunu neplatí; cizí token 404; dvojí potvrzení idempotentní; zpráva z formuláře
escapovaná v e-mailu i v adminu (XSS hlídací test).

**Hotovo, když:** otevřený problém „Potvrzení účasti" smazaný, DECISIONS (nové číslo), CSP-LOG pokud
nová cesta mění profil, vzhled stránky na 390 a 1280 px.

---

### Z8 · KP25: po spuštění webu a upozornění v telefonu

Zadání je v [`docs/klientsky-prostor/TRETI-VLNA-FAZE.md`](../docs/klientsky-prostor/TRETI-VLNA-FAZE.md)
oddíl 9; tady jen co k němu přidat:

- **Na začátku:** D-Z6 (VAPID vlastní, nebo `web-push`) a D-Z7 (klíč PageSpeed). Nové env do `.env.example`,
  reference a připomenout Vercel. Service worker `/klient` oddělit od PWA Workspace (`public/sw.js`), kontrola
  CSP (`worker-src`) se zápisem do CSP-LOG.
- **Kontrola dostupnosti** jako SSRF chráněný požadavek — použít stejnou ochranu adres jako snímky KP23.
- **Cron 1× denně** (R-006) + týdenní PageSpeed z téhož běhu, ať nepřibude cron ve `vercel.json`.
- **iPhone:** push jen s webem přidaným na plochu — v Profilu klienta věta, jak na to.
- **Retence a výmaz:** výsledky kontrol a odběry do `portal_export_member`, `portal_erase_member`,
  `purge_client_retention`.

**Hotovo, když:** podmínky z oddílu 9 + řádek KP25 v tabulce stavu `TRETI-VLNA-FAZE.md`.

---

### Z9 · Growth OS (repo autopilota, ne tady)

Zadání už existují, pouští je Kryštof v Claude Code v repu `vizeon-autopilot`:

| Co | Zadání | Ověření v ZakazIQ |
|---|---|---|
| E-mail nadiktovaný v hovoru do `leads.email` | `new - area of zakaziq/prompty/admin/growth-os-email-z-hovoru.md` | firma se souhlasem má e-mail v Kontaktech (R-141) |
| Otevření ukázky a e-mailu (`demos.views`, `emails.opened_at`) | `growth-os-ai-asistent-crm.md` (krok měření) | fronta „otevřel ukázku" v AI asistentovi se naplní |
| Ukázka k nabídce (push + `ZAKAZIQ_DEMO_KEY`) | `growth-os-ukazka-k-nabidce.md` | „Vyžádat ukázku" v Nabídkách vrátí odkaz |

Pozor: ZakazIQ otevření e-mailů nesleduje (R-146, bez pixelu). Měření otevření patří jen ukázkám na
`navrhy.vizeon.cz` (návštěva stránky bez `?od=admin`), ne e-mailům — zadání podle toho upravit.

**Hotovo, když:** tři otevřené problémy Growth OS smazané po ověření na produkčních datech.

---

### Z10 · RD15 a zbytek auditu landing page

**RD15** podle [`new - area of zakaziq/prompty/redesign/RD15-vizual-a-overeni.md`](<../new - area of zakaziq/prompty/redesign/RD15-vizual-a-overeni.md>),
s úpravami od doby, kdy prompt vznikl:
- Workspace je od R-154 na Supabase a na produkci; průchod dělat na Preview s testovací DB, přihlášení heslem.
- Cílovka péče o tělo (R-168): projít Dnes, Kalendář a Zakázky očima salonu — zvážit skrytí Zakázek pro nové
  obory (otevřený problém R-168 bod 4; rozhodnutí do paměti).
- Test „člověk, který aplikaci neviděl" připravit jako tři úkoly pro salon (přidat službu, potvrdit rezervaci,
  vystavit fakturu).

**Landing** (otevřený problém „Landing — zbytek auditu R-078") + R-168 bod 1:
1. Na 390 px úsek Jak to funguje bez prázdných 3 100 px.
2. Ozdoby pryč: tenké a čárkované čáry, stíny v klidu, modrá záře v hero, plovoucí navigace jako pilulka.
3. Typografická škála z 21 velikostí na škálu Dílků, nic pod 13 px; kontrast drobných popisků (otevřený problém).
4. Karty Funkce nestejné (ukázky skutečného rozhraní místo stejných rámečků — paměť „Landing grafika prodává").
5. Texty hero a sekcí na rezervace pro salony (`humanize-text-cs`), fotka až s licencí.

**Hotovo, když:** RD15 v plánu redesignu „hotovo", Lighthouse přístupnost landing ≥ 98, tři otevřené problémy
landing smazané.

---

### Z11 · KP08 uzavřít

KP08 (přílohy od klienta) je pokryté jinými sezeními: obrázky, PDF a hlas v chatu (KP15, D-K18), podklady
z telefonu i Word v Dokumentech (KP24). Zbývá jen:
1. Ověřit, že chybí jen „příloha k požadavku" — požadavky od R-127 žijí v chatu, takže nic.
2. V `docs/klientsky-prostor/PLAN.md` oddíl 6 označit KP08 „nahrazeno KP15 + KP24", smazat prompt
   `KP08-soubory-a-prilohy.md` a řádek v `00-README.md`, otevřený problém KP08 smazat.

---

## 4. Co tenhle plán neřeší

- Spuštění Workspace (Stripe live K1, Cloudflare SP-CF, SP03, SP06) — [`docs/workspace/LAUNCH-PLAN.md`](../docs/workspace/LAUNCH-PLAN.md).
- Průchody naživo za přihlášením (KP18–KP24, Voice, Navrhovač) — Otevřené problémy v `memory/memory.md`.
- ZakazIQ Voice VO09–VO12 — [`docs/admin/VOICE-PLAN.md`](../docs/admin/VOICE-PLAN.md).

## 5. Stav

| Sezení | Stav | Commit | Poznámka |
|---|---|---|---|
| Z0 | HOTOVO | | všechna doporučení přijatá 2026-11-30 (R-171, R-172) |
| Z1 | HOTOVO | `ace8f68` | větev `ws/faktury-zapis`, na produkci ne; checklist na Dnes odpadl (profil nehlídá) |
| Z2 | HOTOVO | `b5aa6ca` | na produkci 2026-12-01 (R-173, DECISIONS #074), bez migrace |
| Z3 | HOTOVO | `633cd07` | na produkci i s migrací 156; JSON místo ZIP, bez „Zpět" |
| Z4 | HOTOVO | `ff5913d`…  | větev `fix/audit-z4`; G2, G3, H2, F5, J2, J3, K2 (malá část), K3 — detail v `ukoly-z-auditu.md` → Stav |
| Z5 | HOTOVO | `afde1b0`, `a0c12c8`, `7065b47`, `246fdae`, `fa64577` | větev `fix/audit-z5`, na `main` 2026-12-01; C1/C2, D1–D2, E2, E5, I2, J4; R5 dělá Kryštof |
| Z6 | HOTOVO | `8fc7289` | fronta `admin_deferred`, migrace 158 (produkce 2026-12-01), DECISIONS #076; sloučené do `fix/audit-z5` |
| Z7 | HOTOVO | `13ad7c0` | `/schuzka/[token]`, migrace 157 (produkce 2026-12-01), R-174, DECISIONS #075; sloučené do `fix/audit-z5` |
| Z8 | TODO | | |
| Z9 | TODO (repo autopilota) | | |
| Z10 | rozpracováno | 2026-12-01 | Na produkci od 2026-12-01 (`91f706c`). Landing hotový: body 1–5 kromě fotky, Lighthouse neměřený. RD15: přihlášený vizuální průchod a opravy hotové, tok poptávka → potvrzení → přesun → hotovo a zaplaceno → razítko → faktura → PDF → platba prošel 2026-12-01 (nález: dvojí příjem za návštěvu s fakturou, čeká na rozhodnutí); zbývá test s člověkem, rychlost (RD15 v plánu redesignu) |
| Z11 | TODO | | |
