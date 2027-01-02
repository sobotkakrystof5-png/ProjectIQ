# Paměť projektu — živý stav

> Co se děje, proč je to takhle a co se stalo. Formát a pravidla zápisu: [`pravidla.md`](pravidla.md). Stručné instrukce: [`../AGENTS.md`](../AGENTS.md); technická fakta: [`../docs/AGENTS-REFERENCE.md`](../docs/AGENTS-REFERENCE.md).
>
> **Poslední aktualizace:** 2027-01-01 · podrobně v Changelogu níž. Dřívější odstavce „Poslední aktualizace / Předchozí"
> jsou v `archiv/2026-11.md` → Dřívější záhlaví paměti. Rozhodnutí v plném znění: [`rozhodnuti.md`](rozhodnuti.md).

---

## 1. Aktuální stav

*Snímek — přepisuje se, nedoplňuje. Předchozí podrobný snímek po sezeních: `archiv/2026-10.md`.*

**ZakazIQ Voice (R-150, od 2026-11-25, větev `admin/zakaziq-voice`):** diktování na Macu přes Fn,
zpracování a statistiky v adminu `/dashboard/voice`. Třináct sezení VO00–VO12, plán
`docs/admin/VOICE-PLAN.md` (stav v oddílu 14), prompty `new - area of zakaziq/prompty/voice/`.
VO00 rozpracované (klíč Groq na produkci od 2026-11-27, chybí nahrávky vlastním hlasem), **VO01, VO02, VO07, VO08 a VO10 hotové 2026-11-26**: migrace 138 v repu
a na testovacím Neonu, `POST /api/public/voice/dictate`, `GET …/config` a `GET …/stats`, čištění Claude s kontrolou
výstupu a denním stropem (milník 2, bez skutečného modelu neověřené), admin s pěti záložkami a karta na Dnes
(milník 3, za přihlášením neověřené), učení z oprav, slovník a nastavení z Macu (VO08, rozbor AI jen s podvrženou
odpovědí).
**VO03 rozpracované 2026-11-26:** kostra aplikace `voice-mac/` (lišta menu, okno Nastavení, Klíčenka, oprávnění,
`make test app install`) je v kódu a testy prochází. Server Voice je od 2026-11-26 na produkci (`b319355`, migrace 138),
takže připojení se zkouší rovnou proti www.zakaziq.cz (Kryštof nechce localhost). Chybí certifikát pro stálý podpis
(do té doby `make -C voice-mac run SIGN_ID=-`) a zkouška klíčem z produkčního adminu (Otevřené problémy). Pak VO04 (Fn a nahrávání),
VO09 (zachycení oprav) navazuje na VO06.
Worktree má vlastní kopii `node_modules` (odkaz Turbopack při buildu odmítl).
**VO04, VO05, VO06 a VO11 v kódu 2026-11-26** (větev `admin/voice-mac`, worktree `.claude/worktrees/voice-mac`,
odbočená z `945ef61`; VO11 dělalo souběžně sezení `zakaziq-e2` na `admin/voice-okno` a je sloučené): klávesa fn,
nahrávání, lišta s dílky, odeslání, vložení, historie a fronta, okno jako Wispr Flow. 80 testů, release bez varování.
**Naostro na Macu nic z toho neběželo.** VO09 (opravy po vložení) dodalo `zakaziq-e2`, sloučené a napojené
(`bb9d822`, 94 testů). Certifikát „ZakazIQ Voice vývoj" v Klíčence už je. Od 2026-11-27 Mac sám nabídne nahrání schůzky, když začne hovor (R-152), naostro neověřeno. Zbývá: nainstalovat a projít naostro
(Otevřené problémy), sloučit `admin/voice-mac` do `admin/zakaziq-voice` a VO12 se souhlasem Kryštofa.

**Tým (R-214, plán 2026-12-23):** prostor `/tym` pro zaměstnance a spolupracovníky a sekce Tým v adminu, plán `docs/admin/TYM-PLAN.md`
(TM01–TM10), prompty `new - area of zakaziq/prompty/tym/`, větev `admin/tym`. Rozhodnutí D-T1–D-T16 potvrzená. **TM01 v kódu 2026-12-23** (worktree `.claude/worktrees/tym`): migrace 195, role `team_app`, admin › Tým, karta Tým u zakázky; migrace a role nikde neaplikované. **TM02 v kódu 2026-12-23**: přihlášení s povinnou ověřovací aplikací, kostra `/tym`, Zakázky a Profil, migrace 196 (neaplikovaná); naostro neprošlo. **TM03 v kódu 2026-12-23**: chat s klientem jménem (`/tym/zpravy`, zvonek `/tym/upozorneni`, jméno, fotka a „VIZEON" u klienta, jméno a „z týmu" v adminu, upozornění po 24 h bez odpovědi), migrace 197 na testovacím Neonu (produkce ne); v prohlížeči s přihlášením neprošlo. **TM04 v kódu 2026-12-24**: úkoly (`/tym/ukoly`, Ke kontrole a Zadat úkol v admin › Tým, detail úkolu, upozornění a denní připomínky termínu), migrace 198 na testovacím Neonu; s přihlášením neprošlo. **TM05 v kódu 2026-12-24**: zápis práce, stopky člověka, hotová práce ke klientovi přes Kryštofa (Ke kontrole › Hotová práce pro klienta), migrace 199 na testovacím Neonu; s přihlášením neprošlo. **TM06 v kódu 2026-12-24**: Tým › Co se děje (živě po 5 s, filtr), detail člověka, karta na Dnes s dnešními zápisy, upozornění člověku po rozhodnutí klienta, migrace 200 na testovacím Neonu; s přihlášením neprošlo. **TM07 v kódu 2026-12-24**: hovory s klienty (`/tym/hovory`, u zakázky, další krok s termínem), Kalendář a Harmonogram v `/tym`, Kryštof vidí hovory u zakázky, v detailu člověka a v Co se děje, migrace 201 na testovacím Neonu; s přihlášením neprošlo. **TM08 z části v kódu 2026-12-24**: Google účet člověka v Profilu, schůzky s klientem z jeho účtu (Naplánovat schůzku u zakázky, Schůzky s klienty v Kalendáři), Kryštofův kalendář je ukáže jen ke čtení, migrace 202 na testovacím Neonu; s přihlášením a se skutečným Googlem neprošlo. Zbývá volno pro klienty člověka a konzultace z `/klient` (D-T14, odloženo do samostatného kroku TM08b: přestavba konzultací R-126/R-177 na produkci). **TM09 v kódu 2026-12-24**: Vaše čísla a Co je nového na Přehledu `/tym`, `/tym/novinky`, admin › Tým › Čísla týmu a čísla v detailu člověka, novinky s publikem Tým, migrace 203 na testovacím Neonu; s přihlášením neprošlo. **TM10 kódová část 2026-12-24**: bezpečnostní kontrola celé oblasti bez nálezu, GDPR výmaz a export kontaktu klienta s daty týmu (migrace 204 na testovacím Neonu), texty pro klienty ke schválení. **Na produkci od 2026-12-24** (`f23089af`, `dpl_4XFj…`, souhlas Kryštofa): migrace 195–204, role `team_app`, `DATABASE_URL_TEAM` a `TEAM_INVITE_PEPPER` ve Vercelu, `admin/tym` rychlým posunutím v `main`. Kryštof 2026-12-24 schválil texty pro klienty (v `/klient/soukromi`), schůzky týmu jen přes Google a anonymizaci člověka 3 roky po odchodu (migrace 205 na produkci i testovacím Neonu od 2026-12-24, kód od `9df4a1c6`). Zbývá: Redirect URL v Supabase a přesměrování v Google Cloud (Kryštof), odstavec na vizeon.cz, ostrý průchod s jedním člověkem. `web-security-audit` po nasazení bez skutečného nálezu (2026-12-24). **TM08b (D-T14) v kódu 2026-12-24** na větvi `admin/tym-volno` (worktree `.claude/worktrees/tym`): volno člověka a konzultace z `/klient` v jeho Googlu; migrace 206 na produkci i testovacím Neonu a kód na produkci od 2026-12-24 (souhlas Kryštofa).

**Rozvoj adminu 2026-12 (plán 2026-12-09):** `docs/admin/ROZVOJ-PLAN.md`, prompty `new - area of zakaziq/prompty/rozvoj/`.
Pět oblastí, 16 sezení: NZ (nabídka → zakázka), RP (ranní přehled), NA (náklady AI), SW (Správa webů), PV (provize). **NZ01 a NZ02 v kódu 2026-12-09**
(R-188, větev `admin/nabidka-zakazka` sloučená do `main`), **na produkci od 2026-12-09 (`da5a388`, migrace 174)**; zbývá ostrý průchod (Otevřené problémy). **RP01 v kódu 2026-12-10** (R-190,
větev `admin/ranni-prehled`, worktree `.claude/worktrees/ranni-prehled`): ranní e-mail a blok na Dnes; migrace 176 na produkci od 2026-12-10. **RP02 v kódu 2026-12-10** (R-191): podklady ke schůzce v panelu,
na stránce a e-mailem hodinu předem. **Obojí na produkci od 2026-12-10 (`c93e696`, migrace 176 a 177)**; chybí jen pg_cron v Supabase (Otevřené problémy). **NA01 v kódu 2026-12-10** (R-202, větev `admin/naklady-ai`,
worktree `.claude/worktrees/naklady-ai`): nahrání dokladů, čtení AI, Ke kontrole, řádek na Dnes; **v `main` a migrace 179 na produkci od 2026-12-18**. **NA02 v `main` od 2026-12-24**: doklad z e-mailu přes n8n (chybí `COSTS_API_KEY` a n8n), export za rok, retence; bez migrace. **SW01 v kódu 2026-12-21** (R-210, větev `admin/sprava-webu`, worktree `.claude/worktrees/sprava-webu`): Správa v menu, výpis, detail, deník prací, roční
nebo měsíční pravidelná faktura, web z nabídky se správou; migrace 192 neaplikovaná, za přihlášením neověřené. **SW02 v kódu 2026-12-21** (R-211): hlídání dostupnosti každých 15 min, výpadek po 2 neúspěších se zvonkem a SMS, SSL a doména denně, migrace 193 neaplikovaná, pg_cron neregistrovaný. **SW03 v kódu 2026-12-21** (R-212): PageSpeed jednou týdně, grafy dostupnosti 30/90 dní a PageSpeed 12 týdnů, poptávky z webu v detailu; bez migrace. **SW04 v kódu 2026-12-22** (R-213): měsíční zpráva jako koncept, Poslat se Zpět, odkaz `/zprava/<token>`, `/klient/sprava`. **SW01–SW04 na produkci od 2026-12-22 (`29cd2ac`)** i s migracemi 192–194 a úlohou pg_cron `zakaziq-sprava-kontrola`; chybí `PAGESPEED_API_KEY` a ostrý průchod (Otevřené problémy). Čísla přečíslovaná kvůli WhatsAppu (`admin/whatsapp-api` drží R-208, R-209 a migraci 191): Správa je R-210, R-211 a migrace 192, 193.
PV nezačaté; rozhodnutí potvrdí Kryštof v prvním sezení oblasti.

**Smlouvy (R-205, plán 2026-12-20):** `docs/admin/SMLOUVY-PLAN.md`, sezení SM01–SM07, větev `admin/smlouvy` (worktree `.claude/worktrees/smlouvy`).
SM01: migrace 190 (přečíslovaná z 188 kvůli `admin/reklamy`), Pravidla nadiktovaná 2026-12-21 a úplná, vzorové smlouvy uložené a šablony podle nich doplněné (verze 3). SM02–SM07 v kódu 2026-12-21 (stav v plánu, oddíl 9), za přihlášením nic neověřené; čeká ostrý průchod. Migrace 190 na produkci 2026-12-21 v aktuální verzi (`9424765a`, se SM07 a REVOKE), kód na produkci od `09b48d9`.
**Reklamy z Mety (R-206, od 2026-12-20, větev `admin/reklamy`, worktree `.claude/worktrees/reklamy`):** plán `docs/admin/REKLAMY-PLAN.md`
(RK01–RK07). **RK01 a RK02 v kódu 2026-12-20**: Přehled s čísly z CRM, Kampaně, Reklamy (galerie se značkami) a Leady
(přiřazení ke kampani) nad ukázkovým zdrojem, migrace 188 na testovacím Neonu (produkce ne). **RK03 v kódu 2026-12-20**
(Deník, poznatky, upozornění, cíle v Nastavení, odznak a karta na Dnes; větev `admin/reklamy-rk03` sloučená 2026-12-20 v RK06).
**RK05 v kódu 2026-12-20** (Marketing API, Nastavení › Účty, hodinová synchronizace, útrata do Nákladů, náhledy přes vlastní server,
bez migrace); čeká na token systémového uživatele Mety (plán oddíl 17). **RK04 v kódu 2026-12-20** (Rozbory: podklady pro Claude,
Vložit rozbor, doporučení se Zpět, routy a skill pro týdenní cloudovou úlohu, bez migrace; úloha čeká na klíč, plán oddíl 18).
**RK06 v kódu 2026-12-21** (leady z formulářů Mety webhookem i hodinovou pojistkou do Kontaktů a Hovorů, značky z odkazu
v poptávkách z webu, Odkud se berou leady v Nastavení, Reklama na kartě kontaktu, výmaz a export; bez migrace; čeká na `leads_retrieval`,
webhook a formulář vizeon.cz, plán oddíl 19). **RK07 v kódu 2026-12-21** (účet klienta u zakázky, pohled Klienti s měsíční zprávou,
část Reklamy v detailu projektu v `/klient`, připomínka na Dnes, Conversions API vypnuté do zapnutí v Nastavení; migrace 189 neaplikovaná,
plán oddíl 20 a 21). **Plán RK01–RK07 je v kódu celý**, větev `admin/reklamy` sloučená do `main` 2026-12-21 (přečíslováno: R-206,
DECISIONS #097–#100; Smlouvy mají R-205, #096 a migraci 190). Na produkci nic, migrace 188 a 189 neaplikované.

**Efektivita — deník a úkolníček (R-189, od 2026-12-09):** plán `docs/admin/EFEKTIVITA-PLAN.md` (EF01–EF04), v `main`
od 2026-12-18. EF01 v kódu 2026-12-09: `/dashboard/efektivita` (Dnes a Plánovat
zítřek), menu Osobní, karta na Dnes, migrace 175 (na produkci od 2026-12-10, testovací Neon ne). Dál EF02 (fotka a přepis cloudovou úlohou), EF03 (e-mail 7:00
a připomínka 20:00), EF04 (Přehled a archiv).

**Cold calling (R-179, od 2026-12-04):** plán `docs/admin/COLDCALLING-PLAN.md`, prompty
`new - area of zakaziq/prompty/cold-calling/` (CC01–CC06), větev `admin/cold-calling` (worktree `.claude/worktrees/cold-calling`).
CC01 a CC02 v kódu 2026-12-04: migrace 165, import seznamů z CSV nebo Excelu, volací režim (fronta, výsledek jedním klikem,
Zpět, termín, Vzdát) a Firmy s panelem a ARES. CC04 v kódu 2026-12-04: Přehled jako výchozí pohled (čísla, trychtýř, obory
se značkou, kdy volat, vývoj, seznamy, volající). CC03 v kódu 2026-12-04: Schůzka z volacího režimu přes formulář schůzky
(kontext `cold`), Warm do Hovorů a Kontaktů, háčky ve službě schůzek, Proběhla?, klient z převodu na zakázku. CC05 v kódu
2026-12-04: jednotné obory (vestavěné páry péče o tělo + Importy › Stejné obory, migrace 166), srovnání s AI asistentem
v Přehledu, karta na Dnes. CC06 rozpracované 2026-12-05: GDPR hotové v kódu (R-180, migrace 167 — výmaz a export kontaktu
zahrnou cold calling, retence v cronu `client-retention`, souhrn smazaných firem v Přehledu). Migrace 165–167 na produkci
od 2026-12-05 (běhoun s připojením vlastníka, v evidenci; ověřeno čtením včetně práv `admin_app`); za přihlášením nic neověřené.
Na produkci od 2026-12-05 (`e34ab51`, `dpl_B6vC…`). Zbývá průchod naostro za přihlášením.
CC07–CC09 v kódu 2026-12-08 (R-184, větev `admin/cold-vykon`, worktree `.claude/worktrees/cold-vykon`): výkon v Přehledu,
denní cíl 30, pruh a oslavy ve volacím režimu, karta na Dnes; migrace 171 na produkci od 2026-12-08 (testovací Neon ne).
CC07–CC09, Historie (R-185) a smazání firmy (R-186) pushnuté na `main` 2026-12-08, za přihlášením neověřené.
Historie (R-185) v kódu 2026-12-08 na větvi `admin/cold-historie` (nad `admin/cold-vykon`, týž worktree): složky po dnech
volání → seznamy → hovory, proklik na hovor s poznámkou a Zavolat znovu; bez migrace, za přihlášením neověřené.
Smazání firmy natrvalo z panelu (R-186) v kódu 2026-12-08 na téže větvi; bez migrace, v prohlížeči neověřené.
Otázky k dalšímu rozvoji v plánu, oddíl 13.
**Úpravy sekce R-192 v kódu 2026-12-12** (větev `admin/cold-upravy`, worktree `.claude/worktrees/cold-upravy`): Zvedl / Nezvedl jako první krok,
čísla jen ze zvednutých hovorů, rychlá schůzka v kartě, údaje firma ↔ kontakt ↔ Hovory oběma směry, obor pro celý seznam; panel firmy zapisuje výsledek jako hovor
(počítá se do čísel), Zrušit Nevolat. **Na produkci od 2026-12-12 (`1eee860`)** i s migrací 181 (jen data); za přihlášením neověřené.

**Jednotné schůzky s Google Meet (R-177, od 2026-12-01):** plán `docs/admin/SCHUZKY-PLAN.md`, prompty
`new - area of zakaziq/prompty/schuzky/` (SC01–SC06), větev `admin/schuzky-jednotne` (worktree `.claude/worktrees/schuzky-jednotne`).
SC01–SC05 hotové 2026-12-01 a 2026-12-02: hosté (`meeting_guests`), služba `lib/admin/meetings/`, jeden formulář `MeetingForm`,
panel schůzky všude, sekce Schůzky (Nadcházející, Kalendář, Proběhlé), konzultace z prostoru jako schůzka, staré cesty smazané,
Dnes bez duplicit, hlídací test `admin-schuzky-guard`. **Na produkci od 2026-12-03** (`0a9bcca`, `dpl_35ps…`) i s migracemi 162
a 163 a právy `admin_app`. Zbývá ostrý průchod SC06 (Otevřené problémy) a `web-security-audit`.

**Rozpracováno — navrhovač nabídek (R-147, od 2026-11-25):** plán `docs/admin/NABIDKY-PLAN.md`, větev
`admin/navrhovac-nabidek` (worktree `.claude/worktrees/navrhovac-nabidek`). N0 hotové (cenová pravidla
v oddílu 5, pásma 5.3, shoda s Kryštofem 2026-11-25). **N1:** karta „Rozbor firmy" u kontaktu; první verze
na Managed Agents byla na produkci (`7380078`, migrace 136), nikdy se nespustila. **Přestavěno na cloudovou
úlohu Claude Code na předplatném (R-149, 2026-11-26):** fronta, API trigger, dva vstupy `/api/public/rozbory`,
skill `zakaziq-rozbor-firmy`, migrace 137. Na produkci od 2026-11-26, **zkouška na 5 firmách 2026-11-28 prošla**
(plán oddíl 11.1); zbývá karta na 390 a 1280 px. **N2–N4 na produkci od 2026-11-27 (`afe75fc`, R-155, migrace 142):** návrh nabídky,
stránka `/nabidka/<token>`, výsledek a vyhodnocení. **N3 doplněné 2026-11-28** (větev `admin/nabidky-n3`):
podobné nabídky u konceptu a úspěšnost podle podílu z hodnoty. **R-157 na produkci 2026-11-28** (pásmo podle
přínosu za měsíc). **N4 na produkci od 2026-11-28 (R-158, `159b8de`):** rozbor se spouští sám
(souhlas firmy, poptávka z webu) a vstupy nabídky ze schůzky ve Voice. **R-160 na produkci od 2026-11-28 (`6c66642`, migrace 145):** firma se zadá v Nabídkách, ukázka webu od Growth OS,
odeslání nabídky, ukázky nebo obojího jedním kliknutím, rozbor ceny jen pro Kryštofa; čeká strana Growth OS. Dál: první
skutečná nabídka (Otevřené problémy) a první měsíční vyhodnocení, až nabídky poběží měsíc.

**Opravy z auditu (od 2026-11-24):** pracovní seznam `plans/ukoly-z-auditu.md`, plán dokončení `plans/zbyvajici-funkce.md`.
Na produkci od 2026-11-25 (`718e985`) A1–A3, B1, C0–C3, E1, E3, E4, E6, E7, F1–F4, G1, H1, I1, J1. **Z4–Z7 hotové 2026-12-01
na větvi `fix/audit-z5`** (worktree `.claude/worktrees/audit-z5`, v ní sloučené `fix/audit-z4`, `admin/fronta-odkladu`
a `admin/schuzka-ucast`): zbytek auditu, fronta odkladu `admin_deferred` (migrace 158) a potvrzení účasti `/schuzka/[token]`
(migrace 157, R-174). **Na produkci od 2026-12-01 (`69984ce`, `dpl_EwZo…`)** i s migracemi 157 a 158; za přihlášením neověřeno.
Zbývá R5 (heslo databáze waitlistu otočí Kryštof). Další sezení podle plánu: Z10, Z8, Z9, Z11.

**Admin konzole (produkce):** `/dashboard` a portál `/p/[token]`; deploy z `main`, produkce běží od 2026-11-14 na **`8210f04`** (celá modernizace AD00–AD18 + klientský prostor + Workspace + landing). `/alteno` a `/hub` zanikly a přesměrovávají (R-087, R-088). Popis: `docs/admin/AGENTS-ADMIN.md`. Ověřeno po nasazení (veřejně, bez přihlášení): `/` 200 (landing), `/login` 200, `/h/<token>` 404 (tj. **102 i 106 na produkci jsou**), `/p/<token>` 404, `/dashboard` 307 na `/login`, cron 401, veřejná API 405 na GET, `/w/prihlaseni` a `/klient/prihlaseni` 200. **Za přihlášením okem nikdo nic neviděl.**

**Přihlášení do adminu (R-105, od 2026-11-15, větev `admin/supabase-auth`):** vede **Supabase
Auth** (projekt `zakaziq`, eu-central-1) — e-mail, heslo a TOTP; zapnutí druhého faktoru je
v `/dashboard/profil` → Přihlášení. Dovnitř projde jen session s e-mailem `ADMIN_EMAIL`
(R-001), zapsaný faktor **nelze přeskočit** a zámek na IP po pěti pokusech zůstal. Data se
nepřesouvají: zůstávají v Neonu (R-002), Supabase drží jen `auth.*`. **Na produkci je od 2026-11-15**
a naživo přihlášení zatím nikdo neprošel. **Na produkci od 2026-11-15 (`307ef15`).** Technický popis: `.claude/security/STATE.md`
→ Aplikace, rizika DECISIONS #029.

**Modernizace adminu (R-081–R-104) — hotová 2026-11-14.** Všech devatenáct sezení
**AD00–AD18** je v kódu; větev `admin/modernizace` je sloučená do `main`.
Od 2026-11-14 je **celá na produkci** (`8210f04`). Co která fáze udělala
a s jakými odchylkami, je v `docs/admin/MODERNIZACE-ADMIN-PLAN.md` → sekce 6 (stav) a 11
(měření); jak se admin chová a kam se co píše, v `docs/admin/AGENTS-ADMIN.md`. Rozhodnutí
jsou R-081 až R-104 níž.

Z AD18: **stará vizuální vrstva nezbyla.** Strop zakázaných tříd je **nula** u všech skupin
(jediná výjimka je `@apply border-border` v základní vrstvě `app/globals.css`); zmizely
`.brand-gradient`, paleta `brand` z `tailwind.config.ts`, gradienty `from-violet-*`
a **emoji v rozhraní** (ikony konzultantů a popisky v kalkulačce startupu → Lucide).
Test `components/admin/__tests__/admin-classes.test.ts` od teď hlídá návrat staré třídy,
ručně psaný modál i emoji — a měří **jen admin**: `components/{ws,marketing,ui}` z rozsahu
vypadly, protože `bg-white` v nich je bílá na tmavém, ne nepřepsaná karta (pathspec
`components/*.tsx` je v gitu rekurzivní, což si nikdo od AD04 nevšiml).
**Modální okno se nekreslí ručně**: sedm vlastních vrstev `fixed inset-0` (rezervace
z portálu, přidání i detail události, konzultace, faktura, zpráva kontaktu, asistent) plus
spodní nabídka a ⌘K jede na `components/ui/{dialog,sheet}.tsx`. Focus drží uvnitř, `Escape`
zavírá, okolí má `aria-hidden` včetně `<main>` a `body` je zamčené proti rolování;
`aria-modal` Radix záměrně nenastavuje. Celé repo má **viditelný focus** (`:focus-visible`,
obrys 2 px `navy-700`) a **`prefers-reduced-motion`** — dosud platilo jen uvnitř
`data-app="ws"`, takže admin animoval i tomu, kdo si pohyb vypnul. Drobné popisky mají plný
kontrast (6,6:1 místo ~3,3:1), plochy akcí 44 px i v přihlášení, editoru novinek a u pozvání
klienta, a kořenový layout má konečně ikonu, takže **konzole je čistá** (404 na `/favicon.ico`
byl otevřený problém od AD12).
**Ověřeno v prohlížeči** (headless Chrome s podepsanou session, 390 / 768 / 1280 / 1440 px):
Profil, Projekty, Startup, Oznámení, Kontakty, Novinky, Klienti a `/login` — nikde vodorovné
přetečení, nikde plocha pod 44 px, konzole bez chyby. Průchod klávesnicí: první zastávka je
„Přeskočit na obsah", žádný z dvaceti kroků není bez viditelného prstence. Tři modály
(⌘K, přidání události, faktura) i spodní nabídka na 390 px: focus trap drží, `Escape` zavírá.
S `prefers-reduced-motion: reduce` neběží jediná animace. **Co ověřit nešlo:**
`/dashboard/profil` padá na `column "company" does not exist` — testovací Neon nemá migraci 106,
takže se vykreslila jen kostra, ne obsah. Odchylky: **R-104**.

**Klientský prostor (R-070–R-073), stav po sezení 2026-11-01:** kód KP01–KP07 a KP09 (úroveň 2) je commitnutý (`41c6873`) a od 2026-11-14 na produkci (`8210f04`). Migrace 092–096 jsou **aplikované na produkčním Neonu** (projekt `projectiq`, ověřeno čtecím dotazem), role `portal_app` je tam vytvořená (`scripts/portal-create-role.js`, kontrola skriptu prošla: bez BYPASSRLS, bez přístupu do `public`). Ve Vercelu nastaveno: `DATABASE_URL_PORTAL` (jen Production; Preview míří na testovací DB bez schématu `portal`), `PORTAL_INVITE_PEPPER`, `AGENT_KEY_PEPPER`, `OPENAI_API_KEY`, `OPENAI_TRANSCRIBE_MODEL=gpt-4o-mini-transcribe`, `CLIENT_REQUEST_AI_MODEL=claude-haiku-5-5` (poslední tři Production i Preview). Preview https://project-iq-git-ws-redesign-app-sobotkakrystof5-pngs-projects.vercel.app vrací 200 na `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni`. Ověřeno testy (PGlite oddělení klientů, nav, Dnes, hlášení, aktivita, CSP) a `tsc`/`build:check`; **v prohlížeči nic z toho ověřeno není** (admin lokálně nemá data, přihlášení Clerku na `/klient` nikdo neprošel). Zbývá KP08 (soubory, odloženo), KP10 (audit, GDPR, pilot) a úroveň 3 předání. **Druhá vlna (R-121–R-131) je od 2026-11-21 na produkci** (`fa79603`): KP11 přihlášení přes Supabase a pozvání jedním klikem, KP12 služby a etapy (R-124), KP13 peníze a faktury (R-125), KP14 konzultace z volna (R-126), KP15 chat a rozvržení jako Slack (R-127), KP16 přehled klienta (R-128), KP17 poptávky z webu klienta (R-129, R-130) a KP10 audit a GDPR (R-131). Migrace 113 a 121–127 a práva `portal_app` jsou na produkčním Neonu od 2026-11-20 (Neon MCP, ověřeno md5 těl funkcí, RLS a práva; evidence v `public.schema_migrations`). Supabase je nastavený 2026-11-21 (HTTPS hook, SMTP přes Resend, šablona hesla, bucket `chat-prilohy`), živý audit 0 chyb, oddělení dvou firem ověřené na produkční DB. Naostro prošla jen pozvánka → heslo → e-mail s obnovou hesla. **Zbývá:** pilot s jedním klientem (KP10 krok 7, `docs/klientsky-prostor/PILOT.md`), před ním druhý faktor u adminu (kritérium 5), průchod KP12–KP17 naživo, DPA Neonu, Googlu a OpenAI a souhlas Kryštofa s textem `/klient/soukromi`. Mimo to KP08 (odloženo) a úroveň 3 předání (KP09). Stav sezení: `docs/klientsky-prostor/PLAN.md` sekce 6 a 11.1.

**Workspace + landing:** všechna sezení S00–S18 a redesign RD01–RD14, RD16 jsou v kódu (RD15: přihlášený vizuální průchod, opravy a tok poptávka → faktura hotové v Z10 2026-12-01, zbývá test s člověkem a rychlost). Plán rozsahu `docs/workspace/PLAN.md`, redesign `docs/workspace/REDESIGN-APP-PLAN.md`, technika `docs/AGENTS-REFERENCE.md` část B, spuštění `docs/workspace/LAUNCH.md`. Na produkci od 2026-11-28, registrace zavřená (viz Spuštění níž); vzhled Z10 od 2026-12-01.

**Landing R-068:** vrácena interaktivní mřížka v hero, zploštěny dekorativní rámečky, přichycené scény omezeny na široké obrazovky a animace respektují reduced motion. Typová kontrola a náhledy 390/768/1440 px hotové; testy/build neprovedeny.

**Databáze (R-200, od 2026-12-17):** produkce běží v **Supabase** (projekt `zakaziq`, eu-central-1, Postgres 17), aplikace přes pooler 6543 rolemi `admin_app`, `ws_app`, `portal_app`, ovladač `pg` (`lib/pg/client.ts`). Migrace teď jen připojením `postgres` přes session pooler 5432 (`DATABASE_URL_OWNER`). Neon `Projectiq` (jen pro čtení) má vyčerpaný limit výpočtu a do 2027-01-01 nejde ani číst, návrat na Neon proto není; jediný zdroj obnovy je noční záloha. Noční šifrovaná záloha se zkušební obnovou v soukromém repu `zakaziq-zalohy` (R-201). Testovací Neon `ZakazIQ RD test` dál slouží `.env.local` (bez admin tabulek). Postup přesunu: `docs/SUPABASE-DB-PLAN.md`.

**Preview `ws/redesign-app`:** https://project-iq-git-ws-redesign-app-sobotkakrystof5-pngs-projects.vercel.app — testovací DB, vlastní `NEXT_PUBLIC_APP_URL`. Testovací účet `rdtest+clerk_test@example.com` (Clerk testovací kód), byznys `testovaci-salon` (kadeřnictví, ukázková data ze seedu, zapnuté Faktury, fiktivní dodavatel), předplatné `trialing` do 2026-11-14 ve Stripe sandboxu. Ověřeno s přihlášením 2026-10-31: Dnes, Kalendář, Poptávky, Zákazníci, Nastavení › Firma, vystavení faktury a PDF s QR (200, 1 strana), export ZIP, výmaz zákazníka; telefonní rozvržení (614 px). Vzhled PDF okem neověřen.

**Externí služby (ověřeno 2026-11-03):** Clerk: produkční instance `zakaziq.cz` má DNS, SSL i poštu hotové (`clerk deploy status` = `oauth_pending`); chybí vlastní Google OAuth klient, webhook, `force_organization_selection=false` v produkci (neověřeno) a produkční klíče ve Vercelu, aplikace dál běží na dev instanci. Resend: doména ověřená, `WS_EMAIL_FROM` a `RESEND_WEBHOOK_SECRET` ve Vercel Production, webhook vypnutý do nasazení; doručení zatím nikdo nezkusil. Stripe jen sandbox, live mód a produkční webhook chybí. DNS u WEDOS: 5 CNAME Clerku a `_dmarc` (`p=none`, bez `rua`) existují, chybí CAA (už jde přidat, certifikáty Clerku jsou vydané) a SPF apexu.

**Nasazení AD00–AD13 na produkci — hotovo 2026-11-13.** Dohodnuté pořadí bylo: Kryštof pustí
migrace, pak dá vědět a agent udělá merge + push. Proběhlo takhle:

1. **Migrace pustil Kryštof** (aditivní 103, 104, 105, 107, 108, 109 před deployem, nekompatibilní
   102 po něm; 106 už na produkci byla z incidentu 2026-11-12). Jeho slovy „všechno nasazené na
   produkci". Agent produkční připojení nemá, takže **ověřil jen to, na co dosáhne zvenku**:
   `/h/<token>` vrací 404, a ta stránka čte `survey_token` (106) i `lead_pending` (102) — kdyby
   některý sloupec chyběl, vrátí 500. Zbytek stojí na Kryštofově slovu (viz Otevřené problémy).
   Běhoun pro příště: `vercel env pull .env.production.local --environment=production` +
   `node scripts/apply-migration.js <soubor> --env .env.production.local`.
2. **Merge `admin/modernizace` → `main`** byl fast-forward (`d948400` → `7a15ad2`) a push proběhl.
3. **První produkční build spadl** — Turbopack, 12 chyb typu
   `Module not found: Can't resolve '@vercel/turbopack-next/internal/font/google/font'`
   z `next/font/google` (`lib/ws/fonts.ts`). Lokální build téhož commitu přitom procházel; log
   začínal větou „Restored build cache from previous deployment". **Druhý deploy bez cache prošel**
   (log: „Skipping build cache, deployment was triggered without cache"), bez jediné změny v kódu.
4. **Po deployi** zbývají doprovodné kroky, které nikdo neodškrtl: kontrola
   `SELECT … WHERE lead_pending` z hlavičky 102, `WARNING` o nevytvořeném indexu u 109
   a `node scripts/admin-contacts-backfill.mjs` po 104.

Migrace 100 a 101 (`DROP TABLE`, R-089) v tomhle pořadí **nebyly**; později 100 doložily chyby
v runtime logu a 101 potvrdil Kryštof (Otevřené problémy). Skript na export odešel 2026-11-24.

**Nasazení AD14–AD18 na produkci — hotovo 2026-11-14.** Stejné pořadí jako předtím:
1. **Migrace 110, 111 a 112 pustil Kryštof** (všechny aditivní, takže směly jít před deployem).
   Jeho slovy „migrace jsou na produkci". **Zvenku to prokázat nejde** — `ai_suggestions`,
   `project_memory` ani nové sloupce dotazníku a předání nečte žádná veřejná routa; `/h/<token>`
   dokazuje jen 102 a 106. První skutečná zkouška je denní cron `send-reminders` nebo otevření
   adminu. Kontrola na jedno zavolání: `node scripts/admin-stav-produkce.mjs --env .env.production.local`
   (jen čte; agent na produkční připojení nedosáhne), nebo tytéž dotazy jako SQL do konzole Neonu.
2. **Merge `admin/modernizace` → `main`** byl fast-forward (`d58e561` → `8210f04`), push proběhl.
3. **Build prošel na první pokus** (`dpl_H6NV…`, 135 s, region `fra1`, aliasy včetně
   `www.zakaziq.cz`) — potíž s obnovenou cache z 2026-11-13 se neopakovala.
4. **Ověřeno po nasazení** (veřejně, bez přihlášení): `/` 200, `/login` 200, `/podminky`
   a `/ochrana-udaju` 200, `/h/<token>` i `/p/<token>` 404, `/dashboard` a `/dashboard/profil`
   307 na `/login`, cron 401, `/api/public/leads` i `/api/ai-assistant` 405 na GET,
   `/w/prihlaseni` a `/klient/prihlaseni` 200, `robots.txt` a `sitemap.xml` 200,
   **`/ikony/ikona.svg` 200** (nová ikona z AD18). **Za přihlášením okem nikdo nic neviděl.**

**Další krok — ověřit admin na produkci.** Modernizace je nasazená, ale **nikdo ji neviděl
na skutečných datech za přihlášením**. Konkrétně zbývá:
1. **Doprovodné kroky po migracích**, které nikdo neodškrtl ani z 13., ani ze 14. listopadu:
   `node scripts/admin-contacts-backfill.mjs` (bez něj jsou Kontakty prázdné), kontrola
   `lead_pending` z hlavičky 102 a `WARNING` o duplicitních příjmech u 109. Stav ukáže
   `node scripts/admin-stav-produkce.mjs --env .env.production.local` (jen čte) — pouští Kryštof.
2. **Průchod přihlášeným adminem na produkci.** Teprve tam jde ověřit, co testovací Neon
   neumí (nemá 106): `/dashboard/profil`, Finance › Podnikání, skutečný detail zakázky,
   a dál asistent, paměť projektu, dotazník a AI leady naživo včetně prvního skutečného
   dotazu na model. Agent to umí projít headless Chromem, ale potřebuje přihlášení
   k produkci — **zeptat se Kryštofa**, je to ostrá databáze.
3. **p75 per route z produkce** (Vercel runtime logy / Observability) — plán, sekce 11, má
   u p75 pořád „Nic". Poprvé to jde změřit.

**Spuštění Workspace do ostrého provozu (od 2026-11-28):** plán `docs/workspace/LAUNCH-PLAN.md`,
seznam `LAUNCH.md`, Kryštofovy kroky `LAUNCH-RUCNI-KROKY.md`, prompty `new - area of zakaziq/prompty/spusteni/`.
Workspace je na produkci, ale prodat ho nejde: registrace zavřená (`WS_SIGNUP_OPEN = false`), Stripe jen sandbox
(produkční `STRIPE_*` z 2026-10-10), zkušební doba všem 14 dní, Vercel Hobby, Neon Free (obnova 6 h), DNS bez SPF,
CAA a DNSSEC, Supabase bez Redirect URL a šablony kódu pro `/w`, žádné hlídání chyb, ostrý průchod nikdo neudělal.
**Spuštění: hotovo SP01, SP02, SP04, SP05, na produkci od 2026-11-28 (`b9d3c75`, migrace 147 a 148); SP07 v kódu a na produkci od 2026-12-03 (`9ec67db`, migrace 164), chybí test s člověkem; SP03 odložené.** Rozhodnutí R-163–R-165: pilot 30 dní, Hobby a pilot až po přesunu na Cloudflare (SP-CF), Neon Free, `admin_app` před pilotem. **Další krok:** projít přihlášený admin na roli `admin_app`, Kryštof pustí WAF, SP03 s přihlášeným Stripe CLI, SP-CF; Kryštof K0 (IBAN) a K1 (Stripe live).
Migrace 097–099 jsou na produkci (ověřeno čtením 2026-11-28), Clerk odešel (R-154).

**Prostředí agentů:** `AGENTS.md` + `docs/AGENTS-REFERENCE.md` (R-047), skilly a bezpečnost synchronizované do `.agents/` (R-046, `docs/CODEX.md`); řemeslné skilly třetích stran jsou uživatelské mimo repo, dostupnost ověřuj (R-080).

---

## 2. Rozhodnutí — rejstřík

*Celé znění (proč, důsledek, nahrazení) je v [`rozhodnuti.md`](rozhodnuti.md) — čti ho, než sáhneš na to, co rozhodnutí upravuje. Nové rozhodnutí: plný zápis tam, jeden řádek sem.*

- **R-001** · Osobní nástroj s jedním adminem (2026-06-14)
- **R-002** · Neon místo Supabase (2026-06-14) · nahrazeno R-200
- **R-003** · Rebrand ProjectIQ → ZakazIQ (2026-06-15)
- **R-004** · Emaily přes Gmail SMTP, ne Resend (2026-06-15)
- **R-005** · Kolize termínů řeší databáze (2026-06-15, rozšířeno migracemi 043/044)
- **R-006** · Crony maximálně 1× denně (2026-06-25)
- **R-007** · Projekty patří do Hubu, ne do VIZEON dashboardu (2026-06-23)
- **R-008** · Dva byznysy nad jedním datovým modelem (2026-08-14)
- **R-009** · VIZEON má vlastní emailovou schránku (2026-08-18)
- **R-010** · Kalendář a Hovory jsou párově propojené (2026-09-03)
- **R-011** · Finance, faktury a daně (2026-09-11)
- **R-012** · Evidence faktur napříč byznysy ve VIZEONu (2026-09-18)
- **R-013** · Paměťový systém projektu (2026-10-08)
- **R-014** · ZakazIQ Workspace jako SaaS ve stejném repu (2026-10-08)
- **R-015** · Git podle oblasti (2026-10-08)
- **R-016** · Cesty veřejných částí Workspace (2026-10-08)
- **R-017** · Jedna doména, aplikace na /w (2026-10-08)
- **R-018** · 249 Kč je konečná cena (2026-10-08)
- **R-019** · Zkušební doba 14 dní bez karty (2026-10-08) · nahrazeno R-038
- **R-020** · V ceně 1 byznys a neomezeně pracovníků (2026-10-08) · nahrazeno R-026
- **R-026** · Další byznys na účtu zatím vypnutý (2026-10-08)
- **R-021** · Design systém Dílky je závazný (2026-10-08)
- **R-022** · SEO skilly pro landing page (2026-10-08)
- **R-023** · Landing bez sekce „Kdo za tím stojí", právní texty zástupně (2026-10-08) · nahrazeno R-079
- **R-024** · Napojení webů klientů primárně přes Claude Code (2026-10-08)
- **R-025** · Segmenty zákazníků (2026-10-08)
- **R-027** · Oddělení Dílků od admin konzole (2026-10-08)
- **R-028** · Závislosti UI kitu (2026-10-08)
- **R-029** · Bezpečnostní základ celého repa (2026-10-08)
- **R-030** · Doména zakaziq.cz a bezpečnostní kontakt (2026-10-08)
- **R-034** · `/` je landing page, admin přes /login (2026-10-08)
- **R-031** · Sekce landing page: LP-D + Proč to řešit (2026-10-08)
- **R-032** · Landing bez kontaktního formuláře, místo něj e-mail podpory (2026-10-08)
- **R-033** · Landing dynamická s vynucenou CSP (2026-10-08)
- **R-035** · Schéma ws a oddělení účtů (2026-10-08)
- **R-036** · Testy DB proti PGlite (2026-10-08)
- **R-037** · Clerk jen pod /w, účet zakládá průvodce (2026-10-09)
- **R-038** · 14 dní zdarma s kartou, zkušební doba ve Stripe (2026-10-09)
- **R-039** · Stripe SDK a vývojové prostředí (2026-10-09)
- **R-040** · Kostra aplikace: stav v URL, zástupné části (2026-10-09)
- **R-041** · Ukázková data skriptem, jasně označená (2026-10-09)
- **R-042** · Popis adminu mimo AGENTS.md, kratší paměť (2026-10-09)
- **R-043** · Nehotové akce se neukazují (2026-10-09)
- **R-044** · Poptávky a termíny: jak se potvrzuje a vrací (2026-10-10)
- **R-045** · Příjem poptávek z webů (2026-10-10)
- **R-046** · Společný proces pro Claude Code a Codex (2026-10-10)
- **R-047** · Stručné vstupní instrukce, podrobnosti podle úlohy (2026-10-10)
- **R-048** · Částková věrnost jen v korunách bez kurzu (2026-10-10)
- **R-049** · Peníze: atomické doklady a ověřené sazby (2026-10-10)
- **R-050** · E-maily: fronta bez častého cronu, vlastní šablony (2026-10-10)
- **R-051** · Klientský portál: trvalý náhodný odkaz a pravidla změn (2026-10-10)
- **R-052** · Admin nad Workspace: pozvání, novinky, „Učesat text“ bez AI (2026-10-10)
- **R-053** · Next.js 16.4 a React 19 (2026-10-17)
- **R-054** · Nastavení: otevírací doba, pracovníci, dovolené, pořadí (2026-10-17)
- **R-054** · GDPR: výmaz zákazníka, lhůty a zrušení účtu (2026-10-17)
- **R-055** · Základní SEO landing page bez klíčových slov (2026-10-17)
- **R-056** · Nodemailer 10 přes legacy peer resolver (2026-10-17)
- **R-057** · Redesign Landing a Workspace: kalendář, příběh poptávky, produktové kapitoly (2026-10-17)
- **R-058** · Redesign aplikace Workspace: rozsah, pořadí a rozhodnutí D-1–D-10 (2026-10-18)
- **R-059** · Kalendář a Zakázky (RD05, RD06): rady k času, barvy, délka, filtry, historie (2026-10-18)
- **R-060** · Objednávka RD07, výběr pracovníka a portál poptávky (2026-10-18)
- **R-061** · Fakturace RD10: profil účtu, bezpečné vrácení platby a pořadí migrací (2026-10-18)
- **R-062** · Kontakt zákazníka (RD16) a pět částí Nastavení (RD13) (2026-10-18)
- **R-063** · Skupinové lekce a soukromí v adminu (2026-10-18)
- **R-064** · QR platba v PDF přes balíček qrcode (2026-10-31)
- **R-065** · Kontaktní formulář na landing page (2026-10-31)
- **R-066** · Bezplatný pilotní klient (2026-10-31)
- **R-067** · Výraznější rozložení při zachování Dílků (2026-10-31)
- **R-068** · Interaktivní pole a otevřenější Landing (2026-10-31)
- **R-069** · Požadavky klientů z portálu, zadání vkládá člověk (2026-11-01)
- **R-070** · Klientský prostor, hlášení práce a nový admin: rozsah a rozhodnutí D-K1–D-K11 (2026-11-01)
- **R-071** · Kostra administrace na Dílky, obsah beze změny (2026-11-01)
- **R-072** · Aktivita zakázky a hlášení z Claude Code (2026-11-01)
- **R-073** · Klientský prostor: schéma portal, pozvánky, Clerk bez organizací (2026-11-01)
- **R-074** · Zrušení účtu ke konci zaplaceného období (2026-11-01)
- **R-075** · Hlavní host www.zakaziq.cz (2026-11-01)
- **R-076** · Retence dat klientů: 3 roky od posledního pohybu dokončené zakázky (2026-11-01)
- **R-077** · Objednávací stránka jen po dokončené registraci (2026-11-03)
- **R-078** · Nadpisy landing page bez vzhledu AI šablony (2026-11-03)
- **R-079** · Právní texty připravil agent, schvaluje Kryštof (2026-11-03)
- **R-080** · Řemeslné skilly třetích stran: co se vzalo, co ne a čím jsou omezené (2026-11-10)
- **R-081** · Dílky jsou vizuální systém i v admin konzoli (2026-11-10)
- **R-082** · Modernizace adminu paralelně se spuštěním Workspace (2026-11-10)
- **R-083** · Faktury se budou vystavovat v adminu (2026-11-10)
- **R-084** · AI v adminu navrhuje, člověk potvrzuje; kontakt odkazy, ne VoIP (2026-11-10)
- **R-085** · Paměť projektu: předvyplnění z historie a AI shrnutí odděleně (2026-11-10)
- **R-087** · Hub se ruší, admin má jednu navigaci (2026-11-10)
- **R-088** · Alteno není byznys, ale zdroj poptávky (2026-11-10)
- **R-089** · Škola, Sport a zdraví, Plány a Šablony webu se mažou (2026-11-10)
- **R-090** · Dokončené se slučují do zakázky, hodnocení chodí samo (2026-11-10)
- **R-091** · Tón odznaku nese naléhavost, ne druh (2026-11-11)
- **R-092** · Admin čte z databáze v dávkách; kolo = požadavek, ne dotaz (2026-11-11)
- **R-093** · Kalendář čte okno, zobrazení zůstává v prohlížeči (2026-11-12)
- **R-094** · `next/dynamic` v adminu ne, Framer Motion líně přes `LazyMotion` (2026-11-12)
- **R-095** · Sloučení kontaktů nepřesměrovává, jen ukazuje kam patří (2026-11-12)
- **R-096** · Rezervace se zrcadlí do Hovorů, Hovory nečtou kalendář (2026-11-12)
- **R-086** · Odběratel z ARES: ověřený endpoint, překlep se do sítě nedostane (2026-11-12)
- **R-097** · Dokončenost je stav zakázky; odklad e-mailu místo zámku v paměti (2026-11-12)
- **R-098** · Vystavená faktura je neměnná, číslo `YYYYNNN`, PDF se nevyrábí dopředu (2026-11-12)
- **R-099** · Index proti dvojímu příjmu jen na zakázku; migrace na duplicitách nepadá (2026-11-13)
- **R-100** · Asistent navrhuje, nekoná; migrace 110 je jen pro AD14 (2026-11-13)
- **R-101** · Paměť se neuloží děravá a mazání hlídá databáze (2026-11-13)
- **R-102** · Dotazník má razítka na zakázce a souhlas je dobrovolný (2026-11-13)
- **R-103** · Barva v adminu něco znamená, jinak tam není (2026-11-13)
- **R-104** · Modál se nekreslí ručně; ukazatel měří jen admin (2026-11-14)
- **R-105** · Přihlášení do adminu vede Supabase Auth, data zůstávají v Neonu (2026-11-15)
- **R-106** · Co je v Supabase placené, řeší kód a hook (2026-11-15)
- **R-107** · Veškeré přihlašování přes Supabase, klienti e-mailem a heslem (2026-11-15)
- **R-109** · Dokončené zakázky mají vlastní položku menu (2026-11-15)
- **R-110** · Víc záloh na zakázku, ruční příjmy v Podnikání, kalendář na Dnes a v Hovorech (2026-11-15)
- **R-111** · Asistent akce provádí sám, člověk je vrací (2026-11-16)
- **R-112** · Hovory od AI asistenta z Growth OS patří do adminu (2026-11-17)
- **R-113** · Asistent je chat s přehledem firmy, umí upravovat a ptá se dřív, než něco udělá (2026-11-17)
- **R-114** · Schůzka s Google Meet a e-mail klientovi z vizeon.cz přes Resend (2026-11-17)
- **R-115** · Playwright CLI jako vývojová závislost (2026-11-17)
- **R-116** · Všechna pošta adminu přes Resend z vizeon.cz (2026-11-17)
- **R-117** · Koncepty faktur ke schválení a „Schválit a poslat" jedním kliknutím (2026-11-17)
- **R-118** · Sekce AI asistent: kontakty od robota, denní reporty a analýza (2026-11-17)
- **R-119** · Dotazník spokojenosti na jednu minutu, z krystof@vizeon.cz (2026-11-17)
- **R-120** · AI asistent jako CRM: detail klienta a kontrakt v2 s Growth OS (2026-11-18)
- **R-121** · Klientský prostor 2: heslo z pozvánky, etapy ze šablon, konzultace z volna, peníze (2026-11-18)
- **R-122** · Chat s klientem jako přes WhatsApp pro veškerou zpětnou vazbu (2026-11-18)
- **R-123** · Klientský prostor rozvržený jako Slack, přečteno jako WhatsApp (2026-11-18)
- **R-124** · Postup zakázky v % z hotových etap; čtyři prázdné služby (2026-11-18)
- **R-125** · Zaplacená faktura snižuje „zbývá doplatit"; klient vidí tatáž čísla (2026-11-18)
- **R-126** · Konzultace jen ve volnu: 30 minut, předstih 2 h, změna do 24 h, bez limitu počtu (2026-11-20)
- **R-127** · Chat s klientem: Požadavky v chatu, přílohy v Supabase Storage, aktivitu vidí jen Kryštof (2026-11-20)
- **R-128** · Přehled klienta: „Čeká na vás" nahoře, hodnocení přes dotazník R-119, e-mail o hotové etapě (2026-11-20)
- **R-129** · Analýza pro klienta = poptávky z jeho webu (D-K16, 2026-11-20)
- **R-130** · Poptávky z webu klienta jen jako počet, klíč webu na zakázku (D-K20, 2026-11-20)
- **R-131** · GDPR v klientském prostoru: výmaz a export skriptem, retence i pro nová data (2026-11-20)
- **R-132** · E-maily z Hovorů: tři šablony a schůzka s Meetem bez odkladu (2026-11-20)
- **R-133** · Vercel zůstává na plánu Hobby, bez Pro (2026-11-21)
- **R-134** · Klienti webu do Workspace osobně, nabídka bez nátlaku (2026-11-21)
- **R-135** · Při prvním platícím klientovi z Vercelu na Cloudflare (2026-11-21)
- **R-136** · Poptávky z formuláře vizeon.cz chodí do adminu vlastním vstupem (2026-11-22)
- **R-137** · Schůzky z kalendáře s připomínkami e-mailem a SMS (2026-11-23)
- **R-138** · Ochrana proti XSS a DDoS: vrstvy místo jedné pojistky (2026-11-20, v `main` 2026-11-23)
- **R-139** · Text e-mailu s fakturou je šablona z Údajů dodavatele (2026-11-20, v `main` 2026-11-23)
- **R-140** · Schůzka přes Google Meet je v kalendáři vždy fialová (2026-11-23)
- **R-141** · Jeden klient, jedny údaje: kontakt je zdroj e-mailu a telefonu (2026-11-24)
- **R-142** · Faktura splňuje povinné náležitosti, nese značku VIZEON a vždy „Vystaveno v systému ZakazIQ" (2026-11-24)
- **R-143** · Před fakturou se vybírá druh, faktury jdou po procentech z ceny zakázky (2026-11-24)
- **R-144** · Schůzky z Wispr Flow: přepis v ZakazIQ, shrnutí jako koncept v Gmailu (2026-11-24) · nahrazeno R-145
- **R-145** · Schůzky z Wispr Flow zrušené, uložené přepisy zůstávají (2026-11-25)
- **R-146** · Doručení pozvánek podle webhooku Resendu (2026-11-25)
- **R-147** · Navrhovač nabídek: cena podle hodnoty pro klienta, AI navrhne, Kryštof potvrdí (2026-11-25)
- **R-148** · Oprava vystavené faktury = nová faktura s údaji staré a automatické storno (2026-11-26)
- **R-149** · Rozbor firmy běží v Claude Code na předplatném, ne na placeném API (2026-11-26)
- **R-150** · ZakazIQ Voice: diktování z Macu, zpracování v adminu, text natrvalo (2026-11-25)
- **R-151** · Schůzky v ZakazIQ Voice: dvě stopy, přepis natrvalo, shrnutí na kliknutí (2026-11-27)
- **R-152** · ZakazIQ Voice pozná hovor a nabídne nahrání schůzky (2026-11-27)
- **R-153** · Fakturační údaje klienta na jednom místě, propis oběma směry (2026-11-27)
- **R-154** · Celý projekt jen na Supabase Auth, Clerk pryč; nejlepší přihlášení pro klienty (2026-11-27)
- **R-155** · Navrhovač nabídek N2–N4: cenu počítá server z pravidel, klient vybírá na stránce (2026-11-27)
- **R-156** · Opravy z testu klientského prostoru: zakázka „firma · druh práce", zrušení konzultace si pamatuje přesuny (2026-11-28)
- **R-157** · Pásmo ceny nabídky určuje přínos webu za měsíc, ne jen cena zakázky (2026-11-28)
- **R-158** · Rozbor firmy se spouští sám, vstupy nabídky navrhne AI ze schůzky (2026-11-28)
- **R-159** · Ochrana proti SQL injection a prompt injection ve vrstvách (2026-11-28)
- **R-160** · Navrhovač: firma zadaná v Nabídkách, ukázka od Growth OS, rozbor ceny jen pro Kryštofa (2026-11-28)
- **R-161** · Pozvánka do prostoru už při potvrzení poptávky, přihlášení jen e-mailem z pozvánky (2026-11-28)
- **R-162** · Klientský prostor 3. vlna: společný kalendář, kontakt, obrázky projektu, Proces se záznamem práce (2026-11-28)
- **R-163** · Pilot a klient webu 30 dní zdarma, zdroj účtu volí jen admin (2026-11-28)
- **R-164** · Hosting zůstává Vercel Hobby, pilot až po přesunu na Cloudflare; hlídání vlastním souhrnem (2026-11-28)
- **R-165** · Neon zůstává Free, admin dostane roli `admin_app` před pilotem (2026-11-28) · část o Neonu nahrazena R-200
- **R-166** · Po diktátu se text vždy vloží, karta ke zkopírování je navíc (2026-11-30)
- **R-167** · Shrnutí schůzky jde klientovi e-mailem s PDF nebo přes WhatsApp, Schůzky mají vlastní sekci (2026-11-30)
- **R-168** · Workspace jen pro obory péče o tělo, řemeslníci pryč (2026-11-30)
- **R-169** · Shrnutí schůzky se připraví samo, poslat jde i z Macu (2026-11-30)
- **R-170** · U schůzky je jedno shrnutí, posílá se třemi cestami (2026-11-30)
- **R-171** · Rozhodnutí z auditu R1–R7 podle doporučení (2026-11-30)
- **R-172** · Rozhodnutí D-Z1–D-Z8 k plánu zbývajících funkcí (2026-11-30)
- **R-173** · Klientský prostor: vlastní limit pokusů o přihlášení, víc firem pro jednoho člověka (2026-11-30)
- **R-174** · Potvrzení účasti na schůzce odkazem, stav drží databáze (2026-12-01)
- **R-175** · Přesun a zrušení schůzky jedním kliknutím se zprávou klientovi (2026-12-01)
- **R-176** · Každá poptávka z webu má kontakt a jde rovnou do Hovorů nebo na schůzku (2026-12-01)
- **R-177** · Jednotný systém schůzek s Google Meet (2026-12-01)
- **R-178** · Nezaplacenou vystavenou fakturu jde zrušit i smazat (2026-12-01)
- **R-179** · Cold calling jako samostatná sekce adminu s měřením (2026-12-04)
- **R-180** · Cold calling: retence s měsíčním souhrnem, výmaz na žádost úplný, telemarketing jako přijaté riziko (2026-12-05)
- **R-181** · Faktury rozlišují klienty plátce a neplátce DPH (2026-12-05)
- **R-182** · Plátce DPH u kontaktu, přehled ve Financích, hranice přiznání 50 000 Kč (2026-12-06)
- **R-183** · Rezervace hovoru z prvotka.cz z Volna pro klienty (2026-12-07)
- **R-184** · Cold calling: úspěch je schůzka, denní cíl 30 hovorů, výkon a motivace (2026-12-08)
- **R-185** · Cold calling: Historie jako složky po dnech volání, proklik na hovor (2026-12-08)
- **R-186** · Cold calling: firmu jde smazat natrvalo, čísla v Přehledu zůstanou (2026-12-08)
- **R-187** · Cold calling: nové výsledky hovoru, Zavolat jindy ručně, portfolio e-mailem (2026-12-08)
- **R-188** · Přijatá nabídka sama vytvoří zakázku a koncept zálohy (2026-12-09)
- **R-190** · Ranní přehled v 7:00 e-mailem a na Dnes (2026-12-10)
- **R-191** · Podklady ke schůzce v panelu, na stránce a e-mailem hodinu předem (2026-12-10)
- **R-192** · Cold calling: nejdřív Zvedl / Nezvedl, hovor = zvednutý, údaje oběma směry (2026-12-12)
- **R-193** · Ukázka po souhlasu, která nevznikla, jde postavit znovu jedním kliknutím (2026-12-10)
- **R-194** · Připomínka splatnosti faktury den předem, automaticky (2026-12-12)
- **R-195** · Novinky pro klienty píše agent ke každé změně, zveřejní se samy po nasazení (2026-12-12)
- **R-196** · Přepis schůzek přes gpt-4o-transcribe s kontextem, nahrávka sama u schůzky, shrnutí klientovi jedním kliknutím (2026-12-12)
- **R-197** · Kalendář rozlišuje osobní schůzku, online schůzku a telefonát; kolize jen mezi schůzkami (2026-12-13)
- **R-198** · ZakazIQ Voice přesněji a bez ořezávání: plný Whisper, hlídání vynechaných slov, dozvuk (2026-12-14)
- **R-199** · Síť kontaktů: každá adresa u kontaktu, jedno hledání všude (2026-12-14)
- **R-200** · Celá databáze z Neonu do Supabase (2026-12-17)
- **R-189** · Efektivita: deník a úkolníček v adminu, přepis fotky v předplatném (2026-12-09)
- **R-201** · Noční záloha databáze přes GitHub Actions v soukromém repu (2026-12-17)
- **R-202** · Náklady z přijatých dokladů: AI přečte, člověk uloží (2026-12-10)
- **R-203** · Rezervace 30minutového hovoru z vizeon.cz z Volna pro klienty (2026-12-11)
- **R-204** · Rozbor schůzek ve Voice pravidly z přepisu, podrobný rozbor v Claude na předplatném (2026-12-12)
- **R-205** · Smlouvy v adminu: generování podle Pravidel, AI chat, podpis SVG, archiv a povinnosti (2026-12-20)
- **R-206** · Reklamy: Meta jen ke čtení, měřítko je cena za klienta a tržby (2026-12-20)
- **R-207** · Nabídky a faktury podle Pravidel smluv: záloha 50 %, splatnost 7 dní, správa s hodinou úprav (2026-12-21)
- **R-208** · Zprávy o schůzce přes WhatsApp připraví admin, odešle Kryštof ručně (2026-12-21) · upřesněno R-209
- **R-209** · Zprávy o schůzce přes WhatsApp Business API, odchází až po schválení v adminu (2026-12-21)
- **R-210** · Správa webů: vlastní záznam webu, tarif hodina úprav a 4 články, platba měsíčně nebo ročně (2026-12-21)
- **R-211** · Hlídání webů ve správě: každých 15 minut, výpadek po 2 neúspěších, SSL a doména denně (2026-12-21)
- **R-212** · PageSpeed u webů ve správě jednou týdně, grafy dostupnosti a poptávky z webu v detailu (2026-12-21)
- **R-213** · Měsíční zpráva o webu ve správě jako koncept, klient ji vidí odkazem i v prostoru (2026-12-22)
- **R-214** · Tým: samostatný prostor pro lidi, kteří dělají weby pro VIZEON (2026-12-23)
- **R-215** · Odběratelé newsletteru z vizeon.cz v adminu, rozesílka v Ecomailu (2026-12-24)
- **R-216** · E-mailové vlny z adminu s měřením až ke klientovi (2026-12-24)
- **R-217** · Newsletter se rozesílá z Ecomailu a všechna data se vracejí do ZakazIQ (2026-12-24)
- **R-219** · Warm Calls: seznamy ohřátých lidí s vlastním voláním a měřením (2026-12-28; R-218 drží větev `admin/provize`)
- **R-220** · E-mailové vlny jen lidem se zapsaným souhlasem nebo klientům s výjimkou (2026-12-28)
- **R-221** · Co klient dostane od VIZEONu, vypadá jako nový vizeon.cz (2026-12-28)
- **R-222** · Kontakty jde převést do Newsletteru, odebírat začnou se zapsaným souhlasem (2026-12-29)
- **R-223** · Upomínka k faktuře po splatnosti se posílá ručně z detailu (2027-01-01)
- **R-224** · Rychlost: Chromium v jedné funkci, jedno vykreslení po uložení, menu přednačítá až při najetí (2027-01-02)

---

## 3. Otevřené problémy

- [ ] **Zrychlení (R-224) — ověřit za přihlášením:** na produkci od 2027-01-02 (`b87b4d51`, `dpl_GwYt…`). **Nejdřív PDF:** stáhnout PDF vystavené faktury a použít Vyfotit živou verzi u zakázky; Chromium na Vercelu novou cestou nikdo nezkusil, při chybě pomůže Instant Rollback na `dpl_Bubo…`. Pak proklikat uložení v Hovorech, Kalendáři a Nastavení Workspace (změna se má ukázat hned) a za den porovnat podíl uspaných požadavků (`vercel metrics`, `function_start_type`) · od 2027-01-02
- [ ] **Zbývá z auditu rychlosti:** (1) `cron.job_run_details` v Supabase má 57 tisíc řádků a 26 MB ze 70 MB databáze, nikdo je nemaže (promazání = zásah do produkce, se souhlasem), (2) dotaz na hovory asistenta v Přehledu cold callingu trvá průměrně 338 ms, (3) Hovory vykreslují všechny řádky naráz (4 014 prvků na stránce), pomohlo by stránkování, (4) plán Vercelu je podle účtu Pro, R-133 a R-164 počítají s Hobby, (5) 1. 1. 2027 v 17:59 jednou spadlo odeslání faktury e-mailem na `ETXTBSY` (příčina opravená v R-224), ověřit, že faktura klientovi došla · od 2027-01-02
- [ ] **Roční fixní náklady starší než ~3 roky:** `generate_recurring_costs` (109, 187) bere strop 36 měsíců od 1. ledna, takže řada začne 1. února a poslední rok vynechá. Na produkci teď nikoho netýká (nejstarší náklad 2026), u dnešních nákladů by chyběl rok 2029. Oprava = migrace, která začátek zarovná na rok. Padá na tom test `admin-naklady-historie` (od 2027-01-01) · od 2027-01-01
- [ ] **Test `ads-journal` padá od 2027:** míchá pevné `NOW` z prosince 2026 se skutečným `now()`; aplikace v pořádku · `lib/__tests__/ads-journal.test.ts` · od 2027-01-01
- [ ] **Upomínka po splatnosti (R-223) — průchod:** ~~migrace 216~~ a ~~push~~ (produkce 2027-01-01, souhlas Kryštofa). Projít přihlášený: faktura po splatnosti › Poslat upomínku na vlastní e-mail → PDF dorazí, v panelu „1. upomínka · Doručeno“, tlačítko „Poslat 2. upomínku“; zaplacená faktura panel nemá; 390 a 1280 px. Vzhled ověřen jen na dočasné stránce · od 2027-01-01
- [ ] **Kontakty do Newsletteru (R-222) — migrace, nasazení a průchod:** kód na větvi `admin/newsletter-prevod` (obsahuje i `admin/souhlasy-emaily`, R-220). Zbývá: ~~(1) migrace 214 a 215~~ (produkce 2026-12-29), (2) sloučení a push, (3) projít přihlášený na 390 a 1280 px: Kontakty › zatržítka › Přidat do newsletteru a Zpět; Hovory › Od asistenta; Newsletter › Čekají na souhlas › Souhlasí s e-maily → Odebírají; odvolání souhlasu ho vrátí mezi čekající. Do sloučení `admin/provize` (210–212) padá `ws-schema` na mezeře v číslování · od 2026-12-29
- [ ] **Vzhled VIZEON (R-221) — nasadit, projít a rozhodnout texty:** kód na větvi `admin/vizeon-vzhled` (worktree `.claude/worktrees/vizeon-vzhled`), bez migrace a nové env. Po nasazení projít: zkušební nabídka na vlastní e-mail (logo v Gmailu, tlačítko, na telefonu výběr varianty a razítko), náhled nabídky v adminu, faktura v PDF, pozvánka na schůzku, dotazník. Ověřeno jen na dočasných stránkách a vygenerovaných souborech s vymyšlenými daty. Kryštof rozhodne rozdíly web × nabídka (správa první měsíc zdarma, odpověď do 60 minut × 24 hodin, ceny od 25 000 Kč, e-shop ve variantě Plus): `docs/vizeon/KONTEXT.md` · od 2026-12-28
- [ ] **Warm Calls (R-219) — průchod:** ~~migrace 213 a nasazení~~ (produkce 2026-12-28, `cb3346d5`; testovací Neon migraci nemá). Do sloučení `admin/provize` (migrace 210–212) padá `ws-schema` na mezeře v číslování. Projít přihlášený: cold calling › Warm call s výběrem seznamu → člověk v Hovorech, v kalendáři i ve Warm Calls, Zpět; Volat (1 a 2, Zavolat jindy s termínem, Backspace); schůzka na vlastní e-mail (Meet, pozvánka) a Zpět; panel člověka na telefonu; Přidat z Hovorů všechny se zájmem a Zpět; Přehled; karta na Dnes. Ověřeno testy a v prohlížeči jen nad databází v paměti s vymyšlenými lidmi (390 a 1280 px); schůzka se skutečným Googlem a karta na Dnes ne · od 2026-12-28
- [ ] **Newsletter a Ecomail (R-217) — nasazení a průchod:** ~~migrace 209, spojení s R-216, `main`~~ (produkce 2026-12-24 se souhlasem Kryštofa; bez klíče se nic neposílá). Zbývá → Kryštof: účet Ecomail, ověřená doména, smlouva o zpracování, klíč `ECOMAIL_API_KEY` do Vercel Production → admin › Newsletter › Ecomail › Připojit. Projít: odběratel se objeví v seznamu Ecomailu; zkušební rozesílka jen na vlastní adresu → čísla, klik a odhlášení se vrátí; Smazat údaje ho smaže i v Ecomailu. Proti skutečnému Ecomailu neověřeno, jen proti napodobenině podle jeho dokumentace: hlídat pásmo časů bez zóny (`ecomailTime`) a názvy událostí v záznamu. Ověřeno v nápovědě Ecomailu 2026-12-29: API jde v každém tarifu, zdarma je 200 kontaktů a 200 e-mailů měsíčně (na produkci 163 kontaktů s e-mailem), klíč ve Vercelu a DKIM v DNS zatím nejsou · od 2026-12-24
- [ ] **Souhlas s e-maily (R-220) — migrace, nasazení a průchod:** kód na větvi `admin/souhlasy-emaily` 2026-12-28. Do nasazení na produkci **žádnou vlnu nespouštět**, starý kód souhlas nehlídá. Zbývá: ~~(1) migrace 214~~ (produkce 2026-12-29), (2) sloučení a push, (3) projít přihlášený: Hovory › rozbalit kontakt s e-mailem › Souhlasí s e-maily → Zpět → znovu → Odvolat a Zpět; karta kontaktu; E-maily › Lidé › Chybí souhlas; Nová vlna (počty „bez souhlasu"); 390 a 1280 px, (4) studené e-maily, které posílá Growth OS (autopilot, `cold_email_sent_at`), tahle pojistka nehlídá, rozhodne Kryštof · od 2026-12-28
- [ ] **E-mailové vlny (R-216) — nasazení a první vlna:** ~~(1) migrace 208 na produkci, sloučení a push~~ (2026-12-24, souhlas Kryštofa; testovací Neon migraci nemá), (2) ověřit plán a denní limit Resendu (sdílí ho faktury, připomínky i Growth OS), (3) volitelně subdoména v Resendu a `VIZEON_MAILING_FROM`, (4) projít přihlášený: Marketing › E-maily › Nová vlna → náhled → Poslat zkušebně sobě → Odeslat a Zpět → doručení, kliknutí, Odpověděl, Odhlásit z Gmailu; 390 a 1280 px. Ověřeno jen testy a vzhledem na dočasné stránce s vymyšlenými daty · od 2026-12-24
- [ ] **Newsletter (R-215) — nasazení a průchod:** ~~migrace 207, klíč ve Vercelu ZakazIQ, sloučení a push~~ (produkce 2026-12-24 se souhlasem Kryštofa). Zbývá: tatáž hodnota z Klíčenky `zakaziq-vizeon-newsletter-secret` do Vercelu nového webu jako `ZAKAZIQ_NEWSLETTER_SECRET`, až tam projekt bude (vizeon.cz zatím běží ze starého); migrace 207 na testovacím Neonu není. Projít přihlášený: přihlásit se na webu vlastním e-mailem → potvrdit → řádek v Marketing › Newsletter, zvonek a e-mail → Domluvit hovor (Meet, pozvánka) → stav Domluvený → Odhlásit a Zpět → Stáhnout pro Ecomail → Smazat údaje; 390 a 1280 px. Ověřeno lokálně bez přihlášení: web → API → tabulka a vzhled stránky · od 2026-12-24
- [ ] **Tým TM10 (R-214) — dokončit po nasazení:** ~~texty a lhůta~~ (schválené 2026-12-24), ~~migrace 195–204, role `team_app`, env, sloučení a push~~ (produkce 2026-12-24, `f23089af`).
  Zbývá: (1) ~~Redirect URL `https://www.zakaziq.cz/tym/auth/potvrzeni` a `…?**` v Supabase~~ (agent v Chromu 2026-12-24),
  (2) Kryštof v Google Cloud (`zakaziq-admin`, účtem vizeon.cz) přidá `https://www.zakaziq.cz/api/tym/google/callback`, ~~(3) migrace 205~~ (produkce a testovací Neon 2026-12-24),
  (4) odstavec o týmu do zásad na vizeon.cz (text v `docs/admin/TYM-TEXTY-KE-SCHVALENI.md` oddíl 2, jiné repo), (5) ostrý průchod s jedním člověkem (pozvánka → heslo → ověřovací aplikace → zakázka → chat → úkol → zápis → schválení → schůzka),
  (6) `web-security-audit`, (7) `admin/provize` drží 195–197, při sloučení přečíslovat od 206 · od 2026-12-24
- [ ] **Tým TM09 (R-214) — čísla a novinky naostro:** kód na `admin/tym` 2026-12-24, ~~migrace 203 na testovací Neon~~ (2026-12-24; testovací Neon nemá 182, takže publikum `tym` tam chybí). Projít: `/tym` › Vaše čísla proti skutečným zakázkám a úkolům; admin › Novinky › Nová › Pro koho › Tým › Zveřejnit v týmu → v `/tym` na Přehledu a v Novinkách, ve Workspace a `/klient` ne; admin › Tým › Čísla týmu a detail člověka (stejná čísla); 390 a 1280 px · od 2026-12-24
- [ ] **Tým TM08b (R-214, D-T14) — migrace 206, nasazení a průchod:** ~~migrace 206~~ (produkce i testovací Neon 2026-12-24, ověřeno čtením: sloupce, index na diář, práva rolí), ~~sloučení a push~~ (2026-12-24, DECISIONS #112). Projít: člověk v `/tym` › Kalendář › Přidat volno (i každý týden), Smazat den / Všechny týdny a Zpět; klient v `/klient` u jeho zakázky vidí jeho časy, u Kryštofovy zakázky Kryštofovy; rezervace → pozvánka od Googlu člověka s Meetem, zvonek člověku i Kryštofovi; přesun a zrušení klientem i člověkem (Kalendář › Schůzky s klienty); bez propojeného Googlu potvrzení ze ZakazIQ; Kryštofův kalendář ji ukáže jen ke čtení; 390 a 1280 px. Vzhled sekce Volno neověřený v prohlížeči · od 2026-12-24
- [ ] **Tým TM08 (R-214) — Google a schůzky naostro:** kód na `admin/tym` 2026-12-24, ~~migrace 202 na testovací Neon~~ (2026-12-24). Kryštof: přesměrování
  `https://www.zakaziq.cz/api/tym/google/callback` v Google Cloud a účet @vizeon.cz pro člověka (`docs/UKOLY-KRYSTOF.md`). Projít: `/tym/profil` › Propojit Google → souhlas → „Google účet je propojený“;
  zakázka › Naplánovat schůzku s vlastním e-mailem jako klientem → pozvánka od člověka z Googlu, v Kalendáři `/tym` Schůzky s klienty, Připojit se; Posunout → Google pošle změnu;
  Zrušit → zrušení; Kryštofův kalendář ukáže „Schůzka týmu: jméno“ bez Upravit a Smazat; v Kryštofově Schůzkách se neobjeví; vypnutí člověka → v Profilu znovu Propojit; 390 a 1280 px.
  Neověřeno: skutečný Google (jen podvržený v testu) · od 2026-12-24
- [ ] **Tým TM07 (R-214) — průchod hovorů a kalendáře:** kód na `admin/tym` 2026-12-24, ~~migrace 201 na testovací Neon~~ (2026-12-24). Projít přihlášený: zakázka › Hovory › Zapsat hovor (kdo volal, délka, další krok na zítra) → toast se Zpět; krok v Kalendáři a na Přehledu den termínu; Hotovo a Zpět; Zavolat na telefonu; Kalendář měsíc (úkol, etapa, termín zakázky, schůzka k zakázce jen s časem), Předchozí / Další měsíc; Harmonogram (etapy, co se kryje); Kryštof vidí hovor u zakázky, v detailu člověka a v Co se děje; po přeřazení zakázky předchozí člověk hovor nevidí; 390 a 1280 px. Vzhled ověřen jen na dočasné stránce · od 2026-12-24
- [ ] **Tým TM06 (R-214) — průchod přehledu:** kód na `admin/tym` 2026-12-24, ~~migrace 200 na testovací Neon~~ (2026-12-24). Projít přihlášený: admin › Tým › Co se děje otevřený, v jiném okně člověk zapíše práci → do ~5 s v proudu bez načtení; filtr člověk / zakázka / druh a Zrušit filtr; odkaz a příloha se otevřou; Lidé v týmu › jméno → detail (zakázky, úkoly, Zadat úkol jen jemu, výkaz, chaty s „Klient čeká“, poslední práce); Dnes › karta Tým „Dnes zapsali“; klient klikne Sedí / Ještě upravit u položky → člověku zvonek v `/tym/upozorneni`; 390 a 1280 px. Vzhled ověřen jen na dočasné stránce s vymyšlenými daty · od 2026-12-24
- [ ] **Tým TM05 (R-214) — průchod zápisu práce:** kód na `admin/tym` 2026-12-24, ~~migrace 199 na testovací Neon~~ (2026-12-24 i s 150 a 151, které tam chyběly). Projít: `/tym` › Zapsat práci (zakázka, úkol, položka, co, jak, kde, odkaz, obrázek, čas) → toast se Zpět; zápis v detailu zakázky v `/tym` i v adminu (záložka Proces › Práce týmu, jméno, obrázek stáhne admin); Spustit stopky u položky → pruh nahoře → Zastavit a zapsat s „Poslat klientovi ke schválení“ → Kryštofovi zvonek a e-mail → klient v `/klient` nic nového nevidí → admin › Tým › Ke kontrole › Schválit a poslat → klient vidí položku na Ke kontrole (Sedí / Ještě upravit), člověku zvonek; Zpět vše vrátí; Vrátit s poznámkou → člověk vidí poznámku u položky; druhé stopky naráz odmítnuté, Kryštofovy stopky běží dál; Kryštofův výkaz bez času týmu; po 4 h zvonek; 390 a 1280 px. Vzhled ověřen jen na dočasné stránce s vymyšlenými daty · od 2026-12-24
- [ ] **Tým TM04 (R-214) — průchod úkolů:** kód na `admin/tym` 2026-12-24, ~~migrace 198 na testovací Neon~~ (2026-12-24, práva `team_app` obnovená). Projít: admin › Tým › Zadat úkol testovacímu člověku (se zakázkou i bez) → Zpět ho smaže → znovu zadat → zvonek a e-mail v `/tym` po ~13 s; v `/tym/ukoly` Přijmout, Naplánovat na dnes, Začít, Odevzdat s odkazem a obrázkem → Kryštofovi zvonek a e-mail → Ke kontrole › Vrátit s důvodem → u člověka nahoře „Vrácené k opravě" → odevzdat znovu → Schválit a Zpět → Schválit; soubor stáhne člověk i admin, jiný člověk 404; den před termínem a po termínu (cron `send-reminders`); 390 a 1280 px. Vzhled ověřen jen na dočasné stránce s vymyšlenými úkoly · od 2026-12-24
- [ ] **Tým TM03 (R-214) — migrace 197 a průchod chatu:** kód na `admin/tym` 2026-12-23. ~~Migrace 197 na testovací Neon~~ (2026-12-23, práva `team_app` obnovená, funkce ověřené skriptem). K průchodu v prohlížeči chybí: tajemství ověřovací aplikace testovacího účtu `tym-test@example.com` (smazané s dočasnými soubory po TM02; faktor v Supabase smazat a zapnout znovu, souhlas Kryštofa) a klientský účet na testovací databázi. Projít: testovací člověk z týmu napíše klientovi zakázky propojené s prostorem (text, obrázek, hlas) → klient v `/klient` vidí jméno, fotku a „VIZEON", e-mail mu přijde podepsaný jménem člověka; klient odpoví → zvonek a e-mail člověku (jen když nemá chat otevřený); admin › Zprávy u zprávy jméno a „z týmu", vpravo „Na zakázce z týmu"; přeřazení → nový člověk vidí historii, starý 404; 24 h bez odpovědi → zvonek Kryštofovi; 390 a 1280 px ve všech třech prostorech. Vzhled ověřen jen na dočasné stránce s vymyšlenými zprávami · od 2026-12-23
- [ ] **Tým TM02 (R-214) — zbytek ověření:** přihlášená část prošla lokálně 2026-12-23 proti testovacímu Neonu (viz changelog). Zbývá jen na produkci (TM10): registrace z pozvánky (hook v Supabase čte produkční databázi), značka účtu po uplatnění pozvánky a nahrání fotky (obojí potřebuje `SUPABASE_SERVICE_ROLE_KEY`, lokálně není), zapomenuté heslo (Redirect URL v Supabase od 2026-12-24). Testovací účet `tym-test@example.com` v Supabase `zakaziq` (id `f3eb4b30-84f1-42ea-8438-4a258de43a85`, založený SQL mimo hook se souhlasem Kryštofa, se zapnutou ověřovací aplikací; heslo v Klíčence `zakaziq-tym-env-TEAM_TEST_PASSWORD`) po TM10 smazat: `delete from auth.users where id = 'f3eb4b30-84f1-42ea-8438-4a258de43a85'`. Na testovacím Neonu jsou „Tým Test (agent TM02)“ (aktivní, 3 zakázky) a „Druhý Test (agent TM02)“ (1 zakázka). Otázka pro Kryštofa: texty pro tým s vykáním (teď), nebo tykat? · od 2026-12-23
- [ ] **Tým TM01 (R-214) — migrace 195, role a průchod:** kód na větvi `admin/tym` 2026-12-23. Migrace 195 nikde, role `team_app` nikde (`node scripts/team-create-role.js` po migraci), `TEAM_INVITE_PEPPER` a `DATABASE_URL_TEAM` do Vercelu až s TM02 (odkaz v pozvánce vede na `/tym/pozvanka/…`, které je až v TM02). Projít přihlášený: Tým › Pozvat (vlastní e-mail) → Zpět během 10 s nic nepošle → znovu → e-mail; Vypnout a Zpět; NDA; zakázka › Tým › Přidělit, Přeřadit, Zpět; 390 a 1280 px · od 2026-12-23
- [ ] **Správa webů SW04 (R-213) — zprávy naostro:** ~~kód a migrace 194~~ (produkce 2026-12-22, `29cd2ac`). Projít: Správa › web › Zprávy › Připravit zprávu → úvod → Poslat klientovi na vlastní e-mail → Zpět během 15 s nic nepošle → znovu Poslat → e-mail s odkazem, `/zprava/<token>` na telefonu, `/klient/sprava` (karta Web běží, zpráva), Poslat všechny připravené, řádek na Dnes; 1. den v měsíci koncept sám a zvonek; 390 a 1280 px. Vzhled ověřen jen na dočasné stránce s vymyšlenými daty · od 2026-12-22
- [ ] **Správa webů SW02 (R-211) — hlídání naostro:** ~~kód, migrace 193, `SITE_CHECKS_SECRET`, Vault a úloha `zakaziq-sprava-kontrola`~~ (produkce 2026-12-22, první běh 14:45 vrátil 200). ~~`PAGESPEED_API_KEY`~~ (Vercel 2026-12-23). Projít: web ve správě s chybnou adresou → po 30 min zvonek a SMS, oprava → „zase běží";
  karta Hlídání (SSL do, Doména do, SMS přepínač), štítek ve výpisu, karta na Dnes; 390 a 1280 px. Skutečné HTTPS, TLS a RDAP z Vercelu nikdo nezkusil · od 2026-12-21
- [ ] **Správa webů SW01 (R-210) — průchod a nasazení:** ~~kód a migrace 192~~ (produkce 2026-12-22, `29cd2ac`).
  Projít přihlášený: zakázka s adresou › Převést do správy (předvyplnění, Převzít do správy) → detail; Deník prací (úprava, článek, skrýt před klientem, Smazat a Zpět);
  Pozastavit a Zpět, Ukončit; Platby › Připravit pravidelnou fakturu, roční správa (koncept v měsíci začátku); karta na kontaktu; přijatá nabídka se správou → Čeká na spuštění;
  390 a 1280 px. Vzhled ověřen jen na dočasné stránce s vymyšlenými daty · od 2026-12-21
- [ ] **WhatsApp Business API (R-209) — nastavit a projít:** kód na produkci od 2026-12-22 (`4d261e1`), ~~migrace 191~~ (produkce 2026-12-22). Bez klíčů Mety platí ruční cesta R-208. Kryštof podle `docs/admin/WHATSAPP-API.md`: WhatsApp účet a číslo ve Vizeonu, platba, 5 šablon (Utility, cs, text přesně z návodu) schválených, token jen s `whatsapp_business_messaging`, `WHATSAPP_TOKEN` a `WHATSAPP_PHONE_NUMBER_ID` do Vercel Production, Meta v zásadách ochrany údajů. Projít: panel schůzky › host s vlastním telefonem › Poslat přes WhatsApp › Odeslat → zpráva do minuty, u hosta „WhatsApp: … odešla", druhé kliknutí do 2 min odmítnuto; Upravit a poslat ručně; Posunout → Poslat klientovi přes WhatsApp; Zrušit → zpráva o zrušení; Dnes › Připomenout › Odeslat; 390 a 1280 px. Ověřeno jen testy proti podvržené Metě · od 2026-12-21
- [ ] **Postavit a poslat znovu (R-193) — nasadit a projít:** kód na produkci od 2026-12-21 (`59b2cef`) (sloučená `admin/ukazka-postavit-znovu`, bez migrace a nové env).
  Zbývá push autopilota `claude/zakaziq-postavit-znovu` na `main` (= nasazení Pages, Kryštof), pak push ZakazIQ. Projít u firmy se souhlasem
  bez e-mailu: karta Ukázka → Postavit a poslat znovu → e-mail → „Ukázka se připravuje", do ~10 min ukázka a e-mail klientovi; 390 a 1280 px.
  Top-System.cz: e-mail `info@top-system.cz` doplnit v Kontaktech · od 2026-12-10
- [ ] **Reklamy RK01–RK02 (R-206) — průchod a nasazení:** migrace 188 na testovacím Neonu 2026-12-20 (ukázková data tam zůstala), produkce ne,
  větev `admin/reklamy` nesloučená. Projít přihlášený
  `/dashboard/reklamy` (Přehled, Kampaně, Reklamy, Leady, Přiřadit a Zpět, Zrušit přiřazení a Zpět, panel, Synchronizovat teď, Smazat ukázková data)
  na 390 a 1280 px; na produkci se ukázkový účet nezapne (`VERCEL_ENV`), takže tam sekce do RK05 ukáže jen prázdný stav · od 2026-12-20
- [ ] **Reklamy RK04 (R-206) — týdenní úloha a průchod:** kód v `admin/reklamy` 2026-12-20, bez migrace. Kryštof: `ADS_REVIEW_API_KEY`
  do Vercel Production a cloudová úloha „Rozbor reklam" s network secretem (plán oddíl 18, STATE). Projít přihlášený Reklamy › Rozbory:
  Zkopírovat podklady → Claude Code → Vložit rozbor (doporučení rozpoznaná, neznámá položka hláškou), Udělám to / Později / Zamítnout
  s důvodem a Zpět, Smazat a Zpět, „Co o vás AI ví" (uložit, objeví se v podkladech); 390 a 1280 px. Po sloučení RK03 ověřit, že
  přijaté doporučení přejde na Provedeno po změně v Ads Manageru. Vzhled ověřen jen na dočasné stránce · od 2026-12-20
- [ ] **Reklamy RK05 (R-206) — token Mety a ostrý běh:** kód v `admin/reklamy` 2026-12-20, bez migrace. Kryštof: aplikace a systémový
  uživatel ve Vizeonu jen s `ads_read`, `META_SYSTEM_USER_TOKEN` a `META_APP_SECRET` do Vercel Production (plán oddíl 17, STATE).
  Pak: Nastavení › Připojit účet Vizeon → Přehled s útratou jako v Ads Manageru, náhled videa v galerii (`/api/ads/nahled`), první
  hodinová synchronizace v logu (`[cron] meeting-reminders: reklamy`), 3. 1. 2027 náklad „Reklama Meta — prosinec 2026"; odpojit
  a Zpět; 390 a 1280 px. Ověřeno jen testy proti podvržené Graph API (tvar ze skutečného účtu přes Meta MCP) a vzhledem Nastavení
  na dočasné stránce. Větší náhled (`?ids=` s `thumbnail_width`) a verze Graph API `v24.0` naostro neověřené · od 2026-12-20
- [ ] **Reklamy RK06 (R-206) — oprávnění, webhook a web:** kód v `admin/reklamy` 2026-12-21, bez migrace. Kryštof: `leads_retrieval`
  a stránka pro systémového uživatele, nový token, `META_WEBHOOK_VERIFY_TOKEN` do Vercel Production, webhook Page › `leadgen`, značky do odkazů
  reklam (plán oddíl 19, STATE); zadání pro repo webu `new - area of zakaziq/prompty/admin/vizeon-web-znacky-reklam.md`. Pak: Lead Ads Testing tool
  → do minuty v Hovorech, Kontaktech a zvonku, druhé doručení nic nezdvojí; poptávka z webu s `?utm_source=meta…` v Leadech jako „Web z reklamy";
  karta kontaktu › Reklama (přiřadit a Zpět); Nastavení › Odkud se berou leady na 390 a 1280 px. Ověřeno jen testy proti podvržené Metě · od 2026-12-21
- [ ] **Reklamy RK07 (R-206) — migrace 189, Conversions API a průchod:** kód v `admin/reklamy` 2026-12-21. Migrace 189 neaplikovaná nikde
  (ani testovací Neon), ověřená jen nad PGlite. Kryštof: datová sada a token Conversions API do Vercel Production, zmínka v zásadách ochrany
  údajů na vizeon.cz, pak Zapnout v Nastavení (plán oddíl 21, STATE). Projít přihlášený: Nastavení › účet Klient › Zakázka klienta; Klienti ›
  měsíc › Slovo od vás › Zveřejnit a Zpět, Stáhnout z prostoru; klient v `/klient` › projekt › Reklamy a zpráva v Co se dělo; Dnes od 3. dne
  „Poslat klientům zprávu"; Výsledky zpátky do Mety (Testovat události v Events Manageru); 390 a 1280 px. · od 2026-12-21
- [ ] **Reklamy RK03 (R-206) — projít:** sloučeno do `admin/reklamy` 2026-12-20. Projít přihlášený: Načíst ukázková data → Deník (Ke kontrole › Potvrdit návrh a Zpět, Doplnit
  proč, Zapsat změnu, Zapsat poznatek, Potvrdilo se znovu, Archivovat a Zpět), Nastavení (nejvyšší cena za lead 1 Kč → Synchronizovat
  teď → upozornění Drahý lead na Přehledu, odznak v menu, karta na Dnes, Skrýt a Zpět), Kampaně se sloupci Leady a Klienti, panel se
  změnami; 390 a 1280 px. Vzhled ověřen jen na dočasné stránce s vymyšlenými daty · od 2026-12-20
- [ ] **Smlouvy SM01–SM07 (R-205) — průchod:** ~~Pravidla~~ (2026-12-21), ~~migrace 190~~ (produkce 2026-12-21, `9424765a`), ~~sloučení a nasazení~~
  (`09b48d9`). Kryštof: podpis (SVG z fotky připravené, nahrát v Profilu), číslování `S2026001`, kontrola právníkem ano/ne, lhůta uchování
  podepsaných smluv s účetní. Ostrý průchod: nová smlouva z nabídky → AI doplnit → chat → podpis → odeslání na vlastní e-mail → `/klient`
  › zakázka › Smlouvy (PDF, povinnosti) → import staré NDA z PDF → povinnost v ranním přehledu; 390 a 1280 px · od 2026-12-21
- [ ] **Po přesunu do Supabase (R-200) — dokončit:** databáze běží v Supabase od 2026-12-17 23:01 (viz changelog).
  Zbývá: ~~(1) vlastní denní záloha~~ (R-201, od 2026-12-17; soukromý klíč `age` je v Klíčence
  `zakaziq-zaloha-age-klic`, kopii do správce hesel potvrdil Kryštof; dump z přepnutí smazaný 2026-12-18), (2) Neon je od 2026-12-18 zpátky na Free;
  `Projectiq` (jen pro čtení) má vyčerpaný limit výpočtu, do 2027-01-01 se nedá ani číst; později smazat (Kryštof), (3) projít přihlášený admin, Workspace a `/klient`
  na produkci, (4) zmeškané během přepnutí (22:56–23:01): denní `send-reminders` (pravidelné faktury, nabídky, pojistky) proběhne
  znovu 2026-12-18 v 7:00 UTC, jeden zápis z Growth OS na `/api/public/outreach/handled` selhal (pokud ho Growth OS nezopakuje,
  chybí jedna značka „vyřízeno"), ~~(5) proměnné `POSTGRES_*` ve Vercelu~~ (smazané 2026-12-18; byly z integrace Supabase, ne Neonu, proto se integrace neodpojuje — dodává i `SUPABASE_*` pro přihlášení; kdyby je integrace při synchronizaci vrátila, smazat znovu), (6) testovací databáze pro vývoj (`.env.local` hlavní kopie míří na testovací Neon),
  (7) hlídat strop 500 MB (teď 35 MB), (8) varování Supabase: ~~32 funkcí bez `search_path`~~ (migrace 187, čtyři záměrně bez, DECISIONS #093), `pg_net` v `public` (nechat), vypnutá kontrola uniklých hesel (Kryštof v Authentication › Policies) · od 2026-12-17

- [ ] **Síť kontaktů (R-199) — průchod:** ~~migrace 185~~ a ~~push~~ (produkce 2026-12-14; testovací Neon ne). ~~Propojení starých záznamů~~
  (produkce 2026-12-24; bez kontaktu zůstaly jen záznamy bez e-mailu a telefonu: 3 zakázky a 66 řádků v Hovorech). Projít přihlášený: ⌘K „novakova" i podle telefonu a starého e-mailu; Zakázka › Klient → výběr → „Kontakt: …"
  → karta kontaktu zakázku ukáže; nová zakázka jen s e-mailem → nový kontakt; Faktura bez zakázky → odběratel v Kontaktech; odeslání
  faktury na jinou adresu → karta › Všechny e-maily a telefony, Zapomenout a Zpět, Sloučit sem; nový řádek v Hovorech s firmou z cold
  callingu; 390 a 1280 px. Vzhled sekce adres ověřen jen na dočasné stránce s vymyšlenými daty · od 2026-12-14
- [ ] **Druh termínu v kalendáři (R-197) — průchod:** ~~migrace 184~~ a ~~push~~ (produkce 2026-12-13). Projít přihlášený: Přidat → Telefonát do času schůzky (uloží se, v týdnu vedle schůzky), druhý telefonát tamtéž, Osobní
  schůzka do času jiné schůzky (hláška), Online schůzka s Meetem; úprava telefonátu na schůzku v kolizi; smazat telefonát a Zpět;
  v Hovorech druh „Telefonní hovor"; 390 a 1280 px. Vzhled ověřen jen na dočasné stránce s vymyšlenými daty · od 2026-12-13
- [ ] **Cold calling R-192 — průchod:** ~~push~~ (produkce 2026-12-12, `1eee860`), ~~migrace 181~~ (produkce 2026-12-12). Projít přihlášený: Volat →
  Zvedl / Nezvedl (klávesy 1 a 2, Esc zpět) → Nezvedl se nepočítá do „Dnes N z 30"; Zavolat jindy s termínem i Bez termínu; Warm u firmy
  s řádkem v Hovorech (termín a poznámka tam); rychlá schůzka s e-mailem na vlastní adresu (Meet, pozvánka, e-mail u firmy, v Kontaktech
  i v Hovorech, Velký zájem) a Víc možností; Poslat jí portfolio po výsledku; oprava výsledku Nezvedl → Nezájem změní stav a Zpět ho vrátí;
  Importy › Seznamy bez oboru; oprava e-mailu v kontaktu se objeví u firmy; 390 a 1280 px. Vzhled ověřen jen na dočasné stránce s vymyšlenými
  daty. Panel firmy: Firmy › firma › Výsledek hovoru (Nezvedl, Zavolat jindy s termínem i bez, Warm, Schůzka
  nad panelem) → číslo v „Dnes N z 30" a v Přehledu, Zpět ho smaže; Změnit stav bez hovoru čísla nemění; Zrušit Nevolat s potvrzením; totéž
  v Historii; vzhled jen na dočasné stránce (1280 a 500 px). V hlavní kopii na `main` leží cizí
  necommitnutá úprava `call-mode.tsx` a `lead-panel.tsx` (Smazat firmu v kartě), při sloučení se srazí s přepsaným volacím režimem · od 2026-12-12
- [ ] **Připomínka splatnosti (R-194) — projít naostro:** ~~migrace 180~~ a ~~push~~ (produkce 2026-12-12, `0818fc1`). První skutečná
  připomínka podle dat na produkci: faktura 2026005 (splatnost 16. 12.) ráno 15. 12.; 2026006 splatná 12. 12. už žádnou nedostane.
  Projít: Finance › Připomínky
  na 390 a 1280 px za přihlášením, 15. 12. dopoledne zvonek „Připomínka splatnosti odešla" a řádek v Odeslaných, štítek „Doručeno"
  (jen s webhookem R-146), „Nepřipomínat" a Zpět. Vzhled ověřen jen na dočasné stránce s vymyšlenými daty · od 2026-12-12
- [ ] **Novinky z Claude Code (R-195) — spustit:** ~~(1) migrace 182 a 183~~ (produkce 2026-12-18, práva `portal_app` z migrace 183 ověřená), ~~(2) push na `main`~~ (2026-12-18); (3) hook je v tomto repu zapnutý (`core.hooksPath=.githooks`), jinde `scripts/codex-setup.sh`; (4) první skutečná novinka: po nasazení do minuty v admin › Novinky se štítkem „z Claude Code“, ve zvonku `/w` a v `/klient` › Přehled na 390 a 1280 px. Admin a Přehled ověřené jen testy a `tsc`, v prohlížeči ne · od 2026-12-12
- [ ] **Doklady k nákladům (R-202, NA01) — migrace, nasazení a skutečný doklad:** ~~kód a migrace 179~~ (produkce 2026-12-18; testovací Neon ne),
  `COSTS_AI_DAILY_LIMIT` volitelná (bez ní 40). Model ověřen jen s podvrženou odpovědí; Kryštof dodá skutečnou fakturu, pak změřit tokeny a cenu
  (odhad ~0,015 Kč za doklad na Haiku 5.5) a zapsat do plánu. Projít: Nahrát doklady (PDF, fotka z telefonu, HEIC) → Ke kontrole → Uložit náklad → Zpět;
  stejný soubor podruhé; duplicita „Uložit i tak"; Patří k fixnímu nákladu; sponka ve výpisu; řádek na Dnes; 390 a 1280 px · od 2026-12-10
- [ ] **Doklady z e-mailu a export (R-202, NA02) — nastavit a projít:** ~~kód~~ (v `main` od 2026-12-24, bez migrace).
  Kryštof (se souhlasem): `COSTS_API_KEY` do Vercel Production, v n8n Gmail Trigger se štítkem „Náklady" → HTTP Request na
  `/api/public/naklady` s credential Header Auth (postup `docs/admin/AGENTS-ADMIN.md` → Doklady k nákladům), lhůtu uchování dokladů ověřit
  s účetní (`[DOPLNIT]`, 10 let). Projít: e-mail s PDF do 3 MB se štítkem → do pár minut v Ke kontrole, druhé spuštění nic nezdvojí,
  příloha nad 3 MB → 413; Náklady › Export za rok › CSV v Excelu (čárka, součty po měnách), ZIP po částech; první běh retence v cronu
  (`costDocuments` ve výstupu); 390 a 1280 px. Dialog exportu ověřen jen na dočasné stránce s podvrženými čísly · od 2026-12-22
- [ ] **Práce › Proces (tabule s akcemi) — projít naostro:** kód na `main` od 2026-12-18. Projít přihlášený: požadavek klienta → Přijmout na tabuli → karta v Přijato; Začít → pruh stopek → Hotovo; Poslat
  ke kontrole; „…" → Odložit s důvodem; filtr podle klienta; Zapsat práci → stopky u zakázky bez položky → Hotovo → v detailu
  zakázky „Práce bez položky"; výkaz (týden, graf, sazby) na 390 a 1280 px. Vzhled ověřen jen na dočasné stránce · od 2026-12-12
- [ ] **Rozbor schůzek ve Voice (R-204) — projít naostro:** kód na `main` od 2026-12-18.
  Projít přihlášený: Schůzky › Proběhlé › nahrávka → karta Rozbor schůzky (čísla proti přepisu, časová osa, otázky klienta, částky),
  Zkopírovat pro Claude → vložit do Claude; ZakazIQ Voice › Rozbor schůzek, přepínání 30 dní / 90 dní / Rok, proklik na schůzku;
  390 a 1280 px. Hlídat rychlost záložky (načítá přepisy až 80 schůzek) a jestli prahy vět sedí na skutečných schůzkách · od 2026-12-12
- [ ] **Přepis schůzek a shrnutí ze Schůzek (R-196) — projít naostro:** kód na `main` od 2026-12-18, bez migrace.
  Projít: skutečná schůzka v Meetu (10+ minut, sluchátka) naplánovaná v kalendáři s kontaktem → přepis jmen a odborných slov, žádné opsané věty
  (pojistka „Přepis zopakoval dřívější větu…" v detailu promluv) → po konci nahrávka sama u schůzky v Schůzkách › Proběhlé a v panelu →
  Poslat shrnutí klientovi na vlastní e-mail (PDF) → „Odesláno …"; Proběhlé › Přiřadit ke schůzkám z kalendáře u starších nahrávek a Zpět; 390 a 1280 px.
  Hlídat cenu přepisu v `/dashboard/voice` (asi 8 Kč za hodinu schůzky) · od 2026-12-12
- [ ] **Poslat ukázku znovu (migrace 178) — projít naostro:** ~~migrace 178~~ a ~~push~~ (produkce 2026-12-10). U firmy s ukázkou a vlastním e-mailem v Kontaktech: Poslat ukázku znovu → e-mail s odkazem dorazí, v kartě „Doručeno"
  (jen s nastaveným webhookem R-146), druhé kliknutí do minuty odmítnuto; 390 a 1280 px · od 2026-12-10
- [ ] **Ranní přehled a podklady (R-190, R-191) — průchod:** kód na produkci od 2026-12-10 (`c93e696`), migrace 176 a 177 na produkci,
  spouštěč pg_cron `zakaziq-ranni-prehled` (`0 5,6 * * *`) a Vault secret `zakaziq_morning_brief_secret` od 2026-12-21 (shoda s Klíčenkou
  ověřena). Projít: první ranní e-mail 2026-12-22 v 7:00 (`cron.job_run_details`, `net._http_response` stav 200); zkušební schůzka za 70 min
  s vlastním kontaktem → za ~10 min e-mail s podklady, stránka podkladů na telefonu, panel › Podklady, tisk; blok na Dnes a vypínače
  v Profilu na 390 a 1280 px · od 2026-12-10
- [ ] **Efektivita EF01 (R-189) — migrace 175 a průchod:** kód v `main` od 2026-12-18, ~~migrace 175~~ na produkci
  od 2026-12-10 (testovací Neon ne). Ověřeno testem nad PGlite (`diary`, 12), `tsc` a vzhledem na dočasné stránce
  s vymyšlenými daty (390 a 1280 px). Projít přihlášený: přidat úkoly (i víc řádků), hvězdička (čtvrtá se odmítne), odškrtnout,
  zahodit a smazat se Zpět, návrh odkazu Propojit, večer Plánovat zítřek → Na zítra, přetažení, Všechno na zítra a Zpět,
  hodnocení a poznámky, Zítřek je naplánovaný; karta na Dnes · od 2026-12-09
- [ ] **Přijatá nabídka → zakázka (R-188) — ostrý průchod:** kód i migrace 174 na produkci od 2026-12-09 (`da5a388`). Projít: zkušební nabídka
  na vlastní e-mail → na telefonu vybrat variantu → zvonek, zakázka s cenou, rozsahem a etapami, koncept zálohy 30 % → změnit variantu → cena i koncept
  se přepočítají → Dnes › Poslat zálohu na vlastní e-mail (PDF, QR jen s IBANem) → na `/nabidka` už jen věta „změníme spolu“; 390 a 1280 px · od 2026-12-09
- [ ] **Cold calling — ruční úpravy (migrace 173) a O krok zpět:** ~~migrace 173~~ a ~~push~~ (produkce 2026-12-09). Projít: Přehled › Upravit ručně (+2 schůzky včera, −1 warm dnes) → čísla v souhrnu, Výkonu a pruhu ve volacím
  režimu; Smazat a Zpět; panel firmy › Opravit výsledek a Zpět; volací režim › O krok zpět (Backspace) po Přeskočit
  i po výsledku; 390 a 1280 px · od 2026-12-09
- [ ] **Cold calling výkon, Historie a smazání firmy (R-184–R-186) — průchod:** ~~migrace 171~~ a ~~push~~ (produkce 2026-12-08).
  Projít přihlášený: Historie (den → složka → hovor, poznámka, Zavolat znovu); panel firmy › Smazat firmu → firma zmizí,
  Přehled za „Vše" stejná čísla; Přehled › Výkon (skóre, graf, kalendář, měsíce, milníky,
  Zkopírovat rozbor pro Claude → vložit do Claude Code), Denní cíl › Změnit a Zpět; Volat → pruh „Dnes N z 30" po každém
  výsledku, hláška po schůzce a po splnění cíle; karta na Dnes s Pokračovat ve volání; 390 a 1280 px. Vzhled ověřen jen na
  dočasné stránce s vymyšlenými daty · od 2026-12-08
- [ ] **Cold calling R-187 — průchod:** kód na `main` a na produkci od 2026-12-08, ~~migrace 172~~ na produkci od 2026-12-09 (testovací Neon ne). Projít: Warm call se Zítra v 9:00 → řádek v Hovorech a v kalendáři; Zavolat jindy → pohled Zavolat jindy → Vrátit (a Zpět) → firma ve frontě mezi domluvenými; Poslat portfolio (E) na vlastní e-mail z firmy bez e-mailu → e-mail se uložil k firmě, v Gmailu odkazy klikací; 390 a 1280 px · od 2026-12-08
- [ ] **Rezervace hovoru z vizeon.cz (R-203) — napojení webu:** ~~commit a push~~ (2026-12-18, na `main`; bez migrace a nové env, `VIZEON_API_KEY` ve Vercelu už je). Zbývá: server nového webu posílá `x-api-key` a `x-visitor-ip` (rezervace i kontaktní formulář); ve Volnu pro klienty volno po 15 nebo 30 min (hodinový slot zabere celý i půlhodinový hovor). Naostro neověřeno: Meet z Googlu, výpis a rezervace proti produkční DB · od 2026-12-11
- [ ] **Rezervace hovoru z prvotka.cz (R-183) — nasazení:** ~~commit a push~~ (2026-12-09). ~~`PRVOTKA_API_KEY` do Vercelu~~ (2026-12-23, i v projektu `prvotka-landing`). Zbývá: kód napojení v repu `prvotka-landing`, nové nasazení, ve Volnu pro klienty nastavit volno (délka slotu 15–120 min, hovor potřebuje aspoň hodinu souvislého volna). Migrace 123 a 162 na produkci jsou. Naostro neověřeno: Meet z Googlu, výpis a rezervace proti produkční DB · od 2026-12-07
- [ ] **Plátce DPH u kontaktu (R-182) — migrace 169 a průchod:** kód na produkci od 2026-12-06 (`144c8d6`), migrace 169 na produkci od 2026-12-06 (Neon MCP, v evidenci; ověřeno čtením: sloupec, trigger zapnutý, práva `admin_app`); testovací Neon ne. Projít: kontakt firmy s fakturou → DPH › Plátce DPH → toast „uloženo i u faktur klienta (N)" → `/dashboard/faktury` dlaždice; nová faktura ze zakázky kontaktu má zařazení hned; Finance › Podnikání › Klienti podle DPH a proklik; kalkulačka pod 50 000 Kč a nad; 390 a 1280 px. Vzhled ověřen jen na dočasné stránce s vymyšlenými daty · od 2026-12-06
- [ ] **Plátci a neplátci DPH ve Fakturách (R-181) — migrace 168 a průchod:** kód i migrace 168 na produkci od 2026-12-05 (ověřeno čtením: sloupce, omezení, index, práva `admin_app`, evidence). Projít: `/dashboard/faktury` → dlaždice Plátci / Neplátci / Zatím nevíme,
  po druhém načtení se faktury s IČO doplní z ARES; klik na dlaždici filtruje, druhý klik zruší; detail faktury → „Odběratel je"
  Plátce DPH / Neplátce → toast „uloženo u N faktur klienta"; 390 a 1280 px. Vzhled ověřen jen na dočasné stránce s vymyšlenými daty · od 2026-12-05
- [ ] **Smazání nezaplacené faktury (R-178) — průchod:** kód na produkci od 2026-12-05, migrace 161 na produkci od 2026-12-09. Projít:
  nezaplacená poslední faktura → Smazat → toast „Číslo dostane další faktura" → nová faktura má totéž číslo; odeslaná → číslo
  vynechané; zaplacená tlačítko nemá; 390 a 1280 px · od 2026-12-01
- [ ] **Cold calling CC06 (R-180) — GDPR naostro:** migrace 165–167 na produkci od 2026-12-05 (souhlas Kryštofa). Ověřeno jen testy nad PGlite (`cold-gdpr`, `admin-gdpr-kontakt`). Projít: kontakt s firmou z cold callingu →
  Stáhnout údaje (sekce `cold_calling_firmy` a `cold_calling_hovory`) → Smazat na žádost → firma zmizí z Firem, Přehled za „Vše"
  ukazuje stejné počty hovorů; první běh retence v cronu (`cold` ve výstupu). Telemarketing (§ 96 ZEK, opt-in od 2022) je přijaté
  riziko, ověření právníkem `[DOPLNIT]`. · od 2026-12-05
- [ ] **Cold calling CC01–CC03 (R-179) — průchod za přihlášením:** kód na větvi `admin/cold-calling`, migrace 165 na testovacím
  Neonu od 2026-12-04 (souhlas Kryštofa, práva `admin_app` z migrace) a na produkci od 2026-12-05 (CC06). Import ověřen naostro proti testovacímu
  Neonu jen z kódu (2 firmy přidané, duplicita a řádek bez telefonu přeskočené, druhý import nic nepřidal; zůstal tam „Zkušební
  seznam (agent CC01)" se dvěma vymyšlenými firmami). Projít přihlášený: Nahrát seznam (CSV z Excelu ve Windows-1250, vložení
  ze Sheets) → Volat: Zavolat na telefonu, výsledky myší i 1–6, Zavolat znovu s termínem, Zpět, Přeskočit, Upravit údaje, ARES
  → Firmy: filtry, hledání podle telefonu, panel, Vzdát a Zpět; odznak v menu. **CC03:** Warm → řádek v Hovorech s poznámkou
  z hovorů a kontakt, Zpět ho smaže; Schůzka (7) na vlastní e-mail → Meet, pozvánka, řádek v Hovorech s názvem firmy, Zpět vrátí
  firmu; schůzka z Hovorů u Warm firmy → Schůzka; přesun a zrušení v kalendáři; Proběhla? po termínu (se Zpět); převod na zakázku
  → Klient; odkaz „Historie z cold callingu" v kartě kontaktu a v Hovorech. Vzhled jen na dočasné stránce (390 a 1280 px) · od 2026-12-04
- [ ] **Jednotné schůzky (R-177) — ostrý průchod SC06:** kód, migrace 162 a 163 i práva `admin_app` jsou na produkci od 2026-12-03,
  zvenku ověřené (viz changelog). Za přihlášením nikdo neviděl. Projít s vlastním e-mailem a telefonem: Schůzky › Nová schůzka
  za ~70 min → do 15 s e-mail s Meetem a `.ics`, událost v Google Kalendáři; Připojit se; Přidat kontakt (druhý e-mail) → pozvánka
  jen jemu, Zpět; Potvrdit účast z e-mailu → značka v panelu; Posunout o 30 min → zpráva oběma, nový čas v Googlu, starý odkaz
  na účast 404; Zrušit → zrušení oběma, kontakt v Hovorech zůstal s „Domluvit nový termín", Zpět; okno Poslat e-mail › Schůzka
  otevře formulář; formulář z Hovorů, Kontaktu, Poptávek a AI asistenta (našeptávač, nový kontakt, Escape); konzultace z `/klient`
  → pozvánka, admin posune (klient vidí nový čas a dostal e-mail) a zruší; SMS 10 min předem; Schůzky na 390 a 1280 px; Přiřadit
  nahrávku ke schůzce. **Zůstává z SC04:** konzultace bez Meetu z `/p` admin posune, ale klientovi zpráva nejde; zrušení klientem
  nepošle zprávu dalším hostům ke konzultaci. Nové nahrávky se ke schůzce samy nepřiřazují · od 2026-12-03
- [ ] **Poptávka do Hovorů a na schůzku (R-176) — projít:** zkušební poptávka z vizeon.cz s gmailem → kontakt v Kontaktech;
  Do Hovorů → řádek v Hovorech s poznámkou a hovor v kalendáři; druhá poptávka → Naplánovat schůzku na vlastní e-mail → Meet,
  pozvánka, řádek v Hovorech s textem poptávky; poptávka s termínem z objednávky → schůzka na tomtéž termínu bez kolize; 390 a 1280 px · od 2026-12-01
- [ ] **Z4–Z7 naostro (R-171, R-174):** ~~push na `main` a migrace 157 a 158~~ (2026-12-01). Projít: zkušební schůzka na vlastní e-mail → odkaz v pozvánce → Potvrdit účast → značka v kalendáři; Potřebuji jiný termín
  → zvonek; přesun schůzky → starý odkaz 404; rychlé Zaplaceno u zakázky → doplatek v Podnikání, Zpět → zmizí; zpráva klientovi
  po změně stavu odejde i po zavření stránky (fronta); připomínka konzultace den předem; nahrání PDF faktury přes nové routy
  (Z4 F5) a rezervace na `/p` bez react-hook-form (Z4 J3) — obojí v prohlížeči nikdo nezkusil; R5 heslo waitlistu · od 2026-12-01
- [ ] **Workspace: zbytek drobností z toku RD15:** (1) platbu z návštěvy salon bez modulu Příjmy vidí jen v detailu termínu a na kartě
  zákaznice; oprava částky po „Hotovo, zaplaceno" jde jen přes Zpět (2 minuty), (2) služby ze šablon mají cenu 0 Kč, takže částka u návštěvy
  i položka faktury se píšou ručně (ceny do šablon nevymýšlet, rozhodne Kryštof). Body 3–7 opravené v SP07 · `components/ws/` · od 2026-12-01
- [ ] **SP07 — test s člověkem a průchod naostro:** na produkci od 2026-12-03 (`9ec67db`, migrace 164). Kryštof sežene testera
  (úkoly v `docs/workspace/REDESIGN-APP-PLAN.md`), výsledek zapsat a opravit největší brzdu. Za přihlášením na produkci nikdo neprošel
  Zpět po „Hotovo, zaplaceno" ani fakturu za návštěvu (jedna platba, útrata se nezdvojí) · od 2026-12-03
- [ ] **Testovací účet Workspace `+rd15` (Z10):** uživatel `sobotkakrystof5+rd15@gmail.com` v Supabase `zakaziq` (id `68040753-…`) založený 2026-12-01 **přímo SQL do `auth.users` mimo hook** (souhlas Kryštofa; hook pouští jen pozvánky z produkční DB, lokálně není service role klíč). Heslo jen v ignorovaném `.env.local` worktree `z10-vzhled` (`WS_TEST_PASSWORD`). Na testovacím Neonu je majitelem `testovaci-salon` (předtím Clerk `user_3LSRYs6odA2K8Mdc4tntRTtktFP`); testovací Neon dostal migrace 141 a 147, ostatní 142–159 mu chybí. Po RD15 a SP06 uživatele smazat (`delete from auth.users where id = '68040753-a446-4060-9f7e-e73790d3abd6'`) · AUDIT-LOG 2026-12-01 · od 2026-12-01
- [ ] **KP24 dokumenty a podklady (R-162) — průchod:** ~~migrace 155 a práva~~, ~~nasazení~~ (produkce 2026-11-30, `6f08db8`). Projít: admin nahraje smlouvu (PDF i Word) → klient ji vidí a stáhne, Skrýt před
  klientem → zmizí; klient z telefonu vyfotí podklad a nahraje Word → zvonek; vystavit předávací dokument → klient ho stáhne; klient
  klikne do návrhu i do snímku živé verze a napíše komentář → položka v Procesu s výřezem, špendlík v kartě Obrázky, po novém snímku
  ten okomentovaný zůstane ve „Starších snímcích"; Profil › Nahrát fotku → klient ji vidí v kartě; 390 a 1280 px. Lupa s komentářem
  okem neověřená · od 2026-11-30
- [ ] **KP23 obrázky projektu (R-162) — průchod:** na produkci od 2026-11-30, migrace 154 (a 153) aplikované a práva `portal_app`
  i `admin_app` doplněná (bucket `chat-prilohy` a `SUPABASE_SERVICE_ROLE_KEY` už jsou). Projít: zakázka s odkazem na živou verzi (https) → Obrázky › Vyfotit živou verzi (do ~20 s; na Vercelu Chromium naostro dosud
  neběžel, jen lokálně) → klient ho vidí na Přehledu s přepínačem Počítač / Telefon; adresa na `localhost` se odmítne; galerie:
  nahrát návrh, Před + Hotové (posuvník), skrýt před klientem, pořadí, smazat; schválit hlášení z Claude Code → snímek se obnoví
  sám (vypínač u zakázky); klient cizí obrázek nestáhne; 390 a 1280 px. Karta Obrázky v adminu okem neověřená (potřebuje přihlášení) · od 2026-11-30
- [ ] **KP22 společný kalendář (R-162) — průchod:** na produkci od 2026-11-30 (migrace 153 aplikovaná, práva `portal_app` a `admin_app`
  doplněná). Projít: Kalendář › událost v adminu s „Ukázat
  klientovi" → v `/klient/konzultace` se objeví jen název a poznámka pro klienta, ne interní popis; klik do volného času otevře rezervaci
  s předvybraným časem; Přesunout a Zrušit z mřížky; „Přidat do kalendáře" stáhne `.ics`; Zapnout odběr → odkaz do Google a Apple
  kalendáře (změna události se tam do několika hodin přepíše), Vypnout → starý odkaz vrací 404; 390 a 1280 px. Okno události
  v adminu („Ukázat klientovi") okem neověřené (potřebuje přihlášení) · od 2026-11-30

- [ ] **GDPR kontaktu (Z3) — průchod naživo:** na produkci od 2026-11-30 (`633cd07`) i s migrací 156. Projít na zkušebním
  kontaktu se zakázkou, schůzkou s Meetem a fakturou: Stáhnout údaje (JSON), Smazat na žádost → zakázka „Smazaný klient",
  částky a faktura beze změny, schůzka zmizí z Google Kalendáře; první běh retence v cronu `client-retention` · od 2026-11-30
- [ ] **Cílovka péče o tělo (R-168) — co dál:** ~~(1) landing na rezervace pro salony~~ (Z10 2026-12-01: hero, Jak to funguje, Napojení, patička, ceník, ukázky bez řemesel), (2) rozhodnout kolonky o zdraví a souhlas před ošetřením (masáže, fyzio, tetování, čl. 9 GDPR), (3) ukázková data `scripts/ws-seed.mjs` jsou kadeřnictví, další obory nemají, ~~(4) Zakázky u salonů schovat~~ (ověřeno v Z10: šablony `lib/ws/templates/pece.ts` Zakázky nezapínají, vypnutý modul z menu zmizí, zapnout jdou v Nastavení › Funkce) · od 2026-11-30
- [ ] **Shrnutí samo a odeslání z Macu (R-169) — projít naostro:** na produkci od 2026-11-30 (`cfc4b05`). Zkušební schůzka
  aspoň 20 slov s přiřazeným kontaktem → do pár minut shrnutí a předvyplněná zpráva na Macu i v adminu → Poslat e-mailem
  na vlastní adresu z Macu, Zkopírovat pro WhatsApp, Otevřít WhatsApp. Od R-170 jedno shrnutí: úprava v adminu, Poslat do klientského prostoru u schůzky · od 2026-11-30
- [ ] **KP21 shrnutí po schůzce (R-162) — migrace 152, nasazení a průchod:** na produkci od 2026-11-30 (`35cdbdf`, migrace 152
  aplikovaná). Projít: schůzka ve Voice s kontaktem, který má zakázku v prostoru → Připravit shrnutí
  pro klienta (skutečný model, zkontrolovat citace a vyřazené body) → úprava → Poslat na vlastní e-mail člena → Zpět během
  15 s → znovu Poslat → zpráva v chatu u klienta, e-mail z krystof@vizeon.cz, zaškrtnutá položka v Procesu čeká na „Ano, chci";
  konzultace bez nahrávky → Napsat ručně; karta na Dnes; 390 a 1280 px. **Model ani Resend nikdo nezkusil naživo** · od 2026-11-30
- [ ] **KP20 záznam práce (R-162) — projít naživo:** na produkci od 2026-11-28 (`0dcc713`) i s migrací 151. Projít: položka přijatá → Začít (položka na „Pracuji na tom") → Hotovo s větou
  → klient u položky vidí větu a den bez délky; druhé stopky nejdou; ruční zápis; Smazat + Zpět; `/dashboard/proces`
  na 390 a 1280 px; karta na Dnes; hlášení se `--polozka` (skript do projektů klientů zkopírovat znovu) a po schválení
  záznam u položky. Zvonek po 4 h ověří jen čas · od 2026-11-28
- [ ] **KP19 Proces (R-162) — projít naživo:** na produkci od 2026-11-28 i s migrací 150. Projít: zpráva → „Chci tohle udělat"
  → zvonek → Přijmout → Poslat ke kontrole → v prostoru Sedí; „Ještě upravit"; PDF „Co jsme si domluvili" · od 2026-11-28
- [ ] **Klientský prostor 3. vlna (R-162) — KP18 projít naživo:** na produkci od 2026-11-28 (`c5adad1`, migrace 149
  přes Neon MCP, v evidenci). Zbývá: Profil › Kontakt pro klienty vyplnit a projít `/klient` na telefonu (Zavolat,
  věta mimo dostupnost, Termíny, Kalendář, `?zakazka=`). Dál KP19 (Proces) · od 2026-11-28
- [ ] **Spuštění SP02, SP04, SP05 — dohled na produkci:** nasazeno 2026-11-28 (`b9d3c75`), admin od 2026-11-28 běží
  rolí `admin_app` (`DATABASE_URL` Production přepnutá přes Vercel CLI, nové nasazení; připojení vlastníka jen v ignorovaném
  `.claude/worktrees/spusteni-sp02/.env.production.local` jako `DATABASE_URL_OWNER` — při úklidu worktree soubor přesunout;
  ověřeno 2026-11-28 večer: produkce se k Neonu připojuje jen rolí `admin_app`, 6 h bez běhových chyb).
  Zbývá: (1) projít přihlášený admin (Dnes, Zakázky, Faktury vystavení + PDF, Klienti, Kontakty) — kdyby něco hlásilo
  `permission denied`, návrat `vercel env update DATABASE_URL production` s `DATABASE_URL_OWNER`; (2) první denní souhrn
  29. 11. v 8:00; (3) pravidla WAF (K9, `STATE.md`); (4) Pozvat klienta a průvodce na 390 a 1280 px; (5) migrace teď jen
  přes `DATABASE_URL_OWNER` nebo Neon MCP a po nové tabulce znovu `node scripts/admin-create-role.js --env …` · od 2026-11-28
- [ ] **SP03 platby v sandboxu neproběhlo:** omezený sandboxový klíč nesmí Test clocks ani Subscriptions Write a párování
  Stripe CLI (`stripe login --project-name zakaziq`) dvakrát vypršelo; Kryštof SP03 odložil. Ve stejném kroku zrušit
  předplatné `sub_1UOv…` smazaného účtu „ahoj" v sandboxu a klíči přidat Subscriptions Write (bez něj padá Zrušit účet) · od 2026-11-28
- [ ] **SP01 přihlášení do Workspace naostro neprošlo:** pozvánka → heslo → kód → zapomenuté heslo s aliasem `+spusteni`
  nikdo nezkusil (Supabase K3 podle Kryštofa nastavené). Udělat spolu se SP06 · od 2026-11-28
- [ ] **K1 Stripe live — aktivace neprošla ověřením totožnosti:** účet ZAKAZIQ má smlouvu o službě „Incomplete“ a ověření osobních údajů ve formuláři aktivace neprošlo. Kryštof to řeší s podporou Stripe. Do jejich odpovědi ve formuláři nic neměnit. Když Stripe odmítne, rozhodnout o jiné cestě (jiný majitel účtu, jiná platební brána, nebo odklad). K7 a K8 čekají. Z K7 hotové 2026-11-28 (agent v Chromu): webhook „ZakazIQ produkce“ (`we_1Ugt0oRC72Iq33LIgC4eLscQ`, `https://www.zakaziq.cz/api/stripe/webhook`, API `2026-08-26.dahlia`, 9 událostí), Branding (ikona, barvy `#23478b`), účtenka po platbě, Google Pay. Zbytek (produkt a cena, omezený klíč, portál, e-maily předplatného, šablona faktury) Stripe do aktivace nepustí. Podpisový klíč webhooku dát do Vercelu až spolu s live klíči, jinak se rozbije sandbox · od 2026-11-28
- [ ] **SP06 blokované:** Stripe live (K1, K7, K8) a podle R-164 přesun na Cloudflare (SP-CF) před ostrým průchodem · od 2026-11-28

- [ ] **Pozvánka při potvrzení poptávky (R-161) — migrace a průchod:** ~~(1) migrace 146~~ a ~~(2) nasazení~~ (2026-11-28), zbývá (3) zkušební poptávka z vizeon.cz s vlastním e-mailem → Potvrdit → toast
  „Klientovi jde e-mail s pozvánkou" → e-mail „Vaše poptávka je potvrzená" → Vytvořit přístup (e-mail pevný) →
  přihlášení stejným e-mailem → zakázka v prostoru. Ověřeno jen testy nad PGlite a vzhledem přihlášení (390 a 1280 px)
  · od 2026-11-28
- [ ] **Opravy klientského prostoru (R-156) — projít naživo:** na produkci od 2026-11-28 (`eefdd68`, migrace 143
  a 144). Ověřeno testy, buildem a na localhostu proti testovacímu Neonu; za přihlášením na produkci ne. Projít:
  „Zaplaceno" ve výpisu faktur myší (nesmí otevřít detail), termín ve Zprávách, NPS v Profilu, u klienta druh faktury
  a název zakázky „firma · druh práce", odkaz ve zprávě chatu je klikací · od 2026-11-28
- [ ] **Navrhovač nabídek N2–N4 (R-155) — vyzkoušet naostro:** ~~(1) migrace 142 na produkci~~ (2026-11-27, Neon MCP,
  v evidenci), ~~(2) sloučit do `main` a nasadit~~ (2026-11-27, `afe75fc`), ~~(3) projít Nabídky › Cenová pravidla~~
  (2026-11-28: Plus a e-shop potvrzené, pásmo podle přínosu za měsíc R-157 na produkci od 2026-11-28 `eed30ca`;
  editor a formulář pravidel za přihlášením neviděné), (4) první skutečná nabídka: rozbor firmy → koncept →
  upravit → Poslat nabídku na vlastní e-mail → otevřít odkaz na telefonu → vybrat variantu → zvonek, (5) karta
  i stránka za přihlášením na 390 a 1280 px. Cloudová úloha čte skill z `main`, odhad hodnoty posílá od nasazení
  `afe75fc`; starší rozbory dají návrh jen z ceny zakázky · od 2026-11-27
- [ ] **Fakturační údaje klienta (R-153) — průchod naživo:** kód na produkci od 2026-11-27 (`7cfd718`),
  migrace 140 taky (testovací Neon ji nemá). Ověřeno testy nad PGlite, `tsc` a vzhled obou formulářů na dočasné stránce
  s vymyšlenými daty (1280 a 390 px); za přihlášením ne. Projít: Kontakty › karta (Sídlo, Načíst z rejstříku,
  Uložit → koncept faktury té zakázky má nové sídlo), `/dashboard/faktury/nova` (výběr zakázky doplní vše včetně
  telefonu, PDF má e-mail a telefon odběratele), po vystavení má kontakt IČO a sídlo · Kryštof · od 2026-11-27
- [ ] **Nabídka nahrát hovor (R-152) — vyzkoušet naostro:** aplikace nainstalovaná 2026-11-27, ověřeno jen testy
  a snímkem karet. Projít: Meet v Chrome (karta do ~5 s od zapnutí mikrofonu, hlavička „Google Meet"), Teams, Zoom,
  WhatsApp, Meet v Safari (proces WebKitu), Teď ne (do konce hovoru se neozve), Nahrát schůzku (lišta s časem, ve
  schůzce aplikace „Google Meet"), odchod z hovoru → do ~20 s „Hovor skončil?", Nahrávat dál, bez odpovědi konec za
  2 min. Hlídat falešné nabídky (prohlížeč s mikrofonem bez hovoru) a jestli Meet při ztlumení mikrofon nepouští
  (pak by se ptal na konec uprostřed hovoru) · od 2026-11-27
- [ ] **Schůzky ve Voice (R-151) — vyzkoušet naostro:** na produkci od 2026-11-27 (`c10be81`, migrace 139), aplikace
  na Macu nainstalovaná. Od 2026-11-28 průvodce první schůzkou (kontrola obou stran, upozornění na ticho, přiřazení
  ke kontaktu z Macu), server na produkci od 2026-11-28 (`89eb51c`). Zbývá: zkušební online schůzka (Meet se sluchátky i bez nich, aspoň 10 minut): přepis obou stran, ozvěna bez sluchátek,
  Shrnout pomocí AI, přiřazení ke kontaktu v adminu, (5) co dělá tap při přepnutí výstupu (AirPods během hovoru —
  tap zůstane na původním zařízení). Fronta promluv bez sítě přežije jen do ukončení aplikace · od 2026-11-27
- [ ] **ZakazIQ Voice — milník 1 naostro (VO04–VO06):** po certifikátu „ZakazIQ Voice vývoj" `make -C voice-mac run`
  (z větve `admin/voice-mac`), povolit Mikrofon, Sledování vstupu a Zpřístupnění, klíč zařízení z adminu, pak:
  podržet fn a mluvit v TextEditu, Mailu, Zprávách, Slacku, Safari, Terminálu a Claude (zapsat do plánu, kde vložení
  prošlo), dvojí fn, Esc v dialogu, pravý ⌥, pole pro heslo, Wi-Fi vypnout → fronta → zapnout, přepnout aplikaci
  během zpracování, schránka s obrázkem se vrátí, p50 z 10 krátkých diktátů; lišta: focus při psaní, druhý monitor,
  celá obrazovka, omezit pohyb · `voice-mac/` · od 2026-11-26
- [ ] **ZakazIQ Voice — dokončit VO00:** (1) ~~`GROQ_API_KEY`~~ v `.env.local` i ve Vercelu Production a ~~Zero Data Retention v Groq~~ (Kryštof)
  od 2026-11-27,
  (2) nahrát ~10 vět vlastním hlasem jako `*.m4a` + `*.txt` s přesným textem do `~/ZakazIQ-voice-test/`
  (e-mail klientovi, Slack, zadání pro Claude s anglickými slovy, čísla a data, „ZakazIQ", „Prvotka",
  „VIZEON") a pustit `node scripts/voice-stt-test.mjs ~/ZakazIQ-voice-test` bez nápovědy i s `--napoveda`,
  (3) certifikát pro podpis — přesunuto do bodu VO03 níž. Groq i OpenAI zatím jen na syntetickém hlasu
  (plán 12a) · Kryštof · od 2026-11-25
- [ ] **ZakazIQ Voice — dokončit VO03 (certifikát a ověření naostro):** (1) Kryštof: Přístup ke klíčenkám → Asistent
  certifikátů → Vytvořit certifikát, název „ZakazIQ Voice vývoj", typ identity Self Signed Root, typ certifikátu
  **Code Signing** (důvěru nastavovat netřeba, ověřeno na dočasné klíčence), (2) `make -C voice-mac run` (při prvním
  podpisu heslo k Macu a „Vždy povolit"; bez certifikátu zatím `SIGN_ID=-`), (3) na www.zakaziq.cz/dashboard/voice
  › Zařízení nový klíč, vložit do okna, adresa www.zakaziq.cz, Vyzkoušet připojení → „Připojeno k zařízení …"
  (server je na produkci od `b319355`), (4) povolit mikrofon
  a zpřístupnění, `make -C voice-mac install` znovu a zkontrolovat, že se na povolení neptá znovu · od 2026-11-26
- [ ] **ZakazIQ Voice — čištění se skutečným modelem neověřené (VO07):** zlatá sada běží s podvrženými odpověďmi.
  Pustit `node scripts/voice-eval.mjs --ano` (volá Claude, stojí pod 1 Kč) a výsledek zapsat do plánu oddíl 14;
  po VO06 navíc 10 skutečných diktátů v Mailu, Slacku a Claude (kolik skončilo `raw` a proč) · Kryštof · od 2026-11-26
- [ ] **ZakazIQ Voice — denní strop nezastaví přepis:** nad `daily_cost_cap_usd` se jen přeskočí čištění (D-V11),
  přepis běží dál až do limitu 400 diktátů za hodinu na zařízení; ukradený klíč tak do zneplatnění stojí jednotky USD
  za hodinu. Návrh pro VO12: nad násobkem stropu odmítnout i přepis (429) — rozhodne Kryštof · DECISIONS #057 (g) · od 2026-11-26
- [ ] **ZakazIQ Voice — `AGENT_KEY_PEPPER` chybí v lokálním `.env.local`:** bez něj lokálně nejde přidat zařízení
  a `/api/public/voice/*` vrací 503. Doplnit libovolný náhodný řetězec aspoň 32 znaků, jen pro vývoj;
  produkce má vlastní ve Vercelu · Kryštof · od 2026-11-26
- [ ] **ZakazIQ Voice — rozbor AI z oprav se skutečným modelem neověřený (VO08):** běží jen s podvrženou odpovědí.
  Ověřit „Spustit učení teď“ v adminu, až bude ≥ 8 opravených diktátů (role `smart`, do pár korun), a jestli
  návrhy pravidel dávají smysl · od 2026-11-26
- [ ] **ZakazIQ Voice — `/dashboard/voice` za přihlášením neověřené:** vzhled ověřen jen na dočasné stránce
  s vymyšlenými zařízeními (1280 a 390 px, bez přetečení, plochy ≥ 44 px, konzole bez chyb). Projít
  s přihlášením: Přidat zařízení → klíč ukázaný jednou, po obnovení stránky už ne → Zneplatnit → Zpět.
  Blok s klíčem okem nikdo neviděl (stejné třídy jako klíč webu, KP17) · od 2026-11-26
- [ ] **Navrhovač N4 (R-158) — projít naživo:** na produkci od 2026-11-28 (`159b8de`). Projít: zkušební poptávka z vizeon.cz s webem firmy → kontakt, rozbor sám,
  zvonek; bez webu → věta v upozornění o poptávce; firma od asistenta, která řekne ano → rozbor; kontakt se schůzkou
  ve Voice → u konceptu Ze schůzky → Načíst → Použít → Uložit. Hlídat spotřebu limitu předplatného (až 10
  automatických rozborů denně) a jestli spam z formulářů nezakládá kontakty · od 2026-11-28
- [ ] **Navrhovač: nová nabídka a ukázka (R-160) — dopojit Growth OS a projít:** ~~(1) migrace 145 na produkci~~
  (2026-11-28, Neon MCP, v evidenci), ~~(2) push na `main`~~ (2026-11-28, `6c66642`). Zbývá: (3) strana Growth OS je
  v kódu 2026-11-28 (autopilot D-143, větev `claude/zakaziq-ukazka` `d6bc1d5`, 263 testů, vstup
  `https://navrhy.vizeon.cz/api/zakaziq-demo`, firma do D1 mimo frontu robota); zbývá push autopilota a `ZAKAZIQ_DEMO_KEY`
  do Cloudflare Pages (klíč v Klíčence `zakaziq-growth-os-demo-key`; `GROWTH_OS_DEMO_KEY` a `GROWTH_OS_DEMO_URL` jsou ve Vercelu Production
  od 2026-11-28), pak ZakazIQ nasadit znovu, (4) projít naživo: Nabídky › Nová
  nabídka s webem firmy → karta kontaktu → koncept → „Jak je cena složená" → u firmy s ukázkou od robota (Kovarson,
  Reality Dvořák) „Odeslat e-mail" na vlastní adresu. Vzhled ověřen jen na dočasné stránce s vymyšlenými daty
  (1280 a 390 px) · od 2026-11-28
- [ ] **Navrhovač nabídek N1 (R-149) — zbývá karta a pár drobností:** ~~migrace 137 a nasazení~~, ~~klíče, úloha
  a spouštěč~~, ~~přístup k síti Full~~ (2026-11-28, s Limited úloha `gave_up`), ~~zkouška na 5 firmách~~ (2026-11-28,
  5× odevzdáno, plán oddíl 11.1). Zbývá: (1) projít kartu „Rozbor firmy" na 390 a 1280 px na produkci
  (`/dashboard/kontakty/<id>` u pěti testovaných firem), (2) oprava skillu (falešné vady webu z cloudu) platí až po
  pushi na `main` — ověřit dalším rozborem, že rozbor webu Reality Dvořák nebo tesaře už nehlásí jako nefunkční,
  (3) obor „instalatérství" u Kovarsonu v `outreach_leads` je špatně (je to výrobce kotlů), (4) pět konceptů nabídek
  z testu (stav `draft`) nechat, nebo smazat podle Kryštofa; před odesláním zkontrolovat text pro klienta
  (u Reality Dvořák slibuje „spolehlivě dostupný web" kvůli falešné 503), (5) prostředí „ZakazIQ most Wispr"
  nese rozbory, název je po R-145 zavádějící (přejmenovat, nemazat) · od 2026-11-26
- [ ] **Oprava a stažení faktury (R-148) — nasadit a projít naživo:** ověřeno testy nad PGlite a `tsc`,
  v prohlížeči ne. Projít za přihlášením: detail 2026001 → Stáhnout PDF (uloží soubor), Opravit fakturu →
  formulář s údaji a poznámkou „Nahrazuje fakturu 2026001.“ → Vystavit opravenou → nová má další číslo,
  2026001 je stornovaná, rozpis zakázky ukazuje jen novou → Poslat e-mailem · od 2026-11-26
- [ ] **Faktura 2026001 klientce nedorazila:** na produkci má `sent_at` 2026-11-26 17:04 a Resend e-mail přijal
  (je v jeho dashboardu); kód bez PDF neodesílá. Stav doručení (doručeno / vráceno / spam) nikdo neviděl: webhook
  R-146 v Resendu není nastavený. Zkušební odeslání z repa nešlo — **lokální `VIZEON_RESEND_API_KEY` je neplatný**
  (Resend 401), produkční je ve Vercelu jako sensitive. Zjistit stav v Resendu (detail e-mailu), nastavit webhook
  R-146, a hlavně **doplnit IBAN do Údajů dodavatele**: 2026001 nemá účet ani QR, klientka ji nemá jak zaplatit.
  Pak „Opravit fakturu“ (R-148) a poslat znovu · Kryštof · od 2026-11-26
- [ ] **vizeon.cz odporuje cenovým pravidlům (R-147):** správa 480 Kč místo 999 Kč, kód zůstává VIZEONu,
  copywriting mimo cenu, „dohodnutý počet kol". Zadání pro repo webu
  `new - area of zakaziq/prompty/admin/vizeon-web-podminky-a-sprava.md`, spouští Kryštof · od 2026-11-25
- [ ] **Doručení pozvánek a faktur (R-146) — nastavit a projít:** ~~(1) migrace 135 na produkci~~ (2026-11-25), ~~migrace 170 (faktury)~~ (2026-12-07), (2) v Resendu (účet
  s doménou vizeon.cz) Webhooks → Add endpoint `https://www.zakaziq.cz/api/resend/vizeon` s událostmi
  `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`,
  `email.suppressed`, (3) podpisový klíč `whsec_…` do Vercel Production jako `VIZEON_RESEND_WEBHOOK_SECRET`,
  pak nasazení, (4) zkušební schůzka na vlastní e-mail → do minuty „Pozvánka dorazila"; na `bounced@resend.dev`
  → „nedorazila" a upozornění ve zvonku. Pozvánky odeslané před nasazením štítek nemají a zůstanou „odešla".
  Ověřeno jen testy nad PGlite a dočasnou stránkou s vymyšlenými daty · Kryštof · od 2026-11-25
- [ ] **Zbytky Schůzek z Wispr Flow (R-145):** vypnutá cloudová úloha `trig_013Y7qZxCW55vP1K6THsPR55` a prostředí „ZakazIQ most Wispr" (Network
  secret se starým, už neplatným klíčem) smazat na claude.ai/code/routines · od 2026-11-25

- [ ] **Opravy z auditu — projít naživo za přihlášením:** na produkci od 2026-11-25 (`718e985`), ověřené
  jen zvenku. Projít: po kroku s heslem bez kódu otevřít `/dashboard/kontakty` (má skončit na `/login`),
  Finance › Podnikání a zakázka se zaplacenou fakturou („Peníze dorazily"), chat v adminu i v `/klient`
  (v Network žádné obnovení stránky každých 10 s), editor startupu (Waitlist DB URL jen pro zápis —
  uložení projektu stávající připojení zašifruje). **Otočit heslo databáze waitlistu** v Neonu (R5 v
  `plans/ukoly-z-auditu.md`, dřív leželo nešifrovaně a chodilo do prohlížeče) · Kryštof · od 2026-11-24
- [ ] **Profil dodavatele bez IBANu:** produkční `admin_settings.issuer_profile` je od 2026-11-24 přepsaný na
  skutečné údaje (Kryštof Sobotka, VIZEON, IČO 29977231, neplátce, údaj o zápisu, vizeon.cz; SQL na souhlas
  Kryštofa). Chybí **IBAN** (bez něj faktura nemá účet ani QR) a případně DIČ. Doplnit v Faktury › Údaje
  dodavatele · Kryštof · od 2026-11-24
- [ ] **Faktury R-142 a R-143 — projít naživo:** na produkci od 2026-11-24 (`aaa3215`, migrace 131–133).
  Formulář a pruh ověřené jen na dočasné stránce s vymyšlenými daty (1280 a 390 px), logika testy nad PGlite.
  Projít za přihlášením: Údaje dodavatele (doplnit IBAN), zakázka s cenou → Zálohová 30 % → zaplatit →
  Částečná → Finální, PDF všech tří, karta Platby za zakázku, koncept po přepnutí zakázky na Hotovo
  · od 2026-11-24

- [ ] **Jeden klient, jedny údaje (R-141) — projít naživo:** kód i migrace 130 jsou na produkci od 2026-11-24.
  Projít: firma od asistenta se souhlasem má v detailu
  „Upravit telefon a e-mail", oprava e-mailu v Kontaktech se objeví v Hovorech, v okně schůzky a u budoucí
  schůzky; okno události v kalendáři našeptá kontakt a vyplní telefon i e-mail (390 a 1280 px, Escape zavře
  jen našeptávač). Ověřeno jen testy nad PGlite, `tsc` a buildem · od 2026-11-24
- [ ] **Growth OS neposílá e-mail nadiktovaný v hovoru:** `email_jiny` jde do e-mailu s ukázkou, ale ne do
  `leads.email`, a v datech z hovoru je zakrytý. Zadání pro autopilota
  `new - area of zakaziq/prompty/admin/growth-os-email-z-hovoru.md` · od 2026-11-24
- [ ] **Text e-mailu s fakturou (R-139) — projít naživo:** migrace 129 je na produkci od 2026-11-23. Projít Faktury › Údaje dodavatele (uložit, náhled,
  překlep v proměnné) a odeslat fakturu na vlastní e-mail. **Uložení ani odeslání přes Resend naživo neověřené** · od 2026-11-23

- [ ] **Ochrana proti DDoS (R-138) — zapnout WAF a projít:** (1) Vercel WAF pravidla z `.claude/security/STATE.md`
  (strop `/api/public`, přihlášení, celý web; nejdřív v režimu `log`) — MCP pro firewall vrací 404, nastaví Kryštof
  z dashboardu nebo CLI, (2) po nasazení hlídat, že brána nezastaví legitimní provoz (429 v runtime logách,
  `FRONT_GATE=off` jako záchrana), (3) zkušební stažení PDF při souběhu, (4) e-maily s odkazem a tlačítkem vizuálně
  v Gmailu a Apple Mailu. **Ověřeno jen testy, `tsc` a buildem** · od 2026-11-20

- [ ] **Připomínky schůzek (R-137) — projít naživo:** ~~migrace 128 a 120~~, ~~klíče ve Vercelu~~
  (`MEETING_REMINDERS_SECRET`, `ODORIK_API_USER`, `ODORIK_API_PASSWORD` — nasazení `dpl_5TCi…`
  vzniklo až po nich), ~~spouštěč~~ (pg_cron v Supabase, 200 každou minutu, `reminders_tick_at` se
  zapisuje), ~~nasazení~~ (`c23adf5`, 2026-11-23, bez běhových chyb), ~~fronta a e-mail přes Resend
  na produkci~~ (2026-11-23, 17 zkušebních schůzek, viz changelog). Zbývá, co jde jen přes
  přihlášený admin a skutečný telefon: **zkušební schůzka** na vlastní e-mail a telefon za ~70 minut
  — pozvánka s `.ics` (Google Meet), SMS 10 minut předem (ověří údaje Odoriku), přesun (čas
  v Googlu), smazání (zmizí z Googlu). Cenu SMS Odoriku zjistit v jeho ceníku · Kryštof · od 2026-11-23
- [ ] **„Direktor" v textu pozvánky:** Kryštof chtěl v pozvánce doporučit „mít otevřený direktor",
  nevíme, co tím myslí; do výchozího textu se nedalo · od 2026-11-23


- [ ] **Landing vede do registrace, která nejde dokončit naostro:** „Vyzkoušet 14 dní zdarma" na
  www.zakaziq.cz otevře registraci vývojové instance Clerku (nápis *Development mode*, ověřeno
  2026-11-21). Rozhodnuto (R-134): do spuštění Workspace na Supabase vede hlavní akce na formulář
  „Chci to vyzkoušet" — **na produkci od 2026-11-21 (`1e3c993`)**, ověřeno na www.zakaziq.cz
  (odkazy, předvyplnění, konzole bez chyb); skutečné odeslání formuláře nezkoušeno. Po spuštění F2 přepnout
  `SIGNUP_OPEN` v `components/marketing/content.ts` na `true`. Ověřit, jestli Vercel Production nemá testovací klíč
  Stripe — pak by si kdokoli s testovací kartou založil na produkci předplatné zdarma · od 2026-11-21

- [ ] **E-maily z Hovorů (R-132) — projít naživo:** v prohlížeči ověřené jen okno na fiktivním
  kontaktu (390 a 800 px) a logika testy nad PGlite s podstrčeným Googlem a Resendem. Zbývá po
  nasazení: (1) Profil → Propojit Google účet, pokud ještě není (jinak je karta schůzky vypnutá),
  (2) Hovory → u kontaktu s vlastním e-mailem pošli Nabídku a Schůzku na vlastní adresu: v e-mailu
  má být termín, tlačítko Připojit se, odkaz na vizeon.cz, v Google Kalendáři událost s Meetem,
  v Hovorech příští akce „Schůzka přes Google Meet" a poznámka s odkazem, (3) kontakt s propojenou
  událostí v kalendáři: událost se posune a dostane „Připojit se", (4) Nabídka: pole Cena se
  předvyplní z odhadované hodnoty kontaktu. **Doručení a skutečný Meet nikdo nezkusil** · Kryštof · od 2026-11-20

- [ ] **AI asistent jako CRM (R-120) — propojit s Growth OS:** ~~migrace 119~~ na produkci
  (Kryštof 2026-11-18), ~~merge a deploy~~ (`4408221`, 2026-11-18). Zbývá:
  (3) zadání
  `new - area of zakaziq/prompty/admin/growth-os-ai-asistent-crm.md` v Claude Code v repu autopilota
  (kontrakt v2, odeslání hned po hovoru, Resend webhook, měření ukázky, náhled, Odorik, zpětný kanál),
  (4) projít na produkci Přehled, Kontakty a detail na 390 a 1280 px. **Nic z toho nikdo neviděl
  na skutečných datech** · od 2026-11-18

- [ ] **Koncepty faktur (R-117) — nasadit a projít naživo:** kód na větvi `admin/faktury-koncepty` (worktree `../ZakazIQ-faktury`), na produkci není. Migrace 117 je podle Kryštofa na produkci, merge do `main` 2026-11-17. Zbývá průchod: zakázka → Hotovo → do 15 s koncept v Ke schválení → doplnit adresu → Schválit a poslat na vlastní e-mail → PDF v příloze, číslo v řadě; Zpět během 10 s nic nepošle; pravidelná faktura se dnem = dnešek se objeví až po běhu cronu. **Odeslání přes Resend s PDF nikdo nezkusil naživo** · od 2026-11-17
- [ ] **Dotazník R-119 — projít naživo:** migrace 118 je na produkci (pustil Kryštof 2026-11-18)
  a kód taky (`70abbed`). Zbývá: (1) vložit odkaz na recenzi z Google profilu firmy do Profilu
  → Recenze na Googlu, (2) zkušební zakázka s vlastním e-mailem → Hotovo → po 15 s e-mail
  z krystof@vizeon.cz, klik na číslo → známka uložená, dokončit formulář pro 10, 7 a 3
  (u 3 upozornění do zvonku i e-mailem), (3) e-mail v Gmailu, Seznamu a Apple Mailu na
  telefonu. **Doručení ani formulář nad skutečnou databází nikdo nezkusil** · Kryštof · od 2026-11-17
- [ ] **Asistent jako chat (R-113) neověřený naživo ani v prohlížeči:** ověřeno testy, `tsc`, buildem a živě se Sonnetem nad smyšleným přehledem (4 ze 4), ale ne v prohlížeči nad skutečnými daty. Projít: věta bez času → otázka → odpověď „ve tři" → zapsáno jednou; „posuň to na čtvrtou" v témže chatu; „oprav Novákovi telefon"; „zapamatuj si…" a že se paměť objeví v dalším chatu; nový chat po „Nový chat". Hlídat, jestli se neptá zbytečně (otravné) a jestli Sonnet nestojí víc, než je odhad · od 2026-11-17
- [ ] **Hovory od asistenta (R-112) — spustit a projít:** ZakazIQ strana je na produkci
  (`2cf1447`, `POST /api/public/outreach` bez klíče vrací 401), klíč ve Vercelu i v GitHub
  Secrets, migrace 114 podle Kryštofa venku. Zbývá: (1) push `claude/zakaziq-admin-sync`
  v autopilotu (commit `91c286d`), (2) jednou workflow „Synchronizace do ZakazIQ" s volbou
  „všechny", (3) projít Hovory › Od asistenta na 390 a 1280 px, převzetí do Hovorů (hovor
  v kalendáři ve správný čas) a „Nemá zájem" se Zpět
  · `docs/admin/GROWTH-OS-PLAN.md` oddíl 6 · Kryštof · od 2026-11-17
- [ ] **Schůzky s Google Meet (R-114) — projít naživo:** kód na produkci od `2cf1447`; nastavení je hotové 2026-11-17
  (Google Cloud projekt `zakaziq-admin` pod organizací vizeon.cz, Calendar API, souhlas
  Internal se scope `calendar.events`, klient „ZakazIQ admin web"; ve Vercelu Production
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY`, `VIZEON_RESEND_API_KEY` —
  klíč Resendu jen pro odesílání z vizeon.cz; migrace 114 a 115 podle Kryštofa na produkci).
  Zbývá Profil → Propojit Google účet a zkušební schůzka na vlastní e-mail. **Naživo nic nezkoušeno** —
  Google ani Resend jen s podstrčenými odpověďmi v testech · `docs/admin/GROWTH-OS-PLAN.md`
  oddíl 6 · Kryštof · od 2026-11-17
- [ ] **AI asistent (R-118) — nasadit a projít:** (1) migrace 116 na produkci, (2) deploy ZakazIQ,
  (3) push `claude/zakaziq-admin-sync` v autopilotu, (4) jednou `npm run zakaziq:report -- --od 2026-11-10`
  a workflow „Synchronizace do ZakazIQ" s „všechny", (5) projít `/dashboard/ai-asistent` na 390
  a 1280 px: Kontakty → Poslat pozvánku (termín a úvod s dnem hovoru), Reporty a detail dne,
  Analýza a zkopírování promptu. Bez migrace 116 endpoint vrací 503 a autopilot po každém reportu
  pošle notifikaci · Kryštof · od 2026-11-17
- [ ] **Growth OS neeviduje otevření ukázky ani e-mailu:** `demos.views` a `emails.opened_at`
  v D1 nikdo neplní, takže fronta „otevřel ukázku" zatím nenastane · práce v autopilotu
  (plán krok 7) · od 2026-11-17

- [ ] **Asistent (R-111) na produkci, ale v prohlížeči neověřený:** projít s přihlášením na produkci na 390 a 1280 px — diktování (povolení mikrofonu, Safari `audio/mp4`), věta se dvěma akcemi, toast „Zpět", „Vrátit" u kroku, faktura na klepnutí, věta na detailu zakázky (nesmí se provést sama). Dotazy na data (A4) projít na produkčních datech — testovací Neon nemá tabulky adminu, takže živě běžely jen nad podstrčenými daty · `docs/admin/ASISTENT-PLAN.md` · od 2026-11-16

- [ ] **KP12 projít naživo:** na produkci od 2026-11-21 (`fa79603`), migrace 121 od 2026-11-20. Projít:
  Nastavení › Služby (založit čtyři služby, napsat etapy Webu, přetáhnout pořadí, smazat a Zpět), nová
  zakázka se službou Web (termíny od začátku, úprava etapy), detail (stav jedním klikem se Zpět, termín,
  procenta v hlavičce i formuláři), `/klient` (osa, „Mám hotovo", Vrátit, zvonek). Ověřeno jen PGlite
  a dočasnou stránkou s vymyšlenými daty na 390 a 1280 px · od 2026-11-18
- [ ] **KP10 — zbývá krok 7, pilot s jedním klientem:** kroky 6 (nasazení, Supabase) a 8 (živý audit,
  0 chyb) hotové 2026-11-21. Pilot podle `docs/klientsky-prostor/PILOT.md` smí začít, až bude mít admin
  druhý faktor (kritérium 5, samostatný bod níž). Pro prostor pro všechny dál: DPA Neonu, Googlu a OpenAI
  v účtech neověřené (`GDPR.md`, Vercel bez DPA přijato v R-133), kontrola textu `/klient/soukromi`
  Kryštofem a zpracovatelé ve smlouvě s klientem. Kritéria v plánu, oddíl 11.1 · od 2026-11-20
- [ ] **KP17 projít naživo:** na produkci od 2026-11-21 (`fa79603`), migrace 126 od 2026-11-20, nová env
  není. Projít: zakázka → Poptávky z webu → Vytvořit klíč → klíč do env webu klienta → zkušební příkaz
  (`{"ok":true}`, v kartě „Zkušební událost dorazila") → skutečné odeslání formuláře → číslo v adminu
  i v `/klient` (Přehled, panel O zakázce, detail projektu). **Žádný web klienta zatím napojený** —
  napojení podle `docs/klientsky-prostor/NAPOJENI-WEBU-KLIENTA.md` je práce v repozitáři webu klienta.
  Vzhled ověřen jen na dočasné stránce s vymyšlenými daty · od 2026-11-20
- [ ] **KP16 projít naživo:** na produkci od 2026-11-21 (`fa79603`), migrace 125 od 2026-11-20. Projít
  na 390 / 768 / 1280 / 1440 px: přihlášení s nepřečtenou zprávou otevře chat, bez ní Přehled; „Čeká
  na vás" (schválení, „Mám hotovo", faktura po splatnosti, hodnocení); panel O zakázce u chatu a na
  telefonu z tlačítka (i); Faktury a Konzultace přes víc zakázek; hodnocení hotové zakázky se objeví
  v Hodnocení adminu; etapa na Hotovo → za 15 s e-mail klientovi z krystof@vizeon.cz, druhá do 24 h
  nepřijde; odkaz „Přihlásit se do vašeho prostoru" na `/p`. **Resend ani skutečná data nikdo
  nezkusil** · od 2026-11-20
- [ ] **KP15 projít naživo:** na produkci od 2026-11-21 (`fa79603`), migrace 124 od 2026-11-20, bucket
  `chat-prilohy` založen 2026-11-21. Projít na 390 / 768 / 1280 / 1440 px: klient napíše, nadiktuje
  a pošle screenshot → do 10 s ve Zprávách adminu, zvonek; odpověď z telefonu; dvě fajfky po přečtení;
  e-mail klientovi jen když chat nemá otevřený; „Ke schválení" → Schvaluji / Chci změny; „Udělat
  z toho zadání" → Požadavky klientů; foto z telefonu nad 4 MB se zmenší. **Supabase Storage, Resend
  ani přepis hlasu v chatu nikdo nezkusil naživo** · od 2026-11-20
- [ ] **KP14 projít naživo:** na produkci od 2026-11-21 (`fa79603`), migrace 123 od 2026-11-20. Projít:
  Kalendář › Přidat › Volno pro klienty (jednou i každý týden), plocha v Týdnu a Dni, detail volna
  a smazání jen dne i celé řady se Zpět; `/klient` › projekt › Domluvit konzultaci (den, čas, popis)
  → do minuty odkaz na Meet v e-mailu z krystof@vizeon.cz, v kalendáři adminu i v Hovorech; Přesunout
  a Zrušit (+ Vrátit); `/p` rezervace jen ve volnu, bez volna věta „Volný termín teď nemám". **Google
  Meet ani Resend nikdo nezkusil naživo** (jen testy s podstrčenými odpověďmi); vzhled ověřen na
  dočasné stránce s vymyšlenými daty na 375 a 1280 px · od 2026-11-20
- [ ] **KP13 projít naživo:** na produkci od 2026-11-21 (`fa79603`), migrace 122 od 2026-11-20. Projít:
  zakázka propojená s klientem → `/klient` › projekt ukáže Cenu, Zaplaceno, Zbývá; vystavit fakturu →
  objeví se „Čeká na zaplacení", Stáhnout PDF (shodné s PDF v adminu), Zaplatit QR kódem v bance (jen
  s IBANem v profilu dodavatele); označit zaplaceno → Zbývá klesne v adminu i u klienta; storno;
  archivní faktura s nahraným PDF. **Změna adminu (R-125):** zkontrolovat „Nezaplaceno" ve výpisu
  zakázek a v Podnikání — u zakázek se zaplacenou fakturou bez „Peníze dorazily" teď klesne. Ověřeno
  jen PGlite a dočasnou stránkou na 390 a 1280 px · od 2026-11-18
- [ ] **KP11 — zbytek průchodu:** naostro 2026-11-21 prošla pozvánka → nastavení hesla → e-mail
  s obnovou hesla (z Resendu, česky). Neověřené zůstává: pozvání z detailu zakázky (Pozvat do prostoru
  → e-mail z krystof@vizeon.cz), „Zpět" do 10 s nic nepošle, druhá zakázka stejného klienta se zeptá
  na prostor, „Zkopírovat odkaz", klient po přihlášení vidí svou zakázku, odhlášení a přihlášení na
  390 a 1280 px · od 2026-11-18
- [x] ~~**Admin v Supabase nemá druhý faktor:** účet adminu má 0 ověřených TOTP faktorů (zjištěno
  2026-11-18), přihlášení do adminu tedy stojí jen na hesle. Zapnout v `/dashboard/profil` →
  Přihlášení · Kryštof · od 2026-11-18~~ — zapnuto 2026-11-21 (viz changelog).
- [ ] **Workspace na Supabase (R-154) — dokončit nastavení a projít:** ~~(1) migrace 141 na produkci~~
  (2026-11-27), (2) v Supabase (Authentication → URL Configuration) Redirect URL
  `https://www.zakaziq.cz/w/auth/potvrzeni?**` a (Emails → Templates → Magic Link) česká šablona
  `docs/workspace/supabase-sablona-kod.html` s předmětem „Kód pro přihlášení do ZakazIQ" — do té doby nejde ve
  Workspace přihlášení kódem ani zapomenuté heslo (odkaz skončí na Site URL), heslo a pozvánka fungují,
  (3) ~~nasazení~~, (4) průchod: Pozvat klienta z adminu na vlastní e-mail → `/w/pozvanka/…` → přístup →
  krok 2 (předplatné); přihlášení heslem i kódem; zapomenuté heslo; účet z `/klient` přijme pozvánku;
  odhlášení všude; 390 a 1280 px, (5) ~~`CLERK_*` z Vercelu~~ (2026-11-28) i z `.env.local`; zbývá smazat aplikaci v Clerku a CNAME Clerku u WEDOS.
  Free plán Supabase pro placený Workspace je přijaté riziko (DECISIONS #059 b) · od 2026-11-27
- [ ] **Pošta adminu přes Resend (R-116) naživo neověřená:** od R-171 (J4) jiná cesta není, Gmail SMTP
  a `nodemailer` odešly. Ověřit první skutečné odeslání z Hovorů a faktury s PDF; ve Vercelu smazat
  `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `VIZEON_GMAIL_USER`, `VIZEON_GMAIL_APP_PASSWORD` · od 2026-11-17
- [ ] **Admin od AD08 přibral třetinu JavaScriptu a nikdo si toho nevšiml:** Hovory
  263,8 → 344,5 kB gzip (+31 %), Kalendář 260,6 → 339,4 (+30 %), Poptávky 250,6 → 331,0
  (+32 %), Dnes 245,7 → 297,5 (+21 %). Měřeno 2026-11-14 proti commitu `cabe01c`
  (plán, sekce 11). **Není to AD18** (ten je na nule) ani regrese ve vzhledu — jsou to
  funkce z AD09–AD17 (kontakty, fakturace, asistent, paměť, předání, AI leady). Chybí
  rozpad, která z nich kolik stojí, a strop v testu, aby se to nedělo potichu. Měření
  patří do „Hotovo, když" u každého dalšího sezení, které přidá klientskou komponentu
  · od 2026-11-14
- [ ] **p75 z produkce nikdo neměřil:** admin je na produkci od 2026-11-13, takže to
  **poprvé jde** (Vercel runtime logy / Observability). Plán, sekce 11, má u p75 „Nic".
  Agent na produkční projekt nedosáhne · Kryštof · od 2026-11-14
- [ ] **Co prohlížeč ověřit nemohl (AD17, AD18):** denní obrazovky i osobní část jsou
  proklikané na 390 / 768 / 1280 / 1440 px, ale **Finance › Podnikání, skutečný detail
  zakázky a `/dashboard/profil`** padají na chybějící migraci 106 na testovacím Neonu
  (`column "closed_at"/"company" does not exist`) — vykreslí se kostra, ne obsah. Naživo
  taky nikdo nezkusil **tisk** a chování `mailto:`/`sms:` odkazů na skutečném telefonu
  (dluh z AD10) · od 2026-11-13
- [ ] **AD16 — co prohlížeč ověřit nemohl:** **tvar pruhu AI leadů a karty předávacího
  dokumentu ověřený je** (dočasná stránka s fiktivními daty, 390–1440 px, po opravě popisku
  u odebrání řádku bez nálezu). Zbývá všechno, co od 2026-11-14 jde ověřit **na produkci** (112 je podle Kryštofa venku):
  uzavření zkušební zakázky (dotazník má odejít až po 15 s a „Zpět" ho musí zrušit), věta
  o dotazníku u zakázky a na `/dashboard/profil`, blok **Reference na web** u hodnocení se
  souhlasem, **uložení** dokumentu včetně odmítnutí textu s heslem, **Otevřít PDF** z karty
  a příloha u e-mailu s fakturou. Naostro nikdo nezkusil ani připomínku z denního cronu —
  chce to zakázku s odeslaným dotazníkem starším sedmi dnů · od 2026-11-13
- [ ] **AI leady nikdo neviděl na skutečných datech (AD16):** `agent_leads` je na testovacím
  Neonu prázdná a na produkci do ní posílá `vizeon-lead-agent`. Až se větev nasadí, zkontrolovat,
  jestli se pruh naplní a jestli `communication_strategy` ze skutečného payloadu sedí na schéma
  (tón, styl, focus, avoid) · od 2026-11-13
- [ ] **AD15 v prohlížeči neověřený:** 111 je od 2026-11-14 na produkci (na testu ne), takže paměť nikdo neviděl.
  Projít na 390 / 768 / 1280 / 1440 px: karta kontaktu (blok „Co víme z historie", Uložit do
  paměti, odmítnutí textu s klíčem), detail zakázky (sekce Paměť, „O klientovi", Potvrdit
  i Zahodit u návrhu), **`/dashboard/new?kontakt=<id>`** (předvyplněné jméno, telefon, druh práce
  a cena) a **nová faktura ze zakázky** (předvyplněný **popis položky** z minula). Naživo nikdo
  nezkusil ani návrhy paměti z denního cronu (`lib/admin/memory/drafts.ts`) — ty chtějí klíč
  k modelu, zprávy o práci u otevřené zakázky a běh `send-reminders` · od 2026-11-13
- [ ] **Doprovodné kroky po migracích nikdo neodškrtl (nasazení 2026-11-13):** (1) po 102
  kontrola `SELECT … WHERE lead_pending` z hlavičky migrace — stará nikdy nepotvrzená poptávka
  se má potvrdit nebo smazat, (2) u 109 `WARNING` o nevytvořeném indexu
  `finance_transactions_project_income_unique` = duplicitní příjmy v datech, najde je
  `node scripts/admin-prijmy-duplicity.mjs` a po úklidu se 109 pustí znovu, (3) po 104
  `node scripts/admin-contacts-backfill.mjs` (nejdřív bez `--ano`) — bez něj je obrazovka
  Kontakty prázdná. Agent na produkční DB nedosáhne, dělá Kryštof · od 2026-11-13
- [ ] **Které migrace na produkci opravdu běžely — část je prokázaná z runtime chyb Vercelu
  (2026-11-14):** **100, 102 a 106 na produkci jsou**, a to z chyb, které tam nechal *starý* kód,
  než se nasadila větev: `relation "weight_logs"/"nutrition_logs" does not exist` na `/hub`
  (11.–12. 11. → **100 proběhla**, tedy `DROP TABLE` z R-089 je nevratně za námi),
  `column "business" does not exist` na `/dashboard/calendar` (11. 11. → **102**) a 430×
  `relation "completed_projects" does not exist` na `/h/[token]` (12. 11. 20:20 – 13. 11. 19:15
  → **106**). Od 13. 11. 19:15 **žádná chyba schématu**, takže nový kód a databáze si nikde
  neodporují. **110–112 prokázané nejsou:** denní cron je volá s `.catch(…)`
  (`app/api/cron/send-reminders/route.ts:208–212`), takže chybějící tabulku **spolkne** a do logu
  nedá nic — čistý log tedy nic nedokazuje. **Kryštof 2026-11-14 potvrdil, že „vše je nasazené"**,
  tedy i **110–112**, **101** a **097–099** z Workspace; ty tím stojí na jeho slovu, ne na měření.
  Pozor: u **101** (`DROP TABLE project_blocks`, `block_templates`) chtěl R-089 napřed
  `node scripts/export-before-drop.mjs --ano` — pokud neproběhl, obsah už zpátky nejde.
  Hotová kontrola je
  **`node scripts/admin-stav-produkce.mjs --env .env.production.local`** (jen čte): vypíše evidenci
  migrací, co z 109 v databázi opravdu je, příjmy po letech a měnách (tedy i to, o kolik se
  daňový základ lišil starým kódem) a doprovodné kroky. Agent produkční připojení nemá — stažení
  `vercel env pull` prostředí zamítlo, pouští to Kryštof · od 2026-11-13
- [ ] **Produkční build spadne na obnovené build cache (zjištěno 2026-11-13):** první deploy
  commitu `7a15ad2` skončil 12 chybami `Module not found: Can't resolve
  '@vercel/turbopack-next/internal/font/google/font'` z `next/font/google`, přestože lokální build
  téhož commitu prošel; log začínal „Restored build cache from previous deployment". Deploy
  **bez cache** prošel beze změny kódu. **Hned následující build (jen dokumentace) prošel zase
  s cache**, takže to vypadá na jednorázově poškozenou cache po starém buildu `d948400`, ne na
  trvalou vadu. Kdyby se to opakovalo: ve Vercelu Redeploy s vypnutou cache, nebo
  `VERCEL_FORCE_NO_BUILD_CACHE=1` · od 2026-11-13
- [ ] **AD13 v prohlížeči neověřené:** migrace 109 je od 2026-11-13 na produkci, takže to jde projít rovnou tam (opatrně, jsou to ostrá data). Projít na
  390 / 768 / 1280 / 1440 px: Finance › Podnikání (řádek cizí měny u příjmů i u výkonnosti),
  Dnes (řádek „mimo součet"), detail faktury s **„Je tohle ta platba?"** (přiřazení, „Ne, byly
  to jiné peníze", potvrzení u platby z loňska), formulář zakázky s „Peníze dorazily"
  a „Záloha dorazila", Náklady (ukončení fixního nákladu s historií a hláška „Náklad ukončený,
  historie zůstala") a tlačítko „Doplnit opakované" · od 2026-11-13
- [ ] **AD11 — co prohlížeč ověřit nemohl:** **průvodka a formulář uzavření ověřené jsou**
  (dočasná stránka s fiktivními daty, 390–1440 px, bez nálezu po dvou opravách). Zbývá to,
  co potřebuje migraci 106 na testovacím Neonu: skutečný detail zakázky, „Zpět" u změny stavu
  na datech, `/dashboard/zakazky` s filtry „Uzavřené" a „Vlastní projekty", `/dashboard/profil`
  s přehledem výkonnosti a hodnocením a veřejný `/h/[token]`. Pustit 106 na `rd-test`
  a projít · od 2026-11-12
- [ ] **Migrace 106 na testovacím Neonu chybí:** admin lokálně nepoběží, dokud tam nebude
  (chybí `projects.closed_at`, `project_type`, `survey_token` a archiv). Aplikuje Kryštof
  · od 2026-11-12
- [ ] **AD12 — tlačítko „Načíst z rejstříku" nikdo neklikl naživo.** Endpoint ARES je ověřený
  skutečným požadavkem a akce má testy s podstrčeným `fetch`, ale v prohlížeči se IČO vyplňovalo
  ručně. Zkusit s existujícím i neexistujícím IČO a při vypnuté síti (nesmí zablokovat formulář)
  · od 2026-11-12
- [ ] **Odeslání faktury e-mailem nikdo nezkusil naživo (AD12):** `POST /api/invoices/[id]/email`
  posílá přes Gmail SMTP (`lib/email.ts`, R-004) s PDF v příloze. Ověřit skutečné doručení,
  velikost přílohy a jak to vypadá v Gmailu a Apple Mailu · od 2026-11-12
- [ ] **AD10 — co prohlížeč ověřit nemohl:** headless Chrome potvrdil tvar odkazů, plochy 44 px
  i šířky, ale ne chování **operačního systému**: jestli `mailto:` otevře skutečně předvyplněnou
  zprávu v poštovním klientovi a jestli `sms:+420…?&body=` sedí na iPhonu i Androidu (tvar
  s `?&` je záměrný, `lib/contacts/href.ts`). To jde jen na skutečném telefonu a v Mail.app.
  Neověřené zůstaly i kontaktní akce na **detailu faktury** (ukazují se jen u faktury navázané
  na zakázku a žádná ukázková navázaná není) a u **členů účtu v Klientech** (testovací DB
  nemá ws účet) · od 2026-11-12
- [ ] **Rezervaci z portálu nikdo neposlal naživo (AD10):** párování rezervace → událost →
  kontakt v Hovorech je ověřené jen v PGlite. Projít `/p/[token]` → rezervace → zkontrolovat,
  že je v kalendáři **jednou** a v Hovorech jednou. Jde to až na databázi s migrací 105; spuštění
  105 i na testovacím Neonu bylo 2026-11-12 zamítnuté, pouští ji Kryštof. Co ověřené je: nový
  build **nespadne** na databázi bez 105 — portál i `updateLead` odchytí `42883` a uloží aspoň
  svoje (test „uložení hovoru přežije databázi bez migrace 105") · od 2026-11-12
- [ ] **AD09 v prohlížeči neověřený:** projít na 390 / 768 / 1280 / 1440 px `/dashboard/kontakty` — tři pohledy (Kontakty, Možné duplicity, Sloučené), hledání podle telefonu zapsaného jinak, **karty místo tabulky pod 640 px** — a kartu kontaktu: uložení údajů (hlavně hláška u telefonu, kterému nejde rozumět, a kolize e-mailu), **Sloučit sem** a jeho „Zpět" v toastu, „Rozdělit zpět" u sloučeného kontaktu. Dál převod kontaktu na zakázku z Hovorů: musí skončit na nové zakázce, mít v ní poznámky z hovorů a navázaný termín v kalendáři · od 2026-11-12
- [ ] **`notFound()` v adminu vrací 200, ne 404 (zjištěno 2026-11-12):** `/dashboard/<neexistující id>`, `/dashboard/faktury/<id>`, `/dashboard/kontakty/<id>` i neexistující stránka **vykreslí 404 obrazovku, ale se stavem 200**. Je to důsledek streamování kostry (AD06): hlavička odejde dřív, než stránka zjistí, že záznam není. Pro uživatele je to v pořádku (vidí „nenalezeno"), pro monitoring a roboty ne — `/dashboard` je sice `noindex`. Platí pro celý admin, ne jen pro nové obrazovky; opravit s AD18 (přístupnost a kvalita) · od 2026-11-12
- [ ] **`npm run build:check` při běžícím `next dev` není neškodný (zjištěno 2026-11-12):** `scripts/build-check.sh` tvrdí, že od Next 16 má dev vlastní výstup a `next build` mu ho nepřepíše. V AD08 se ukázalo, že build **přepíše `.next/static`** pod už běžícím `next start` — ten pak servíroval chunky, které na disku nejsou (HTML na ně odkazuje, server vrací 500), a měření balíčku kvůli tomu jednou vyšlo falešně o 18–27 % lépe. Pro měření proto platí: po buildu server **restartovat** a zkontrolovat, že žádný skript z HTML na disku nechybí. `next dev` build **přežije** (ověřeno v AD09: po `build:check` vracel dev server dál 200 na 15 adresách); zbývá tedy jen případ `next start` · `scripts/build-check.sh` · od 2026-11-12
- [ ] **PDF faktury 200 → 304 ověřené jen unit testem (AD08):** na testovací databázi žádná faktura PDF nemá (`demo-seed` ho nepřikládá, route správně vrací 404), takže skutečné 304 v DevTools nikdo neviděl. Ověřit s fakturou, která `pdf_data` má · `app/api/invoices/[id]/pdf/route.ts` · od 2026-11-12
- [ ] **AD06 v prohlížeči neověřený:** 22 adresářů adminu, pět záložek detailu zakázky a `?strana=2` u Klientů vracejí 200 přes podepsanou session a obsah v HTML sedí, ale okem to nikdo neviděl. Projít hlavně: **kostlivce** (`loading.tsx` — nesmí se po načtení nic přeskládat), **odznaky v menu**, které teď doskakují až po kostře, **stránkování Klientů** a **landing bez NextAuth** (přihlášený admin musí v hlavičce `/` pořád vidět „Do administrace") · od 2026-11-11
- [ ] **Trigramové indexy zatím nic nezrychlují (AD06):** `pg_trgm` a čtyři GIN indexy v migraci 103 jsou příprava pro hledání v databázi (AD07). ⌘K dnes prochází jen názvy stránek v prohlížeči. Kdyby se AD07 rozhodlo hledat jinak (full-text), indexy zrušit — nesou cenu při každém zápisu · od 2026-11-11
- [ ] **Finance jsou nejdražší obrazovka adminu (AD06):** Osobní 9 kol do DB, Podnikání 7, a dva zápisové generátory běží při **každém GET** před čtením. Zápisy do cronu ruší AD08, sloučení jedenácti čtecích funkcí patří k nápravě financí v AD13 · `app/dashboard/finance/` · od 2026-11-11
- [ ] **`PRVOTKA_LEAD_WEBHOOK_SECRET` do Vercelu (AD02):** endpoint `/api/public/prvotka-leads` bez klíče odmítá vše (fail-closed). Vygenerovat, nastavit v Production i Preview a tutéž hodnotu dát do repozitáře webu Prvotky · Kryštof · od 2026-11-11
- [ ] **Napojení webu prvotka.cz:** formulář musí posílat `POST /api/public/prvotka-leads` s `section: 'prvotka'`, `source: 'web_contact_form'` a hlavičkou `x-prvotka-lead-signature`. **Je to práce v repozitáři Prvotky, ne tady.** Prvotka je zatím SaaS ve vývoji, proto má výchozí typ služby obecné „Poptávka z webu" — až bude nabídka hotová, změnit jeden řádek v `lib/lead-origins.ts` · od 2026-11-11
- [ ] **Kalendář a Hovory po AD02 ukazují i historická ALTENO data:** dřív je filtrovala podmínka `business = 'vizeon'`, teď tam jsou. Je to záměr (jeden byznys, jeden diář), ale při prvním otevření to bude vypadat, že přibyly záznamy · od 2026-11-11
- [ ] **Admin v prohlížeči okem neověřený (AD00, AD02, AD03):** stránky vracejí 200 s ukázkovými daty, ale jen přes HTTP (session podepsaná klíčem z `.env.local`, heslo adminu agent nemá; Chrome není připojený). Projít `/dashboard` (**nový pravý sloupec s měsíčními čísly**), `/dashboard/poptavky` s filtrem zdroje a potvrzením poptávky, detail zakázky (včetně Fakturace u staré ALTENO zakázky), kalendář, Hovory, faktury a **přesunuté obrazovky `/dashboard/{finance,projekty,startup}`** (graf TradingView, kalkulačka Výkonnost podnikání) v prohlížeči na 390 / 768 / 1280 / 1440 px — stačí `npm run dev` a přihlášení · od 2026-11-11
- [ ] **AD07 v prohlížeči neověřený:** 23 adres vrací přes podepsanou session 200 a server nehlásí chybu, ale okem je nikdo neviděl. Projít na 390 / 768 / 1280 / 1440 px: řazení kliknutím do hlavičky (šipka, aria-sort), stránkování, **karty místo tabulky pod 640 px**, nové dialogy u Dokončených a Nákladů (dřív se upravovalo v řádku), hledání ve Fakturách (Enter odešle formulář), waitlist u startupového projektu a Hovory — hlavně rozbalení kontaktu, kde se poznámky teprve dotahují. Drobnost k ověření: na `?page=2` bez řádků se ukáže prázdný stav obrazovky, ne „na téhle stránce nic není" · od 2026-11-11
- [ ] **AD05 v prohlížeči neověřený:** stránky vracejí 200 přes podepsanou session, ale okem je nikdo neviděl. Projít na 390 / 768 / 1280 / 1440 px: nové šířky (Dokončené a Hovory bez vodorovného posuvníku, Dnes a Kalendář na 1440), hlavičku `PageHeader` (28 px na telefonu, 36 px výš) a nové odznaky — hlavně jestli „Hotovo" a „V řešení" ve stejném tónu `info` nejsou v seznamu zakázek matoucí a jestli `signal` (amber) u „Nová" a „Čeká na schválení" neruší · od 2026-11-11
- [ ] **AD04 v prohlížeči neověřený:** vzhled sedí podle zkompilovaného CSS a hlaviček, ale okem ho nikdo neviděl (agent nemá heslo adminu, Chrome není připojený). Projít `/dashboard`, `/login` a `/p/[token]` na 390 / 768 / 1280 / 1440 px: ⌘K, zvonek, menu, **toasty a dialogy** (nově se portálují do `AdminRoot`, ne do `<body>`) a konzoli — nesmí hlásit blokaci CSP. Stačí `npm run dev` a přihlášení · od 2026-11-11
- [x] ~~**`/p/<nesmyslný token>` vrací lokálně 500 místo 404**~~ — vyřešeno auditem
  2026-11-14. Tvar tokenu se ověří `publicToken()` (`lib/public-token.ts`), než se dostane
  do dotazu, takže na typu sloupce už to nestojí; platí pro `/p`, `/h` i obě místa
  v `app/portal-actions.ts`. Ověřeno na dev serveru (404 pro nesmysl i pro `abc' OR '1'='1`).
- [ ] **Výpadek 2026-11-04 — dohledat:** ověřit, jestli během výpadku (nejpozději 10:38–14:35) nepropadla poptávka z vizeon.cz nebo alteno.cz (veřejné endpointy vracely chybu); přihlášený `/hub` po opravě ověřit okem · `.claude/security/AUDIT-LOG.md` · od 2026-11-04
- [ ] **Landing — fotka (zbytek auditu R-078):** body 1, 3, 4 a 5 hotové v Z10 (2026-12-01). Zbývá skutečná fotka z provozu salonu, až bude s licencí; vymyšlenou nebo stažený vzhled AI nepoužívat · `components/marketing/` · od 2026-11-03
- [ ] **Vercel Hobby a komerční provoz (R-133, R-135):** podle podmínek Vercelu je Hobby jen pro nekomerční osobní použití. Při prvním platícím klientovi se jde na Cloudflare, přesun se dopředu nepřipravuje; do jeho dokončení běží placený provoz na Hobby. Pozor na PDF přes Chromium, crony a `after()` (R-135) · Kryštof · od 2026-11-03
- [ ] **Přihlášení přes Supabase nikdo nezkusil naživo (R-105):** projekt `zakaziq` má
  **nula uživatelů**, takže se do adminu nepřihlásí nikdo, dokud účet nevznikne. Zbývá:
  (1) Kryštof založí účet v Supabase (Authentication → Users → Add user, e-mail musí být
  shodný s `ADMIN_EMAIL`, heslo zná jen on), (2) ~~env ve Vercelu~~ **hotovo 2026-11-15**:
  `SUPABASE_URL` i `SUPABASE_PUBLISHABLE_KEY` jsou pro Production (z integrace Supabase,
  ověřeno že míří na `awcgvgkeuwgspybwvvpn` a klíč sedí na ten lokální) i pro Preview
  (doplněno ručně). **Pozor:** `ADMIN_EMAIL` v Production je typu `sensitive`, takže jeho
  hodnotu **nejde přečíst** — jestli se rovná e-mailu účtu v Supabase, se pozná až prvním
  přihlášením na produkci; neshoda se projeví jako „Nesprávný e-mail nebo heslo". Devět
  proměnných `SUPABASE_*` včetně `SUPABASE_SERVICE_ROLE_KEY` spravuje **integrace**
  (`configurationId`), takže je nemá smysl mazat ručně — buď se nechají, nebo se odpojí celá
  integrace a URL i klíč se doplní ručně. `ADMIN_PASSWORD_HASH` a `NEXTAUTH_SECRET`
  **nechat, dokud na produkci běží starý build** — bez nich by se dnešní admin nepřihlásil,
  (3) **zapnout hook** `before_user_created_jen_admin`
  v Authentication → Hooks → Before User Created (funkce v databázi už je a je ověřená, R-106;
  dokud se nezapne, je registrace otevřená), (4) pak projít na 390 / 768 / 1280 / 1440 px: přihlášení, zapnutí ověřovací aplikace
  v Profilu (QR i ruční klíč), druhý krok s kódem, špatný kód, odhlášení a zámek po pěti
  pokusech. `ADMIN_PASSWORD_HASH` a `NEXTAUTH_SECRET` se po ověření můžou z Vercelu odebrat
  · DECISIONS #029 · od 2026-11-15
- [ ] **Prázdná kopie schématu adminu v Supabase (R-105):** projekt `zakaziq` nese 56 tabulek
  staršího schématu adminu (ještě se `school_*` a `plan_*`) s **0 řádky** (ověřeno skutečným
  počítáním, ne odhadem). Svádí k domněnce, že se někde čte odsud; pokus o odstranění byl
  2026-11-15 zamítnut, takže zůstává · od 2026-11-15
- [ ] **Monitoring chyb:** žádný (Sentry, Vercel Observability); chybové stránky už jsou, ale o chybě se nikdo nedozví. Sentry potřebuje závislost a záznam v CSP-LOG; výpadek 2026-11-04 se zjistil jen ze screenshotu · od 2026-11-03
- [ ] **Testy s pevnými daty:** 16 testových souborů míchá pevná data z listopadu 2026 se skutečnými hodinami (`now()`); jak dny projdou, můžou padat jako `ws-email.test.ts` 2026-11-03. Převést na `vi.setSystemTime` nebo data od dneška · `lib/ws/__tests__`, `lib/__tests__` · od 2026-11-03

- [ ] **Požadavky klientů (R-069) — před nasazením:** (1) ~~migrace 092~~ aplikovaná na produkci, (2) ~~`OPENAI_API_KEY`~~ ve Vercelu (Production i Preview), (3) ověřit v prohlížeči mikrofon a nahrávání (Chrome, Safari iOS `audio/mp4`) a že hlavička `Permissions-Policy` na `/p/*` má `microphone=(self)`, (4) ~~ověřit rezidenci a DPA~~ ověřeno 2026-11-01 (`docs/klientsky-prostor/PLAN.md` 8.1: OpenAI i Anthropic zpracovávají v USA na SCC; EU přepis jen s žádostí u OpenAI; zda je DPA OpenAI přijaté automaticky, ověřit v nastavení organizace), zbývá doplnit zpracovatele do právních textů, (5) nahrávku klienta zatím nikdo nevyzkoušel s češtinou · od 2026-11-01
- [ ] **Klientský prostor první vlny (R-070–R-073) — projít naživo:** migrace 092–096, role `portal_app`
  i env jsou na produkci a přihlášení je od R-107 na Supabase (Clerk v `/klient` už není). Zbývá průchod
  na skutečných datech: kostra adminu, Dnes, záložky detailu, schvalování hlášení a klíč projektu, test
  hlášení ze skriptu `zakaziq-report.mjs` proti produkci a první souhrnný e-mail o aktivitě naostro;
  telefon 390 px · od 2026-11-01
- [ ] **KP08:** soubory a podklady od klienta jsou odložené (D-K8). Obrázky a PDF v chatu už řeší KP15
  (D-K18); samostatné úložiště podkladů jen, kdyby bylo potřeba · od 2026-11-01
- [ ] **Předání do Claude Code úroveň 3** (Routines API) se nedělá, dokud nebude experiment a samostatné rozhodnutí (D-K7) · od 2026-11-01
- [ ] **Nestabilní testy nad PGlite:** `ws-intake` a `admin-calendar` padaly při plném běhu na časový limit v `beforeAll` (samostatně jsou hotové za 7 s). AD09 zvedl `hookTimeout` ve `vitest.config.ts` na 60 s — databází ve WASM startuje najednou víc a 30 s nestačilo. Kdyby to padalo dál, příčina je někde jinde · `vitest.config.ts`, `lib/ws/__tests__` · od 2026-11-01
- [ ] **Průchod Preview 2026-10-31 — zbývá:** (1) služby ze šablon oboru nemají cenu (formulář faktury teď upozorní na cenu 0, ceny šablon nedoplněny); (2) ukázková data: `customer_segments` bez počtu a data návštěv, dokud je nepřepočítá cron `ws-segments` nebo Nastavení › Skupiny; (3) šířka 390 px neověřena (okno Chrome nejde zúžit, rámování blokuje CSP); (4) nové úpravy z 2026-10-31 (štítek času v kalendáři, skrytá šablona „Informace k zakázce“, upozornění ve formuláři faktury) ověřené jen testy a `tsc`, ne na Preview · od 2026-10-31
- [ ] **Landing — oborové podstránky (návrh R-055, nestavět bez rozhodnutí):** `/pro/kadernictvi`, `/pro/kosmetika`, `/pro/remeslnici` (zámečnictví, studnařství, stavba), `/pro/autoservis`, `/pro/uklid`; likvidace azbestu spíš jako sekce u řemeslníků. Každá jen s obsahem, který je opravdu jiný: služby a kolonky ze šablony oboru (`lib/ws/templates/`), ukázka objednávky pro obor, vlastní dotazy. Bez skutečných zákazníků z oboru hrozí tenké stránky, proto začít 1–2 obory, kde budou první reference. `/cenik` samostatně nedává smysl (jedna cena, kotva stačí) · od 2026-10-17
- [ ] **Landing — po nasazení na `zakaziq.cz`:** ověřit `curl` canonical/robots/sitemap na produkčním hostu (apex vs. www podle `NEXT_PUBLIC_APP_URL`), schéma v Rich Results Test, odeslat sitemapu do Google Search Console a Bing Webmaster Tools · od 2026-10-17
- [ ] **Landing — Lighthouse přístupnost nezměřená:** popisky 11 px a `opacity-75` jsou po Z10 pryč a vlastní měření kontrastu (Playwright, skutečná vrstva pod textem, 390 a 1440 px, `/` i `/podminky`) je bez nálezu. Lighthouse samotný neběžel (stažení `npx lighthouse` v sezení zamítnuté); cíl Z10 je ≥ 98, změřit v Chrome DevTools nebo PageSpeed po nasazení · od 2026-10-17

- [ ] **RD03 — měření na Neonu:** migrace 086 je aplikovaná (2026-10-18). Znovu `EXPLAIN` se skutečnějšími daty a změřit čas po kliknutí; PGlite čísla (plán oddíl 9) jsou jen poměr · od 2026-10-18
- [ ] **Optimistické akce nejsou:** potvrzení poptávky, zaplacení faktury a razítko čekají na odpověď serveru. RD04 je neřešilo (zadání RD04 je nemá); dělat s přihlášením (kolize termínu musí vrátit stav zpět), nejspíš až s RD05/RD06 · od 2026-10-18
- [ ] **Začátek server actions má 3 dotazy za sebou** (`requireWorkspace` → `requireBusiness` → `assertWritable`, ~25 míst). `loadBusinessScope` by to srazil na jeden (kontext + `canWrite(billing)`), ale po přesunu do `fra1` jde o jednotky ms; udělat, až měření ukáže potřebu · od 2026-10-18
- [ ] **RD04 naostro:** Dnes s hlavní věcí, panel s kartou zákazníka po kliku na termín, přesměrování `?zakaznik=` a hlavička v Poptávkách a Zákaznících jsou ověřené jen na dočasné stránce s fiktivními daty a testy; s přihlášením na skutečných datech (včetně telefonu a zadokovaného panelu od 1280 px) ne · od 2026-10-18
- [ ] **RD05 + RD06 naostro:** rychlé zadání z mřížky (klik i tažení), rady k času a kolize, tři nejbližší volné časy u poptávky, změna délky tažením i v detailu, barvy pracovníků, mezery a stínování mimo otevírací dobu, skok na datum, přejetí mezi dny, Najít volný čas (⌘K i menu), filtry a seznam zakázek, historie stavů a stav v panelu jsou ověřené jen na dočasné stránce s fiktivními daty (390/768/1280/1440 px, světle i tmavě; dočasná stránka smazána) a testy v PGlite; s přihlášením na skutečných datech ne (server actions `slotAdvice`, `searchCustomers`, `resizeAppointment`, `createManualBooking` s délkou) · od 2026-10-18
- [ ] **RD07 naostro:** objednávkový tok, výběr služby/pracovníka/času i kontakt ověřeny lokálně s fiktivními daty v úzkém (614 px) a širokém (1228 px) zobrazení. Přesné šířky 390/768/1280/1440 px, widget na cizí doméně, živé odeslání na Preview a chování po migraci 087 ještě ověřit · od 2026-10-18
- [ ] **RD10/S14 naostro:** na Preview ověřeno profil dodavatele, vystavení a PDF s QR (2026-10-31). Zbývá: předvyplnění z karty/zakázky, vzhled PDF okem, přijaté PDF s AI přepisem, e-mail faktury (až s Resendem) · od 2026-10-10
- [ ] **RD12 naostro:** projít věrnostní nastavení, přidání/vrácení razítka a uplatnění/vrácení odměny na přihlášeném Preview a šířkách 390/768/1280/1440 px; lokální prohlížeč skončil na přihlášení, testovací účet ani Neon branch nejsou připravené · od 2026-10-18
- [ ] **RD13 + RD16 naostro:** přihlášený průchod pěti sekcí Nastavení, checklistu na Dnes, doplnění kontaktu, návrhu sloučení a zrušení zprávy v 60s okně; ověřit přímé odeslání po nastavení Resendu. Migrace 089 a její závislosti 080/087/088 byly na Neonu aplikovány 2026-10-19 · od 2026-10-18
- [ ] **Kalendář — přímé tažení perem/dotykem a čára „teď“:** Kryštof 2026-10-18 označil oboje jako dosud zbývající. HTML5 přetažení bloku podporuje myš; na dotykovém displeji se termín přesouvá formulářem Přesunout v detailu. B9 a stav RD05 už ale popisují čáru „teď“ jako přítomnou; při navazujícím kalendářním kroku porovnat očekávaný výsledek se stávajícím kódem, nic nepřepisovat odhadem · `components/ws/app/calendar/time-grid.tsx`, `components/ws/app/calendar/now-indicator.tsx`, `components/ws/app/booking/appointment-actions.tsx` · od 2026-10-18
- [ ] **RD02 — region a měření:** `vercel.json` má `regions: ["fra1"]`, ale projeví se až po deployi (nasazení jen se souhlasem). Po deployi ověřit `regions` v nasazení (Vercel MCP `get_deployment`) a změřit čas po kliknutí před/po s přihlášením (plán oddíl 9). Clerk `auth()` v tom neměřený · od 2026-10-18
- [ ] **RD02 — streamování s přihlášením neověřeno:** kostra s `chrome` jako Promise a `loading.tsx` ověřené jen na dočasné stránce bez přihlášení (první bajt 60 ms, bez chyb hydratace); s přihlášením na skutečných datech, na telefonu a při pomalém připojení ne. `DetailSlot` ukazuje panel až po načtení (bez kostry, aby se neotevíral dvakrát), případně dodělat v RD04 · od 2026-10-18
- [ ] **S18 naostro:** obrazovky s přihlášením na telefonu (390 px) a v tmavém režimu, export a výmaz na skutečné DB, zrušení a obnovení testovacího účtu, cron `ws-gdpr` na Vercelu, instalace PWA (Android i iPhone), test „člověk, který aplikaci neviděl“ · od 2026-10-17
- [ ] **Právní texty — Stripe a výmaz dotazů:** texty jsou na webu a potvrzené (R-079), kontrola právníkem se nedělá. Provozovatel chybí ve Stripe (Public details, šablona faktury). Volitelně `consent_collection.terms_of_service` v Checkoutu · od 2026-10-17
- [ ] **Tmavý režim — nové třídy:** přihlášený průchod Z10 (2026-12-01) prošel 25 obrazovek Workspace v tmavém režimu na 4 šířkách bez nálezu kontrastu. Pravidlo trvá: nová světlá třída potřebuje vlastní `dark:` nebo řádek v `app/ws-tokens.css`. `/r`, `/z` a landing zůstávají světlé (rozhodnout, jestli i ony) · od 2026-10-17
- [ ] **Upgrade Next 16 — admin s přihlášením:** Workspace (Clerk) a PDF ověřeny na Preview 2026-10-31; zbývá admin NextAuth na datech (Preview má testovací DB bez admin tabulek) · od 2026-10-17
- [ ] **Workspace — env ve Vercelu:** Production i Preview mají `DATABASE_URL_WS`, klíče Clerku (od R-154 nepoužívané, smazat), `STRIPE_SECRET_KEY`, `STRIPE_PRICE_MONTHLY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (2026-10-10). Zbývá: `STRIPE_WEBHOOK_SECRET` v Production je od Kryštofa a nemusí patřit produkčnímu endpointu (ten ještě neexistuje) — přepsat podpisovým klíčem endpointu `https://www.zakaziq.cz/api/stripe/webhook` při nasazení `/w`; `NEXT_PUBLIC_APP_URL` v Preview míří na produkční adresu (pro větev `ws/redesign-app` přepsáno 2026-10-31, ostatní větve dál vrací Checkout na produkci) · od 2026-10-08
- [ ] **Stripe — lokální webhook:** pro `stripe listen` chybí CLI profil ZakazIQ (`stripe login --project-name zakaziq`), omezený klíč na listen nestačí (403); po přihlášení dát jeho `whsec_` do `.env.local`. Potřeba jen při lokálním testu plateb · od 2026-10-09
- [ ] **Stripe — live mód** (produkt, cena, Portal, e-maily, šablona faktury s IČO a „Nejsem plátce DPH“, webhook endpoint, live klíče jen do Vercelu Production) · před S19 · od 2026-10-09
- [ ] **`ws.accounts.trial_ends_at`** se po R-038 nepoužívá (ověřeno 2026-12-23, zkušební dobu drží Stripe podle `ws.accounts.origin`). Doporučení agenta: nechat, smazání chce migraci a nic neblokuje; rozhodne Kryštof · od 2026-10-09
- [ ] **Evidence migrací na produkci je neúplná:** ověřeno 2026-11-20 přes Neon MCP — `public.schema_migrations` na produkci do té doby **neexistovala**, takže migrace 097–119 šly ručně (SQL editor), ne běhounem. Teď ji agent založil a obsahuje jen 113 a 121–127. Starší migrace v ní chybí; `scripts/apply-migration.js` by je pustil znovu (jsou idempotentní, ale 100 a 101 mažou tabulky — nepouštět naslepo). Doplnit evidenci starších migrací po ověření, co na produkci opravdu je · od 2026-11-11
- [ ] **Workspace — SMS poskytovatel** pro připomínky a „Komu napsat". Blokuje S12/S15 (lze odložit) · od 2026-10-08
- [ ] **Workspace — zálohy online přes Stripe Connect** teď, nebo až po spuštění? Neblokuje · od 2026-10-08
- [ ] **S16 naostro:** ověřit skutečný termín, zakázku, fakturu a hodnocení v `/z/[token]` (migrace 082 na Neonu) · od 2026-10-10
- [ ] **S17 — pozvaní klienti a platba:** pozvaný klient prochází stejným Checkoutem (14 dní s kartou, R-038). Rozhodnout, jestli klienti, kterým Kryštof staví web, mají mít Workspace zdarma nebo se slevou (kupón ve Stripe) · od 2026-10-10
- [ ] **S17 naostro:** pozvánka z adminu (od R-154 vlastní e-mail a `/w/pozvanka/<kód>`) a obě admin stránky s přihlášením neověřené · od 2026-10-10
- [ ] **S15 — odesílání e-mailů:** ~~doména v Resendu, `WS_EMAIL_FROM`, webhook + `RESEND_WEBHOOK_SECRET`~~ hotovo 2026-11-01 pro Production (webhook vypnutý do nasazení, pak zapnout). Zbývá doplnit `rua` do DMARC (záznam `_dmarc` existuje, `p=none` bez reportů, ověřeno 2026-11-03) a klíč jen pro odesílání. Postup `docs/workspace/SETUP.md` → E-maily · od 2026-10-10
- [ ] **S15 — naostro neověřeno:** Nastavení › E-maily (náhled, zkušební e-mail) s přihlášením, skutečné doručení a vzhled v Gmailu/Outlooku/Apple Mailu, odkaz Potvrdit z telefonu, cron na Vercelu · od 2026-10-10
- [ ] **Workspace — cena za další byznys na účtu** a kdy ho zapnout (R-026). Neblokuje · od 2026-10-08
- [ ] **Workspace — toasty přes adminův `<Toaster>`** (R-027): pozice a délka jsou společné s adminem (vpravo nahoře). Až bude potřeba vlastní toaster (např. spodní lišta na mobilu v S09/S18), řešit upgradem sonneru na 2.x (víc toasterů) nebo úpravou `app/layout.tsx` — obojí sahá na admin, chce souhlas · od 2026-10-08
- [ ] **Bezpečnost — otevřené položky** (produkční CSP/COOP/CORP, DNS/e-mailové záznamy, Preview auth, security.txt, záloha/obnova): vedené v `.claude/security/STATE.md` → Otevřené položky · od 2026-10-08
- [x] **Landing — e-mail podpory:** `info@vizeon.cz` potvrdil Kryštof 2026-10-31; kontaktní formulář R-065 ukládá dotaz do Hovorů, přímý e-mail zůstává jako záloha.
- [ ] **Workspace — Dnes, Poptávky, Kalendář, Zakázky naostro:** S09 a S10 ověřené jen na náhledu s fiktivními daty. Projít s přihlášením (desktop i telefon): potvrzení jedním klikem, Jiný čas, Odmítnout + Zpět, přetažení termínu, blokace, živé obnovení (poptávka vložená jinde se ukáže do 15 s). Případně s ukázkovými daty (`scripts/ws-seed.mjs`, R-041) · od 2026-10-09
- [ ] **Kalendář — blokace celého byznysu:** bez pracovníka ji DB omezení nehlídá (R-035), ruční rezervace a potvrzení přes ni projdou (tip v detailu poptávky ji ukáže). Volné časy pro web ji od S11 vynechávají; zvážit kontrolu i v ruční rezervaci · `lib/ws/bookings.ts` · od 2026-10-10
- [ ] **Napojený web — naostro s přihlášením a z cizí https domény:** Nastavení › Napojený web, Ověřit napojení, QR PNG/SVG, widget na skutečném cizím webu (Chrome blokuje veřejný web → localhost, ověřit na Preview) · od 2026-10-10
- [ ] **Workspace — `/w/ucet` mimo kostru:** stránka účtu (S08) má vlastní rozložení s odkazem zpět, kostra na ni vede z „Účet“. Zasadit do kostry, až bude jasné, jestli má být pod `/w/[byznys]` nebo nad ním · od 2026-10-09
- [ ] **`npm run lint` není nastavený** (`next lint` jen nabídne průvodce ESLintem). Kontrolu dělá `tsc` a build · od 2026-10-09
- [ ] **`N8N_API_KEY`** není v lokálním `.env.local` — lokálně `/api/public/leads` vše odmítne (fail-closed). Na produkci ověřit ve Vercelu · od 2026-10-08

---

## 4. Changelog

*Nejnovější nahoře. Starší měsíce → `archiv/YYYY-MM.md` (viz pravidla §4).*
### 2027-01-02 (audit rychlosti a úklid, R-224)
- **decision** R-224, mění R-094.
- **chore** **Na produkci** 2027-01-02 (souhlas Kryštofa): push `5109439b..b87b4d51`, nasazení `dpl_GwYt…` Ready, funkce se stránkami 82 → 16 MB. Prvních 25 minut: 2 uspané požadavky ze 71, zahřátý TTFB p75 145 ms, žádná chyba 5xx; veřejné stránky 200, `/dashboard` 307, interní routa bez klíče 401.
- **chore** Smazaných 8 sloučených worktree (ecomail, naklady-ai, newsletter, smlouvy, sprava-webu, supabase-db, tym, warm-calls; souhlas Kryštofa), větve zůstaly; 21 → 10 GB. Jediné místní kopie klíčů jsou v Klíčence (účet `zakaziq`, `zakaziq-tym-env-*`, `zakaziq-supabase-db-*`, `zakaziq-zaloha-database-url`), shoda ověřená. `upominka` zůstala, patří k otevřenému sezení.
- **fix** Studený start: Chromium jen v `app/api/interni/chromium` (`lib/chromium/`), stránky, Workspace a API 77 → 7 MB; tím i oprava souběžného rozbalování (`ETXTBSY`). Snímek webu má strop 1,6 MB místo 3,5 MB.
- **fix** Dvojí vykreslení po uložení: 157 zbytečných `router.refresh()` pryč v 86 souborech; zůstaly tam, kde akce nerevaliduje, revaliduje podmíněně nebo je potřeba obnova po chybě.
- **fix** Menu adminu přednačítá až při najetí (16 → 3 požadavky po načtení), těžká okna se stahují při otevření, formátovače dat a měny se nezakládají při každém volání, zásobník spojení do databáze 3 → 8, minutový cron drží vzhůru funkci se stránkami.
- **refactor** Přes 50 nepoužívaných funkcí a 3 soubory pryč, včetně server actions, které nikdo nevolal (`sendRequest`, `sendMessage`, `replyToClient`, `giveUpColdLeadAction`, `updateObligationAction`…).
- **chore** Skilly `ponytail`, `ponytail-review`, `ponytail-audit`, `ponytail-debt` (MIT, commit `c0184881`), bez pluginu a hooků. DECISIONS #122. Bez migrace, závislosti a env.
- **chore** Ověřeno: `tsc`, `npm run build`, celá sada (padají jen tři testy, které padají i na `main`), PDF celou novou cestou s místním Chromem, měření před a po na kopii s vymyšlenými daty. Na Vercelu a za přihlášením ne.
### 2027-01-01 (zakázka Křivánek zpátky, faktury ve Skutečné výkonnosti)
- **db** Produkce (zadání Kryštofa): zakázka architekta Křivánka (15 000 Kč, uzavřená a zaplacená 2026-12-15) založená znovu podle obou faktur a zálohy, i s kontaktem; faktury 202304 a 2026005 a jejich dva příjmy na ni navázané. Původní řádek v `projects` chyběl: 2026-12-02 ještě existoval (faktura má jeho vyúčtování), pak byl smazaný, kdo a kdy, doložené není. Náročnost a hodiny nevyplněné, `created_at` je podle zápisu zálohy. Klientovi nic neodešlo.
- **fix** Finance › Podnikání, skutečná výkonnost: korunové příjmy ze zaplacených faktur (kategorie `faktura`) se do Příjmů nepočítaly, v cizí měně ano. Na produkci 96 000 → 179 440 Kč. Soubory: `lib/admin/business-overview.ts`, test `admin-finance-meny` (+1). Bez migrace. Ověřeno: `tsc`, 4 dotčené testy (58); v prohlížeči ne.
- **fix** Zakázku s fakturou nebo zapsanou platbou už nejde smazat (ani vrácením u asistenta), tlačítko řekne proč a odkáže na uzavření. Podmínka je přímo v příkazu mazání. Soubory: `app/actions.ts` (`deleteProject`), `components/DeleteButton.tsx`, `components/admin/project-detail-view.tsx`, `lib/admin/suggestion-apply.ts`, test `admin-zalohy` (+3). Bez migrace.
- **chore** Před nasazením: `tsc`, `npm run build:check`, celá sada 3880 prošlo, 3 pády mimo změnu (mezera migrací 210–212 v `ws-schema`, dva testy výš; ty padají i na `main`).

### 2027-01-01 (upomínka k faktuře po splatnosti, R-223)
- **feat** Detail nezaplacené faktury po splatnosti má panel „N dní po splatnosti" s Poslat upomínku: předvyplněný text podle stavu, PDF v příloze, historie s doručením, druhá upomínka navazuje na první. Finance › Připomínky upomínky vypisuje taky. Soubory: `lib/admin/invoice-reminders/{overdue,overdue-store,attachment}.ts`, `app/api/invoices/[id]/upominka/route.ts`, `components/admin/invoices/overdue-panel.tsx`, `app/dashboard/faktury/[id]/page.tsx`, `lib/admin/email-deliveries.ts`, migrace 216 (aplikována: produkce 2027-01-01 běhounem s připojením vlastníka, v `schema_migrations`, ověřeno čtením i rolí `admin_app`; testovací Neon ne), testy `upominka-faktury`, `upominka-route`.

### 2026-12-29 (Kontakty do Newsletteru, R-222)
- **decision** R-222: převod nechá kontakt v Kontaktech, odebírat začne až se zapsaným souhlasem (R-220).
- **feat** Zatržítka a Přidat do newsletteru v Kontaktech, Hovorech (i Od asistenta) a v AI asistentovi, tlačítko na kartě kontaktu a firmy, Newsletter › Čekají na souhlas, Zpět všude. Soubory: `lib/admin/newsletter/{contacts,transfer-model}.ts`, `components/admin/newsletter/{transfer,waiting-table,remove-waiting}.tsx`, `app/{newsletter-actions,mailing-consent-actions}.ts`, migrace 215 (aplikována: ano, viz níž), test `newsletter-prevod` (12). DECISIONS #121.
- **db** Migrace 214 a 215 **aplikované na produkci** 2026-12-29 (souhlas Kryštofa; běhoun s připojením vlastníka, v `schema_migrations`). Ověřeno čtením: `mailing_consents`, `newsletter_contacts`, oba triggery zapnuté, `admin_app` smí číst a psát, `anon` a `authenticated` nic, dotaz na zařazení odběratelů projde pod `admin_app`. Kód zatím nasazený není; testovací Neon migrace nemá.
- **chore** Ověřeno: `tsc`, `npm run build:check`, celá sada 3877 prošlo, 2 pády: `sql-guard` (opraveno, znovu prošel) a `ws-schema` (mezera 210–212 z `admin/provize`). Vzhled seznamů a čekajících na dočasné stránce s vymyšlenými lidmi 390 a 1280 px (bez přetečení, konzole čistá). Za přihlášením neověřeno.
### 2026-12-28 (Souhlas s obchodními e-maily, R-220)
- **decision** R-220: vlny jen lidem se zapsaným souhlasem nebo klientům s výjimkou podle § 7 odst. 3; mění část R-216.
- **feat** Tlačítko „Souhlasí s e-maily" v Hovorech, na kartě kontaktu a v E-maily › Lidé: kde, kdy, na co jste se ptali a co člověk odpověděl; u klienta se zakázkou i výjimka pro klienty; Zpět, Odvolat souhlas. Lidé mají pohled Chybí souhlas, nová vlna ukazuje u skupiny, kolika lidem přijde a kolika souhlas chybí, přibyly skupiny Všichni, kdo souhlasili a Klienti. U každé odeslané zprávy zůstane, podle kterého záznamu odešla, a patička e-mailu říká skutečný důvod. Soubory: `lib/admin/mailing/{consent-model,consents,people,store,send,model}.ts`, `app/mailing-consent-actions.ts`, `components/admin/mailing/{consent,people-table,wave-form}.tsx`, `components/LeadsTable.tsx`, `app/dashboard/{mailing,kontakty}`, `lib/admin/contact-gdpr.ts` (výmaz a export `souhlasy_s_emaily`), migrace 214 (aplikována: ne). DECISIONS #118.
- **chore** Ověřeno: `tsc`, `mailing` (26, PGlite: bez souhlasu nic, odvolání mezi spuštěním a odesláním, výjimka klienta, bez migrace 214 nic) a `admin-gdpr-kontakt`, celá sada 3857 prošlo, 1 pád (`ws-schema`, čísla 210–212 drží `admin/provize`), `npm run build:check`, proklikání nad databází v paměti na 390 a 1280 px (bez přetečení, konzole čistá; odhalilo a opravilo čas s vteřinami, kvůli kterému by zápis neprošel). Přihlášeně na produkci neověřeno.
### 2026-12-28 (vzhled VIZEON, R-221)
- **decision** R-221: co klient dostane od VIZEONu, má vzhled nového vizeon.cz; aplikace ZakazIQ zůstává v Dílkách.
- **feat** Nabídka `/nabidka` znovu navržená: varianty jako záložky na jednom listu, účtenka se zálohou, doplatkem a správou, razítko po výběru, Co bude dál, kontakt s portrétem, tisk se všemi variantami; prošlá nabídka už nevyzývá k výběru a změnu správy jde uložit i po výběru. Stejný vzhled mají `/h`, `/schuzka`, `/zprava`, odhlášení, e-maily klientům a PDF faktury, předání, dohod a smlouvy. Soubory: `app/vizeon.css`, `components/vizeon/`, `components/offers/`, `lib/vizeon/`, `lib/email.ts`, `lib/invoice-pdf/`, `lib/admin/contracts/pdf.ts`, `public/vizeon/`, `next.config.mjs`. Bez migrace, závislosti a env. DECISIONS #120.
- **fix** Koncept smlouvy v PDF nesl nápis „Koncept, není podepsaný" mimo tisknutelnou plochu, takže nebyl vidět; teď je v horním okraji každé strany.
- **docs** Kontext o VIZEONu a vzhled: `docs/vizeon/{KONTEXT,DESIGN}.md`; výjimka z Dílků v `AGENTS.md` a skillu `zakaziq-design-dilky`.

### 2026-12-28 (Warm Calls, R-219)
- **decision** R-219: samostatná sekce s vlastními seznamy, stejný postup volání jako cold calling, termín jen v Hovorech.
- **feat** Marketing › Warm Calls: Lidé (seznamy, kdy jste spolu naposledy mluvili, poslední hovor, další hovor, hledání, panel s výsledkem hovoru a hovory z obou sekcí), Volat (Zvedl / Nezvedl, výsledky, zkratky, Zpět i O krok zpět), Přehled (dovoláno, schůzky, klienti, cesta, kdy volat, podle seznamů, výsledky hovorů, na kolikátý hovor padla schůzka, warm proti cold) a Proběhla schůzka?. Warm call v cold callingu zařadí do obou sekcí s výběrem seznamu; z Hovorů jde přidat jednoho i všechny se zájmem; odznak v menu, karta na Dnes, export kontaktu se sekcí `warm_calls`, výmaz vezme osobní údaje. Soubory: `migrations/213_warm_calls.sql` (aplikována: produkce 2026-12-28), `lib/admin/warm/`, `app/warm-calls-actions.ts`, `app/dashboard/warm-calls/`, `components/admin/warm/`, úpravy v `lib/admin/{cold/calls,meetings/entry,meetings/service,contact-gdpr}.ts` a `components/admin/cold/`. DECISIONS #117, AUDIT-LOG.
- **chore** Ověřeno: `tsc`, `warm-calls.test.ts` (26, PGlite), celá sada 3848 prošlo, 1 pád (`ws-schema`, čísla 210–212 drží `admin/provize`), `npm run build:check`, proklikání v prohlížeči nad databází v paměti na 390 a 1280 px (bez přetečení, konzole čistá).
- **chore** **Na produkci** 2026-12-28 (souhlas Kryštofa): migrace 213 běhounem s připojením vlastníka (v `schema_migrations`; ověřeno čtením: práva jen `admin_app`, trigger zapnutý, zařazeno 9 firem Warm z cold callingu; mazací trigger vyzkoušený pod `admin_app` v transakci vrácené zpět), push `c247274d..cb3346d5`, nasazení `dpl_9BjB…` Ready. `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni`, `/tym/prihlaseni` 200, `/dashboard/warm-calls` 307, cron bez klíče 401, bez běhových chyb; čtecí dotazy sekce prošly nad produkčními daty. `web-security-audit`: 31 prošlo, 0 chyb, 2 známá varování. Za přihlášením neověřeno.

### 2026-12-24 (propojení starých záznamů, doklady z e-mailu a šablony smluv v main)
- **db** Staré záznamy bez kontaktu propojené na produkci (`scripts/admin-contacts-backfill.mjs --ano`, role `admin_app`, pokyn Kryštofa): 95 řádků (12 zakázek, 72 v Hovorech, 1 konzultace, 10 poptávek od agenta), 76 nových kontaktů, 7 stávajících, žádný telefon dvakrát. Nic se neodeslalo, koncepty nabídek beze změny.
- **fix** Skript hledá stávající kontakt i podle dřívějších adres (`contact_addresses`, R-199) a v náhledu řekne, kolik záznamů připojí k existujícímu.
- **chore** Do `main` sloučené `admin/naklady-ai` (NA02, bezpečnostní rozhodnutí přečíslované #104 → **#116**, `COSTS_API_KEY` v referenci) a `admin/smlouvy` (šablony verze 3). Bez migrací. Ověřeno: `tsc`, celá sada 3823 prošlo, `npm run build:check`. Za přihlášením neověřeno.

### 2026-12-24 (E-mailové vlny, R-216)
- **decision** R-216: vlny lidem od AI asistenta (chtěli ukázku) a z Hovorů posílá ZakazIQ, bez zapsaného souhlasu (rozhodl Kryštof po upozornění), odmítnutí a odhlášení se vynechají.
- **feat** Marketing › E-maily: vlny s náhledem a zkušebním e-mailem, naplánování se Zpět, navazující vlna jen těm, kdo nereagovali, denní strop, automatické zastavení při vrácených e-mailech a spamu; čísla až k tržbám, rekordy, dny v týdnu, výpis Lidé s Neposílat. Soubory: `lib/admin/mailing/{model,people,store,send}.ts`, `app/mailing-actions.ts`, `app/dashboard/mailing/`, `app/m/[token]/`, `components/{admin/mailing,mailing}/`, `lib/admin/vizeon-mail.ts` (hlavičky), crony `meeting-reminders` a `client-retention`, `lib/admin/contact-gdpr.ts`, migrace 208 (aplikována na produkci 2026-12-24 běhounem s připojením vlastníka, v `schema_migrations`; ověřeno čtením: `admin_app` smí číst a psát, `anon`, `authenticated`, `ws_app`, `portal_app`, `team_app` nic; dotazy aplikace pod `admin_app` prošly), testy `mailing` (17), `admin-gdpr-kontakt` (+1). DECISIONS #114.
- **chore** Ověřeno čtením produkce 2026-12-24: vlna může jít 146 lidem (48 chtělo ukázku), 2 vyřazení kvůli odmítnutí.

### 2026-12-24 (Newsletter a Ecomail, R-217)
- **decision** R-217: ZakazIQ je hlavní, Ecomail rozesílá a data vrací (Kryštof „ecomail bude posílat veškerá data do zakaziq a veškeré analýzy“).
- **feat** Obousměrné napojení Ecomailu: předávání odběratelů, odhlášení a výmazů tam, rozesílky, statistiky a záznam po lidech zpátky. Newsletter má záložky Odběratelé, Rozesílky a Ecomail, detail rozesílky a detail odběratele, na kartě kontaktu blok Newsletter. Migrace 209 (aplikována na produkci 2026-12-24 běhounem s připojením vlastníka, v `schema_migrations`). Soubory: `migrations/209_newsletter_ecomail.sql`, `lib/admin/newsletter/`, `app/dashboard/newsletter/`, `components/admin/newsletter/`, `app/api/public/ecomail/`, `app/api/cron/{meeting-reminders,client-retention}/route.ts`, `lib/admin/contact-gdpr.ts`.
- **test** `newsletter-ecomail` (22, podvržený Ecomail), `newsletter-analytics` (5), route oznámení (3), akce +1. Vzhled ověřený lokálně s vymyšlenými daty na 1280 a 390 px. Build prošel, celá sada 3787 z 3789: `ws-schema` čeká na migraci 208, `smlouvy-portal` občas spadne sám (náhodné číslo smlouvy v testu, třikrát po sobě pak prošel).

### 2026-12-24 (Newsletter z vizeon.cz, R-215)
- **chore** `VIZEON_NEWSLETTER_SECRET` ve Vercel Production (sensitive, náhodný, Klíčenka `zakaziq-vizeon-newsletter-secret`).
- **decision** R-215: odběratelé do vlastní tabulky, ne do Kontaktů; rozesílá Ecomail (Kryštof „pojďme propojit zakaziq a toto a ten newsletter“).
- **feat** Příjem `POST /api/public/vizeon-newsletter` (vlastní klíč, limit 10/min na IP návštěvníka, opakování nezdvojí), stránka Marketing › Newsletter (odběratelé, čekající hovory, odkud přišli, Domluvit hovor, Přidat z e-mailu, Stáhnout pro Ecomail), zvonek `newsletter_subscriber`. Migrace 207 (aplikována na produkci 2026-12-24 běhounem s připojením vlastníka, v `schema_migrations`; ověřeno čtením: `admin_app` smí číst a psát, `anon`, `authenticated`, `ws_app`, `portal_app`, `team_app` nic). Soubory: `migrations/207_newsletter.sql`, `types/newsletter-subscriber.ts`, `lib/admin/newsletter/`, `app/newsletter-actions.ts`, `app/dashboard/newsletter/`, `components/admin/newsletter/`, `app/api/public/vizeon-newsletter/`.
- **feat** GDPR: výmaz kontaktu smaže i odběr pod jeho adresami, export má sekci `newsletter`, odhlášení starší 3 let maže cron `client-retention`.
- **refactor** `visitorRateIp` přesunutá z `lib/web-leads.ts` do `lib/api-auth.ts`. Schůzka má nově i délku 20 minut.
- **test** `newsletter` (17), `newsletter-actions` (3), route (7), výmaz kontaktu +1. Lokálně celá cesta web → API → tabulka na PGlite, i opakované potvrzení a výpadek databáze.

### 2026-12-24 (Tým na produkci, R-214)
- **chore** Supabase › URL Configuration: Redirect URLs `https://www.zakaziq.cz/tym/auth/potvrzeni` a `…?**` přidané agentem v Chromu (přihlášený Kryštof). Google Cloud `zakaziq-admin` zbývá: Chrome má jen gmailový účet bez přístupu k projektu (organizace vizeon.cz).
- **fix** Supabase › Redirect URLs: Workspace měl `https://www.zakaziq.cz/w/auth/potvrzeni?` bez `**`, takže přihlášení kódem a zapomenuté heslo v `/w` končily na Site URL; přidané `…/w/auth/potvrzeni?**`, vadná adresa odebraná (souhlas Kryštofa).
- **db** Migrace 195–204 **aplikované na produkci** 2026-12-24 (souhlas Kryštofa; běhoun s připojením vlastníka z Klíčenky, v `schema_migrations`). Role `team_app` založená `scripts/team-create-role.js` (kontrola prošla: bez BYPASSRLS, do `public` ani tabulek `team` nevidí); připojení v Klíčence `zakaziq-db-team-app-url`, pepř `zakaziq-team-invite-pepper`. Schéma `team` nemá výchozí práva z R-200, takže nové tabulky žádná práva navíc nedostaly.
- **chore** `DATABASE_URL_TEAM` a `TEAM_INVITE_PEPPER` ve Vercel Production (sensitive); `admin/tym` rychlým posunutím na `main` a push `51ee05a3..f23089af`, nasazení `dpl_4XFj…` Ready. Před pushem `tsc`, celá sada 3717 prošlo, `npm run build:check`. Veřejně: `/`, `/login`, `/tym/prihlaseni`, `/klient/prihlaseni` 200, `/tym` a `/dashboard/tym` 307, neplatná pozvánka → `/tym/pozvanka/neplatna`, `/api/tym/google/callback` bez přihlášení → přihlášení. Přihlášeně neověřeno.
- **decision** Kryštof 2026-12-24 („vše komplet“): schůzky týmu posílá jen Google (bez připomínek R-137 a potvrzení účasti R-174), texty o týmu pro klienty schválené, údaje člověka po odchodu 3 roky (R-214 upřesněné).
- **feat** Anonymizace člověka 3 roky po vypnutí: jméno „Bývalý člen týmu“, e-mail, telefon, NDA, účet a fotka pryč (fotka do fronty úklidu), pozvánky smazané; denní cron `client-retention`, anonymizovaného nejde zapnout. Soubory: `migrations/205_tym_odchod.sql` (aplikována: produkce a testovací Neon 2026-12-24 se schválením Kryštofa; ověřeno čtením: EXECUTE jen `admin_app`, `team_app`, `portal_app`, `anon`, `authenticated` ne, tabulky `team` bez práv rolí API), na produkci od `9df4a1c6` (`dpl_BvBs…`), `lib/admin/team/{retention,service}.ts`, `app/api/cron/client-retention/route.ts`, test `tym-odchod` (4).
- **feat** `/klient/soukromi`: odstavec o lidech z týmu (vidí jen svou zakázku, ne faktury a ceny, mlčenlivost) a o zápisu hovoru; novinka `novinky/2026-12-24-tym-v-soukromi.md`.
### 2026-12-24 (Tým TM08b, R-214)
- **feat** Volno pro klienty člověka z týmu a konzultace z `/klient` u jeho zakázky (D-T14): migrace 206 (volno a volné časy podle člověka, `consultation_owner`, rezervace, přesun a hlídače kolizí podle diáře, jedinečný čas na diář, `team.*_availability`, `team.set_consultation_meet`, schůzka člověka posune a zruší i konzultaci, `portal.free_consultation_slots_for` a `team_consultation_slots`, zvonek `consultation_*`; aplikována: produkce i testovací Neon 2026-12-24 běhounem, v `schema_migrations`; ověřeno čtením: `member_id`, `team_member_id`, index `consultation_slots_owner_time_key` místo `consultation_slots_scheduled_at_key`, nové funkce bez práv pro anon a authenticated, `portal_app` a `team_app` jen svoje, druhy zvonku týmu). Meet, přesun a zrušení v Googlu člověka (`lib/team/meetings.ts`), bez Googlu potvrzení ze ZakazIQ. Kryštofovo volno, `/p` a weby beze změny, schůzky týmu je už neblokují; Kryštofův kalendář, Dnes, ranní přehled a připomínky konzultace týmu vynechají, admin úpravy volna jen na jeho řádky. Soubory: `migrations/206_tym_volno.sql`, `lib/admin/{consultations,availability,calendar,upcoming-reminders}.ts`, `lib/admin-today-queries.ts`, `lib/admin/briefing/load.ts`, `lib/team/{availability,availability-model,meetings}.ts`, `app/tym/volno/actions.ts`, `components/team/availability.tsx`, `app/tym/kalendar/page.tsx`, `lib/portal/{consultations,overview}.ts`, `components/portal/{consultations,calendar}.tsx`, `app/klient/{konzultace/page.tsx,projekt/[id]/actions.ts}`, `scripts/{team,portal}-grants.sql`, test `tym-volno` (8), novinka `novinky/2026-12-24-konzultace-s-tymem.md`. DECISIONS #112, AUDIT-LOG. Ověřeno: `tsc`, celá sada 3729 prošlo, `npm run build:check`. V prohlížeči neověřené.

### 2026-12-24 (Tým TM10, R-214)
- **db** Migrace 204 (`team.erase_for_contact`, jen `admin_app`) **aplikovaná na testovacím Neonu** 2026-12-24, `node scripts/team-create-role.js` (kontrola prošla). Produkce ne.
- **feat** GDPR s daty týmu: výmaz kontaktu klienta smaže hovory týmu u jeho zakázek, zápisy práce a úkoly zbaví textu a souborů (čas a čísla zůstanou), smaže upozornění týmu a schůzky týmu v Googlu tokenem toho člověka; export kontaktu má sekce týmu. Odchod člověka popsaný v AGENTS-ADMIN. Soubory: `migrations/204_tym_gdpr.sql`, `lib/admin/contact-gdpr.ts`, test `tym-gdpr` (4).
- **docs** Texty o týmu pro klienty ke schválení `docs/admin/TYM-TEXTY-KE-SCHVALENI.md` (živé texty beze změny, R-079); bezpečnostní kontrola celé oblasti v AUDIT-LOG.

### 2026-12-24 (Tým TM09, R-214)
- **db** Migrace 203 (`team.member_stats`, `team.my_stats`, `team.news`, publikum novinek `tym`) **aplikovaná na testovacím Neonu** 2026-12-24, `node scripts/team-create-role.js` (kontrola prošla); `team_app` smí `my_stats` a `news`, `member_stats` ne (42501). Produkce ne.
- **feat** Čísla týmu a novinky pro tým: Přehled `/tym` › Vaše čísla (hotové zakázky, rozpracované podle etapy, úkoly včas, hodiny) a Co je nového, `/tym/novinky`, admin › Tým › Čísla týmu po lidech, čísla v detailu člověka, Novinky › Pro koho › Tým, `pro: tym` v `novinky/` (hook nevynucuje). Soubory: `migrations/203_tym_statistiky.sql`, `scripts/team-grants.sql`, `lib/team/{stats,stats-model,paths}.ts`, `lib/admin/team/stats.ts`, `app/tym/{page,novinky/page}.tsx`, `components/team/{stats-grid,news-list,team-shell}.tsx`, `components/admin/team/team-stats.tsx`, `app/dashboard/tym/{page,clovek/[id]/page}.tsx`, `lib/ws/news-format.ts`, `lib/novinky/format.ts`, `scripts/novinky-check.mjs`, `app/dashboard/novinky/{editor,news-list}.tsx`, `novinky/NAVOD.md`, test `tym-statistiky` (8), `novinky-format` (publikum tym).
- **decision** Bez nového R: D-T14 (volno člověka a konzultace z `/klient`) odložené do TM08b, protože přestavuje konzultace, které běží na produkci.

### 2026-12-24 (Tým TM08, R-214)
- **db** Migrace 202 (`team.google_oauth`, `calendar_events.organizer_member_id`, hlídače kolizí, trigger proti změně schůzky týmu adminem, funkce schůzek) **aplikovaná na testovacím Neonu** 2026-12-24, `node scripts/team-create-role.js` (kontrola prošla); `team_app` funkce smí, tabulku tokenů ne (42501). Produkce ne.
- **feat** Schůzky s klientem z Google účtu člověka (D-T7, D-T13): Propojit Google v Profilu (token na člověka, zašifrovaný), Naplánovat schůzku u zakázky (Meet, klient jako host, pozvánku pošle Google z účtu člověka), Schůzky s klienty v Kalendáři (Připojit se, Posunout, Zrušit). Kryštofův kalendář je ukáže jen ke čtení se jménem, jeho Schůzky, Dnes a přiřazení nahrávek je vynechají. Soubory: `migrations/202_tym_schuzky.sql`, `scripts/team-grants.sql`, `lib/admin/google/{oauth,calendar}.ts`, `lib/team/{google,meetings,meetings-model}.ts`, `app/api/tym/google/`, `app/tym/schuzky/actions.ts`, `app/tym/{profil,kalendar,zakazky/[id]}/page.tsx`, `components/team/{meetings,project-detail}.tsx`, `lib/admin/calendar.ts`, `components/SmartCalendar.tsx`, `lib/admin/meetings/{service,recordings}.ts`, test `tym-schuzky` (11), `admin-schuzky-guard` (povolená služba týmu). DECISIONS #111.
- **decision** Bez nového R: pozvánky, přesun a zrušení schůzky týmu posílá Google (`sendUpdates=all`), připomínky R-137 a potvrzení účasti R-174 se na ně nevztahují; zrušení má potvrzení místo Zpět, protože klient dostane zprávu hned. Kryštof potvrdí v TM10.

### 2026-12-24 (Tým TM07, R-214)
- **db** Migrace 201 (`team.calls`, funkce hovorů a `my_calendar`) **aplikovaná na testovacím Neonu** 2026-12-24, `node scripts/team-create-role.js` (kontrola prošla); `team_app` funkce smí, tabulku ne (42501). Produkce ne.
- **feat** Hovory, kalendář a harmonogram pro tým (D-T6): Zapsat hovor (kdy, kdo volal, délka, co se domluvilo, další krok s termínem; Zpět do 15 min), Zavolat, další krok Hotovo se Zpět; `/tym/hovory`, sekce Hovory u zakázky, kroky na Přehledu; `/tym/kalendar` (měsíc s úkoly, etapami, termíny, kroky a schůzkami jen s časem) a Harmonogram (deset týdnů, co se kryje); Kryštof vidí hovory u zakázky, v detailu člověka a v Co se děje. Soubory: `migrations/201_tym_hovory.sql`, `scripts/team-grants.sql`, `lib/team/calls{,-model}.ts`, `app/tym/{hovory,kalendar}/`, `components/team/{call-dialog,call-list,calendar-month,schedule}.tsx`, `lib/admin/team/calls.ts`, `components/admin/team/call-list.tsx`, test `tym-hovory` (12). DECISIONS #110, AUDIT-LOG 2026-12-24.
- **chore** Ověřeno: `tsc`, celá sada, `npm run build:check`, vzhled na dočasné stránce 390 a 1280 px (bez přetečení, konzole čistá). S přihlášením neprošlo.

### 2026-12-24 (Tým TM06, R-214)
- **db** Migrace 200 (druhy upozornění `work_client_ok`, `work_client_changes`, indexy proudu) **aplikovaná na testovacím Neonu** 2026-12-24, `node scripts/team-create-role.js` (kontrola prošla); produkce ne.
- **feat** Kryštofův přehled týmu: Tým › Co se děje (`/dashboard/tym/deje`) se zápisy práce, odevzdanými úkoly, zprávami klientům a hotovou prací ke schválení (kdo, co, jak, kde, kdy, odkaz, přílohy), filtr podle člověka, zakázky a druhu, obnova bez načtení stránky po 5 s (`/api/tym-aktivita/stav`, ETag); detail člověka `/dashboard/tym/clovek/[id]` (zakázky, úkoly, Ke kontrole, Zadat úkol, výkaz po týdnech, chaty, poslední práce); náhled na `/dashboard/tym`; karta Tým na Dnes s dnešními zápisy; člověk dostane upozornění, když klient u jeho položky klikne Sedí nebo Ještě upravit. Soubory: `lib/admin/team/{activity,activity-model,member-detail}.ts`, `app/dashboard/tym/{deje,clovek/[id]}/page.tsx`, `components/admin/team/activity-{feed,filters}.tsx`, `components/chat/chat-live.tsx` (`intervalMs`), `app/klient/proces/actions.ts`, migrace 200, test `tym-prehled` (8). AUDIT-LOG 2026-12-24.
- **chore** Ověřeno: `tsc`, celá sada 3682 prošlo, `npm run build:check`, vzhled na dočasné stránce 390 a 1280 px (bez přetečení, konzole čistá). S přihlášením a z druhého okna naostro neprošlo.

### 2026-12-24 (Tým TM05, R-214)
- **db** Migrace 198 a 199 **aplikované na testovacím Neonu** 2026-12-24 (Kryštof: „pokračuj, dokud to není hotové“, jen testovací databáze); kvůli 199 i 150 a 151 (Proces a stopky tam chyběly, testovací Neon nemá admin tabulky), `node scripts/team-create-role.js` (kontrola prošla). Ověřeno čtením: tabulky úkolů a zápisu práce, index `work_time_entries_one_running_each`, `team_app` spustí funkce `my_timer`, `work_log_list`, `my_hours`, `my_tasks`, …, tabulky `team.work_log` a `work_time_entries` mu vrací 42501. Produkce ne.
- **feat** Zápis práce a hotová práce přes Kryštofa (D-T3, D-T4): Zapsat práci v `/tym` všude (v menu, na telefonu plovoucí tlačítko; zakázka nebo úkol, položka Procesu, co, jak, kde, odkaz https, až 5 obrázků nebo PDF, den, čas; Zpět do 15 minut), stopky člověka (u zakázky, úkolu i položky; pruh nahoře, Zastavit a zapsat, Zahodit se Zpět; jedny naráz, úkol tím začne), zápisy u zakázky (i předchozího člověka), hodiny týden a měsíc na Přehledu, u rozpracované položky Poslat ke schválení → „Čeká na Kryštofa“ → admin › Tým › Ke kontrole › Hotová práce pro klienta: Schválit a poslat (klient vidí Ke kontrole) / Vrátit s poznámkou, obojí se Zpět; zvonek člověku `work_approved` / `work_returned`, Kryštofovi zvonek a e-mail `team_work_review`, zapomenuté stopky po 4 h `timer_running`. Admin: karta Práce týmu v záložce Proces, řádek na Dnes. Kryštofův výkaz, sazba a stopky bez času týmu; projekce do `portal.work_notes` bez záznamů týmu. Soubory: `lib/team/{work,work-model,projects}.ts`, `lib/admin/team/work.ts`, `lib/admin/work-time.ts`, `app/work-time-actions.ts`, `app/tym/prace/actions.ts`, `app/api/tym/prace/`, `app/api/tym-prace/soubory/[id]`, `app/team-actions.ts`, `app/tym/{page,upozorneni/page,zakazky/[id]/page,ukoly/[id]/page}.tsx`, `components/team/{work-log-dialog,work-timer,work-review,work-log-list,team-shell,project-detail,task-detail}.tsx`, `components/admin/team/{work-review-list,team-work-card,today-card}.tsx`, `components/admin/project-detail-view.tsx`, `app/dashboard/tym/page.tsx`, `app/api/cron/meeting-reminders/route.ts`, `lib/notifications.ts`, `components/NotificationList.tsx`, `scripts/team-grants.sql`, migrace 199 (aplikována: testovací Neon). DECISIONS #109, AUDIT-LOG.
- **chore** Ověřeno: `tsc`, nový test `tym-prace` (19), testy týmu, KP20, bezpečnosti a adminu zelené, vzhled na dočasné stránce s vymyšlenými daty 390 a 1280 px (bez přetečení, plochy ≥ 44 px, konzole čistá; opraven pruh stopek na telefonu a červené pole bez chyby). S přihlášením neprošlo.

### 2026-12-24 (Tým TM04, R-214)
- **feat** Úkoly od Kryštofa: zadání z admin › Tým, z karty Tým u zakázky a odkazem z Dnes (komu, zakázka nebo bez ní, co, zadání, termín; Zpět smaže úkol, dokud s ním člověk nic neudělal), `/tym/ukoly` (vrácené nahoře, nové, na dnes, naplánované, bez plánu, čeká na Kryštofa, hotové) a detail (Přijmout, Naplánovat Dnes / Zítra / jiný den, Začít, Odevzdat: co, jak a kde, odkazy https, až 5 obrázků nebo PDF; historie), úkoly na Přehledu a v detailu zakázky, počet nových a vrácených v menu. Admin: Ke kontrole (Schválit / Vrátit s důvodem, Zpět), Úkoly v práci, detail `/dashboard/tym/ukoly/[id]` (Zrušit), karta Tým na Dnes. Upozornění člověku (zvonek v `/tym` a e-mail) přes frontu odkladu `team_task_notice`, Kryštofovi zvonek a e-mail po odevzdání, denní cron den před termínem a po termínu (i zvonek Kryštofovi). Spodní lišta `/tym` na telefonu: Přehled, Zakázky, Úkoly, Zprávy, Upozornění; Profil v záhlaví. Soubory: `lib/team/{tasks,tasks-model}.ts`, `lib/admin/team/tasks.ts`, `app/tym/ukoly/`, `app/api/tym/ukoly/`, `app/api/tym-ukoly/soubory/[id]`, `app/team-actions.ts`, `app/dashboard/tym/`, `components/team/task-*.tsx`, `components/admin/team/{task-form,task-review,task-rows,today-card,project-team-card}.tsx`, `components/team/{team-shell,project-detail}.tsx`, `app/tym/{page,upozorneni/page,zakazky/[id]/page}.tsx`, `lib/admin/{deferred,deferred-jobs}.ts`, `app/api/cron/send-reminders/route.ts`, `lib/notifications.ts`, `components/NotificationList.tsx`, `scripts/team-grants.sql`, migrace 198 (aplikována: ne). DECISIONS #108, AUDIT-LOG. Soubory úkolů v bucketu `chat-prilohy` (složka `tym-ukoly/`), ne v novém `tym-podklady`.
- **chore** Ověřeno: `tsc`, nový test `tym-ukoly` (19: celý tok s historií, oddělení dvou lidí, cizí soubor, vypnutý, Zpět, upozornění, termíny přes pražskou půlnoc, migrace 2×), celá sada 3654 prošlo (1 pád opravený: odznaky v `tym-chat`), `npm run build:check`, vzhled `/tym` i adminu na dočasné stránce s vymyšlenými úkoly na 390 a 1280 px (bez přetečení, plochy ≥ 44 px, konzole čistá; stránka smazaná). S přihlášením a naostro neprošlo, migrace 198 nikde. Číslo 198 se na `main` zatím nekříží; `admin/provize` drží 195–197 (srazí se s 195–197 Týmu, přečíslovat při slučování).

### 2026-12-23 (Tým TM03, R-214)
- **db** Migrace 197 **aplikovaná na testovacím Neonu** 2026-12-23 (souhlas Kryštofa, běhoun s `DATABASE_URL`, v `schema_migrations`), `node scripts/team-create-role.js` (práva obnovená, kontrola prošla). Ověřeno čtením: sloupce `team_member_id` a `unanswered_notified_for`, omezení, `team.notifications`; `team_app` smí jen funkce, `portal_app` jen `portal.team_photo`. Skriptem rolí `team_app` proti testovacímu Neonu: vlákno jen propojené zakázky, zpráva pod jménem v chatu, cizí zakázka `P0002`, ke schválení `P0001`, tabulky zpráv `42501`, přečteno, zvonek a odznaky, `message.post` v auditu; zkušební zpráva, upozornění a stav vlákna smazané. Produkce ne.
- **feat** Chat s klientem jménem: člověk z týmu píše do téhož vlákna jako Kryštof (`/tym/zpravy`, přílohy, hlas, přečteno, živé obnovení, stejná komponenta `components/chat/chat-thread.tsx` s `viewer="team"`), zvonek `/tym/upozorneni` a počty nepřečtených v menu; klient u zprávy vidí jméno, fotku (`/api/klient/tym-foto/[id]`) a „VIZEON", dvě fajfky i po přečtení člověkem z týmu; admin › Zprávy jméno a „z týmu", modrá bublina, „Na zakázce z týmu" v panelu. Upozornění: zpráva klienta → zvonek a e-mail člověku (když chat nemá otevřený), zpráva člověka → klientovi e-mail podepsaný jeho jménem; Kryštofovi zvonek `team_unanswered` po 24 h bez odpovědi (jen zakázky s člověkem z týmu, `lib/team/unanswered.ts` v minutovém spouštěči). Soubory: `lib/team/{chat,unanswered}.ts`, `lib/chat/{map,types}.ts`, `lib/portal/chat.ts`, `lib/admin/chat.ts`, `app/tym/{zpravy,upozorneni}/`, `app/api/tym/{zpravy,zpravy/stav,prilohy/[id],transcribe}`, `app/api/klient/tym-foto/[id]`, `components/team/{team-shell,mark-read}.tsx`, `components/admin/{chat/inbox,portal-reply-panel,project-detail-view}.tsx`, `components/NotificationList.tsx`, `lib/notifications.ts`, `app/api/cron/meeting-reminders/route.ts`, `next.config.mjs` (mikrofon a noindex pro `/tym`), migrace 197 (aplikována: ne), novinka `novinky/2026-12-23-kdo-vam-pise.md`. DECISIONS #107, AUDIT-LOG.
- **db** Migrace 197: pisatel `team` a `team_member_id` u zpráv, strana `team` ve stavu vlákna (s id člověka; po přeřazení nový člověk „nic nepřečteno"), `unanswered_notified_for`, `team.notifications`, funkce `team.chat_*`, `badges`, `my_notifications`, `read_notifications`, `portal.team_photo`. `team_member_id` čte sdílený dotaz vlákna přes `to_jsonb`, takže chat bez migrace 197 nespadne.
- **chore** Ověřeno: `tsc`, celá sada 3635 prošlo (nový `tym-chat` 16, po doplnění kontroly rolí API 16/16), `npm run build:check`, vzhled na dočasné stránce s vymyšlenými zprávami (tým, seznam, klient, admin) na 390 a 1280 px: bez přetečení, plochy ≥ 32 px, konzole jen 401 fotky bez přihlášení klienta. Naostro neprošlo, migrace 197 nikde. Texty pro tým dál s vykáním (otázka vy/ty otevřená).

### 2026-12-23 (Tým TM02, R-214)
- **chore** Průchod přihlášené části lokálně (testovací Neon, testovací účet v Supabase `zakaziq` založený SQL se souhlasem Kryštofa, AUDIT-LOG): pozvánka uplatněná rolí `team_app` (podruhé neplatí) → heslo → `/tym/overeni` → zapnutí ověřovací aplikace (špatný kód hláškou) → `/tym/zakazky` jen se třemi vlastními zakázkami; cizí i nepřidělená zakázka 404; „Zaplaceno“ a částky v detailu nejsou; účet týmu z `/klient` a `/w` do `/tym`, `/api/ws` 403, `/dashboard` na přihlášení adminu; Profil uloží jméno v chatu a telefon, špatný telefon hláškou, fotka bez klíče úložiště 503 s hláškou; odhlášení a nové přihlášení s kódem; vypnutý člověk po dalším kliknutí na „bez přístupu“, API 401; 390 px bez přetečení.
- **fix** `/api/tym/{dokumenty,media}` vracely 500, když tabulka dokumentů nebo obrázků chybí (testovací Neon nemá migrace 154 a 155), teď 404. Přihlašovací stránky týmu mají vlastní nadpis („Každá zakázka na jednom místě.“, `AuthShell` s volitelným `heading`, Workspace beze změny). Test tříd adminu vynechává `components/team` (Dílky; commit `698fc875` ho rozbil, protože soubory dřív nebyly v gitu).
- **db** Migrace 195 a 196 **aplikované na testovacím Neonu** 2026-12-23 (souhlas Kryštofa, běhoun s `DATABASE_URL`, v `schema_migrations`), role `team_app` založená skriptem (kontrola prošla: bez BYPASSRLS, do `public` ani tabulek `team` nevidí). Produkce ne. Lokálně ověřeno bez přihlášení: `/tym` a `/tym/zakazky` → přihlášení s návratem, neplatná pozvánka → `/tym/pozvanka/neplatna`, platná pozvánka s e-mailem, špatné heslo obecnou hláškou, `/api/tym/foto` 401; pět veřejných stránek na 390 a 1280 px bez přetečení a chyb v konzoli.
- **feat** Prostor `/tym`: přihlášení heslem a kódem z ověřovací aplikace (povinná, D-T10), pozvánka s nastavením hesla, zapomenuté heslo, `requireTeam()` v každé stránce, proxy (admin z `/tym` ven, účet týmu se značkou v `app_metadata` ze `/klient` a `/w` ven), kostra v Dílkách (Přehled, Zakázky, Profil, spodní lišta), Zakázky (seznam, detail se zadáním, etapami, Procesem jen ke čtení, obrázky, dokumenty bez smluv, kontaktem klienta), Profil (jméno v chatu, telefon, fotka, heslo, výměna telefonu). Soubory: `app/tym/**`, `app/api/tym/**`, `components/team/`, `lib/team/{context,paths,marker,auth-limits,projects}.ts`, `lib/supabase/{proxy,team-marker}.ts`, `proxy.ts`, `lib/security/csp.ts`, `scripts/team-{grants.sql,create-role.js}`, migrace 196 (aplikována: ne). DECISIONS #106, CSP-LOG v13, AUDIT-LOG.
- **db** Migrace 196: funkce pro detail zakázky a profil, stav „Zaplaceno" se týmu ukáže jako hotovo a smlouvy se mu nevydávají (upřesnění D-T2). Test v PGlite našel `position` jako název výstupního sloupce (syntaktická chyba), opraveno na `phase_position`.
- **chore** Ověřeno: `tsc`, celá sada 3620 prošlo (nové `tym-zakazky` 10, `tym-pristup` 17), `npm run build:check`, vzhled na dočasné stránce s vymyšlenými daty 390 a 1280 px (opravené přetečení detailu na telefonu). `web-security-review`: strop těla u nahrání fotky doplněn. Naostro (pozvánka → heslo → aplikace → Zakázky) neověřeno, migrace a role nikde.

### 2026-12-23 (Tým TM01, R-214)
- **feat** Admin › Tým (`/dashboard/tym`): Pozvat člověka (e-mail z krystof@vizeon.cz přes frontu odkladu `team_invite`, Zpět), Vypnout / Zapnout se Zpět, NDA; karta Tým v detailu zakázky (Přidělit / Přeřadit se Zpět). Soubory: `lib/admin/team/{model,service,invite-email}.ts`, `app/team-actions.ts`, `app/dashboard/tym/page.tsx`, `components/admin/team/`, `lib/admin-nav.ts`, `components/admin/project-detail-view.tsx`, `lib/admin/deferred{,-jobs}.ts`, `lib/notifications.ts` (`team_invite_failed`).
- **db** Migrace 195 `195_tym.sql` (schéma `team`: `members`, `invites`, `assignments`, `audit`; `projects.team_member_id`; funkce `team.*` SECURITY DEFINER; RLS; druh odkladu `team_invite`). Aplikována: ne (nikde).
- **feat** Přístup týmu: role `team_app` jen s `EXECUTE` funkcí `team.*` (`scripts/team-create-role.js`, `scripts/team-grants.sql`), `lib/team/{db,invite}.ts`, hook registrace pustí pozvaný e-mail (`zakaziq_team_invite`). Env `DATABASE_URL_TEAM`, `TEAM_INVITE_PEPPER` (`.env.example`, reference; Vercel zatím ne). DECISIONS #105, STATE, AUDIT-LOG.
- **decision** D-T10–D-T16 potvrzené (R-214 doplněné).
- **chore** Ověřeno: test `tym-oddeleni` (19, PGlite: oddělení dvou lidí, vypnutí, přeřazení, žádné peníze, pozvánka), celá sada 3593 prošlo, `tsc`, `npm run build:check`, vzhled na dočasné stránce 390 a 1280 px (bez přetečení, plochy ≥ 44 px, konzole čistá). Za přihlášením neověřeno.
### 2026-12-23 (plán Týmu, R-214)
- **decision** R-214: prostor ZakazIQ Tým pro lidi, kteří dělají weby pro VIZEON; dohodnuto s Kryštofem (D-T1–D-T9), D-T10–D-T16 k potvrzení v TM01.
- **docs** Plán `docs/admin/TYM-PLAN.md`: přístup a bezpečnost (role `team_app`, funkce s kontrolou přidělení, bez peněz), data, `/tym`, admin › Tým, rizika, sezení TM01–TM10; prompty `new - area of zakaziq/prompty/tym/`, otázky D-T10–D-T16 a úkoly pro Kryštofa v `docs/UKOLY-KRYSTOF.md`. Kód beze změny.
### 2026-12-23 (klíče do Vercelu)
- **chore** Ve Vercel Production (sensitive) nové `PRVOTKA_API_KEY`, `PRVOTKA_LEAD_WEBHOOK_SECRET`, `ADS_REVIEW_API_KEY`, `META_WEBHOOK_VERIFY_TOKEN` (náhodné, v Klíčence `zakaziq-*`) a `PAGESPEED_API_KEY` (hotový klíč z Google Cloud projektu `vizeon-leads`, omezený na PageSpeed, zkouška 200). Oba klíče Prvotky i v projektu `prvotka-landing` pod stejnými názvy; web Prvotky je zatím nevolá. Projeví se až po novém nasazení. Meta (token, app secret, CAPI, webhook), WhatsApp a webhook Resendu zbývají Kryštofovi (`docs/UKOLY-KRYSTOF.md` oddíl 3).
### 2026-12-23 (úklid otevřených bodů v kódu)
- **chore** Na produkci 2026-12-23: push `fix/dodelat-otevrene` na `main` `d158e80..5a00193` (rychlé posunutí, souhlas Kryštofa); před pushem `tsc`, dotčené testy 93/93, `npm run build:check`.
- **chore** Připojení vlastníka a `admin_app` produkční databáze z `.claude/worktrees/supabase-db/.migrace/role.env` do Klíčenky (`zakaziq-db-owner-url`, `zakaziq-db-admin-app-url`, účet `zakaziq`; shoda ověřena otiskem), soubor smazaný. Běhoun migrací: `DATABASE_URL_OWNER="$(security find-generic-password -a zakaziq -s zakaziq-db-owner-url -w)" node scripts/apply-migration.js …`. Ve worktree zůstaly `heslo` a `zaloha.env`.
- **fix** Potvrzení poptávky zapíše první stav zakázky do `ws.audit_log`, historie zakázky tak nezačíná až prvním přesunem. Soubory: `lib/ws/bookings.ts` (`confirmRequest`), test `ws-bookings` (+1 kontrola), novinka `novinky/2026-12-23-historie-zakazky.md`. Portál stav jen čte; přesun zakázek při smazání stavu (`lib/ws/settings.ts`) se dál nezapisuje.
- **fix** Dotazy z kontaktního formuláře landing page (Hovory, firma „ZakazIQ – web") se po 3 letech bez pohybu a bez kontaktu mažou v denním cronu `client-retention`, jak slibují zásady ochrany údajů. Soubory: `lib/admin/inquiry-retention.ts`, `app/api/cron/client-retention/route.ts`, `app/(marketing)/actions.ts` (sdílená konstanta), test `landing-dotazy-retence`.
- **fix** Definitivně neúspěšná zpráva ve frontě Workspace (`status = 'failed'`) přijde o `html` a `text` jako odeslaná; přehledy pro majitele tak nedrží jména vymazaných zákazníků. Opakované odeslání neexistuje. Soubory: `lib/ws/email/queue.ts`, test `ws-email`.
- **refactor** `lib/ws/scope.ts` bez záložní cesty pro databázi bez migrace 141 (na produkci od 2026-11-27, testovací Neon od 2026-12-01), test zrušené cesty pryč.
- **fix** Náhodné pády celé sady: `vitest.config.ts` má `testTimeout` 30 s. Deset testů zakládá PGlite přímo v testu a pod zátěží přetáhlo výchozích 5 s (`sql-guard`, `cold-metrics`, `pripominky-faktur`, `voice-rozbor-schuzek`…); `pripominky-faktur` navíc zavírá svůj PGlite.
- **docs** Z Otevřených problémů pryč body, které vyřešila dřívější práce: Inter z Google Fonts (pryč od AD04/Z10), Resend jen kvůli waitlistu (Workspace i admin posílají přes Resend, R-171 J4), cache Neon HTTP v adminu (od R-200 ovladač `pg`), admin rolí vlastníka (od 2026-11-28 `admin_app`, R-165).
### 2026-12-22 (NA02 — doklady z e-mailu, export a retence, R-202)
- **feat** Doklad k nákladu přeposlaný e-mailem: `POST /api/public/naklady` pro n8n (Bearer `COSTS_API_KEY`, 20/min na IP, soubor do 3 MB, typ z bajtů) skončí v Ke kontrole se zdrojem `email`, stejný soubor vrátí ten první. Náklady › **Export za rok**: přehled výdajů v CSV (desetinná čárka, součty po měnách) a doklady v ZIP po částech do 4 MB (`GET /api/costs/export`). Cron `client-retention` maže doklady po `retain_until` a zahozené po 30 dnech i se souborem. Soubory: `app/api/public/naklady/route.ts`, `app/api/costs/export/route.ts`, `lib/admin/cost-docs/{export,export-model,documents,model}.ts`, `components/admin/costs/costs-export.tsx`, `app/dashboard/naklady/page.tsx`, `app/api/cron/client-retention/route.ts`, env `COSTS_API_KEY`, test `naklady-email-export` (15), DECISIONS #104, plán oddíl 9.2. Bez migrace. Ověřeno: `tsc`, celá sada 3537 prošlo (1 časový limit `pripominky-faktur` pod zátěží, samostatně 26/26), `npm run build:check`, dialog na dočasné stránce 390 a 1280 px (bez přetečení, plochy ≥ 44 px, Escape, konzole čistá). Naostro a za přihlášením neověřeno.

### 2026-12-22 (Správa webů na produkci, SW05)
- **db** Migrace 192, 193 a 194 **aplikované na produkci** 2026-12-22 (souhlas Kryštofa; běhoun s připojením vlastníka, v `schema_migrations`). Ověřeno čtením: pět tabulek jen `admin_app` (bez `anon`/`authenticated`), `portal.managed_sites_for` a `portal.site_reports_for` smí `portal_app`, `anon` ne, fronta odkladu povoluje `site_report_send`.
- **chore** `SITE_CHECKS_SECRET` vygenerovaný, v Klíčence `zakaziq-site-checks-secret` a ve Vercel Production; ve Vaultu `zakaziq_site_checks_secret` (shoda ověřena), úloha pg_cron `zakaziq-sprava-kontrola` (`*/15`). Sloučení `main` (WhatsApp) do větve a push `c41160c..29cd2ac` (souhlas Kryštofa), nasazení `dpl_59YM…` Ready: `/`, `/login`, `/klient/prihlaseni` 200, `/dashboard/sprava` a `/klient/sprava` 307, `/zprava/<nesmysl>` 404, kontrola bez klíče 401, s klíčem 200 (`ready: true`), první běh úlohy 14:45 200, bez běhových chyb. Souběžné sezení „Správa webů SW05 (autopilot)" zastavené po domluvě, jeho vyřešení konfliktů převzato. `PAGESPEED_API_KEY` chybí.

### 2026-12-22 (Správa webů SW04, R-213)
- **decision** R-213: měsíční zpráva o webu jako koncept, klient ji vidí odkazem i v prostoru (D-SW9, D-SW11).
- **feat** Zprávy: `lib/admin/sites/{reports,report-model,report-token}.ts` (koncept za minulý pražský měsíc v `send-reminders` se zvonkem `site_report`, zmrazená čísla, úvod, odeslání frontou odkladu `site_report_send` se Zpět 15 s, osobní e-mail s odkazem, selhání vrátí koncept), detail › Zprávy (`components/admin/sites/reports-panel.tsx`), Poslat všechny připravené ve výpisu Správy, počet na Dnes, veřejná stránka `app/zprava/[token]/` (otisk tokenu, noindex), `/klient/sprava` a položka Web v menu prostoru (`lib/portal/managed-sites.ts`, `components/portal/site-status.tsx`), sdílené zobrazení `components/sites/site-report-view.tsx`, export GDPR `zpravy_o_webu`, migrace 194 (aplikována: ne), test `sprava-zpravy` (10), novinka `novinky/2026-12-22-web-ve-sprave.md`. DECISIONS #104.

### 2026-12-21 (Správa webů SW03, R-212)
- **decision** R-212: PageSpeed jednou týdně (D-SW8), grafy dostupnosti a PageSpeed a poptávky z webu v detailu webu.
- **feat** `checkPageSpeed`/`parsePageSpeed` (`lib/admin/sites/checks.ts`), měření nejvýš jednoho webu za běh hlídání (`measureOnePageSpeed`, zábor `SKIP LOCKED`, po chybě za den), `lib/admin/sites/charts.ts` (dostupnost v % po pražských dnech, body PageSpeed), karty Dostupnost (30/90 dní), Rychlost a Poptávky z webu v Přehledu detailu (`components/admin/sites/charts.tsx`). Bez migrace, env `PAGESPEED_API_KEY`, test `sprava-pagespeed` (12). DECISIONS #103, AUDIT-LOG 2026-12-21. Admin nemá tmavý režim, grafy ověřené ve světlém na 390 a 1280 px (dočasná stránka).

### 2026-12-21 (Správa webů SW02, R-211)
- **decision** R-211: hlídání webů ve správě podle D-SW6 a D-SW7 (15 min, výpadek po 2 neúspěších, SMS 1× za den, SSL a doména denně).
- **feat** Hlídání: `lib/admin/sites/checks.ts` (dostupnost s ověřením adresy a pinningem IP, bez přesměrování, 10 s; SSL z TLS; doména z RDAP), `monitor.ts` (`runSiteChecks`, výpadky `site_incidents`, zvonek `site_down`/`site_up`/`site_expiry`, SMS na `ADMIN_PHONE`), route `/api/cron/sprava-kontrola` (`SITE_CHECKS_SECRET` nebo `CRON_SECRET`), retence 13 měsíců v `client-retention`, karta Hlídání se SMS přepínačem, štítky ve výpisu, karta na Dnes. Migrace 193 (aplikována: ne), env `SITE_CHECKS_SECRET`, test `sprava-hlidani` (12). DECISIONS #102, AUDIT-LOG 2026-12-21.
- **chore** Přečíslování kvůli WhatsAppu (`admin/whatsapp-api`: R-208, R-209, migrace 191): Správa webů R-208 → R-210, migrace 191 → 192; commit SW01 má ve zprávě ještě R-208.

### 2026-12-21 (Správa webů SW01, R-210)
- **decision** R-210: Správa webů podle plánu, tarif hodina úprav a 4 články (R-207), platba u webu měsíčně nebo ročně předem, SW01–SW04 v kódu a nasazení zvlášť.
- **feat** Práce › Správa (`/dashboard/sprava`): výpis s pohledy a hledáním, detail se záložkami Přehled (práce v měsíci proti tarifu, údaje, Upravit), Deník prací
  (zápis, skrýt před klientem, Smazat a Zpět) a Platby (pravidelná faktura a koncepty), nový web ručně, z karty kontaktu i ze zakázky (Převést do správy s předvyplněním),
  karta Weby ve správě na kontaktu a u zakázky. Stav webu se Zpět, pravidelná faktura běží jen u webu ve správě. Přijatá nabídka se správou založí web „Čeká na spuštění“.
  Pravidelné faktury umí jednou za rok (`every_months`, `month_of_year`), formulář Pravidelných faktur interval nemění. Výmaz kontaktu smaže weby, deník
  i pravidelnou fakturu webu, export je obsahuje. Soubory: `lib/admin/sites/{model,queries,service}.ts`, `app/sites-actions.ts`, `app/dashboard/sprava/`,
  `components/admin/sites/`, `lib/admin/{invoice-drafts,invoice-draft-schema,contact-gdpr}.ts`, `lib/admin/offers/accept.ts`, `lib/admin-nav.ts`,
  migrace 192 (aplikována: ne), testy `sprava-webu` (16), `admin-gdpr-kontakt` (+1). AUDIT-LOG 2026-12-21.
### 2026-12-22 (WhatsApp Business API na produkci)
- **chore** **Na produkci** 2026-12-22: `admin/whatsapp-api` rychlým posunutím na `main` a push `fbcc495..4d261e1` (souhlas Kryštofa), nasazení `dpl_E3gW…` Ready: `/`, `/login`, `/w/prihlaseni` 200, `/dashboard` a `/dashboard/schuzky` 307, bez běhových chyb. Migrace 191 na produkci (viz zápis z 2026-12-21). Klíče Mety ve Vercelu zatím nejsou, platí ruční cesta R-208.

### 2026-12-21 (WhatsApp Business API, R-209)
- **feat** Zprávy o schůzce přes WhatsApp Business API po schválení: panel schůzky u hosta s telefonem „Poslat přes WhatsApp" (náhled šablony, Odeslat, Upravit a poslat ručně, „WhatsApp: … odešla"), po přesunu a zrušení v potvrzení „Poslat klientovi přes WhatsApp", Dnes › Připomenout otevře okno s náhledem. Bez `WHATSAPP_TOKEN` a `WHATSAPP_PHONE_NUMBER_ID` vše jako R-208 (ruční `wa.me`). Texty jako pět šablon Mety (`WHATSAPP_TEMPLATES`), proměnné skládá server z dat schůzky, pojistka proti dvojímu odeslání do 2 min. Soubory: `lib/admin/meetings/whatsapp.ts`, `lib/admin/whatsapp-api.ts`, `app/whatsapp-actions.ts`, `app/meeting-actions.ts` (`whatsappApi`, `whatsappSent`), `components/admin/meetings/{whatsapp-compose,meeting-panel}.tsx`, `components/admin/today/{whatsapp-reminder,upcoming-list}.tsx`, `components/admin/meeting-reschedule.tsx`, `components/ui/toast.tsx` (`action`), `lib/admin-today{,-queries}.ts`, `app/dashboard/page.tsx`, migrace 191 (aplikována: produkce 2026-12-22 běhounem s připojením vlastníka, v `schema_migrations`; ověřeno čtením: sloupce, `admin_app` jen SELECT a INSERT, `anon`/`authenticated` nic, vazby `SET NULL`; testovací Neon ne), test `admin-schuzka-whatsapp` (12), návod `docs/admin/WHATSAPP-API.md`, env v `.env.example` a referenci, DECISIONS #101, STATE.

### 2026-12-21 (schůzky přes WhatsApp, R-208)
- **feat** Panel schůzky: u hosta s telefonem „Napsat přes WhatsApp" (Pozvánka, Připomínka, Začínáme, Přesun; předvybraná podle času, text jde upravit, „Otevřít WhatsApp" = `wa.me` s číslem hosta a odkazem Potvrdit účast). Po přesunu a zrušení nabídne upozornění „Napsat klientovi přes WhatsApp", na Dnes má schůzka do 36 h „Připomenout". Odesílá Kryštof ručně, nic se neplatí ani neukládá. Soubory: `lib/admin/meetings/whatsapp.ts`, `components/admin/meetings/{whatsapp-compose,meeting-panel}.tsx`, `components/admin/meeting-reschedule.tsx`, `components/ui/toast.tsx` (`link`), `app/meeting-actions.ts`, `lib/admin-today{,-queries}.ts`, `components/admin/today/upcoming-list.tsx`, test `admin-schuzka-whatsapp` (7). Bez migrace. Ověřeno: `tsc`, celá sada 3517 prošlo (1 časový limit `pripominky-faktur` pod zátěží, samostatně 26/26), `npm run build`, skládání zprávy na dočasné stránce 390 a 1280 px. Za přihlášením a ve skutečném WhatsAppu neověřeno. Větev `admin/whatsapp-schuzky`. **Na produkci** 2026-12-21 (`0a00929`, `dpl_Cyyk…` Ready): `/`, `/login`, `/w/prihlaseni` 200, `/dashboard/schuzky` 307, bez běhových chyb. SMS přes Odorik zůstávají (Kryštof).

### 2026-12-21 (Smlouvy — vzorové smlouvy a šablony verze 3)
- **feat** Šablony smluv verze 3 (`DEFAULT_TEMPLATES_VERSION = 3`) podle znění dvou skutečných Kryštofových smluv: Smlouva o dílo dostala věty o nezaručených výsledcích, vícepracích schvalovaných e-mailem, převzetí díla bez vyjádření do lhůty, heslech a API klíčích ve sdíleném dokumentu a články Odpovědnost, Provoz a náklady po předání, Ochrana osobních údajů (zpracovatel podle GDPR) a Vyšší moc; Správa webu totéž přiměřeně (bez převzetí díla, odpovědnost dál s omezením z Pravidel); závěr obou s úplnou dohodou a oddělitelností. Pravidla › Součinnost klienta: vyjádření k dílu do 10 pracovních dnů. Soubory: `lib/admin/contracts/{templates,rules-text}.ts`, test `smlouvy-model` (+1). Šablony ani Pravidla na produkci zatím v DB nejsou, vzniknou z kódu při prvním otevření. Bez migrace.
- **db** Dvě vzorové smlouvy (dílo, vlastní) v `contract_examples` na produkci 2026-12-21 (souhlas Kryštofa): bez údajů klientů, čísla nahrazená zástupnými značkami, aby AI brala hodnoty z Pravidel.

### 2026-12-21 (úklid a drobné opravy z otevřených problémů)
- **chore** **Na produkci** 2026-12-21 (`59b2cef`, `dpl_6d2t…` Ready, souhlas Kryštofa): `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni` 200,
  `/dashboard` 307, `/api/cron/ranni-prehled` bez klíče 401, 15 min bez běhových chyb. Za přihlášením neověřeno.
- **chore** Ranní přehled: klíč do Supabase Vault (`zakaziq_morning_brief_secret`) a úloha pg_cron `zakaziq-ranni-prehled` (`0 5,6 * * *`)
  na produkci se souhlasem Kryštofa, připojením vlastníka; shoda klíče s Klíčenkou ověřená čtením.
- **chore** Sloučená `admin/ukazka-postavit-znovu` (R-193, DECISIONS #088, bez migrace); R-193 v rejstříku, otevřený problém s nasazením.
- **fix** Běhoun migrací dělí příkazy novým `scripts/lib/split-sql.cjs`: středník uvnitř řetězce, `E''`, identifikátoru, komentáře
  a dolarového těla už příkaz nerozdělí. Na všech migracích v repu dává totéž co dřív kromě 170 (komentář se středníkem, starý běhoun
  ho rozbil; na produkci šla přes Neon MCP). Test `split-sql` (4) projde všechny migrace.
- **fix** Oznámení v portálu `/p` (hodnocení, požadavek) a v `/klient` (požadavek, zpráva) přes `after()` místo plovoucího `void`,
  takže se po odpovědi neztratí.
- **fix** Nestabilní testy: KP20 hledal „120“ v celém JSON (padal na náhodném UUID), limit poptávek padal na hranici minuty.
- **docs** DECISIONS: druhé #052 (doručení e-mailů z adminu) přečíslované na #054, jak na něj odkazuje paměť u R-146.
- **chore** Odstraněné sloučené čisté worktree `reklamy`, `reklamy-rk03`, `voice-prepis` (větve zůstaly). Worktree `supabase-db`
  zůstává: v ignorovaném `.migrace/role.env` je jediné místní připojení vlastníka produkční databáze.
- **docs** Seznam úkolů pro Kryštofa `docs/UKOLY-KRYSTOF.md`.
### 2026-12-21 (nabídky a faktury podle Pravidel, R-207)
- **decision** R-207: záloha 50 % předem a 50 % po spuštění, výchozí splatnost faktur 7 dní, nabídka slibuje 3 kola připomínek, správa s hodinou úprav a až 4 články. Soubory: `lib/admin/offers/{pricing,pricing-analysis}.ts`, `lib/admin/invoice-kinds.ts`, `lib/admin/invoice-issue-schema.ts`, `lib/admin/invoice-drafts.ts`, `components/admin/invoices/recurring-manager.tsx`, `components/offers/offer-document.tsx`, `components/admin/offers/pricing-analysis-box.tsx`, testy `admin-nabidka-zakazka`, `navrhovac-analyza-ceny`, plán `NABIDKY-PLAN.md` oddíl 5. Na produkci nejsou cenová pravidla uložená (ověřeno čtením 2026-12-21), platí hodnoty z kódu. Bez migrace. Větev `admin/smlouvy`.

### 2026-12-21 (Smlouvy SM01 — Pravidla)
- **feat** Pravidla smluv podle dialogu s Kryštofem (všech 10 témat): výchozí text první verze v `lib/admin/contracts/rules-text.ts` (`defaultRulesBody`, prázdná varianta `emptyRulesBody`), přehled v plánu oddíl 3. Vzory verze 2 (`templates.ts`): článek Komunikace s kolonkou Komunikační kanál (volí se u smlouvy), věta o sporech z Pravidel v závěru (dílo, správa, NDA), záruka bez „od převzetí“, NDA bez „od podpisu“, u správy bez hodinové sazby, cena dalšího kola jako text. Test `smlouvy-model` (+1). Úrok z prodlení zákonný, bez smluvní pokuty (Kryštof týž den); rozpor s nabídkami srovnal R-207.

### 2026-12-21 (menu: Cold calling a AI asistent v Marketingu)
- **refactor** Cold calling a AI asistent se v menu adminu přesunuly z Práce do skupiny Marketing (pod Reklamy); adresy a odznak beze změny. Soubor: `lib/admin-nav.ts`. Ověřeno: `admin-nav` test 17/17, `tsc`. V prohlížeči neověřeno.
### 2026-12-21 (schůzka → Zavolat později)
- **feat** Detail schůzky v kalendáři (panel i starší detail) má v sekci Posunout tlačítko **Zavolat později**: den a čas
  (výchozí zítra 9:00) → schůzka se zruší jako „Zrušit schůzku" (zpráva hostům jen se zaškrtnutým „Dát klientovi vědět")
  a kontakt v Hovorech dostane „Zavolat" na ten čas, takže je v Hovorech i v kalendáři jako telefonát s jménem; schůzka
  bez kontaktu v Hovorech ho dostane z prvního hosta. „Zpět" vrátí schůzku i původní stav. Soubory:
  `lib/admin/meetings/call-later.ts`, `app/calendar-actions.ts` (`callLaterInsteadOfMeeting`, `undoCallLaterInsteadOfMeeting`),
  `components/admin/meeting-reschedule.tsx`, test `admin-schuzky-jednotne` (+3). Bez migrace. Ověřeno: `tsc`, testy schůzek,
  bezpečnosti a `components/admin` (198). V prohlížeči neověřeno. Větev `admin/zavolat-pozdeji` sloučená do `main`.
### 2026-12-21 (migrace 190 v aktuální verzi na produkci)
- **db** Migrace 190 na produkci dopuštěná v aktuální verzi (souhlas Kryštofa): nejdřív verze se SM07 (`7509c419`: `client_reminded_for`,
  `portal.contracts`, `portal.contract_obligations`, `portal.contract_pdf`, výmaz a úklid smluv), pak REVOKE z `main` (`9424765a`, 79 příkazů),
  přes konektor Supabase jako `postgres`, evidence v `schema_migrations`. Ověřeno čtením: sloupec a tři funkce `portal.*` existují, `portal_app`
  je smí spustit, `admin_app` smí výmaz a úklid, `anon` a `authenticated` ne, `admin_app` nesmí měnit záznam podpisu. Produkce `09b48d9`
  (`dpl_AmPof9s2…` READY): `/`, `/login`, `/klient/prihlaseni` 200, `/dashboard/smlouvy` 307, PDF cizí smlouvy 404, bez běhových chyb.

### 2026-12-21 (Smlouvy SM05–SM07, Pravidla a R-207 v main)
- **chore** Zbytek `admin/smlouvy` (SM05–SM07, Pravidla SM01, R-207, opravy práv v migraci 190) sloučený do `main` na pokyn Kryštofa.
  Při slučování opraveno zdvojení názvů sekcí v exportu GDPR (`lib/admin/contact-gdpr.ts`: názvy cold callingu dvakrát posunuly sekce
  Reklam a Smluv, zachytil test `admin-gdpr-kontakt`). Ověřeno: `tsc`, celá sada 3495 prošlo (1 časový limit `voice-rozbor-schuzek`
  pod zátěží, samostatně 6/6), `npm run build:check`. Migraci 190 ve verzi `9424765a` pustilo na produkci sezení Smluv (zápis výš); kód `/klient`
  bez nových funkcí 190 nespadne (`lib/portal/contracts.ts` toleruje 42883).

### 2026-12-21 (Reklamy a Smlouvy v main)
- **chore** `admin/smlouvy` (SM01–SM04 a rozpracované SM05–SM06 tak, jak je sezení Smluv commitnulo) a `admin/reklamy` (RK01–RK07) sloučené
  do `main` na pokyn Kryštofa. Kolize čísel: Reklamy přečíslované na **R-206** a DECISIONS **#097–#100** (R-205 a #096 zůstaly Smlouvám),
  migrace 188 a 189 Reklamy, 190 Smlouvy. Nové závislosti `docx` a `mammoth` (ze Smluv) nainstalované podle lockfile. Ověřeno: `tsc`,
  celá sada 3474 prošlo, `npm run build:check`. **Na produkci** 2026-12-21 (`46cedd6`, `dpl_A1iX…` Ready, souhlas Kryštofa):
  `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni` 200, `/dashboard/{reklamy,smlouvy}` 307, webhook leadů bez tokenu 403, kontext
  rozborů bez klíče 401, bez běhových chyb.
- **db** Migrace 188, 189 a 190 **aplikované na produkci** 2026-12-21 (souhlas Kryštofa) přes konektor Supabase jako `postgres`, každá celá
  v jedné transakci s evidencí v `schema_migrations` (otisky jako běhoun; připojení vlastníka lokálně není). Ověřeno čtením: 25 tabulek,
  `admin_app` na všech, `anon`/`authenticated` nic, `portal.ads_reports` jen `portal_app`, 3 triggery Smluv, `contract_send` ve frontě
  odkladu, `admin_settings.ads_settings`. Výchozí práva dala `admin_app` i UPDATE a DELETE na `contract_signatures`, odebráno (AUDIT-LOG).
### 2026-12-21 (Reklamy RK07, R-206)
- **feat** RK07: účet klienta u **zakázky** (Nastavení › Účty › Zakázka klienta, `setAdsAccountClient`), pohled **Klienti** s měsíční zprávou
  o reklamách (koncept jako živý náhled, Slovo od vás, Zveřejnit se Zpět = zmrazený snímek a zpráva v „Co se dělo" klienta, Stáhnout z prostoru),
  část **Reklamy** v detailu projektu v `/klient` (`portal.ads_reports`), řádek „Poslat klientům zprávu" na kartě Reklam na Dnes od 3. dne měsíce,
  **Conversions API** (Lead, Schedule, Purchase za vlastní účty, otisky e-mailu a telefonu, vypnuté do zapnutí s potvrzením zásad, odesílá po
  hodinové synchronizaci, jednou podle `event_id`). Soubory: `lib/admin/ads/{capi,client-report-model,client-reports,accounts,meta-sync,journal-load}.ts`,
  `lib/portal/ads-reports.ts`, `app/ads-actions.ts`, `app/klient/projekt/[id]/page.tsx`, `components/admin/ads/{client-reports,client-report-controls,
  capi-settings,settings,account-controls,today-card,views}.tsx`, `components/client-ads/ads-report.tsx`, `components/portal/ads-reports.tsx`,
  migrace 189 (aplikována: ne), env `META_CAPI_DATASET_ID`, `META_CAPI_TOKEN`, `META_CAPI_TEST_CODE`, novinka `novinky/2026-12-21-zprava-o-reklamach.md`.
  Model, migrace a Conversions API převzaté z opuštěné rozpracované větve `admin/reklamy-rk07`. DECISIONS #100, STATE, AUDIT-LOG. Test
  `ads-klienti` (17); během něj opraveno: dotaz Conversions API vkládal kus SQL jako parametr, chyba Mety mohla nést token v nehlídaném tvaru.
  Ověřeno: `tsc`, celá sada 3413 prošlo (1 časový limit `voice-rozbor-schuzek` pod zátěží, samostatně 6/6), `npm run build:check`,
  vzhled na dočasné stránce 390 a 1280 px (opravené přetečení mřížky a tabulky kampaní na telefonu).

### 2026-12-21 (Reklamy RK06, R-206)
- **feat** RK06: **leady z formulářů Mety** webhookem `/api/public/reklamy/meta-leady` (podpis, ověřovací token, jen `leadgen_id`, lead z Graph API)
  a pojistkou v hodinové synchronizaci → kontakt (zdroj `reklama`), řádek v Hovorech s úkolem na dnešek a odpověďmi formuláře, přiřazení k reklamě,
  upozornění `ads_lead`; jednou podle `leadgen_id` i při souběhu. **Značky z odkazu** (`utm_*`, `fbclid`) jako nepovinná pole poptávek z webů,
  přiřazení podle ID reklamy, kampaně nebo názvu, doplnění po synchronizaci. Nastavení › Odkud se berou leady, Značky v panelu reklamy, karta kontaktu
  › Reklama, výmaz a export kontaktu s přiřazením. Soubory: `lib/admin/ads/{lead-ads,lead-intake,tracking,lead-sources,contact-ad}.ts`,
  `meta-source.ts`, `meta-sync.ts`, `sync.ts`, `types/ads-tracking.ts`, `lib/web-leads.ts`, `lib/admin/contact-gdpr.ts`, `components/admin/ads/{lead-sources,
  copy-text,contact-ad}.tsx`, karta kontaktu, env `META_WEBHOOK_VERIFY_TOKEN`. Bez migrace. DECISIONS #099, STATE, AUDIT-LOG. Testy `ads-lead-intake` (20),
  `admin-gdpr-kontakt` (+1). Nový test odhalil vyhrazené slovo `only` v SQL přiřazení poptávky, opraveno. Opravený i test `ads-analyses`, který měl období
  natvrdo k 2026-12-20. Ověřeno: `tsc`, celá sada 3397 prošlo (1 časový limit `pripominky-faktur` pod zátěží, samostatně prošel), `npm run build:check`,
  vzhled na dočasné stránce 390 a 1280 px.
- **chore** `admin/reklamy-rk03` (RK03) sloučená do `admin/reklamy`; Nastavení spojené (účty RK05 nahoře, cíle a upozornění RK03 pod nimi).
### 2026-12-21 (Smlouvy, práva podpisu)
- **db** Migrace 190: `REVOKE UPDATE, DELETE, TRUNCATE ON contract_signatures FROM admin_app`. Výchozí práva databáze z přesunu (R-200) daly `admin_app` na novou tabulku i UPDATE a DELETE; na produkci to odebralo souběžné sezení ručně, teď je to v souboru. Test `smlouvy-schema` (+1, napodobí výchozí práva). Aplikována: ne (produkce má ruční REVOKE).

### 2026-12-21 (Smlouvy SM07)
- **feat** SM07 v kódu: klient v `/klient` › zakázka vidí kartu Smlouvy (podepsané a viditelné smlouvy, Stáhnout PDF, „Co máte ze smlouvy na starosti“), funkce `portal.contracts`, `portal.contract_obligations`, `portal.contract_pdf` v migraci 190 (jen EXECUTE pro `portal_app`), routa `/api/klient/smlouvy/[id]`; připomínka klientovi e-mailem (přepínač v kartě Povinnosti se Zpět, sloupec `client_reminded_for`); GDPR: export kontaktu se sekcemi `smlouvy` a `povinnosti_ze_smluv`, výmaz smaže koncepty a AI chat a podepsané nechá (`admin_erase_contracts_for_contact`), retence konceptů po 3 letech (`purge_contract_drafts`, cron `client-retention`). Soubory: `lib/portal/contracts.ts`, `components/portal/contracts.tsx`, `app/api/klient/smlouvy/[id]/route.ts`, `lib/admin/contracts/{gdpr,obligations,obligations-model,daily}.ts`, `lib/admin/contact-gdpr.ts`, novinka `novinky/2026-12-21-smlouvy-u-zakazky.md`. Migrace 190 rozšířená (aplikována: produkce 2026-12-21, `9424765a`). Test `smlouvy-portal` (8). Ověřeno: `tsc`, 274 testů dotčených sad, `npm run build:check`, vzhled karty na dočasné stránce 390 a 1280 px. DECISIONS #096 doplněné, AUDIT-LOG.

### 2026-12-21 (Smlouvy SM06)
- **feat** SM06 v kódu (`ac2f052`): povinnosti ze smluv (návrhy z etap zakázky a z článků přes levný model, potvrdit, upravit, zahodit, Hotovo se Zpět, opakované se posunou), konec platnosti a poslední den výpovědi po podpisu, importu a změně platnosti, zvonek `contract_obligation_due` týden a den předem (denní cron `send-reminders`), ranní přehled „Ze smluv“, Dnes „Ze smlouvy“, přidání do Efektivity. Soubory: `lib/admin/contracts/{obligations,obligations-model,daily}.ts`, `app/contract-obligation-actions.ts`, `components/admin/contracts/obligations-card.tsx`, `lib/admin/briefing/{load,model}.ts`. Testy +7 (`smlouvy-store`, `smlouvy-model`). Bez nové migrace (tabulka v 190). V prohlížeči neověřené.

### 2026-12-21 (Smlouvy SM05)
- **feat** SM05 dokončené: archiv smluv má filtr Klient a Zakázka (nabídka jen z klientů a zakázek se smlouvou, ve stejné dávce jako výpis), „Připravit smlouvu“ z karty zakázky nebo kontaktu archiv rovnou zúží; v nabídce Stáhnout „Otevřít PDF k tisku“. Import, soubory, stav podle data a export už v `8db1dc2`; tyto úpravy vešly do commitu SM06 `ac2f052` (souběžné sezení). Soubory: `lib/admin/contracts/store.ts` (`listContracts` → `options`), `app/dashboard/smlouvy/page.tsx`, `components/admin/contracts/contract-actions-bar.tsx`, test `smlouvy-archiv` (2). Bez migrace. Ověřeno: test, `tsc`; v prohlížeči ne.

### 2026-12-20 (plán Smluv, R-205)
- **decision** R-205: sekce Smlouvy v adminu (D-SM1–D-SM14), dohodnuto s Kryštofem v dialogu.
- **db** SM01: migrace 190 `190_smlouvy.sql` (původně 188, přečíslovaná 2026-12-21 kvůli 188 a 189 na `admin/reklamy`) (celý model Smluv, pojistky podepsané verze, záznamu podpisu a podepsané smlouvy, výjimka `zakaziq.contract_purge` pro úklid po retenci, práva `admin_app`), test `smlouvy-schema` (10). Aplikována: ne. Větev `admin/smlouvy`.
- **docs** Plán `docs/admin/SMLOUVY-PLAN.md`: rozhodnutí, Pravidla k nadiktování, datový model, podpis a jeho záznam, sezení SM01–SM07 se startovacími prompty. Kód beze změny.

### 2026-12-20 (dokumentace: návrat na Neon už není)
- **docs** Aktuální stav, `docs/SUPABASE-DB-PLAN.md`, `docs/workspace/SETUP.md` a `.claude/security/STATE.md` (+ `.agents/`) už neuvádějí Neon `Projectiq` jako zálohu a cestu zpět: má vyčerpaný limit výpočtu a do 2027-01-01 vrací 402, rollback na `1beb8d1` by způsobil výpadek. Jediný zdroj obnovy je noční záloha (R-201). Nález z `/code-review`.
### 2026-12-20 (plán sekce Reklamy, R-206)
- **feat** RK04: pohled **Rozbory** (`?pohled=rozbory`): Zkopírovat podklady pro Claude (kontext za období bez jmen z CRM: cíle,
  kontext podnikání, souhrn, kampaně → sady → reklamy s čísly a texty, CRM po položkách, deník, poznatky, dřívější a zamítnutá
  doporučení, tvar odpovědi), Vložit rozbor (doporučení z bloku ```json), „Co o vás AI ví" (`ads_settings.aiContext`), doporučení
  Udělám to / Později / Zamítnout s důvodem / Hotovo / Vrátit, vše se Zpět, Smazat rozbor se Zpět; Provedeno čtením z deníku.
  Routy `GET /api/public/reklamy/kontext` a `POST /api/public/reklamy/rozbory` (`ADS_REVIEW_API_KEY`) a skill `zakaziq-rozbor-reklam`
  pro týdenní cloudovou úlohu. Soubory: `lib/admin/ads/{analysis-format,analyses,context}.ts`, `app/ads-analysis-actions.ts`,
  `app/api/public/reklamy/`, `components/admin/ads/{analyses,analyses-controls,views}.tsx`, `lib/admin/ads/load.ts` (exporty jako
  v RK03). Bez migrace (tabulky z 188). DECISIONS #098, AUDIT-LOG, STATE. Test `ads-analyses` (14). Ověřeno: `tsc`, testy Reklam
  a bezpečnosti, vzhled na dočasné stránce 390 a 1280 px. Za přihlášením a s cloudovou úlohou ne.
- **feat** RK05: Marketing API Mety jen ke čtení (`lib/admin/ads/{meta-config,meta-source,meta-sync,accounts,preview}.ts`): token
  v hlavičce, `appsecret_proof`, stránkování bez tokenu v adrese, opakování při limitech, rozpočty z haléřů, výsledky a leady z `actions`,
  větší náhled kreativy, frekvence za 7 dní (Unavená ji teď bere). Nastavení › Účty (`?pohled=nastaveni`): Připojit jen účet, který Meta
  vrátí (stáhne 120 dní), Odpojit se Zpět, Čí je účet. Hodinová synchronizace v `after()` minutového spouštěče se záborem `cron_runs`
  `ads-sync`, Synchronizovat teď i pro účty Mety. Útrata vlastních účtů za ukončený měsíc do Nákladů jednou (značka v
  `admin_settings.ads_settings`). Náhledy přes `GET /api/ads/nahled/<uuid>` místo uvolnění CSP. Env `META_SYSTEM_USER_TOKEN`,
  `META_APP_SECRET`. Bez migrace. DECISIONS #097, AUDIT-LOG. Testy `ads-meta-source` (12), `ads-meta-sync` (10, PGlite). Ověřeno:
  `tsc`, celá sada 3334 prošlo (2 časové limity pod zátěží, samostatně 32/32), `npm run build:check`, Nastavení na dočasné stránce
  390 a 1280 px. Naostro proti Metě ne (token zatím není).
- **feat** RK03: **Deník** (změny ze synchronizace jednou za položku, ruční záznam, Proč a Co čekám, po týdnu návrh výsledku z čísel
  a potvrzení se Zpět, spárování s přijatým doporučením), **Poznatky** (jistota, archiv se Zpět), **upozornění** po každé synchronizaci
  (lead bez reakce 24 h, drahý lead, utrácí bez výsledku, neutrácí, unavená a zamítnutá reklama, rozpočet 90/100 %, synchronizace;
  skryté se 7 dní neopakuje, co neplatí, se vyřeší), **Nastavení** s cíli a vypínači, odznak v menu, karta na Dnes, ve stromu Kampaní
  a v panelu leady, klienti a cena za klienta z CRM, v panelu změny z deníku. Bez migrace (tabulky z 188). Soubory: `lib/admin/ads/{journal,
  journal-store,journal-entry,journal-load,review,alerts,alerts-store,alerts-count,settings,manage}.ts`, `sync.ts`, `load.ts`,
  `components/admin/ads/{journal,journal-controls,alerts-card,settings-form,entity-extras,today-card}.tsx`, `app/ads-actions.ts`,
  `app/dashboard/page.tsx`, `lib/admin-{nav,counts}.ts`, testy `ads-journal` (11), `ads-journal-rules` (15), `admin-db-rounds` (6 dotazů
  odznaků). Ověřeno: `tsc`, celá sada 3340 prošlo, `npm run build`, vzhled na dočasné stránce 390 a 1280 px. Za přihlášením neověřeno.
- **db** Migrace 184 (druh termínu v kalendáři) **aplikovaná na testovacím Neonu** 2026-12-20 na souhlas Kryštofa, aby lokálně
  fungovaly Leady v Reklamách; v `schema_migrations`, ověřeno čtením (sloupec `appointment_type`, oba hlídače kolizí napojené)
  a dotazem leadů v transakci vrácené zpět. Produkce ji má od 2026-12-13.
- **feat** RK02: pohled **Reklamy** (galerie kreativ, značky Nejlepší / Unavená / Málo dat, řazení), pohled **Leady** (leady z reklam
  a jejich stav v CRM, nepřiřazené poptávky z webů, ruční přiřazení ke kampani se Zpět), Přehled s leady, schůzkami, klienty
  a tržbami z CRM a trychtýřem až ke klientům. Soubory: `lib/admin/ads/{crm,creatives,attributions}.ts`, `lib/admin/ads/load.ts`,
  `app/ads-actions.ts`, `components/admin/ads/{creatives,leads,lead-controls,overview,views}.tsx`, testy `ads-leads` (12, PGlite),
  `ads-creatives` (8). Bez migrace. Ověřeno: `tsc`, celá sada 3 314 prošlo, build, pohledy proti testovacímu Neonu na 390
  a 1280 px; SQL přiřazení, Zpět a vrácení na testovacím Neonu (nic nezůstalo). Testovací Neon nemá migraci 184, Leady tam
  proto ukázaly jen nepřiřazené poptávky (pojistka `adsBatch`); 184 tam od téhož dne je. AUDIT-LOG 2026-12-20.
- **chore** RK01 proti testovacímu Neonu (dočasná stránka bez přihlášení, smazaná): synchronizace ukázkového účtu 4 kampaně,
  5 sad, 8 reklam, 1 051 denních řádků, druhý běh stejné počty; smazání ukázkových dat kaskádou a prázdný stav; Přehled, Kampaně
  a panely na 390 a 1280 px bez přetečení a chyb v konzoli. Opraveno: odkazy v drobečkové navigaci panelu 44 px, širší sloupce cen.
  Ukázková data na testovacím Neonu zůstala. Za přihlášením neověřeno (heslo a TOTP má jen Kryštof).
- **feat** RK01: sekce Reklamy (menu Marketing) s Přehledem (čísla se změnou proti minulému období, útrata po dnech,
  trychtýř zobrazení → prokliky → leady, kampaně v období) a Kampaněmi (strom kampaň → sada → reklama, panel s nastavením,
  publikem, kreativou a odkazem do Ads Manageru). Data přes rozhraní zdroje, zatím jen ukázkový účet (mimo produkci);
  synchronizace jednou transakcí, posledních 28 dní, chyba zdroje bez tokenů. Soubory: `lib/admin/ads/`, `app/ads-actions.ts`,
  `components/admin/ads/`, `app/dashboard/reklamy/`, `lib/admin-nav.ts`, migrace 188 (aplikována: testovací Neon 2026-12-20, v `schema_migrations`; ověřeno čtením: 11 tabulek `ads_*` jen pro `admin_app`, `anon`/`authenticated` bez práv, `admin_settings.ads_settings`; produkce ne), testy `ads-metrics` (18)
  a `ads-sync` (8, PGlite). Ověřeno: `tsc`, testy, vzhled na dočasné stránce 390/768/1280 px. AUDIT-LOG 2026-12-20.
- **decision** R-206: sekce Reklamy čte Metu přes Marketing API, nic v ní nemění, měřítko je cena za klienta a tržby, rozbor v předplatném.
- **docs** Plán `docs/admin/REKLAMY-PLAN.md` z brainstormingu (smyčka učení, sedm pohledů, výpočty, upozornění, přiřazení leadů,
  deník ze synchronizace, kontext pro AI, datový model migrace 188, zdroj dat, sezení RK01–RK07). Větev `admin/reklamy`
  (worktree `.claude/worktrees/reklamy`). Kód beze změny.

### 2026-12-18 (efektivita do main, migrace 179, 182 a 183 v Supabase)
- **chore** Větev `admin/voice-prepis-schuzky` (R-196: přepis schůzek `gpt-4o-transcribe` s nápovědou, nahrávka sama u schůzky, shrnutí
  klientovi z panelu schůzky) sloučená do `main` (souhlas Kryštofa „continue"). Bezpečnostní záznam přečíslovaný #091 → **#095** (#091 je noční
  záloha). Konflikt s rozborem schůzek (R-204) v `lib/admin/voice/meetings.ts`: promluvy nesou `speech_ms` i `guards`, detail Schůzek dál s rozborem.
  Bez migrace. Na Macu beze změny (nápověda jde ze serveru).
- **fix** Výběr firmy v `/klient/prostor` a přepínač firmy v horní liště na telefonu: dlouhý název se zalomí, odkaz má plochu 44 px (převzato
  z rozdělané větve `z-plan`).
- **chore** Větev `admin/efektivita` (R-189, EF01, migrace 175 na produkci od 2026-12-10) sloučená do `main` (souhlas Kryštofa);
  konflikty jen v importech Dnes (`BriefingTodayCard` i `DiaryTodayCard`) a v paměti, obě strany zachované.
- **db** Migrace 179 (`admin/naklady-ai`, doklady k nákladům), 182 a 183 (`admin/novinky-auto`, novinky z repa, R-195) **aplikované
  na produkci v Supabase** 2026-12-18 na pokyn Kryštofa („pusť všechny migrace"), běhounem s připojením `postgres` přes session
  pooler, v `schema_migrations`. Ověřeno čtením: `cost_documents` jen pro `admin_app` (ne `anon`/`authenticated`, výchozí práva
  z R-200 platí), `costs.currency` 7× CZK, `ws.product_news.audience` a `source_key`, `portal.product_news` jen pro `portal_app`.
  Obě větve sloučené týž den (viz níž).
- **chore** `admin/novinky-auto` (R-195) a `admin/naklady-ai` sloučené do `main` (souhlas Kryštofa „pokračuj"). Přečíslováno kvůli
  kolizím: náklady R-192 → **R-202** (R-192 je cold calling, R-193 a R-196 drží jiné větve, R-201 záloha), bezpečnostní záznam novinek
  #090 → **#092**. Soubory migrací 179, 182, 183 beze změny (otisk shodný s evidencí). `ws-schema` už bez mezery.
- **chore** Větev `infra/zaloha-db` (noční záloha R-201, DECISIONS #091, skript `scripts/zaloha-create-role.mjs`) sloučená do `main`
  (souhlas Kryštofa); jen skript role a dokumentace, workflow žije v soukromém repu `zakaziq-zalohy`.
- **db** Migrace 187 `187_pevna_cesta_funkci.sql`: 28 funkcím v plpgsql pevná cesta `public, extensions, pg_temp` (lint Supabase 0011),
  čtyři SQL funkce volané z RLS záměrně bez ní (DECISIONS #093). Ověřeno testy Workspace (492) s migrací v PGlite. Aplikována: produkce 2026-12-18 běhounem (souhlas Kryštofa),
  v `schema_migrations`; ověřeno čtením: 28 funkcí s cestou, bez ní jen čtyři výjimky, spouštěč běží. Testovací Neon ne.
- **chore** Tři hotové, ale necommitnuté funkce z 2026-12-10 až 12 dokončené a sloučené do `main` (souhlas Kryštofa „dokonči"):
  rezervace 30min hovoru z vizeon.cz (`admin/vizeon-rezervace`, R-194 → **R-203**, DECISIONS #089 → **#094**), Práce › Proces
  jako tabule (`admin/proces-tuning`) a rozbor schůzek ve Voice (`admin/voice-rozbor`, R-195 → **R-204**). Bez migrací.
- **fix** `scripts/zaloha-create-role.mjs` skládal DDL z proměnných a padal na něm `sql-guard` (v `main` od sloučení zálohy, celá sada
  tehdy nepuštěná). Heslo teď do příkazu vkládá databáze přes `format('%L')`, jméno role je pevně v textu.
- **chore** Ve Vercelu Production smazané proměnné `POSTGRES_URL`, `POSTGRES_URL_NON_POOLING`, `POSTGRES_PRISMA_URL`, `POSTGRES_USER`,
  `POSTGRES_HOST`, `POSTGRES_PASSWORD`, `POSTGRES_DATABASE` (souhlas Kryštofa). Patřily integraci Supabase, kód je nečte;
  `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` a `SUPABASE_SERVICE_ROLE_KEY` zůstaly.
- **docs** Zmínky o Neonu jako produkční databázi opravené v `AGENTS.md`, `docs/AGENTS-REFERENCE.md` a `docs/workspace/SETUP.md`
  (obnova teď z noční zálohy R-201, Neon jen jako záloha pro čtení).
- **chore** Úklid: smazaný dump z přepnutí (`.migrace/zakaziq.sql`, osobní data), staré větve `admin/cold-upravy` (`5937fbc`, nahrazená
  migrací 181) a `ws/supabase` (`1360e0c`, pokus z 2026-11-10, i na GitHubu) a jejich worktree; obě byly čisté.
- **chore** Kontrola den po přesunu (R-200): aplikace zapisuje do Supabase (3 spojení rolí aplikace, změna v Hovorech, oznámení,
  spouštěč připomínek), crony `send-reminders`, `ops-summary`, `ws-email`, `client-retention` doběhly bez chyby, Vercel 20 h bez
  běhových chyb, do Neonu `Projectiq` od 2026-12-17 23:03 nic nepřišlo. Kryštof pak přepnul organizaci Neonu z Launch na Free.
  Na Neonu zůstává testovací `ZakazIQ RD test` (`.env.local`) a cizí databáze waitlistů startupů.

### 2026-12-17 (výpadek: Neon vyčerpal limit, přesun do Supabase, R-200)
- **feat** **Noční záloha databáze (R-201).** Soukromé repo `sobotkakrystof5-png/zakaziq-zalohy`: workflow 01:23 UTC, `pg_dump` 17
  rolí `zaloha_ro` (public, ws, portal + data `auth`), zkušební obnova do Postgresu 17 v běhu, šifrování `age` 1.4 (klíč ML-KEM + X25519,
  soukromý jen v Klíčence `zakaziq-zaloha-age-klic`), artefakt 30 dní. Role `scripts/zaloha-create-role.mjs` (BYPASSRLS, `pg_read_all_data`,
  jen čtení; heslo do ignorovaného `.migrace/zaloha.env`, odtud secret `ZALOHA_DATABASE_URL`). Ověřeno: první běh 50172294396 prošel
  (158 + 27 tabulek, obnoveno 158 tabulek a 11 767 řádků, 3 MB), artefakt stažený a rozšifrovaný klíčem z Klíčenky. DECISIONS #091.
- **db** **Databáze v Supabase od 2026-12-17 23:01 (R-200).** Neon dočasně na Launch (Kryštof), Supabase připravený (56 prázdných
  starých tabulek a 5 funkcí smazáno, hook `before_user_created_jen_admin` zůstal), zkouška obnovy nanečisto (odhalila značky
  `pg_attver` z Neonu, skript je vynechává), Neon `ALTER DATABASE … default_transaction_read_only`, finální dump, obnova v jedné
  transakci, uzamčení před API Supabase (0 tabulek a 0 funkcí pro `anon`/`authenticated`), porovnání 158 tabulek, 11 767 řádků,
  169 funkcí, 77 triggerů, 128 politik, 506 indexů, 934 omezení: 0 rozdílů (NOT NULL se v PG18 počítá zvlášť, 1063 sloupců sedí).
  Role `admin_app`, `ws_app`, `portal_app` s novými hesly přes pooler 6543 (`role.ref`), ve Vercelu Production `DATABASE_URL`,
  `DATABASE_URL_WS`, `DATABASE_URL_PORTAL`. Nasazení: nejdřív `1beb8d1` s ovladačem `pg` proti Neonu (ověřeno zápisem spouštěče),
  pak redeploy s proměnnými Supabase (`dpl_7Jbt…` → nové). Ověřeno: veřejné stránky 200/404, spouštěč zapisuje do Supabase,
  nové nasazení bez chyb v logu. Přihlášeně neověřeno. Návrat: Vercel Instant Rollback na `1beb8d1` + Neon zpět na zápis
  (`ALTER DATABASE neondb RESET default_transaction_read_only`) — jen dokud v Supabase nepřibudou nová data.
- **fix** Diagnóza: Neon Free vyčerpal 100 CU-hodin (401 h aktivity, minutová kontrola připomínek ho nenechá usnout), od 18:08
  vrací 402 na každý dotaz, limit se obnoví až 2027-01-01. Kód beze vady.
- **decision** R-200: celá databáze do Supabase.
- **refactor** Ovladač `pg` místo Neon HTTP: `lib/pg/client.ts` (pool, transakce, TLS s CA Supabase `lib/pg/ca.ts`),
  `lib/db.ts` se stejným rozhraním, `lib/{admin,ws,portal,ws/admin}/db.ts` přes `pgDriver`, skripty přes
  `scripts/lib/pg-neon.mjs`; waitlist startupů (cizí databáze) zůstává na Neon ovladači. Přesun dat
  `scripts/presun-do-supabase.mjs`. Nová závislost `pg` a `@types/pg`, env `DATABASE_CA_CERT` (volitelná). Ověřeno: `tsc`,
  celá sada 3151 prošlo (2 známé pády: mezera 175 v `ws-schema`, časový limit `sql-guard`, samostatně 12/12), `lib/pg` testy 5/5,
  zkouška naostro proti Supabase pooleru (RLS `set_config` v transakci, rollback, typy, souběh) s dočasnou rolí, smazanou.

### 2026-12-15 (faktury se zakázkou nešly vystavit)
- **fix** Od 2026-12-06 (migrace 169, R-182) padalo vystavení každé faktury se zakázkou nebo s IČO odběratele (i „Schválit a poslat"
  u konceptů a oprava faktury) s obecnou hláškou „Fakturu se nepodařilo vystavit". Trigger `admin_invoice_vat_from_contact` četl
  `projects` a `contacts` bez schématu, ale `admin_invoice_issue` má `search_path = pg_catalog, pg_temp`, který platí i pro triggery
  → `relation "projects" does not exist`. Migrace 186 trigger přepíše se schématem `public.` a vlastní cestou (aplikována: produkce
  2026-12-15 běhounem s `DATABASE_URL_OWNER` na souhlas Kryštofa, v `schema_migrations`; ověřeno zkušebním vystavením zálohy pod
  `admin_app` s vrácením, nic nezůstalo; testovací Neon ne). Neznámá chyba vystavení se teď zapíše do logu (`issueErrorMessage`).
  Soubory: `migrations/186_faktura_dph_search_path.sql`, `lib/admin/invoice-issue.ts`, test `admin-kontakt-dph` (+1, s kódem 169
  padá na stejnou chybu jako produkce). Ověřeno: `tsc`, testy faktur 96 prošlo. Bez nasazení aplikace funguje hned.
- **chore** **Na produkci** 2026-12-15: push `55b57ba..70e6ead` (souhlas Kryštofa), nasazení `dpl_7hX3…` Ready: `/`, `/login`,
  `/w/prihlaseni` 200, `/dashboard/faktury/nova` 307. Skutečné vystavení za přihlášením neověřené.
### 2026-12-14 (ZakazIQ Voice — přesnější přepis a čištění bez zkracování, R-198)
- **decision** R-198: plný `whisper-large-v3`, pojistka G7b proti vynechaným slovům, přísnější G7, dozvuk 0,3 s a 48 kb/s na Macu.
- **fix** Přepis: výchozí Groq model `whisper-large-v3` (dřív `-turbo`), platí pro diktáty i schůzky. Čištění: prompt nově opravuje
  zjevně špatně slyšená slova, „prostě/no/jakoby" maže jen jako vatu a zakazuje zkracovat, slučovat a přeformulovat. Kontrola výstupu:
  G7 bez samoopravy 0,75× (do 12 slov 0,6×) bez měkkých výplní, nová G7b `cleanup_dropped` (max(2, 10 %) slov s významem smí zmizet,
  slovník a převod na číslice/značky se nepočítá). Mac: po puštění Fn nahrává ještě 0,3 s (`Recorder.stop(tail:)`), diktát i schůzky
  48 kb/s. Soubory: `lib/admin/voice/{stt,cleanup,guards,labels}.ts`, `voice-mac/Sources/ZakazIQVoice/{Audio/Recorder,Meeting/TrackRecorder,Dictation/DictationController}.swift`,
  testy `voice-cleanup` (+1), `voice-pipeline`, `dictate`, zlatá sada `bezne.json` (+3). Bez migrace. Ověřeno: testy Voice 272 prošlo,
  `tsc`, `make test` (147) a `make build` v `voice-mac/`. Na skutečném hlase neověřeno.
- **chore** **Na produkci** 2026-12-14 (`9dbb14e`, souhlas Kryštofa), nasazení Ready: `/api/public/voice/dictate` 405 na GET, 401 bez klíče.
  Mac aplikace s dozvukem a 48 kb/s se projeví až po `make -C voice-mac install`.
### 2026-12-14 (síť kontaktů, R-199)
- **decision** R-199: každá adresa u kontaktu, našeptávač z celé sítě všude, kde se píše člověk; cold calling a AI asistent se do Kontaktů hromadně nekopírují.
- **feat** Paměť adres `contact_addresses` (trigger na hlavní údaje, `ensureContact`, `absorbIntoContact` se zdrojem, odeslání a vystavení faktury,
  zakázka); `findContact` najde i podle dřívější adresy; `searchContactNetwork` bez diakritiky s firmami z cold callingu a od AI asistenta; ⌘K hledá
  kontakty; karta kontaktu › Všechny e-maily a telefony (Zapomenout se Zpět, Sloučit sem); našeptávač u Klienta zakázky (připojí kontakt, Odpojit),
  v novém řádku Hovorů, u odběratele faktury (IČO, DIČ, adresa), v nové nabídce a v e-mailových polích (odeslání a pravidelná faktura, Voice,
  pozvánka do prostoru); faktura bez zakázky zapíše odběratele do Kontaktů; výmaz a export GDPR berou i dřívější adresy. Soubory:
  `lib/admin/{contact-network,project-contact}.ts`, `lib/admin/{contacts,contact-sync,invoice-issue,invoice-send,contact-gdpr}.ts`,
  `app/{contacts-actions,admin-search-actions,actions}.ts`, `components/admin/{contact-picker,email-field}.tsx`,
  `components/admin/contacts/contact-addresses.tsx`, `components/{ProjectForm,LeadsTable}.tsx`, migrace 185 (aplikována: ne), testy
  `admin-kontakty-sit` (15), `admin-gdpr-kontakt` (+1), `sql-guard` (REVIEWED). Ověřeno: `tsc`, celá sada 3141 prošlo (padá jen `ws-schema` na
  mezeře 175 z `admin/efektivita`; `pripominky-faktur` jednou časovým limitem, samostatně 26/26), `npm run build`, sekce adres na dočasné
  stránce 390 a 1280 px. Za přihlášením neověřeno. Plán a analýza `docs/admin/KONTAKTY-SIT-PLAN.md`.
- **db** Migrace 185 **aplikovaná na produkci** 2026-12-14 (souhlas Kryštofa; běhoun s `DATABASE_URL_OWNER`, v `schema_migrations`, po přečíslování
  R-198 → R-199 v komentáři puštěná znovu, idempotentní). Ověřeno čtením: 138 adres u 86 z 88 kontaktů, trigger zapnutý, `admin_erase_contact`
  bere `contact_addresses`, `admin_app` smí tabulku i funkci a čte. Rozhodnutí přečíslované na R-199 (R-198 mezitím dostal ZakazIQ Voice).
- **chore** Push `admin/kontakty-sit` na `main` 2026-12-14 (souhlas Kryštofa) po rebase na `37714e9`; před pushem `tsc`, celá sada 3146 prošlo
  (padá jen `ws-schema` na mezeře 175), `npm run build`.
### 2026-12-13 (kalendář — osobní schůzka, online schůzka, telefonát, R-197)
- **decision** R-197: druh ručního termínu a kolize jen mezi schůzkami; telefonát se smí překrývat se vším.
- **feat** Okno „Přidat do kalendáře": hlavní volba Osobní schůzka / Online schůzka / Telefonát s větou o kolizích, blokace
  a volno pro klienty pod „Nebo"; Google Meet jen u online schůzky (u nové rovnou Ano), telefonát 15 min, tlačítko „Uložit
  telefonát" / „Uložit schůzku". Kalendář: ikona a popisek druhu, telefonát v barvě hovorů, online fialová, souběžné termíny
  v týdnu a dni vedle sebe, u telefonátu bez „Bez pozvánky", legenda. Hovory dostanou stejný druh. Soubory:
  `components/{AdminEventModal,SmartCalendar}.tsx`, `app/calendar-actions.ts`, `lib/admin/{calendar,calendar-lanes}.ts`,
  `lib/types.ts`, migrace 184 (aplikována: produkce 2026-12-13 běhounem s `DATABASE_URL_OWNER` na souhlas Kryštofa, v `schema_migrations`;
  ověřeno čtením: sloupec, CHECK, nová těla obou hlídačů, triggery zapnuté, práva `admin_app`, 34 schůzek s Meetem = `online`; testovací Neon ne), testy `kalendar-druh-terminu` (16), `calendar-lanes` (6), migrace 184
  doplněná do `admin-kalendar-kontakt` a `admin-schuzky-jednotne`. Ověřeno: `tsc`, celá sada 3124 prošlo (padá jen
  `ws-schema` na známé mezeře 179, dva časové limity pod zátěží samostatně prošly), vzhled na dočasné stránce 1280 px
  a okno v šířce 358 px. Za přihlášením neověřeno.
- **chore** **Na produkci** 2026-12-13: push `27c88dc..2647669` na `main` (souhlas Kryštofa), nasazení `dpl_3Phy…` Ready: `/`, `/login`,
  `/w/prihlaseni` 200, `/dashboard` a `/dashboard/calendar` 307, bez běhových chyb. `web-security-review` bez nálezu (AUDIT-LOG).
### 2026-12-12 (Voice — přepis schůzek, nahrávka u schůzky, shrnutí klientovi, R-196)
- **decision** R-196: schůzky přepisuje `gpt-4o-transcribe` s kontextem, nahrávka se sama přiřadí ke schůzce z kalendáře, shrnutí jde poslat z panelu schůzky.
- **feat** Přepis promluvy schůzky dostane nápovědu (kdo mluví z kontaktu a hostů schůzky, název schůzky, slovník, posledních ~400 znaků
  rozhovoru), hlavní `gpt-4o-transcribe`, záloha Groq `whisper-large-v3` jen se slovníkem (env `VOICE_MEETING_STT_PROVIDER`, `VOICE_MEETING_STT_MODEL`).
  Pojistka `context_echo` zahodí věty opsané z nápovědy; zahozená promluva mikrofonu přes promluvu druhé strany se dál počítá jako ozvěna.
  Test na syntetickém hlasu se zvukem jako z Meetu: chybná slova 10,4 % → 5,2 % (plán Voice oddíl 12b). Shrnutí zná jména a název schůzky.
- **feat** Nahrávka se po konci sama přiřadí ke schůzce s Meetem, která se s ní časem kryje nejvíc, a převezme její kontakt (`finish` route);
  Schůzky › Proběhlé má Přiřadit ke schůzkám z kalendáře se Zpět pro starší nahrávky. Panel schůzky: úvod shrnutí a **Poslat shrnutí klientovi**
  (e-mail s PDF hostům schůzky, bez hostů kontaktu; text ze shrnutí), po odeslání „Odesláno … na …". Soubory: `lib/admin/voice/{meeting-context,stt,
  meeting-turn,meeting-transcript,meetings,meeting-summary,meeting-send,meeting-auto}.ts`, `lib/admin/meetings/{recordings,service}.ts`,
  `app/meeting-actions.ts`, `app/api/public/voice/meetings/[id]/{turns,finish,summary}/route.ts`, `app/api/voice/meetings/[id]/send/route.ts`,
  `components/admin/meetings/{recording-send,meeting-panel,recording-meeting}.tsx`, `app/dashboard/schuzky/page.tsx`, testy `meeting-context` (10),
  `voice-schuzky-kalendar` (8), `sql-guard` (REVIEWED). Bez migrace. Ověřeno: `tsc`, celá sada 3080 prošlo (padá jen `ws-schema` na mezeře 175),
  `npm run build`, panel a tlačítko na dočasné stránce 390 a 1280 px (bez přetečení, plochy ≥ 44 px). Skutečná schůzka a za přihlášením neověřeno.
  DECISIONS #095.

### 2026-12-12 (cold calling — Smazat firmu přímo ve volacím režimu)
- **feat** Volací režim má v dolní řadě vedle Přeskočit tlačítko **Smazat firmu** (R-186): potvrzení přímo pod kartou firmy
  („Smazat natrvalo" má focus, Escape a Nechat zavřou, zkratky 1–7 během potvrzení nic nezapíšou), po smazání hned další firma
  a „O krok zpět" smazanou firmu nevrátí. Potvrzení je společná komponenta `ColdDeleteConfirm` pro panel i volací režim; počet
  hovorů v potvrzení bere i počítadlo pokusů (fronta nese jen posledních 5). Soubory: `components/admin/cold/{call-mode,lead-panel}.tsx`.
  Bez migrace. Ověřeno: `tsc`, testy `components/admin` a `cold-delete`, dočasná stránka s vymyšlenými daty 1280 a 390 px (bez přetečení,
  plochy 44 px, konzole čistá). Skutečné smazání a za přihlášením neověřeno.
- **chore** **Na produkci** 2026-12-12 spolu s „ukázka z adminu“: po sloučení s R-192 (konflikt ve `call-mode.tsx` vyřešen, potvrzení smazání
  funguje i s krokem Zvedl/Nezvedl) push `eec6cc1..fba8bf1`, nasazení `dpl_9GcW…` Ready: `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni` 200,
  `/dashboard/cold-calling` a `/dashboard/nabidky` 307, bez běhových chyb. Před pushem `tsc` a testy cold callingu a adminu (202). Za přihlášením neověřeno.
### 2026-12-12 (ukázka — Kryštofova otevření se nepočítají)
- **fix** „Otevřít ukázku" v Nabídkách (panel odeslání) vede přes `adminDemoHref` s `?od=admin`, takže Kryštofovo otevření Growth OS
  nepočítá jako zájem klienta; e-mail klientovi dál odkaz bez parametru. Soubor: `components/admin/offers/send-panel.tsx`. Druhá půlka je
  v Growth OS (větev autopilota `claude/ukazka-bez-krystofa`, `52cb43b`): skript měření si při `?od=admin` zapamatuje zařízení (localStorage
  `vizeon-ja`, u klienta se nic neukládá) a nepočítá ani proklik na `/web/` nebo otevření z e-mailu či telefonu; notifikace mají odkaz s `?od=admin`.
  Ověřeno: `tsc`, testy autopilota 298/298. Dřívější otevření Kryštofem v `demo_views` zůstávají (nejdou rozlišit).
### 2026-12-12 (cold calling — úpravy sekce, R-192)
- **chore** **Na produkci** 2026-12-12: `admin/cold-upravy` a panel firmy po rebase na R-194 pushnuté na `main` `d4d4839..1eee860` (rychlé posunutí, souhlas Kryštofa), migrace přečíslovaná ze 179 na 181. Před pushem `tsc`, celá sada 3104 prošlo (padá jen `ws-schema` na mezeře 179), `npm run build`. Nasazení `dpl_7dqr…` Ready: `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni` 200, `/dashboard/cold-calling` 307, cron bez klíče 401, bez běhových chyb. Za přihlášením neověřené.
- **decision** R-192: Zvedl / Nezvedl jako první krok, hovor = zvednutý, Zavolat jindy s termínem (Rozjednané), rychlá schůzka v kartě, údaje oběma směry, Nevolat z 8. 12. → Nemá cenu volat.
- **feat** Volací režim: krok Zvedl / Nezvedl (1, 2, Esc), Zavolat jindy s termínem i bez, rychlá schůzka v kartě (den, čas, délka, e-mail; „Víc možností" = velký formulář), portfolio i po výsledku („Poslat jí portfolio"), délka hovoru od zobrazení firmy (nad 30 min se nezapíše). Soubory: `components/admin/cold/{call-mode,quick-meeting}.tsx`, `lib/admin/cold/model.ts`.
- **feat** Počítání: denní cíl, série, rekordy, milníky, graf, měsíce, úspěšnost a odhad schůzky jen ze zvednutých hovorů; vytočení zvlášť (Přehled: Hovory = zvednuté, Vytočeno v tabulkách, týdny; Historie: Hovory + Vytočeno + Čas volání). Soubory: `lib/admin/cold/{progress,metrics,insights,analysis-prompt}.ts`, `components/admin/cold/{overview,history-views}.tsx`, `components/admin/cold/progress/`.
- **fix** Data, která se neukládala: e-mail ze schůzky se uloží k firmě, kontaktu i do Hovorů (`lib/admin/meetings/entry.ts`, `setColdLeadEmail`); Warm u firmy s řádkem v Hovorech do něj dá termín a poznámku, Zpět je vrátí; schůzka dá řádku v Hovorech Velký zájem; oprava údajů u firmy jde do kontaktu a Hovorů (`pushColdLeadDetails`), oprava v kontaktu do firmy (`propagateContact`); oprava výsledku posledního hovoru srovná stav firmy a Zpět ho vrátí; ruční Nezvedl dá termín za 2 pracovní dny; Nevolat jde vrátit na Nová. Soubory: `lib/admin/cold/{calls,handoff,manual,portfolio}.ts`, `lib/admin/contact-sync.ts`, `components/admin/cold/call-outcome.tsx`.
- **feat** Importy: Seznamy bez oboru, obor celému seznamu najednou se Zpět (`setColdListIndustry`, `components/admin/cold/list-industry.tsx`); průvodce importem se na obor zeptá, když chybí sloupec Obor.
- **feat** Panel firmy ve Firmách a v Historii: nahoře Výsledek hovoru (poznámka a tlačítka volacího režimu jedním seznamem), zapisuje přes `recordColdCallAction`, takže se hovor z mobilu počítá do dnešních čísel; Zavolat jindy a Warm se ptají na termín, Schůzka otevře formulář schůzky nad panelem, po výsledku se panel zavře, Zpět hovor smaže. Ruční stav pod „Změnit stav bez hovoru" (bez Nezvedl), u Nevolat „Zrušit Nevolat" s potvrzením. Soubory: `components/admin/cold/{call-result,lead-panel,status-setter,firm-panel-route}.tsx`, test `cold-panel-vysledek` (3). Větev `admin/cold-panel-vysledek`. Ověřeno: `tsc`, cold + `components/admin` 202/202, vzhled na dočasné stránce 1280 a 500 px (Escape, formulář schůzky nad panelem, Zrušit Nevolat). Za přihlášením a zápis z prohlížeče neověřené.
- **db** Migrace 181 (jen data; přečíslovaná ze 179, kterou drží `admin/naklady-ai`; aplikována: produkce 2026-12-12 běhounem s `DATABASE_URL_OWNER` na souhlas Kryštofa, v `schema_migrations`; ověřeno čtením: 47 firem a 47 hovorů z 8. 12. Nevolat → Nemá cenu volat, 7 pozdějších Nevolat beze změny, 2 řádky v Hovorech Velký zájem; testovací Neon ne). Testy: nový `cold-propojeni` (8), rozšířené `cold-schuzky`, `cold-calls`, `cold-adjustments`, `cold-manual`, `cold-progress`, `cold-metrics`; testovací schémata `client_leads` dostala `updated_at` (produkce ho má od 010). Ověřeno: `tsc`, cold + `lib/security` + `components/admin` 349/349, vzhled volacího režimu na dočasné stránce 390 a 1280 px (bez přetečení). Za přihlášením neověřeno.
### 2026-12-12 (Finance — připomínka splatnosti faktury den předem, R-194)
- **decision** R-194: den před splatností jde klientovi sám e-mail s fakturou, výchozí zapnuto, nejvýš jednou.
- **feat** Finance má třetí záložku **Připomínky** (`?tab=pripominky`): vypínač, nejbližší splatnosti na 60 dní s tím, co se u které
  stane (Odejde 19. 12. dopoledne, Chybí e-mail, Faktura neodešla, Doručeno…), „Nepřipomínat" u faktury se Zpět, odeslané připomínky
  se stavem doručení a text připomínky (formulář šablony R-139 s jinými výchozími hodnotami). Denní cron `/api/cron/invoice-reminders`
  (7:00 UTC, `CRON_SECRET`, Chromium v `next.config.mjs`) pošle PDF faktury znovu; v den splatnosti druhý pokus, po splatnosti nic,
  přerušené odeslání se samo neopakuje. Zvonek o odeslání, selhání a vrácení (webhook R-146). Soubory: `lib/admin/invoice-reminders/{model,store,send}.ts`,
  `app/api/cron/invoice-reminders/route.ts`, `app/dashboard/finance/{page,RemindersSection}.tsx`, `app/dashboard/finance/reminder-actions.ts`,
  `components/admin/invoices/reminders/`, `components/admin/invoices/email-template-form.tsx`, `lib/admin/email-deliveries.ts`, `lib/notifications.ts`,
  `components/NotificationList.tsx`, `vercel.json`, `next.config.mjs`, migrace 180 (aplikována: produkce 2026-12-12 běhounem s `DATABASE_URL_OWNER`, v `schema_migrations`; ověřeno čtením: tabulka,
  sloupce, práva `admin_app`; testovací Neon ne), test `pripominky-faktur` (26), DECISIONS #089.
- **chore** **Na produkci** 2026-12-12: push `admin/pripominky-faktur` na `main` `caa9334..0818fc1` (rychlé posunutí, souhlas Kryštofa),
  nasazení `dpl_FZZn…` Ready: `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni` 200, `/dashboard/finance?tab=pripominky` 307, cron bez klíče 401, bez běhových chyb. Před pushem celá sada 3087 prošlo (padá jen `ws-schema` na mezeře 179), `tsc`, `npm run build`.
### 2026-12-12 (novinky pro klienty z Claude Code, R-195)
- **decision** R-195: ke každé změně Workspace nebo klientského prostoru napíše agent novinku do `novinky/`, po nasazení se sama zveřejní; admin novinku nedostává.
- **feat** Soubor `novinky/RRRR-MM-DD-nazev.md` (pro, štítek, nadpis, text) zapíše a zveřejní `syncRepoNews` z minutového spouštěče a při otevření admin › Novinky (jednou, skrytou nevrátí, smazat nejde). Novinky mají publikum Workspace / Klientský prostor: zvonek `/w` čte jen Workspace, `/klient` › Přehled › Co je nového ukazuje novinky pro prostor vedle položek zakázky, e-mail všem jen Workspace. V editoru „Pro koho“, v seznamu publikum a „z Claude Code“. Git hook `commit-msg` zastaví commit bez novinky (`[bez novinky]` pro interní změny, vadný soubor vždy). Soubory: `lib/novinky/{format,sync}.ts`, `lib/portal/product-news.ts`, `lib/ws/admin/news.ts`, `lib/ws/email/{inbox,scheduled}.ts`, `app/dashboard/novinky/*`, `lib/portal/dashboard.ts`, `components/portal/dashboard.tsx`, `app/klient/page.tsx`, `app/api/cron/meeting-reminders/route.ts`, `next.config.mjs`, `scripts/novinky-check.mjs`, `.githooks/commit-msg`, `novinky/NAVOD.md`, migrace 182 a 183 (aplikovány: ne), testy `novinky-format` (hook v dočasném repu), `ws-novinky-repo`, `kp18` (+1). DECISIONS #092. Čísla 179–181 a R-192–R-194 drží rozpracované větve, proto 182, 183 a R-195.
- **docs** Katalog migrací v referenci: řádek „161 RD15“ opravený na 164 (přečíslováno 2026-12-03, na produkci od téhož dne).
### 2026-12-11 (rezervace 30minutového hovoru z vizeon.cz, R-203)
- **decision** R-203: nový vizeon.cz rezervuje hovor z Volna pro klienty stejně jako Prvotka (R-183), hovor trvá 30 minut, Prvotka dál 60.
- **feat** `GET /api/public/booking/vizeon/slots?days=1–60` a `POST /api/public/booking/vizeon` (`bookingSlotsGetHandler('vizeon')`,
  `verifiedBookingPostHandler('vizeon')`, klíč `VIZEON_API_KEY`, server webu, bez CORS). Délka hovoru podle zdroje
  `BOOKING_MINUTES` v `lib/web-leads.ts` (VIZEON 30, ostatní 60): `durationMinutes` a začátky ve výpisu, ověření začátku,
  konec události a tím i Meet. Původní `POST /api/public/booking` beze změny (událost 60 min).
- **fix** Kontaktní formulář (`webLeadPostHandler`, `/api/public/<zdroj>-leads`) počítal limit 10/min na IP spojení, tedy na server
  webu, a jeden spammer by zablokoval formulář všem. Teď podpis → IP návštěvníka z `x-visitor-ip` jen s platným podpisem → limit → 401
  (jako `guardServerRequest`); bez hlavičky beze změny. `rateLimitIp` přesunutá nahoru jako sdílená. DECISIONS #094, STATE.
  Soubory: `lib/web-leads.ts`, `lib/booking-hours.ts` (komentář), `app/api/public/booking/vizeon/{route,slots/route}.ts`,
  testy `vizeon-booking` (7, nový), `booking-hours` (+1), `vizeon-leads` (+3, 1 přejmenovaný), `docs/admin/AGENTS-ADMIN.md`,
  `docs/AGENTS-REFERENCE.md`, `.claude/security/{DECISIONS,STATE}.md` + synchronizace `.agents/`. Bez migrace a bez nové env.
  Ověřeno: `tsc`, dotčené testy 5 souborů 46 prošlo, celá sada 3071 prošlo, padá `ws-schema` (mezera 175, `admin/efektivita`)
  a `sql-guard` časovým limitem pod zátěží (samostatně 12/12). `npm run build` ne. Větev `admin/vizeon-rezervace`
  (worktree `../ZakazIQ-vizeon-rezervace`), necommitnuté, Google ani produkční DB nevolané.
### 2026-12-12 (Práce › Proces — tabule s akcemi, filtr, zápis práce, výkaz)
- **feat** `/dashboard/proces` přestavěná: blok „Čeká na vás" s požadavky klientů (Přijmout, Odložit, Nebude přímo na kartě,
  doba čekání v pražských dnech), sloupce Přijato / Pracuji na tom / U klienta / Hotovo za 14 dní s hlavním krokem na kartě
  (Začít, Poslat ke kontrole) a zbytkem pod „…", filtr `?klient=`, v hlavičce **Zapsat práci** (dialog s výběrem zakázky,
  ruční zápis nebo Spustit stopky, i bez položky přes nové `startProjectTimer`), výkaz s tímto týdnem a měsícem, průměrnou
  sazbou, grafem 12 týdnů a nejlíp a nejhůř vycházející zakázkou. Sazba po zakázkách se počítá z celé zakázky (dřív jen
  z 12 měsíců, takže dlouhé zakázky vycházely líp, než jsou). Detail zakázky ukazuje práci bez položky se Smazat.
  Hodiny stopek už nehlásí chybu hydratace. Soubory: `lib/process/board.ts`, `lib/admin/work-time.ts`,
  `app/{work-time,process}-actions.ts`, `components/admin/process/{board-view,board-item,week-chart,add-time-entry,item-time}.tsx`,
  `app/dashboard/proces/page.tsx`, `components/admin/project-detail-view.tsx`, testy `proces-tabule` (10), `kp20-cas-prace` (+3).
  Bez migrace. Ověřeno: `tsc`, celá sada 3074 prošlo (padá jen známé `ws-schema` na chybějící 175 z `admin/efektivita`),
  `npm run build`, dočasná stránka s vymyšlenými daty na 390/768/1280/1440 px (bez přetečení, plochy ≥ 44 px, konzole čistá,
  „…", Odložit s důvodem a dialog se Escape). Za přihlášením a se skutečnými daty neověřeno. Větev `admin/proces-tuning`.
### 2026-12-12 (ZakazIQ Voice — rozbor schůzek, R-204)
- **decision** R-204: rozbor schůzek pravidly z přepisu, podrobný rozbor přes zadání pro Claude v předplatném.
- **feat** Detail nahrávky (Schůzky › Proběhlé) má kartu **Rozbor schůzky**: délka, mluvilo se, ticho, střídání, pruh podílu řeči,
  „Co z čísel plyne", časová osa kdo kdy mluvil, řeč po úsecích, srovnání vy a klient (čas řeči, slova, tempo, úseky řeči, nejdelší
  řeč v kuse, otázky, vstupy do řeči, pauza před odpovědí, slovní vata), nejčastější slova, otázky klienta a věty s částkou s časem;
  „Zkopírovat pro Claude" dá zadání s čísly a přepisem v rámci (`frame`). ZakazIQ Voice má záložku **Rozbor schůzek** (`?tab=rozbor&obdobi=30|90|rok`):
  dlaždice, podíl řeči, věty za období (převaha, vývoj podílu, otázky na schůzku, sluchátka), čas na schůzkách po týdnech nebo měsících,
  podle klientů, o čem mluví klienti, seznam schůzek s proklikem na rozbor. Soubory: `lib/admin/voice/{meeting-analysis,meeting-overview,meeting-overview-load,meeting-analysis-prompt}.ts`,
  `lib/admin/voice/{meetings,meeting-transcript,queries}.ts` (`audibleTurns`, `speech_ms`, `withAnalysis`, `PENDING_SQL`), `components/admin/voice/{meeting-analysis,meetings-overview,meetings}.tsx`,
  `app/dashboard/{voice,schuzky}/page.tsx`, testy `meeting-analysis` (16) a `voice-rozbor-schuzek` (6, PGlite). Bez migrace.
  Ověřeno: `tsc`, celá sada 3083 prošlo (padá jen známá mezera 175 v `ws-schema`), `npm run build`, dočasná stránka s vymyšlenými daty
  390 a 1280 px (bez přetečení, plochy ≥ 44 px, konzole čistá). Za přihlášením a na skutečných schůzkách neověřeno.
### 2026-12-10 (kalendář — „Minified React error #441" při uložení)
- **fix** Okno události v kalendáři při kolizi termínu ukazovalo „Minified React error #441": akce chybu vyhodila a produkční
  Next.js text vyhozené chyby schová (v logu Vercelu „Tento termín se překrývá s jinou událostí"). Okno teď ukládá přes
  `saveCalendarEvent` a rychlý přesun přes `tryMoveCalendarEvent` / `tryUndoMoveCalendarEvent`, které chybu vrací textem
  (`CalendarResult`); vnitřní funkce vyhazují `CalendarUserError`, asistent a testy beze změny, neznámá chyba jde do logu
  a člověk vidí obecnou větu. Soubory: `lib/admin/calendar-errors.ts`, `app/calendar-actions.ts`, `components/AdminEventModal.tsx`,
  `components/admin/meeting-reschedule.tsx`, test `calendar-errors` (4). Bez migrace. Ověřeno: `tsc`, testy kalendáře a schůzek 132;
  v prohlížeči ne. `LeadsTable` (Zpět přesunu v Hovorech) zůstává na staré akci.
- **chore** **Na produkci** 2026-12-10 (`422ab29`, `dpl_4RQR…` Ready, souhlas Kryštofa): `/`, `/login`, `/w/prihlaseni` 200,
  `/dashboard/calendar` 307. Za přihlášením neověřeno.
### 2026-12-10 (NA01 — doklady k nákladům, R-202)
- **decision** R-202: náklad z nahraného dokladu, AI jen vyplní, člověk uloží; Kryštof přijal D-NA1–D-NA8.
- **feat** Náklady › Nahrát doklady (i přetažením): PDF, JPG, PNG, WebP, HEIC po jednom do 4 MB (fotky zmenšené v prohlížeči), typ z bajtů,
  stejný soubor jednou (`sha256`). Čtení `extractReceivedDocument` (vision → smart, nedůvěryhodný text, Zod + `cleanExtract`), ARES přepíše název
  a sídlo, kategorie podle historie IČO. Ke kontrole: zvýrazněná chybějící pole, „Tohle už máte", Uložit náklad (náklad + výdaj v měně dokladu,
  Zpět 60 s), Patří k fixnímu nákladu, Zahodit; sponka ve výpisu, součty jen CZK; řádek na Dnes. Soubory: `lib/admin/cost-docs/{model,extract,
  documents,ready}.ts`, `app/api/costs/documents/{route.ts,[id]/route.ts}`, `app/cost-docs-actions.ts`, `components/admin/costs/{cost-docs-upload,
  cost-docs-review,today-card}.tsx`, `lib/admin/costs.ts`, `app/dashboard/{naklady/page,page}.tsx`, migrace 179 (aplikována: ne), test
  `naklady-doklady` (19), `prompt-guard` a `sql-guard` (REVIEWED). DECISIONS #087, AUDIT-LOG 2026-12-10.
  Ověřeno: `tsc`, celá sada 3075 prošlo (padá `ws-schema` na známé mezeře 175 z `admin/efektivita` a `sql-guard` časovým limitem PGlite,
  samostatně prochází), `npm run build:check`, dočasná stránka s vymyšlenými doklady 390 a 1280 px (bez přetečení, plochy ≥ 44 px, konzole čistá).
  Za přihlášením a se skutečným modelem neověřeno.
### 2026-12-10 (AI asistent — Poslat ukázku znovu)
- **feat** Detail firmy v AI asistentovi › karta Ukázka má **Poslat ukázku znovu**: okno s adresou z kontaktu (jen ke čtení,
  odkaz Opravit v Kontaktech) a textem z `buildProposalMail`, odejde z krystof@vizeon.cz. Server bere adresu i odkaz z DB
  (jen navrhy.vizeon.cz), text bez odkazu odmítne, druhé odeslání do 60 s taky. Odeslání se zapíše s id od Resendu, karta
  ukáže posledních pět se štítkem doručení, časová osa „Poslal jste ukázku znovu", vrácená ukázka od Growth OS má „nedorazila",
  nedoručená přijde do zvonku (`demo_undelivered`). Soubory: `lib/admin/outreach-demo-{resend,delivery}.ts`,
  `app/outreach-demo-actions.ts`, `components/admin/ai-asistent/{demo-resend,contact-detail}.tsx`, `lib/admin/{outreach-crm,
  outreach-crm-view,email-deliveries,contact-gdpr}.ts`, `lib/email.ts` (`sendPlainEmailWithId`), migrace 178 (aplikována: produkce 2026-12-10 běhounem s `DATABASE_URL_OWNER`;
  pouštěla se pod číslem 175, které mezitím obsadila `175_efektivita_denik.sql` z `admin/efektivita`, proto přečíslovaná
  a řádek v `schema_migrations` přejmenovaný i s otiskem; ověřeno čtením: sloupce, FK s kaskádou, práva `admin_app`; testovací Neon ne),
  test `ai-asistent-ukazka-znovu` (8). Ověřeno: `tsc`, celá sada 3021 prošlo, dočasná stránka 390 a 1280 px (bez přetečení,
  tlačítko 44 px, fokus v okně, Escape, konzole čistá). Skutečné odeslání a za přihlášením neověřené.
- **chore** **Na produkci** 2026-12-10 (`1939a7f`, `dpl_x6jh…` Ready, souhlas Kryštofa): `/`, `/login`, `/w/prihlaseni` 200,
  `/dashboard/ai-asistent` 307, bez běhových chyb. Celá sada před pushem 3057 prošlo, padá jen `ws-schema` na mezeře 175 (`admin/efektivita`).
### 2026-12-10 (RP — nasazení, R-190, R-191)
- **db** Migrace 177 **aplikovaná na produkci** 2026-12-10 (souhlas Kryštofa; běhoun s `DATABASE_URL_OWNER`, v `schema_migrations`). Ověřeno čtením:
  `calendar_events.prep_sent_for` a `prep_sent_at`, `admin_app` smí UPDATE. Testovací Neon ne.
- **chore** `MORNING_BRIEF_SECRET` vygenerovaný, ve Vercelu Production (sensitive) a v Klíčence `zakaziq-morning-brief-secret`. Push `admin/ranni-prehled`
  na `main` `386be8a..c93e696` (rychlé posunutí, souhlas Kryštofa), nasazení `dpl_EJZk…` Ready: `/`, `/login` 200, `/dashboard`, `/dashboard/profil`
  a stránka podkladů 307, `/api/cron/ranni-prehled` i `/api/cron/meeting-reminders` bez klíče 401, 30 min bez běhových chyb. pg_cron nezaregistrovaný.
- **chore** V hlavní kopii repa je cizí rozpracovaná migrace `175_ai_asistent_ukazka_znovu.sql`, třetí s číslem 175 (vedle `175_efektivita_denik.sql`
  na produkci); před commitem ji je potřeba přečíslovat na 178 (hotovo, viz zápis Poslat ukázku znovu).
### 2026-12-10 (RP02 — podklady ke schůzce, R-191)
- **decision** R-191: podklady v panelu a na stránce, e-mail 60 min předem jen ke schůzkám s kontaktem, otázky pravidly bez AI (D-RP4–6).
- **feat** `lib/admin/meetings/prep.ts` (`loadMeetingPrep` jedním kolem: kontakt a sloučené, Hovory a poznámky, cold calling, rozbor,
  nabídky, zakázky, faktury se stavem doručení, požadavky, minulé schůzky se shrnutím Voice), `prep-model.ts` (`prepQuestions`),
  sekce Podklady v panelu schůzky, stránka `/dashboard/schuzky/[id]/podklady` s tiskem (`print:` třídy v kostře adminu), e-mail adminovi
  hodinu předem v minutovém spouštěči (`prep-send.ts`, `prep-email.ts`), druhý vypínač v Profilu. Migrace 177 `calendar_events.prep_sent_for`,
  `prep_sent_at` (aplikována: nikde). DECISIONS #086. Ověřeno: `tsc`, nový test `podklady-schuzka` (18), `admin-schuzky-guard`, celá sada
  3048 prošlo (padá `ws-schema` na mezeře 175 a `sql-guard` časovým limitem pod zátěží, samostatně 12/12), `npm run build`; stránka
  a panel na dočasné stránce 390 a 1280 px (bez přetečení, plochy ≥ 44 px, konzole čistá), e-mail v Chromu 390 a 800 px. Za přihlášením ne.
### 2026-12-10 (RP01 — ranní přehled, R-190)
- **decision** R-190: ranní přehled v 7:00 Praha e-mailem a na Dnes; Kryštof přijal D-RP1, 2, 3 a 7.
- **feat** `lib/admin/briefing/` (model s pravidly horké a tiché nabídky, načtení jedním kolem 16 dotazů, e-mail, odeslání se záborem
  `cron_runs` `morning-brief`), route `/api/cron/ranni-prehled` (Bearer `MORNING_BRIEF_SECRET` nebo `CRON_SECRET`), blok Ranní přehled
  nahoře na Dnes (počty s odkazy a jen to, co Dnes jinde nemá), vypínač v Profilu, `sendBriefingEmail` v `lib/email.ts`. Migrace 176
  `admin_settings.briefing` (aplikována: produkce 2026-12-10 běhounem s `DATABASE_URL_OWNER`; ověřeno čtením: sloupec `jsonb`, `admin_app` smí SELECT i UPDATE; testovací Neon ne). Env `MORNING_BRIEF_SECRET` v `.env.example` a referenci, Vercel zatím ne. DECISIONS #085.
  Ověřeno: `tsc`, celá sada 3032 prošlo, `npm run build`, nový test `ranni-prehled` (18) a kolo v `admin-db-rounds`; e-mail v Chromu
  390 a 800 px, blok na dočasné stránce 390 a 1280 px (bez přetečení, plochy ≥ 44 px, konzole čistá). Za přihlášením a naostro ne.
- **chore** Kolize čísel s lokální větví `admin/efektivita` (R-189 a migrace 175 `175_efektivita_denik.sql`, na produkci dřív): ranní přehled
  přečíslovaný na R-190 a migraci 176, řádek evidence na produkci přejmenovaný na `176_ranni_prehled.sql` s novým otiskem.
  Na větvi do sloučení `admin/efektivita` padá `ws-schema` na mezeře 175 (jako dřív u 161).
### 2026-12-09 (Efektivita EF01 — deník a úkolníček, R-189)
- **decision** R-189: sekce Efektivita, přepis fotky deníku cloudovou úlohou v předplatném, nesplněné přesouvá Kryštof sám,
  e-mail v 7:00 samostatně, připomínka ve 20:00, odkazy jen jako návrh. Plán `docs/admin/EFEKTIVITA-PLAN.md`.
- **feat** `/dashboard/efektivita`: Dnes (úkoly s prioritami, odškrtnutí jedním klepnutím, úprava, zahodit a smazat se Zpět,
  pořadí přetažením, návrh odkazu na kontakt nebo zakázku podle jména, zápisník) a Plánovat zítřek (od 17:00; nesplněné
  Na zítra, přetažením i Všechno na zítra se Zpět, hodnocení dne 1–5, Zítřek je naplánovaný). Menu Osobní, karta na Dnes.
  Soubory: `lib/admin/diary/{model,link-match,store,today}.ts`, `app/diary-actions.ts`, `components/admin/diary/`,
  `app/dashboard/efektivita/`, `lib/admin-nav.ts`, `components/admin/admin-icons.tsx`, `app/dashboard/page.tsx`,
  migrace 175 (aplikována: produkce 2026-12-10 běhounem s `DATABASE_URL_OWNER`, v `schema_migrations`; ověřeno čtením: tři tabulky,
  `admin_settings.diary_settings`, práva `admin_app`; testovací Neon ne), test `lib/__tests__/diary.test.ts` (12).
  Komentář tabulky bez středníku (běhoun dělí podle `;` i v textu, Otevřené problémy).
### 2026-12-09 (NZ — nasazení, R-188)
- **db** Migrace 174 **aplikovaná na produkci** 2026-12-09 (souhlas Kryštofa; `scripts/apply-migration.js` s `DATABASE_URL_OWNER`, v `schema_migrations`).
  Ověřeno čtením: `projects.offer_proposal_id`, indexy `projects_offer_proposal_key` a `invoice_drafts_offer_accepted_key`, omezení zdroje s `offer_accepted`,
  nové tělo `offer_proposals_follow_project`, trigger zapnutý, `admin_app` smí sloupec i tabulky. Testovací Neon ne.
- **chore** `admin/nabidka-zakazka` sloučená do `main` (fast-forward) a pushnutá `cc3d1e7..da5a388` (souhlas Kryštofa), spolu s dřív nepushnutými
  `1ecd985` (plán) a `1c5a070` (Již domluvená schůzka). Před pushem celá sada 3013 prošlo a `npm run build`. Nasazení `dpl_qhNX…` Ready:
  `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni` 200, `/dashboard` a `/dashboard/nabidky` 307, `/nabidka/<nesmysl>` 404, cron 401, bez běhových chyb.
### 2026-12-09 (NZ02 — rozhraní přijaté nabídky, R-188)
- **feat** Dnes: hlavní věc „Přijatá nabídka: … Poslat zálohu“ hned za požadavky klientů (`TodayData.deposits`, +1 dotaz v téže dávce, Dnes dál jedno kolo);
  detail zakázky: štítek Z nabídky s odkazem na náhled nabídky; `/nabidka`: věta „Do 24 hodin vám pošlu zálohovou fakturu…“ a volba varianty otevřená,
  dokud záloha neodešla (`offerChoiceOpen`; dřív by ji zakázka hned zamkla). Soubory: `lib/admin-today{,-queries}.ts`, `components/admin/project-detail-view.tsx`,
  `components/offers/offer-choice.tsx`, `lib/admin/offers/{accept,proposals,proposal-model}.ts`, testy `admin-today`, `admin-today-queries`, `admin-db-rounds`,
  `admin-nabidka-zakazka` (+1). Ověřeno: `tsc`, celá sada 3013, `npm run build`, dočasná stránka 390 a 1280 px. Za přihlášením a naostro ne.
### 2026-12-09 (NZ01 — přijatá nabídka → zakázka a záloha, R-188)
- **decision** R-188: výběr varianty na stránce nabídky hned založí zakázku a koncept zálohy, Kryštof přijal D-NZ1–D-NZ8.
- **feat** `acceptOfferToProject` (`lib/admin/offers/accept.ts`): zakázka s cenou ze `sent_variants`, popisem, rozsahem v poznámce, kontaktem,
  `offer_proposal_id` a etapami ze šablony Web / E-shop; koncept zálohy `upsertOfferDepositDraft` (`source='offer_accepted'`, druh `deposit`);
  zvonek `offer_accepted_project`. `chooseVariant` ji volá po uložení volby; změna varianty jde, dokud záloha neodešla a nic není zaplacené.
  Selhání nechá volbu a zvonek řekne „založte ji ručně“. Bez migrace 174 platí chování před R-188. Migrace 174 (aplikována: ne),
  test `admin-nabidka-zakazka` (11), `sql-guard` (REVIEWED `reopen`), DECISIONS #084. Ověřeno: `tsc`, celá sada 3018 (1 pád opraven: sql-guard),
  `npm run build`. Bez UI, v prohlížeči nic.
### 2026-12-09 (plán rozvoje adminu)
- **docs** Plán pěti nových oblastí adminu podle výběru Kryštofa z rozboru (kód, paměť, průzkum CRM): přijatá nabídka → zakázka a koncept zálohy (NZ),
  ranní přehled a podklady ke schůzce (RP), náklady z přijatých faktur přes AI (NA), Správa webů v Zakázkách s hlídáním a měsíční zprávou (SW),
  provize za doporučení s kódy (PV). 16 sezení, rozhodnutí v plánech jsou návrhy k potvrzení v prvním sezení oblasti. Soubory:
  `docs/admin/{ROZVOJ,NABIDKA-ZAKAZKA,RANNI-PREHLED,NAKLADY-AI,SPRAVA-WEBU,PROVIZE}-PLAN.md`, `new - area of zakaziq/prompty/rozvoj/`. Kód beze změny.
### 2026-12-09 (cold calling — Již domluvená schůzka)
- **feat** Volací režim má 7. výsledek **Již domluvená schůzka** (klávesa 7): firma se schůzkou domluvenou dřív. Zapíše hovor
  jako Schůzka (Ano, přičte `meeting_booked_at`, tedy domluvenou schůzku v Přehledu i Výkonu), firma dostane stav Schůzka
  a vypadne z fronty. Termín ani událost v kalendáři nevzniká, Proběhla? ji proto nenabídne; Zpět vrátí vše. Výsledek v DB
  je `meeting` (`existingMeeting` v `recordColdCall`), **bez migrace**. Soubory: `lib/admin/cold/{model,calls}.ts`,
  `app/cold-calling-actions.ts`, `components/admin/cold/call-mode.tsx`, test `cold-calls` (+2).
  Ověřeno: `tsc`, testy cold callingu (12 souborů, 166); v prohlížeči ne.
### 2026-12-09 (cold calling — ruční úpravy čísel a oprava výsledku)
- **feat** Přehled cold callingu má kartu **Ruční úpravy**: den, Domluvená schůzka nebo Warm call, Přičíst/Odečíst počet,
  volající, poznámka; seznam se Smazat a Zpět. Přehled (souhrn, trychtýř, volající, týdny) i Výkon (Ano, Rozjednané,
  skóre, pruh ve volacím režimu, Dnes) je přičtou; hovory, firmy, obory a seznamy beze změny. V panelu firmy **Opravit
  výsledek** u minulého hovoru (ne schůzka): mění jen statistiku, stav firmy zůstává, se Zpět. Soubory:
  `lib/admin/cold/{adjustments,adjustments-model,calls,progress,progress-load,overview,today}.ts`, `app/cold-calling-actions.ts`,
  `components/admin/cold/{adjustments-card,call-outcome,call-history,views}.tsx`, migrace 173 (aplikována: produkce 2026-12-09
  běhounem s `DATABASE_URL_OWNER`, v `schema_migrations`; ověřeno čtením: sloupce, práva `admin_app`; testovací Neon ne), test `cold-adjustments` (9), `admin-db-rounds` (+1 dotaz, jedno kolo), `cold-industry` (M173).
  Ověřeno: `tsc`, testy cold callingu + `lib/security` + `components/admin` (340), `npm run build`; v prohlížeči ne.
### 2026-12-09 (cold calling — O krok zpět)
- **feat** Volací režim má tlačítko **O krok zpět** (a klávesu Backspace): vrátí na řadu poslední firmu. U přeskočené ji jen
  vrátí, u zapsaného výsledku ho smaže stejně jako Zpět v upozornění (`undoColdCallAction`, server to dovolí do 15 minut
  a jen u posledního hovoru firmy). Pamatuje si až 20 kroků v otevřené stránce. Schůzka se vrací vlastním Zpět.
  Soubor: `components/admin/cold/call-mode.tsx`. Bez migrace. Ověřeno: `tsc`, testy `components/admin` a `cold-calls`; v prohlížeči ne.
### 2026-12-09 (migrace 161 a 172 na produkci, push R-183)
- **db** Migrace 161 a 172 **aplikované na produkci** 2026-12-09 (souhlas Kryštofa; `scripts/apply-migration.js` s `DATABASE_URL_OWNER`,
  v `public.schema_migrations`). Ověřeno čtením: nové tělo `admin_invoice_undeletable` a zapnutý trigger, omezení stavů a výsledků
  cold callingu s `later` a `no_point` (dnešní data jim vyhovují), `cold_leads.portfolio_sent_at`, `admin_app` smí sloupec i `cold_archive_leads`.
  Evidence teď chybí jen starším 001–119, které šly ručně (100 a 101 mažou tabulky, nepouštět).
- **chore** R-183 (rezervace hovoru z prvotka.cz) commitnuté a pushnuté na `main`; před pushem `tsc`, testy R-183 (25), `npm run build:check`.
### 2026-12-08 (cold calling: nové výsledky a portfolio, R-187)
- **feat** Volací režim: výsledky Zavolat jindy, Warm call (den a čas → řádek v Hovorech s termínem, tedy i v kalendáři; nebo Bez termínu),
  Schůzka, Nezájem, Nemá cenu volat (web bez chyb), Nevolat; zkratky 1–6. Pohled **Zavolat jindy**: firmy mimo frontu, Vrátit jednu
  nebo 10 nejdéle čekajících (jdou do fronty jako Zavolat znovu „teď"), Zpět. **Poslat portfolio** (klávesa E, i v panelu firmy): šablona
  s denní dobou a časem hovoru, polem „Na čem jste se domluvili" a odkazy na vizeon.cz; e-mail z okna se uloží k firmě, značka
  „Portfolio odešlo". Soubory: `lib/admin/cold/{model,calls,manual,metrics,queue,later,portfolio,portfolio-mail}.ts`,
  `components/admin/cold/{call-mode,portfolio-dialog,later-return,views,lead-panel}.tsx`, `app/cold-calling-actions.ts`,
  migrace 172 (aplikována: ne), testy `cold-calls` (+9), `cold-progress` (Zavolat jindy = Nedovoláno, Nemá cenu volat = Ne), `cold-gdpr` (+1), `cold-manual`, `cold-schuzky`, `sql-guard` (REVIEWED).
  Ověřeno: `tsc`, testy cold callingu 113 a `lib/security` + `components/admin` zelené, vzhled na dočasné stránce 390 a 1280 px
  (bez přetečení, konzole čistá). Za přihlášením a skutečné odeslání neověřeno.
### 2026-12-08 (cold calling na produkci)
- **db** Migrace 171 **aplikovaná na produkci** 2026-12-08 (souhlas Kryštofa; `scripts/apply-migration.js` s `DATABASE_URL_OWNER`,
  v `public.schema_migrations`). Ověřeno čtením: `cold_callers.daily_goal` výchozí 30, omezení 1–500, `admin_app` smí UPDATE.
- **chore** Push `admin/cold-historie` na `main` (R-184, R-185, R-186), souhlas Kryštofa; před pushem `tsc`, testy cold callingu a `npm run build`.
### 2026-12-08 (cold calling — smazání firmy, R-186)
- **feat** Panel firmy (Firmy, Historie, volací režim) má **Smazat firmu** s potvrzením: firma i hovory pryč, čísla předtím
  do `cold_stats_monthly`, Přehled za „Vše" beze změny; kontakt a Hovory zůstanou. Soubory: `lib/admin/cold/manual.ts`
  (`deleteColdLead`), `app/cold-calling-actions.ts`, `components/admin/cold/{lead-panel,call-mode}.tsx`, test `cold-delete` (5).
  Bez migrace (potřebuje 167, na produkci je). Ověřeno: `tsc`, testy cold callingu; v prohlížeči ne.
### 2026-12-08 (cold calling — Historie po dnech a proklik na hovor, R-185)
- **decision** R-185: Historie = složky po dnech volání, v nich seznamy (soubory) a hovory; proklik = detail + Zavolat znovu.
- **feat** Cold calling › **Historie** (`?pohled=historie`): dny od nejnovějšího (30 na stránku, Starší dny), u dne součty
  (hovory, schůzky, zájem, čas na telefonu) a složky seznamů; den `&den=YYYY-MM-DD` s dlaždicemi, složkami a hovory v pořadí,
  Předchozí / Další den; proklik `&hovor=` otevře panel firmy se zvýrazněným hovorem. Poznámku k minulému hovoru jde dopsat
  nebo opravit (`updateColdCallNoteAction`, i ve Firmách), **Zavolat znovu** v panelu (Historie i Firmy) otevře volací režim
  s firmou na řadě (`?pohled=volat&firma=`, Nevolat ne; parametr se po načtení z adresy odebere). Řádek v Importech vede
  na Firmy toho seznamu. Soubory: `lib/admin/cold/{history,firms,calls}.ts`, `components/admin/cold/{history-views,call-note,
  call-history,lead-panel,firm-panel-route,call-mode,views}.tsx`, `app/cold-calling-actions.ts`, test `cold-history` (8). Bez migrace.
- **fix** Grafy výkonu (R-184) měly `dark:bg-white`, což shazovalo hlídací test barev adminu; teď `dark:bg-navy-50`.
- **chore** Ověřeno: `tsc`, celá sada 2950 prošlo, `npm run build`, dočasná stránka s vymyšlenými daty 390 a 1280 px (bez přetečení,
  plochy ≥ 44 px, konzole čistá, panel sjede na zvýrazněný hovor). Za přihlášením a na skutečných datech neověřeno.
### 2026-12-08 (cold calling — výkon, denní cíl a motivace, R-184)
- **decision** R-184: úspěch = domluvená schůzka, skupiny Ano / Ne / Nedovoláno / Rozjednané, denní cíl 30 hovorů, motivace
  „mezi střídmě a naplno", rozbory pravidly a zadáním pro Claude bez placeného API.
- **feat** Přehled cold callingu má nahoře blok Výkon: skóre Dnes / Týden / Měsíc proti minulému úseku, série dní se splněným
  cílem, rekordy, graf 30 dní s čarou cíle, kalendář 16 týdnů, věty „co z čísel plyne" se Zkopírovat rozbor pro Claude, rozpad
  výsledků, měsíce, milníky a Denní cíl › Změnit se Zpět. Volací režim má pruh „Dnes N z 30" s dílky a jednu hlášku po schůzce,
  milníku, rekordu nebo splnění cíle; karta na Dnes pruh a Pokračovat ve volání. Soubory: `lib/admin/cold/{progress,progress-load,
  insights,analysis-prompt,goal,overview,today}.ts`, `app/cold-calling-actions.ts`, `components/admin/cold/{progress/,call-mode,
  views,today-card}.tsx`, migrace 171 (aplikována: ne), test `cold-progress` (29), `admin-db-rounds` (strop 15/16 dotazů, jedno kolo).
  Ověřeno: `tsc`, celá sada 2942 prošlo, `npm run build`, dočasná stránka 390/768/1280/1440 px bez přetečení a chyb v konzoli.
  Za přihlášením neověřeno. AUDIT-LOG 2026-12-08.
### 2026-12-07 (rezervace hovoru z prvotka.cz, R-183)
- **feat** Dva serverové endpointy pro web Prvotky: `GET /api/public/booking/prvotka/slots?days=1–60` (začátky 60min hovorů
  z Volna pro klienty) a `POST /api/public/booking/prvotka` (rezervace jen ve volnu, pod zámkem `consultation_book`,
  `ALREADY_BOOKED` na jeden e-mail, Meet synchronně přes `convertToMeeting`, selhání Googlu → `meetUrl: null` a oznámení).
  Klíč `PRVOTKA_API_KEY` (`x-api-key`), limit na IP návštěvníka z `x-visitor-ip` jen s platným klíčem (60/min výpis,
  5 / 10 min rezervace). Dosavadní `bookingPostHandler` (vizeon, alteno) se chová stejně, jen e-mail a oznámení po rezervaci
  jdou ze sdílené `afterBookingSaved`. Soubory: `lib/booking-hours.ts`, `lib/web-leads.ts`, `lib/lead-origins.ts`,
  `app/api/public/booking/prvotka/{route,slots/route}.ts`, `.env.example`, `docs/AGENTS-REFERENCE.md`, `docs/admin/AGENTS-ADMIN.md`,
  `.claude/security/{STATE,DECISIONS}.md` (#082), testy `booking-hours` (9), `prvotka-booking` (14). Bez migrace.
  Ověřeno: `tsc`, celé `vitest` (1 časový limit v `cold-metrics` při plném běhu, samostatně prochází), `npm run build:check`.
  Necommitnuté, Google ani produkční DB nevolané.
### 2026-12-07 (doručení faktur podle webhooku Resendu, R-146)
- **feat** Faktura si při odeslání uloží id e-mailu od Resendu (`invoices.sent_provider_id`, migrace 170); webhook `/api/resend/vizeon`
  podle něj zapíše doručení. Výpis i detail faktur mají štítek Neodesláno / Odesláno / Doručeno / Zdržuje se / Nedorazila / Ve spamu,
  detail ukazuje čas a adresu odeslání, nedoručená faktura přijde do zvonku (`invoice_undelivered`). Bez migrace 170 vše jede postaru.
  Soubory: `lib/email.ts`, `lib/admin/{invoice-send,invoice-delivery,email-delivery,email-deliveries,invoices,invoice-queries}.ts`,
  `lib/invoices.ts`, `components/admin/invoices/delivery-badge.tsx`, `app/dashboard/faktury/{page,[id]/page}.tsx`, `lib/notifications.ts`,
  `components/NotificationList.tsx`, migrace 170 (aplikována: produkce 2026-12-07 přes Neon MCP na souhlas Kryštofa, v `schema_migrations`; ověřeno čtením: sloupec, omezení, index, práva `admin_app`), testy `admin-doruceni-emailu` (+6), `email-route` (+1), `sql-guard` (REVIEWED).
  Ověřeno: `tsc`, 2344 testů, `npm run build`; v prohlížeči ne.
  **Na produkci** 2026-12-07 (`3dd0198`, `dpl_2aZ3…` Ready): `VIZEON_RESEND_WEBHOOK_SECRET` ve Vercelu Production (přidal Kryštof), webhook bez podpisu 400 (klíč načtený),
  `/`, `/login` 200, `/dashboard/faktury` 307, bez běhových chyb. Skutečná událost od Resendu zatím nedorazila (`email_deliveries` prázdná).
### 2026-12-07 (Odeslat znovu u faktury)
- **feat** Detail vystavené faktury má vedle „Poslat e-mailem" tlačítko **Odeslat znovu**: po potvrzení „Odeslat fakturu znovu na …?"
  pošle PDF na e-mail uložený u faktury (jinak u zakázky), bez psaní adresy; nápověda ukáže čas posledního odeslání. „Poslat e-mailem"
  zůstává pro jinou adresu a předávací dokument. Toast uvádí adresu. Soubor: `components/admin/invoices/issued-actions.tsx`. Bez migrace.
  Ověřeno: `tsc`, testy `components/admin` 19/19; v prohlížeči ne.
  **Na produkci** 2026-12-07 (`eee9bea`, `dpl_FqX9…` Ready): `/`, `/login` 200, `/dashboard/faktury` 307, odeslání bez přihlášení 401.
- **chore** Rozbor „faktury se neodesílají": 2026004–2026006 nemají `sent_at` (2026005 a 2026006 s e-mailem klienta). Resend z vizeon.cz
  funguje (připomínky schůzek odešly 2026-12-06), klíč i práva `admin_app` v pořádku; logy Vercelu (Hobby, 1 h) pokus nezachytily.
  Příčina neprokázaná: buď se nekliklo na odeslání (faktura sama neodchází), nebo spadne PDF/Resend — ověřit novým pokusem a logy do hodiny.
### 2026-12-06 (plátce DPH u kontaktu a podmínky daní, R-182)
- **feat** Karta kontaktu má sekci DPH (Plátce DPH / Neplátce): zápis přepíše faktury klienta (zakázky kontaktu a sloučených, stejné IČO), nové faktury
  převezmou hodnotu triggerem, ruční volba u faktury zapíše i kontakt. Finance › Podnikání ukazuje Klienti podle DPH za faktury vystavené v roce
  (jen přehled, daň dál ze všech přiznaných příjmů). Soubory: `lib/admin/{contact-vat,invoice-vat}.ts`, `components/admin/contacts/contact-vat.tsx`,
  `components/admin/invoices/{vat-toggle,vat-panel,client-vat}.tsx`, `app/dashboard/kontakty/{dph-actions.ts,[id]/page.tsx}`,
  `app/dashboard/finance/{page,BusinessSection}.tsx`, migrace 169 (aplikována: produkce 2026-12-06), test `admin-kontakt-dph` (10), `sql-guard` (REVIEWED).
- **feat** Kalkulačka daní: podmínky (vedlejší činnost, paušál 60/40, student, přiznání od 50 000 Kč), hranice § 38g — do 50 000 Kč příjmů se
  přiznání nepodává a daň je nulová, zdravotní a přehledy zůstávají; hlídač limitů s hranicí Daňové přiznání. Soubory: `lib/{tax,tax-constants}.ts`,
  `components/{TaxCalculator,TaxLimitWatch}.tsx`, `lib/__tests__/tax.test.ts` (+4). Ověřeno: `tsc`, celá sada 2905 prošlo (2 časové limity pod zátěží, `cold-metrics` a `sql-guard`, samostatně 31/31), `npm run build`, dočasná stránka 390 a 1280 px.
- **chore** **Na produkci** 2026-12-06 (`144c8d6`, `dpl_9DdY…` Ready): `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni` 200,
  `/dashboard/{faktury,finance,kontakty}` 307, bez běhových chyb.
- **db** Migrace 169 **aplikovaná na produkci** 2026-12-06 (Neon MCP na souhlas Kryštofa, v `public.schema_migrations`): `contacts.vat_payer`,
  trigger `trg_admin_invoice_vat_contact` zapnutý, `admin_app` smí funkci i sloupec; 0 označených kontaktů.
- **fix** Kontrola „proběhla migrace 168/169" si pamatuje jen kladný výsledek, takže běžící server po migraci sekci ukáže bez restartu (`lib/admin/invoice-vat.ts`).
### 2026-12-05 (plátci a neplátci DPH ve Fakturách, R-181)
- **feat** Evidence faktur rozlišuje odběratele plátce a neplátce DPH: dlaždice Plátci DPH / Neplátci DPH / Zatím nevíme (počet klientů,
  zaplaceno, vyfakturováno po měnách, bez storna) jsou i filtrem `?dph=`; u řádku „Plátce DPH" / „Neplátce"; v detailu faktury přepínač
  „Odběratel je" pro všechny faktury klienta. Zařazení z ARES (`stavZdrojeDph`) se doplní samo po načtení evidence, bez IČO a DIČ = neplátce.
  Soubory: `lib/admin/invoice-vat.ts`, `lib/admin/invoices.ts`, `lib/invoices.ts`, `lib/ares.ts`, `components/admin/invoices/{vat-panel,client-vat}.tsx`,
  `app/dashboard/faktury/{page.tsx,dph-actions.ts,[id]/page.tsx}`, migrace 168 (aplikována: produkce 2026-12-05 přes Neon MCP na souhlas Kryštofa, v `schema_migrations`; 11 faktur, 10 s IČO; testovací Neon ne), test `admin-faktury-dph` (8), `ares` (+1),
  `sql-guard` (REVIEWED). Ověřeno: `tsc`, `lib/__tests__` + `components/admin` + `lib/security` + `app` zelené, vzhled na dočasné stránce
  390 a 1280 px. Za přihlášením a se skutečným ARES z aplikace neověřeno. DECISIONS #023 doplněné.
- **chore** Sloučeno s `origin/main` (rebase): migrace přečíslovaná 162 → 168 a rozhodnutí R-179 → R-181 (162–167 a R-179, R-180 už
  použité), R-178 s migrací 161 commitnuté, tím zmizela mezera 161 v `ws-schema`. Celá sada 2892 prošlo (1 časový limit `cold-metrics`
  pod zátěží, samostatně 19/19), `tsc`, `npm run build`. Push na `main` na souhlas Kryštofa.
### 2026-12-05 (cold calling — ruční přidání firmy a ruční stav)
- **feat** Cold calling: „Přidat firmu" (Firmy, Importy, prázdný stav) přidá jednu firmu bez importu rovnou do fronty, duplicity
  jako import, Zpět smaže; panel firmy má „Nastavit stav" bez hovoru (do fronty, termín, Nezájem, Špatné číslo, Nevolat, Vzdáno)
  se Zpět, čísla v Přehledu beze změny; Warm, Schůzka, Klient a Nevolat se ručně nemění. Pole údajů sdílí `lead-fields.tsx`,
  ověření `cleanColdLeadFields`. Soubory: `lib/admin/cold/manual.ts`, `app/cold-calling-actions.ts`,
  `components/admin/cold/{add-firm,lead-fields,status-setter,lead-panel,views}.tsx`, test `cold-manual` (10). Bez migrace.
  Ověřeno: `tsc`, testy cold callingu a adminu 121 prošlo, dočasná stránka 390 a 1280 px. Za přihlášením neověřeno.
- **chore** **Na produkci** 2026-12-05 (`75719a3`, `dpl_HTaa…` Ready): `/`, `/login` 200, `/dashboard/cold-calling` 307.
### 2026-12-05 (CC06 — GDPR a retence cold callingu, R-180)
- **decision** R-180: retence se souhrnem `cold_stats_monthly`, výmaz na žádost úplný (i telefon), telemarketing přijaté riziko.
- **feat** Výmaz kontaktu na žádost smaže i firmu z cold callingu (podle vazby na kontakt a Hovory, telefonu a e-mailu) v téže
  transakci před `admin_erase_contact`; export má sekce `cold_calling_firmy` a `cold_calling_hovory`. Denní cron `client-retention`
  maže Nezájem, Vzdáno a Špatné číslo po 12 měsících, z Nevolat nechá telefon. Čísla smazaných firem jdou předtím do souhrnu,
  Přehled za „Vše" je přičte (`lib/admin/cold/archive.ts`, z `metrics.ts` vystavené `totalsFromCounts`, `sortSegments`,
  `segmentLabels`). Soubory: `migrations/167_cold_retence.sql` (aplikována: ne), `lib/admin/contact-gdpr.ts`,
  `lib/admin/cold/{archive,metrics,overview}.ts`, `app/api/cron/client-retention/route.ts`, testy `cold-gdpr` (8),
  `admin-gdpr-kontakt` (+1 výmaz, export), `admin-db-rounds` (+1). Ověřeno: `tsc`, testy cold calling a GDPR. DECISIONS #081.
- **db** Migrace 165, 166 a 167 **aplikované na produkci** 2026-12-05 (souhlas Kryštofa; `scripts/apply-migration.js` s připojením
  vlastníka, v `public.schema_migrations`). Ověřeno čtením: tabulky `cold_*` s právy `admin_app`, tři funkce s `EXECUTE`,
  `cold_leads.anonymized_at`, zdroj `cold` v `calendar_events_source_check`, volající „Kryštof", 0 firem. Testovací Neon má jen 165.
- **chore** **Na produkci** 2026-12-05: větev `admin/cold-calling` (CC01–CC06) pushnutá na `main` `eed4a27..e34ab51` (fast-forward,
  souhlas Kryštofa), nasazení `dpl_B6vC…` Ready. Veřejně: `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni` 200, `/dashboard/cold-calling`
  307, import bez přihlášení 401, cron 401, 30 min bez běhových chyb; `web-security-audit` bez skutečného nálezu (AUDIT-LOG).
### 2026-12-04 (CC05 — srovnání s AI asistentem a jednotné obory, R-179)
- **feat** Jednotné obory: `industryKey` = `nameKey` + vestavěné shodné názvy pro obory péče o tělo (kadeřnice, barbershop,
  holičství, nehtové studio, …) a vlastní páry z Importy › **Stejné obory** (spojit dva názvy, odpojit se Zpět). Spojení přepíše
  obor u firem a hovorů cold callingu; import a úprava firmy počítají klíč s páry. Soubory: `lib/admin/cold/{industry,industry-aliases}.ts`,
  `app/cold-industry-actions.ts`, `components/admin/cold/same-industries.tsx`, `lib/admin/cold/{columns,import,calls}.ts`,
  migrace 166 `cold_industry_aliases` (aplikována: ne, nikde; bez ní platí jen vestavěné páry).
- **feat** Přehled › **Vy a AI asistent**: dlaždice vedle sebe a tabulka oborů se dvěma podíly (schůzka z dovolaných × souhlas
  z dovolaných), popisek, že souhlas robota není schůzka. `outreach_calls` a `outreach_leads` jen SELECT (D-C8), obory robota
  sjednocené týmiž páry. Přehled jde jednou dávkou přes `loadParts` (10 dotazů). Soubory: `lib/admin/cold/{compare,overview}.ts`,
  `components/admin/cold/{vs-ai,views}.tsx`.
- **feat** Karta **Cold calling** na Dnes: Zavolat znovu na dnešek a zmeškané, Proběhla schůzka?, odkaz do sekce; vlastní dotaz
  v `Suspense`, dávka Dnes beze změny. Soubory: `lib/admin/cold/today.ts`, `components/admin/cold/today-card.tsx`, `app/dashboard/page.tsx`.
- **chore** Ověřeno: `cold-industry.test.ts` (11: zápisy oborů, páry, srovnání nad podstrčenými řádky robota, migrace 166 dvakrát,
  spojení a odpojení, data robota beze změny, Dnes), `admin-db-rounds`, `tsc`, celá sada 2859 prošlo, 1 pád mimo CC05 (`ws-schema`,
  chybí 161 z `main`), `npm run build`. Vzhled na dočasné stránce s vymyšlenými daty 390–1440 px bez přetečení, konzole čistá; za
  přihlášením neověřeno. Bezpečnostní záznam netřeba: nová tabulka nemá osobní údaje, nová route ani vstup zvenku nepřibyly.
### 2026-12-04 (CC03 — schůzky a Hovory v cold callingu, R-179)
- **feat** Volací režim má výsledek **Schůzka** (klávesa 7): formulář schůzky s kontextem `cold` založí Meet, kontakt
  v Kontaktech (zdroj `cold`), řádek v Hovorech s názvem firmy a poznámkou ze všech hovorů, hovor u firmy a `meeting_*`;
  Zpět schůzky vrátí i hovor a firmu. **Warm** založí kontakt a řádek v Hovorech (`warm`, příští akce Zavolat), Zpět ho smaže.
  Služba schůzek přičte firmě i schůzku domluvenou později v Hovorech (jen první), přesun drží čas, zrušení dá Zrušena.
  Karta **Proběhla?** nad volacím režimem (nahrávka Voice napoví Proběhla), převod na zakázku udělá Klienta (`projects` vazbu
  na lead nedrží, zápis přes `client_lead_id`), odkaz „Historie z cold callingu" u kontaktu a v Hovorech. Soubory:
  `lib/admin/cold/{handoff,links,calls,model}.ts`, `lib/admin/meetings/{entry,service}.ts`, `app/{meeting,calls,cold-calling}-actions.ts`,
  `components/admin/cold/{call-mode,meeting-outcome-card,meeting-outcomes,history-link,views}.tsx`, `components/LeadsTable.tsx`,
  `app/dashboard/kontakty/[id]/page.tsx`, test `cold-schuzky` (10). Bez migrace. Ověřeno: `tsc`, testy cold a schůzek, formulář
  a karta na dočasné stránce 390 a 1280 px (bez přihlášení).
### 2026-12-04 (CC04 — přehled cold callingu, R-179)
- **feat** Cold calling › **Přehled** (výchozí pohled): dlaždice (hovory, dovoláno, domluvené schůzky, schůzka z dovolaných,
  proběhlé, klienti s hodnotou zakázek), trychtýř, obory se značkou Funguje / Nefunguje / Průměr / Málo dat, mřížka den × hodina,
  vývoj po týdnech, podle seznamů a volajících; období 7 / 30 / 90 dní / vše, filtr volající a seznam v adrese. U každého procenta
  počet. Soubory: `lib/admin/cold/{metrics,overview}.ts`, `components/admin/cold/overview.tsx`, `components/admin/stats/{stat,heatmap}.tsx`
  (`Stat` a `Bar` vytažené z AI asistenta beze změny vzhledu), `components/admin/cold/views.tsx`. Bez migrace.
- **chore** Ověřeno: `cold-metrics.test.ts` (19: každý řádek tabulky plánu, hrany prahů, letní čas, prázdné období, loader nad
  PGlite), strop jednoho kola v `admin-db-rounds`, `tsc`, celá sada 2838 prošlo, 1 pád mimo CC04 (`ws-schema`: větvi chybí migrace
  161 z `main`, R-178). Vzhled na dočasné stránce s vymyšlenými daty (300 hovorů, 6 oborů) 390–1440 px bez přetečení, konzole čistá.
  Za přihlášením neověřeno.

### 2026-12-04 (CC02 — volací režim a firmy v cold callingu, R-179)
- **feat** Cold calling › **Volat**: jedna firma na obrazovce, Zavolat (`tel:`), šest výsledků jedním klikem nebo klávesou 1–6,
  poznámka, termín u Zavolat znovu (za hodinu, zítra v 9:00, za týden, vlastní), toast se Zpět 10 s, hned další firma, Přeskočit,
  volající se pamatuje. Fronta: Zavolat znovu a Nedovoláno, kterým nastal čas, a Nové v pořadí seznamu (Nezvedl → za dva pracovní
  dny v 9:00, po pěti Nezvedl návrh Vzdát). **Firmy**: výpis s filtry (obor, seznam, stav, volající), hledání i podle telefonu,
  panel s údaji, ARES, historií hovorů a Vzdát se Zpět. Odznak v menu = Zavolat znovu na dnešek. Import drží pořadí řádků.
  Warm a Schůzka zatím jen přepnou stav (CC03). Soubory: `lib/admin/cold/{model,queue,calls,firms}.ts`, `app/cold-calling-actions.ts`,
  `components/admin/cold/{call-mode,lead-panel,call-history,filters,firm-panel-route,views}.tsx`, `lib/admin-{nav,counts}.ts`.
  Bez nové migrace. Ověřeno: `tsc`, nový `cold-calls.test.ts` (21, PGlite), celá sada (2 známé pády: `ws-schema` díra po 161,
  nic dalšího), `npm run build`, dočasná stránka proti testovacímu Neonu na 390 a 1280 px (klávesnice, focus, panel, bez přetečení).
- **db** Migrace 165 aplikovaná na testovacím Neonu „ZakazIQ RD test" (souhlas Kryštofa; tabulky, práva `admin_app`, zdroj `cold`
  ověřené čtením). Produkce ne.

### 2026-12-04 (CC01 — model a import cold callingu, R-179)
- **feat** Sekce **Cold calling** v menu za Hovory: import seznamu firem ze CSV nebo z tabulky vložené z Excelu/Sheets
  (kódování UTF-8 i Windows-1250, oddělovač sám, odhad sloupců podle hlavičky i obsahu, ruční přiřazení), náhled
  „přibude N firem" s důvody přeskočení (bez telefonu, nečitelný, dvakrát v souboru, už v cold callingu / Hovorech /
  Kontaktech / u AI asistenta), zápis jednou dávkou. Soubory: `lib/admin/cold/{csv-parse,columns,import,lists}.ts`,
  `app/api/cold-calling/import/route.ts`, `components/admin/cold/import-wizard.tsx`, `app/dashboard/cold-calling/`,
  `lib/admin-nav.ts`, `lib/admin/meetings/service.ts` (zdroj `cold`), migrace 165 (aplikována: ne). DECISIONS #080.
  Ověřeno: `tsc`, testy `cold-csv-parse` (14) a `cold-import` (9, PGlite, routa 401/403/náhled/zápis), `npm run build`,
  dočasná stránka na 390 a 1280 px (bez přetečení, plochy ≥ 44 px, konzole bez chyb). Pamatování přiřazení sloupců
  pro příští import (plán oddíl 5) zatím není.
### 2026-12-04 (plán cold callingu, R-179)
- **decision** R-179: Cold calling jako samostatná sekce, do Hovorů jen warm a schůzka, import CSV a vložení z Excelu,
  jeden řádek na pokus o hovor, schůzka přes službu schůzek se zdrojem `cold`, model připravený na další obchodníky.
- **docs** Plán `docs/admin/COLDCALLING-PLAN.md` (dnešní stav, model, přechody stavů, import, výpočet každého čísla,
  volací režim, GDPR, rizika, otázky k rozvoji) a prompty CC01–CC06 v `new - area of zakaziq/prompty/cold-calling/`. Kód beze změny.
### 2026-12-03 (SC06 — panel schůzky z ostrého průchodu)
- **fix** Detail schůzky v kalendáři: host se už nejmenuje jako schůzka (starší události ukládaly do Hovorů název jako firmu
  a migrace 162 ho dala hostovi; takové jméno se nahradí e-mailem), čas se neukazuje dvakrát a název schůzky se neopakuje jako
  jméno kontaktu. Soubory: `lib/admin/meetings/service.ts` (`mapMeetingList`), `components/admin/meetings/meeting-panel.tsx`
  (`showWhen`), `components/SmartCalendar.tsx`, test `admin-schuzka-jmeno-hosta` (2). Přesun na jiný den („Jiný čas"), zpráva
  s Připojit se a novým odkazem na účast už v kódu byly (R-175, SC05). Ověřeno: `tsc`, celá sada (1 známý pád `ws-schema`).
  Bez migrace. Za přihlášením neověřeno.
- **chore** **Na produkci** 2026-12-03: rebase na `78bb8be`, push `78bb8be..b1c0c92` (souhlas Kryštofa), nasazení `dpl_BxUf…` Ready.
  Před pushem `tsc`, celá sada (1 známý pád `ws-schema`), `npm run build:check`. Veřejně `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni` 200,
  `/dashboard`, `/dashboard/calendar`, `/dashboard/schuzky` 307, `/schuzka/<nesmysl>` 404, bez běhových chyb.

### 2026-12-03 (SP07 — vzhled, přístupnost a drobnosti RD15)
- **db** Migrace 164 **aplikovaná na produkci** 2026-12-03 (souhlas Kryštofa; `scripts/apply-migration.js` s `DATABASE_URL_OWNER`,
  v `public.schema_migrations`). Ověřeno čtením: `ws.invoices.appointment_id`, index `invoices_appointment_issued_key`, trigger
  `money_adopt_visit` zapnutý, nová `money_issue`, `ws_app` smí `money_issue` i `money_pay`.
- **chore** **Na produkci** 2026-12-03: push `ec6c3fe..9ec67db` (souhlas Kryštofa), nasazení `dpl_9Ruu…` Ready. Veřejně `/`, `/login`,
  `/w/prihlaseni`, `/klient/prihlaseni` 200, `/dashboard` a `/w` 307, `/z/<nesmysl>` 404, 15 min bez běhových chyb. Za přihlášením neověřeno.
- **feat** Zpět po „Hotovo, zaplaceno" (B9): do dvou minut vrátí termín na potvrzený, smaže příjem z návštěvy a vrátí razítko nebo
  uplatněnou odměnu jedním příkazem; s fakturou za návštěvu nebo s pozdější změnou karty nevrátí nic. Poděkování a „odměna připravená"
  zákazníkovi čekají 60 s (`UNDO_DELAY_MS`) a Zpět je zruší; odejdou při další akci nebo ranním cronu jako odmítnutí poptávky (R-050).
  Soubory: `lib/ws/loyalty.ts` (`undoCompleteVisit`), `lib/ws/email/notify.ts` (`cancelVisitPaid`), `app/w/[business]/zakaznici/actions.ts`,
  `components/ws/customers/visit-payment.tsx`, testy `ws-loyalty` (+4), `ws-email` (+1). Bez migrace.
- **fix** Formulář faktury: chybějící jméno a adresa odběratele mají českou hlášku u pole místo bubliny prohlížeče (`noValidate`, focus
  do pole), e-mail odběratele celou šířkou, „Upravit dodavatele" otevře novou kartu a po návratu se údaje načtou znovu bez ztráty
  rozepsané faktury. Štítek „Nová poptávka" se nezalamuje. Na Dnes má přednost poptávka s nejbližším chtěným časem, který nepropadl,
  pak nejdéle čekající (`lib/ws/today.ts`, test `ws-today` +1). Měsíc na Fakturách má viditelný focus.
- **chore** Průchod klávesnicí (Playwright, účet `+rd15`, testovací Neon): 10 obrazovek bez prvku bez focusu nebo popisku, ⌘K drží
  focus a Escape zavírá, s `prefers-reduced-motion` žádná běžící animace, konzole bez chyb; `/z` na 390 a 1280 px bez přetečení.
  Ověřeno: `tsc`, celá sada 2772 prošlo (1 pád = známá mezera 161 z R-178), `npm run build:check`. Test s člověkem zbývá.
- **chore** Do `ws/spusteni-sp07` sloučená `ws/z10-vzhled` (faktura za návštěvu, migrace 164, souhlas Kryštofa 2026-12-01).

### 2026-12-03 (SC06 — jednotné schůzky na produkci, R-177)
- **db** Migrace 162 a 163 **aplikované na produkci** 2026-12-03 (souhlas Kryštofa; `scripts/apply-migration.js` s připojením
  vlastníka, v `public.schema_migrations`). Ověřeno čtením: 15 hostů = 15 schůzek s `invite_to` nebo telefonem, 9 tokenů účasti
  přeneseno, všech 45 připomínek má hosta, triggery účasti zapnuté, funkce `admin_consultation_{move,cancel,restore}` existují.
  `node scripts/admin-create-role.js` (heslo beze změny): `admin_app` smí do `meeting_guests` a spouštět funkce konzultací.
- **chore** **Na produkci** 2026-12-03: push `1c6ad0a..0a9bcca` (souhlas Kryštofa), nasazení `dpl_35ps…` Ready. Před pushem
  `tsc`, build a celá sada (2760 prošlo, 1 pád `ws-schema` kvůli díře po 161, kterou zaplní R-178). Veřejně: `/`, `/login`,
  `/w/prihlaseni`, `/klient/prihlaseni` 200, `/dashboard` a `/dashboard/schuzky` 307, `/schuzka/<nesmysl>` 404, odkaz na účast
  z už odeslané pozvánky dál 200 s „Potvrdit účast", cron bez klíče 401, spouštěč zapisuje `reminders_tick_at`, bez běhových chyb.
- **chore** Kolize čísla 161: R-178 (smazání nezaplacené faktury) si 161 nechává, faktura za návštěvu z `ws/z10-vzhled` je nově
  164 (`2d6328c`, rozhodl Kryštof 2026-12-03). Testovací Neon ji má v evidenci pod starým názvem `161_ws_faktura_za_navstevu.sql`.
### 2026-12-02 (SC05 — úklid starých cest schůzek, R-177)
- **refactor** Meet zakládá, posouvá a ruší jen služba `lib/admin/meetings/`. Smazané `lib/admin/lead-meeting.ts`, `scheduleCalendarMeeting`,
  `convertEventToMeeting`, `scheduleOutreachMeeting`, `undoMeetingSetup`, `createCalendarMeeting`, `scheduleMeeting` a `ensureMeet`; v `legacy.ts`
  zbyly pozvánky starých schůzek, „Schůzka domluvena" a nastavení. Google mimo službu jen `lib/admin/meetings/google.ts` (fronta, GDPR,
  konzultace bez hostů). `deleteLead` schůzku ruší `cancelMeeting`, Google sám nemaže; `updateCalendarEvent` posune schůzku i konzultaci
  přes `moveMeeting` (u schůzky i délku); `deleteCalendarEvent` a `deleteLead` mažou událost jen bez Meetu a rezervace. Hlídací test
  `lib/__tests__/admin-schuzky-guard.test.ts`. Bez migrace v repu.
- **feat** Dnes: „Nejbližší schůzky a hovory" bere schůzky ze služby (`meetingListQueries`, táž dávka, jedno kolo) s tlačítkem Připojit se
  (`components/admin/today/upcoming-list.tsx`); konzultace a hovor navázaný na schůzku nebo konzultaci se podruhé neukazují. Kalendář
  nekreslí kontakt z Hovorů spárovaný s událostí z druhé strany. Test konzultace + lead + událost = jeden řádek.
- **docs** `docs/admin/AGENTS-ADMIN.md` (Schůzky s Google Meet, e-mail z Hovorů, R-137), `memory/index.md` (řádek Schůzky), plán oddíl 11.
- **chore** Ověřeno: `tsc`, `npm run build` (plný), celá sada 2760 prošlo, 1 pád `ws-schema` (chybí 161 z `main`, mimo SC05). Řádek Dnes
  na dočasné stránce se smyšlenými daty 390 a 1280 px (bez přetečení, plochy ≥ 44 px, konzole čistá). Kalendář a Schůzky za přihlášením ne.

### 2026-12-01 (SC04 — konzultace posune a zruší admin z kalendáře, R-177)
- **feat** Kalendář adminu: karta konzultace z prostoru nese svou zrcadlovou událost (párování podle `consultation_slot_id`,
  bez migrace 105 podle zakázky a času) a v detailu má Posunout (o 15/30 min, hodinu, jiný čas), „Zrušit konzultaci",
  „Dát klientovi vědět", připomínky a účast jako ostatní schůzky. Konzultace telefonem bez Meetu se ruší službou
  (dřív by zmizela jen událost a rezervace u klienta zůstala), „Zpět" vrátí i rezervaci. Soubory: `lib/admin/calendar.ts`,
  `components/SmartCalendar.tsx` (`meetingMetaOf`), `components/admin/meeting-reschedule.tsx`, `app/calendar-actions.ts`,
  3 nové testy v `admin-schuzky-konzultace`. Bez migrace. Ověřeno: `tsc`, celá sada 2760 prošlo (1 pád číslování migrací:
  161 je zatím jen v `main`), `build:check`, detail na dočasné stránce 390 a 1280 px. Za přihlášením neověřeno.

### 2026-12-01 (SC03 — sekce Schůzky a panel schůzky všude, R-177)
- **chore** `admin/schuzky-jedna-karta` (`ac38491`, jedna karta „Shrnutí pro klienta") sloučená do `admin/schuzky-jednotne`
  **bez změny kódu** (`git merge -s ours`): totéž už dělá R-170 v `main` (na produkci) a obě verze si odporovaly (samostatný
  koncept `clientDraft` proti jedinému shrnutí). Rozhodl Kryštof 2026-12-01. Pak sloučené SC04 (`admin/schuzky-konzultace`, `91cf25a`).
- **feat** Panel schůzky `components/admin/meetings/meeting-panel.tsx` (Připojit se, hosté s účastí a pozvánkou, Přidat kontakt,
  Odebrat a Poslat znovu se Zpět, Posunout a Zrušit, zakázka, kontakt, nahrávka) v detailu kalendáře (i Dnes, Hovory), v Hovorech,
  na kartě kontaktu (sekce Schůzky) a u firmy v AI asistentovi. Akce `getMeetingPanel`, `addMeetingGuest`, `undoAddMeetingGuest`,
  `removeMeetingGuest`, `restoreMeetingGuest`, `resendGuestInviteAction`, `assignRecordingToMeeting`, `recordingSuggestions`
  (`app/meeting-actions.ts`, Zod, `requireAuth`). Sekce Schůzky `?pohled=nadchazejici|kalendar|probehle`
  (`app/dashboard/schuzky/page.tsx`, `SmartCalendar meetingsOnly`, `components/admin/meetings/{meeting-list,recording-meeting}.tsx`).
  `listMeetings` umí zakázku, jednu událost, pořadí a nahrávky jedním kolem; `lib/admin/meetings/{recordings,group}.ts`. Bez migrace.
- **chore** Ověřeno: `npx tsc --noEmit`, nový test `admin-schuzky-sekce` (10), testy schůzek, Voice, KP21 a `components` (274),
  vzhled na dočasné stránce s vymyšlenými daty 390/768/1280/1440 px (bez přetečení po opravě mřížky Proběhlých a lišty
  kalendáře, plochy ≥ 44 px, focus v panelu, Escape zavírá, konzole bez chyb; stránka smazaná). Za přihlášením a se
  skutečnými daty neověřeno.
### 2026-12-01 (SC04 — konzultace z klientského prostoru jako schůzka, R-177)
- **feat** Rezervace konzultace s Meetem (`/klient` i `/p`) převede zrcadlovou událost službou (`convertToMeeting`, `source = 'prostor'`):
  host (člen prostoru, u `/p` jen e-mail zakázky), pozvánka `consultationInvite` s `.ics` a odkazem na účast, připomínky
  z `meeting_reminders`. Staré potvrzení zůstává pro kanály bez Meetu, nepovedený Meet a databázi bez 162. Soubory:
  `lib/admin/consultations.ts`, `lib/admin/consultation-email.ts`.
- **feat** Admin konzultaci posune (`moveMeeting` → `admin_consultation_move`, bez lhůty 24 h, kolize hlídá DB) a zruší
  (`cancelMeeting` → `admin_consultation_cancel`, zápis do limitů klienta, kontakt v Hovorech zůstává); klient dostane zprávu
  a změnu vidí v `/klient`. „Zpět" (`restoreMeeting`) vrátí rezervaci ze snímku v databázi (DECISIONS #079). Zrušení klientem
  kontakt v Hovorech nemaže (D-S6), rezervace použije otevřený kontakt zakázky a typ `meeting` (D-S8). Soubory:
  `lib/admin/meetings/{service,consultation,index}.ts`, migrace 163 (aplikována: ne).
- **feat** Bez dvojích zpráv: `upcoming-reminders.ts` přeskočí konzultaci s hosty; konzultace z doby před SC04 převezme minutový
  spouštěč (`adoptLegacyConsultations`, co poslal starý systém se přeskočí) a uklidí snímky starší hodiny. Soubor
  `app/api/cron/meeting-reminders/route.ts`.
- **chore** Test `lib/__tests__/admin-schuzky-konzultace.test.ts` (11). Ověřeno: `tsc`, celá sada 2756 prošlo, 2 pády mimo SC04
  (`ws-schema` mezera na 161 rezervované na `main`, `sql-guard` časový limit PGlite, samostatně 12/12). V prohlížeči neověřeno.
### 2026-12-01 (SC02 — jeden formulář schůzky všude, R-177)
- **feat** `MeetingForm` / `MeetingDialog` (`components/admin/meetings/`): víc kontaktů s našeptávačem i novým kontaktem, den, čas,
  délka 15 min – 12 h, poznámka, zakázka, pozvánka, připomínky, jedna akce „Domluvit schůzku", toast se Zpět 15 s. Server action
  `domluvitSchuzku` → `scheduleFromContext` (`lib/admin/meetings/entry.ts`), všechny cesty zapisují `source`. Vstupy: Kalendář (nová
  schůzka), Hovory, karta kontaktu, Poptávky (termín z objednávky se převede, `finishWebLeadMeeting`, Zpět = revert), AI asistent
  (firma převzatá, Zpět nechá kontakt v Hovorech), okno Poslat e-mail (D-S4: šablona Schůzka otevře formulář, `sendLeadEmail` ji odmítne).
  Služba: `createMeeting` umí daný `leadId`, `outreachLeadId`, `keepLeadOnUndo`, `leadNote`; `convertToMeeting` `source` a `override`.
- **fix** Hovory: `updateLead` posouvá schůzku `moveMeeting` (zpráva klientovi jen na přání, Zpět v oznámení), `deleteLead` ji ruší
  `cancelMeeting` a bez souhlasu klientovi nic nepošle (dřív zpráva natvrdo, resp. nic). Výpis Hovorů nese `meeting_starts_at`.
- **chore** Ověřeno: `tsc`, celá sada (2745 prošlo; padá jen `ws-schema` kvůli chybějící 161 z jiné větve), `npm run build`, formulář
  na dočasné stránce 390 a 1280 px (bez přetečení, plochy ≥ 44 px, fokus v poli kontaktů). Bez migrace. AUDIT-LOG 2026-12-01.

### 2026-12-01 (SC01 — model a služba schůzek, R-177)
- **feat** Schůzka s víc hosty a jedna služba `lib/admin/meetings/` (`service.ts`: `createMeeting`, `convertToMeeting`, `undoMeeting`,
  `moveMeeting`, `cancelMeeting` + `restoreMeeting`, `addGuest`, `removeGuest` + `restoreGuest`, `resendInvite`, `listMeetings`;
  `guests.ts`, `schema.ts`, staré cesty v `legacy.ts`, `lib/admin/meetings.ts` jen přesměruje). Pozvánka každému hostovi frontou
  `admin_deferred` (`meeting_invite`, 15 s Zpět), připomínky a zpráva o změně na hosta, token účasti na hosta, zvonek „Nepotvrdil: Jana, Petr".
  Kalendář jede přes službu (založení, převod, Zpět, přesun, zrušení, obnova, Poslat znovu); na DB bez 162 po staru. Okno beze změny vzhledu.
- **fix** D-S6: zrušení schůzky v kalendáři už nemaže kontakt v Hovorech, příští akce „Domluvit nový termín"; Zpět ho znovu napojí.
  Obyčejná událost bez Meetu se maže s kontaktem dál.
- **fix** Zábor připomínky (`processDueReminders`) přes `WITH pick AS MATERIALIZED … LIMIT 1`: v PGlite se zprávy se stejným časem
  (e-mail + SMS, víc hostů) zamkly naráz a zbytek uvízl ve `sending`. Na Neonu neprokázané, oprava platí pro obě.
- **db** Migrace 162 `162_schuzky_hoste.sql` (aplikována: testovací Neon 2026-12-01 i se 157–159, produkce ne; číslo 161 má
  `161_ws_faktura_za_navstevu.sql` z `ws/z10-vzhled`, proto 162): `meeting_guests`, `calendar_events.source/contact_id/lead_before`,
  kopie dnešních schůzek do hostů s přeneseným tokenem, `meeting_reminders.guest_id` + nové unikáty, `voice_meetings.calendar_event_id`,
  triggery účasti hostů, druh `meeting_invite`. Testy `lib/__tests__/admin-schuzky-jednotne.test.ts` (18, migrace 2×). DECISIONS #078.
- **chore** Ověřeno: `tsc`, celá sada (2731 prošlo, mimo časový limit PGlite v `sql-guard`), `npm run build`. V prohlížeči ne.
### 2026-12-01 (zrušit a smazat nezaplacenou fakturu, R-178)
- **feat** Detail vystavené faktury: „Storno" přejmenované na **Zrušit fakturu**, u nezaplacené (i zrušené) nové **Smazat fakturu**
  s potvrzením (u odeslané upozorní, že klientovi už odešla). Poslední neodeslané číslo roku se vrátí do řady, jinak zůstane vynechané.
  Soubory: `components/admin/invoices/issued-actions.tsx`, `app/dashboard/finance/invoice-actions.ts` (`deleteIssuedInvoice`, `deleteInvoice`
  posílá vystavené stejnou cestou), migrace 161 (aplikována: ne), test `admin-faktura-storno-a-mazani` (9). Ověřeno: `tsc`, testy faktur 192 prošlo.
  Za přihlášením neověřeno.
### 2026-12-01 (plán jednotných schůzek, R-177)
- **decision** R-177: jedna schůzka s Meetem všude, víc hostů, jedna služba, e-mailová šablona a konzultace stejnou cestou,
  zrušení nemaže lead, sekce Schůzky = nadcházející + kalendář + proběhlé. Mění R-132.
- **docs** Plán `docs/admin/SCHUZKY-PLAN.md` (dnešní stav šesti cest se soubory, cílový model, služba, rozhraní, migrace,
  rizika, stav) a prompty sezení SC01–SC06 v `new - area of zakaziq/prompty/schuzky/`. Kód beze změny.
### 2026-12-01 (poptávka → kontakt, Hovory, schůzka, R-176)
- **feat** Každá poptávka z webu (formulář i objednávka) hned po příjmu založí nebo najde kontakt s telefonem a e-mailem
  a naváže ho na poptávku (`linkWebLeadContact` v `after()`), dřív jen poptávka s webem firmy. Karta poptávky má „Do Hovorů"
  (den a čas, hovor pak i v kalendáři) a „Naplánovat schůzku" (okno kalendáře předvyplněné, Meet zapnutý; termín z objednávky
  se upraví, nezakládá druhý). Poptávka se přesune: smaže se a její text jde do poznámky řádku v Hovorech. Soubory:
  `lib/admin/web-lead-handoff.ts`, `app/web-lead-actions.ts`, `lib/web-leads.ts`, `components/LeadCard.tsx`,
  `components/AdminEventModal.tsx` (`prefill`, `onSaved`), test `lib/__tests__/poptavka-do-hovoru.test.ts` (8). Bez migrace.
  Ověřeno: `tsc`, celá sada 2724 prošlo, `npm run build:check`. Za přihlášením a s Google Meet neověřeno.
- **chore** **Na produkci** 2026-12-01 (`4007d9b`, `dpl_92Yd…` Ready, souhlas Kryštofa): `/`, `/login`, `/w/prihlaseni` 200,
  `/dashboard/poptavky` 307, příjem poptávky bez klíče 401, 15 min bez běhových chyb.
### 2026-12-01 (faktura za návštěvu, dvojí příjem)
- **fix** Návštěva zaplacená přes „Hotovo, zaplaceno" a faktura za ni už nezapíšou příjem dvakrát (nález z toku RD15; ochrana
  z 080/088 platila jen přes zakázku, salony zakázky nemají). Faktura nese `appointment_id`; formulář z karty zákaznice předvybere
  poslední hotovou návštěvu bez faktury a převezme položku i zaplacenou částku; se stejnou částkou je faktura rovnou zaplacená
  (převzatá platba), opačné pořadí sloučí trigger, jiná částka skončí českou hláškou. Souhlas Kryštofa 2026-12-01. Soubory:
  migrace 164, původně 161, přečíslovaná 2026-12-03 kvůli kolizi s R-178 (aplikována: test 2026-12-01 pod názvem 161_ws_faktura_za_navstevu.sql; produkce 2026-12-03 v SP07), `lib/ws/money/{data,schema}.ts`, `components/ws/money/{invoice-form,page}.tsx`,
  `app/w/[business]/{faktury,zakaznici}/actions.ts`, testy `ws-money` (+6). Ověřeno: `tsc`, celá sada 2722 prošlo, tok v prohlížeči
  proti testovacímu Neonu (faktura 2026-000003 zaplacená, jeden příjem, útrata 650 Kč).

### 2026-12-01 (Z10 — RD15 tok poptávka → faktura)
- **fix** Panel faktury ve Workspace ukazuje stav (Čeká na platbu · splatnost, Po splatnosti, Zaplacená, Stornovaná) — dřív jen
  číslo, jméno a částku. Výběr „Hotová zakázka" ve formuláři faktury jen tehdy, když je hotová nezafakturovaná zakázka (salony Zakázky
  nemají, R-168). Soubory: `components/ws/money/{page,invoice-form}.tsx`. Bez migrace.
- **chore** RD15 přihlášený tok na dev serveru proti testovacímu Neonu (účet `+rd15`): poptávka z `/r` na 390 px → potvrzení → přesun
  na dnešek se Zpět → Hotovo, zaplaceno → razítko 1 z 5 → faktura z karty zákaznice → PDF okem (1 strana, QR) → platba se Zpět; akce
  0,4–0,9 s. Na testovacím Neonu doplněný údaj o zápisu fiktivního dodavatele a vznikla zkušební zákaznice, poptávka, návštěva a faktura
  2026-000002. Nálezy v Otevřených problémech (dvojí příjem). Ověřeno: `tsc`, `ws-money` 36 prošlo, panel na 390 a 1280 px bez přetečení.

### 2026-12-01 (oprava faktury 2026002 padala na „číslo už v evidenci je")
- **fix** Řada faktur přeskočí čísla, která už nese jiná vystavená faktura. Další číslo se počítalo jen z počítadla
  a `MAX(number_seq)`, takže nahrané PDF 2026003 (archiv, `number_seq` NULL, vloženo 2026-11-30) řada neviděla,
  vystavila 2026003 znovu a narazila na `invoices_number_issued_key` (23505). Oprava je jen v DB funkci
  `admin_invoice_issue`, kód beze změny. Soubory: migrace 160 (aplikována: produkce 2026-12-01 přes Neon MCP na souhlas Kryštofa, v `schema_migrations`; ověřeno čtením: nové tělo funkce, `admin_app` ji smí volat; testovací Neon ne),
  test `lib/__tests__/admin-faktura-oprava.test.ts` (nahrané PDF s dalším číslem → oprava dostane číslo za ním).
  Ověřeno: oba testy fakturace 50/50. Opravená 2026002 dostane číslo 2026004.

### 2026-12-01 (výpis faktur otevíral vždy poslední řádek)
- **fix** Klik kamkoli do výpisu faktur otevřel vždy poslední řádek (202304, Křivánek) a při najetí svítil jen on. Odkaz
  řádku byl přes `::after` roztažený na `<tr class="relative">`; Kryštofův prohlížeč to nebere jako ohraničení, takže odkaz
  posledního řádku ležel přes celou tabulku (v Chromu u agenta se to neprojevilo). První pokus (`67941ee`, `relative` na `<td>`)
  u Kryštofa nepomohl. Teď tabulka roztažený odkaz nemá: klik na řádek obslouží `RowLinksBody` (`components/admin/row-links.tsx`,
  `tr[data-href]`, klik na tlačítko/odkaz/pole se ignoruje, ⌘/Ctrl otevře novou kartu), v titulku zůstává obyčejný odkaz pro
  klávesnici. Karty na telefonu beze změny. Platí pro všechny výpisy přes `DataTable`. Ověřeno: `tsc`, testy `components/admin`,
  skutečné kliky na dočasné stránce v Chromu (každý řádek svůj detail, tlačítko neotevírá, hover jen pod myší). U Kryštofa ověřit.

### 2026-12-01 (Z10 — RD15 Workspace)
- **chore** **Na produkci** 2026-12-01: Z10 (landing `4f26c59` a RD15 `91f706c`) po rebase na R-175 pushnuté na `main` `5644174..91f706c` (souhlas Kryštofa), nasazení `dpl_9Tp6…` Ready. Před pushem `tsc`, celá sada 2715 prošlo, `npm run build`. Veřejně: `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni`, `/podminky`, `/ochrana-udaju`, `robots.txt`, `sitemap.xml` 200, `/dashboard` a `/w` 307, nový titulek a obrázek pro sdílení 200, bez běhových chyb. Lighthouse a přihlášený Workspace na produkci nikdo neviděl.
- **fix** RD15 přihlášený vizuální průchod (Z10): 25 obrazovek Workspace (Dnes, Poptávky, Kalendář, Zákazníci, Peníze se záložkami, Návody, Nastavení se 14 částmi, Účet, `/r`) na 390/768/1280/1440 px světle i tmavě, automaticky + snímky; bez přetečení a nálezu kontrastu. Opraveno: písmo 11 → 12 px ve 20 souborech `components/ws` (spodní lišta, štítky skupin, kalendář, nová poptávka, návody, onboarding), tlačítka a odkazy kontaktu u zákazníka 36 → 44 px (`customer-contact-actions.tsx`, `quick-booking.tsx`, `booking-form.tsx`, `web-integration.tsx`), seznam zákazníků na 1280/1440 px (panel Komu napsat vedle až od 1536 px, užší pevné sloupce, telefon se zkrátí, odkaz jména 44 px). Bez migrace v repu.
- **db** Testovací Neon (`ZakazIQ RD test`): migrace 141 a 147 aplikované (souhlas Kryštofa), majitel `testovaci-salon` napojený na nového uživatele Supabase `+rd15` (viz Otevřené problémy). Produkce beze změny.
- **chore** Ověřeno: `tsc`, celá sada 2 699 prošlo, 2 nestabilní mimo změnu (`sql-guard` časový limit PGlite, `kp20` náhodné UUID; samostatně 28/28). Test s člověkem připravený v `docs/workspace/REDESIGN-APP-PLAN.md`.

### 2026-12-01 (Z10 — landing)
- **feat** Landing podle auditu R-078 a cílovky R-168 (Z10): Jak to funguje pod 1024 px jako přepínač čtyř kroků nad jednou scénou (na 390 px 2 199 → 1 014 px, celá stránka 18 121 → ~17 100 px), od 1024 px přichycený příběh beze změny; pryč modrá záře v hero, plovoucí pilulka se stínem (přichycená lišta je plný pruh), tenký rámeček navigace a ozdobné čáry (příběh v hero, Funkce, výzva pod funkcemi, ceník, patička). Písmo z 21 velikostí na škálu 13 · 15 · 17 · 20 · 26 · 36 · 56 · 88 (nadpisy dál přes `AccentHeading`), nic pod 13 px, základ 17 px na kořeni landing. Texty na rezervace pro salony: H1 „Každá rezervace na svém místě.", perex, kroky, patička, ceník, SEO titulek, OG obrázek, brief; ukázky Poptávek a Zakázek bez řemesel. Hlídací test `components/marketing/__tests__/landing-vzhled.test.ts`. Soubory: `components/marketing/*`, `app/(marketing)/{layout,opengraph-image}.tsx`, `docs/landing/PROJECT-BRIEF.md`. Bez migrace.
- **chore** Ověřeno: `tsc`, testy landing (12), snímky 390 a 1440 px, vlastní měření kontrastu bez nálezu, dotykové plochy ≥ 44 px (kromě odkazů v textu). Lighthouse neběžel. Bezpečnost beze změny (jen vzhled a texty, CSP nedotčená).

### 2026-12-01 (přesun a zrušení schůzky, R-175)
- **chore** Kryštof 2026-12-01 vyzkoušel přesun a zrušení schůzky na produkci: „funguje". Otevřený problém uzavřený.
- **chore** **Na produkci** 2026-12-01: push `b567bf4..b444231` (souhlas Kryštofa), nasazení `dpl_FwXj…` Ready. Veřejně: `/`, `/login`,
  `/w/prihlaseni`, `/klient/prihlaseni` 200, `/dashboard` a `/dashboard/calendar` 307, cron bez klíče 401, bez běhových chyb.
  Za přihlášením nikdo neviděl.
- **feat** Detail události v kalendáři: Posunout „o 15 min / o 30 min / o hodinu / Jiný čas" jedním kliknutím, „Zrušit schůzku"
  a „Dát klientovi vědět e-mailem a SMS"; zpráva o přesunu i zrušení čeká 15 s na „Zpět", zrušení přikládá `.ics` s `METHOD:CANCEL`.
  Soubory: `components/admin/meeting-reschedule.tsx`, `components/SmartCalendar.tsx`, `app/calendar-actions.ts` (`moveCalendarEvent`,
  `undoMoveCalendarEvent`, `deleteCalendarEvent` s `notifyClient`), `lib/admin/{meeting-reminders,meeting-email,meeting-ics,meetings,deferred,deferred-jobs}.ts`,
  migrace 159 (aplikována: produkce 2026-12-01 běhounem s připojením vlastníka, v `schema_migrations`; ověřeno čtením: omezení
  `admin_deferred_kind_check` povoluje `meeting_cancel_notice`, `admin_app` smí vkládat; testovací Neon ne).
  Ověřeno: `tsc`, nový `admin-schuzka-presun.test.ts` (14), celá sada 2712 prošlo, `npm run build`,
  panel na dočasné stránce 390 px. Za přihlášením a se skutečným Googlem, Resendem a Odorikem neověřeno. DECISIONS #077.

### 2026-12-01 (Z5, Z6, Z7)
- **chore** **Na produkci** 2026-12-01: Z4–Z7 jedním pushem `f81c18e..69984ce` (souhlas Kryštofa), nasazení `dpl_EwZo…` Ready.
  Veřejně: `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni` 200, `/dashboard` 307, `/schuzka/<nesmysl>` a `/p/<nesmysl>` 404
  s `noindex`, crony bez klíče 401; minutový spouštěč zapisuje `reminders_tick_at`, 30 min bez běhových chyb. Za přihlášením nikdo neviděl.
- **db** Migrace 157 a 158 **aplikované na produkci** 2026-12-01 (souhlas Kryštofa; `scripts/apply-migration.js` s připojením vlastníka,
  v `public.schema_migrations`, otisky sedí na soubory). Ověřeno čtením: 5 sloupců `attendance*`, trigger zapnutý, 9 budoucích
  schůzek s Meetem dostalo token, `admin_deferred` prázdná a `admin_app` do ní smí. Testovací Neon ne.
- **feat** Potvrzení účasti na schůzce (Z7, R-174): veřejná stránka `/schuzka/[token]`, odkaz v pozvánce, zprávě o přesunu a připomínce den předem, značka v kalendáři, zvonek `meeting_attendance`. Soubory: `lib/admin/{attendance,attendance-mark}.ts`, `app/schuzka/[token]/`, `components/meeting/meeting-attendance.tsx`, `lib/admin/{meeting-email,meeting-reminders,meetings,calendar}.ts`, `components/SmartCalendar.tsx`, cron `meeting-reminders`, migrace 157 (aplikována: produkce 2026-12-01). DECISIONS #075.
- **fix** Odklad kvůli „Zpět" přes frontu `admin_deferred` (Z6, audit K1): zpráva o zakázce, dotazník, koncept faktury, nízká známka, hotová etapa, pozvánka do prostoru a smazání schůzky v Googlu se nejdřív zapíšou, doručí je `after()` nebo minutový spouštěč; 3 pokusy, pak upozornění `deferred_failed`. Soubory: `lib/admin/{deferred,deferred-jobs,project-email}.ts`, akce v `app/`, crony, hlídací test `admin-odklad-guard`, migrace 158 (aplikována: produkce 2026-12-01). DECISIONS #076.
- **fix** Z5 podle R-171: C1/C2 — „Zaplaceno" jedním klikem nastaví i Peníze dorazily a zapíše doplatek, „Zpět" vrátí obojí, odškrtnutí ve formuláři doplatek smaže (`app/actions.ts`, `remainderIncomeQuery`); D1/D2 — asistent mění e-mail a telefon kontaktu, zakázky a termínu a „zapamatuj si" až po klepnutí (`lib/ai/action-policy.ts`, DECISIONS #032, #034, #051 doplněné); E2 — přesun v Hovorech srovná schůzku s Meetem jako kalendář, konzultaci z prostoru v Hovorech přesunout nejde (`app/calls-actions.ts`); E5 — připomínky konzultací a hovorů každou minutu s okny 20–24 h a 30 min – 2 h, neodeslané se zkusí znovu (`lib/admin/upcoming-reminders.ts`); J4 — pošta adminu jen přes Resend, Gmail SMTP a `nodemailer` pryč (`lib/email.ts`, `.env.example`, reference). Bez migrace.
- **chore** Ověřeno: `npx tsc --noEmit`, nové testy `admin-ucast-schuzka` (12), `admin-fronta-odkladu` (16), `admin-odklad-guard` (3), `admin-pripominky-konzultace` (4), rozšířené `admin-zalohy`, `admin-propojeni`, `ai-executory`; celá sada zelená (pod zátěží stroje časové limity, samostatně prošly); `npm run build`; stránka `/schuzka` na 390 a 1280 px. Za přihlášením, s Resendem, Googlem a na produkci neověřeno.
- **docs** I2 (R-171, R6): rozhodnutí z `memory.md` do `memory/rozhodnuti.md` (mimo import), v paměti rejstřík; changelog do 2026-11-30
  a dlouhé záhlaví do `archiv/2026-11.md`; `memory.md` 4541 → ~950 řádků. Upravené `pravidla.md`, `index.md`, `AGENTS.md`, reference, skill `zakaziq-memory`.
- **chore** Z4 (`fix/audit-z4`, 52bbda7) sloučené do `fix/audit-z5`; `nodemailer` a `@types/nodemailer` z `package.json` pryč. Celá sada 2697 prošlo,
  1 časový limit pod zátěží (`sql-guard` PGlite, samostatně 12/12), `tsc` čisté.

### 2026-12-01 (Z4 — audit bez rozhodnutí)
- **fix** G3: `updateProject` zapisuje zakázku, datum platby, linii příjmů, zálohu a doplatek jednou dávkou
  `adminDb.batch` (na Neonu transakce), příjmy `INSERT … SELECT … WHERE NOT EXISTS` + `ON CONFLICT DO NOTHING`.
  Když spadne zápis příjmu, zakázka se neuloží (test). Soubory: `app/actions.ts`, testy `admin-zalohy`, `admin-after-emails`.
- **fix** K2 (malá část): `lib/portal/{money,overview}.ts` už nepolykají `42501` — chybějící GRANT pro `portal_app`
  se ukáže chybou, ne prázdnými penězi. Zbylých 56 pojistek pro migrace zůstává.
- **perf** G2: záložka Přehled detailu zakázky jedním požadavkem (dřív přes deset ve třech vlnách). Loadery prostoru,
  etap, služeb, poptávek z webu, obrázků, dokumentů, špendlíků, paměti a předávacího dokumentu mají i podobu části
  dávky (`lib/admin/batch-parts.ts`), skládá je `lib/admin/project-overview.ts`; kontakt pro paměť jde v první dávce
  stránky. Strop v `admin-db-rounds.test.ts`. `MemoryCard` bere data z dávky (prop `data`), karta kontaktu čte jako dřív.
- **fix** H2: jeden `formatMoney` v `lib/money-currency.ts` (celé částky bez haléřů, jinak dvě místa) pro seznam
  i detail faktury, formuláře faktur, archiv a klientský prostor; Workspace `normalizePhone` bere „0777 123 456".
  Dnes a Finance teď u necelých částek ukazují haléře. Test `format-sjednoceni`.
- **fix** F5: server actions mají strop těla 1 MB (dřív 5 MB pro všechny včetně veřejných, audit #28). PDF faktur
  chodí přes `POST /api/invoices/archiv`, `POST /api/projects/nova` (`createProjectRecord`) a Workspace
  `POST /api/ws/[business]/faktury/prijata`. Test `pdf-upload-routes`. Nahrání faktury v prohlížeči neověřené.
- **chore** J2, J3: z `.npmrc` pryč `legacy-peer-deps` (upřesňuje R-056), `npm ci` bez ERESOLVE, `npm audit` 0;
  `BookingModal` (rezervace na `/p`) bez `react-hook-form` a `@hookform/resolvers`. Rezervaci ručně nikdo nezkusil.
- **refactor** K3: čtecí funkce `get*` ze souborů `'use server'` (faktury, finance, náklady, startup, osobní projekty,
  daňové novinky, přehled podnikání, poznámky) přesunuté do `lib/admin/*-queries.ts`; v akcích zůstaly zápisy a čtení,
  která volá prohlížeč (`getProjectIssueDraft`, `getMeetingReadiness`, `getMeetingStatus`, `getLeadNotes`,
  `listClientSpaceProjects`, `loadCalendarMonth`).
- **chore** Větev `fix/audit-z4` (worktree `.claude/worktrees/audit-z4`), bez migrace, bez nové env. Z5–Z7 dělá souběžně
  sezení zakaziq-78. AUDIT-LOG 2026-12-01.

*Starší dny (2026-11-30 a dřív): `archiv/2026-11.md`, `archiv/2026-10.md`, `archiv/2026-06-az-09.md`.*
