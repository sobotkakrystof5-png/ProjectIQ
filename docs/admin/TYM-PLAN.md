# Tým — prostor pro lidi, kteří dělají weby pro VIZEON (R-214)

> Plán oblasti v jednom dokumentu: rozhodnutí, přístup a data, co uvidí člověk z týmu, co uvidí Kryštof, sezení TM01–TM10
> se startovacími prompty, rizika a stav. Rozhodnutí v plném znění: `memory/rozhodnuti.md` → R-214. Stav sezení: oddíl 11.
> Dohodnuto s Kryštofem 2026-12-23.

## 1. Proč

Kryštof bude mít zaměstnance a spolupracovníky, kteří za něj dělají weby a starají se o klienty. Dnes je celý systém jen pro
jednoho admina (R-001): kdo není `ADMIN_EMAIL`, do adminu nesmí, a klientský prostor je jen pro klienty. Chybí:

1. **prostor pro člověka z týmu**: jeho zakázky, úkoly, zprávy s klienty, kalendář, schůzky, hovory, novinky a vlastní přehled,
   kolik zakázek pro VIZEON udělal a v jakém jsou stavu,
2. **komunikace s klientem jménem**: klient v chatu vidí, kdo píše (Kryštof, nebo člověk z týmu), jako ve WhatsAppu,
3. **úkoly od Kryštofa**: zadá úkol s termínem, člověk si ho naplánuje, udělá a odevzdá s podklady, Kryštof schválí nebo vrátí,
4. **evidence práce**: člověk popíše, co udělal, jak a kde. Kryštof to vidí ve svém přehledu a v nové sekci adminu **Tým**,
   průběžně, bez načítání stránky.

Admin zůstává Kryštofův. Člověk z týmu do něj nevidí a nic v něm nemění; všechno, co udělá, Kryštof v adminu jen vidí.

## 2. Rozhodnutí

Potvrzená 2026-12-23:

| # | Rozhodnutí |
|---|---|
| D-T1 | Samostatný prostor **ZakazIQ Tým** na `/tym`, oddělený od adminu i od `/klient`. Admin se nemění, přibude v něm sekce Tým. |
| D-T2 | Člověk z týmu vidí zakázku (zadání, etapy, Proces, podklady, obrázky, dokumenty bez faktur), chat a telefon s e-mailem klienta. **Peníze nevidí**: cenu, zálohy, faktury, platby, nabídku s cenou. |
| D-T3 | Klientovi **píše rovnou** (Kryštof vše vidí živě a může se zapojit). **Hotová práce ke schválení** jde nejdřív Kryštofovi, ke klientovi až po jeho klepnutí. |
| D-T4 | Změny na webu **popisuje člověk sám**: co udělal, jak, kde (stránka, část webu, odkaz), případně obrázek. Každý zápis se uloží a Kryštof ho vidí ve svém přehledu i v sekci Tým. GitHub ani Claude Code se nenapojují. |
| D-T5 | Odměna bude **vždy procentem**, teď se neřeší. Model na ni jen nechá místo (oddíl 10). |
| D-T6 | **Hovory** = hovory s klienty přidělených zakázek (kdy, s kým, co se domluvilo, další krok). Prodej (poptávky, cold calling) člověk z týmu nedělá. |
| D-T7 | Konzultace a schůzky s klientem zakládá člověk **ze svého Google účtu** (vlastní Meet). Kryštof je vidí v systému. |
| D-T8 | Na zakázce je **vždy jen jeden** člověk z týmu (vedle Kryštofa). Přeřazení na jiného člověka jde, historie zůstane. |
| D-T9 | Kryštof pošle **pozvánku e-mailem**. Člověk vidí **jen klienty a zakázky, které má na starost**. |

Potvrzená v TM01 2026-12-23 (výchozí návrhy agenta, Kryštof je přijal všechny):

| # | Návrh |
|---|---|
| D-T10 | Druhý faktor (ověřovací aplikace v telefonu) **povinně** při prvním přihlášení, stejně jako u adminu (R-105). Člověk z týmu vidí osobní údaje klientů. |
| D-T11 | Odebrání zakázky nebo vypnutí člověka **okamžitě** ukončí přístup k datům klienta (i v otevřeném okně při dalším kliknutí). Jeho zápisy, úkoly a zprávy zůstanou a Kryštof je dál vidí. |
| D-T12 | Klient u zprávy vidí **jméno a fotku** člověka a „VIZEON“. Osobní telefon člověka jen, když ho člověk sám vyplní v Profilu. Kryštofův kontakt v prostoru zůstává (KP18). |
| D-T13 | Google (D-T7): přihlášení k Googlu je dnes **Internal** pod organizací vizeon.cz, takže vlastní Meet půjde jen s účtem **@vizeon.cz** (placené místo v Google Workspace). Druhá cesta: přepnout aplikaci na External, pak Google ukáže „neověřená aplikace“ a pustí nejvýš 100 lidí. Rozhodnuto: účet @vizeon.cz pro každého. |
| D-T14 | Když si klient u přidělené zakázky v `/klient` domluví konzultaci, jde do **volna člověka z týmu** (vlastní Volno pro klienty). Bez volna člověka zůstává Kryštofovo. |
| D-T15 | Úkol jde zadat i **mimo zakázku** (např. „připrav šablonu sekce Reference“). |
| D-T16 | Před první pozvánkou podepíše člověk **NDA** přes Smlouvy (R-205). Systém to nevynucuje, sekce Tým jen připomene, když NDA u člověka chybí. |

## 3. Co už existuje a převezme se

| Co | Kde | Jak se rozšíří |
|---|---|---|
| Chat s klientem, jméno pisatele u zprávy | `portal.messages.author`, `author_name` (migrace 124), `lib/portal/chat.ts`, admin › Zprávy | nový pisatel `team` s vazbou na člověka; klient i Kryštof vidí jméno |
| Proces: položky, stavy, Sedí / Ještě upravit | `portal.work_items` (150), `lib/process/` | nový stav „čeká na Kryštofa“ před odesláním klientovi (D-T3) |
| Stopky a výkaz času | `work_time_entries` (151), `lib/process/time.ts` | sloupec `team_member_id` (prázdný = Kryštof) |
| Etapy zakázky s termíny | `lib/admin/phases.ts` (R-124) | harmonogram v `/tym` |
| Schůzky s Google Meet | `lib/admin/meetings/` (R-177), token v `admin_settings.google_oauth` | organizátor = Kryštof nebo člověk z týmu, token na člověka |
| Volno pro klienty a konzultace | R-126, `lib/admin/consultations.ts` | volno patří i člověku z týmu (D-T14) |
| Novinky pro klienty | `novinky/`, publikum Workspace / Klientský prostor (R-195) | třetí publikum **Tým** |
| Přihlášení Supabase, pozvánky, hook | `lib/portal/invite.ts`, `lib/supabase/signup-hook.ts` (R-154, R-161) | pozvánka do týmu, hook pustí pozvaný e-mail |
| Obrázky živého webu, podklady | KP23, KP24 | člověk z týmu je vidí a nahrává u přidělené zakázky |

## 4. Přístup a bezpečnost

Stejný vzor jako klientský prostor (R-073), protože jde o tatáž citlivá data:

- **Vlastní databázová role `team_app`**: bez BYPASSRLS, bez přímého přístupu do `public`. Data jen přes funkce ve schématu
  `team`, které u každého dotazu ověří, že zakázka je přidělená právě tomuto člověku (D-T9). Člověk se bere ze session,
  nikdy z URL ani z formuláře. Připojení `DATABASE_URL_TEAM` (nová env), role skriptem `scripts/team-create-role.js`.
- **Peníze nevidí** (D-T2): funkce pro člověka z týmu ceny a faktury vůbec nevracejí. Hlídací test projde všechny funkce
  `team.*` a selže, když výsledek obsahuje sloupec s cenou, platbou nebo fakturou.
- **Přihlášení**: Supabase Auth, pozvánka e-mailem → nastavení hesla → ověřovací aplikace (D-T10). Členství v `team.members`;
  bez něj není přístup, i když je session platná. Admin (`ADMIN_EMAIL`) a klient do `/tym` nesmí, člověk z týmu do `/dashboard`
  a `/klient` nesmí (proxy i kontrola v každé akci).
- **Vypnutí a přeřazení** (D-T11): stav člověka i přidělení se kontroluje v každé funkci, takže změna platí hned. Odhlášení
  v Supabase netřeba: platný token vypnutého člověka žije do vypršení, ale databáze mu nic nevrátí (DECISIONS #105).
- **Záznam akcí**: každá akce člověka z týmu (zpráva, odevzdání, zápis práce, změna stavu, stažení podkladu) jde do `team.audit`.
- Bezpečnostní záznam do `.claude/security/` (DECISIONS, STATE) v TM01, CSP beze změny (jen vlastní stránky).

## 5. Data (migrace od 195)

Návrh pro TM01; čísla migrací potvrdit podle stavu `main` v den sezení.

| Tabulka / změna | Obsah |
|---|---|
| `team.members` | člověk: účet Supabase, e-mail, jméno, jméno v chatu, fotka, telefon (nepovinně), stav pozván / aktivní / vypnutý, vytvořeno, vypnuto |
| `team.invites` | pozvánka: otisk tokenu s pepřem (`TEAM_INVITE_PEPPER`), platnost, použito |
| `public.projects.team_member_id` | kdo z týmu má zakázku (D-T8, jeden nebo nikdo) |
| `team.assignments` | historie přidělení: zakázka, od koho, komu, kdy, kdo přeřadil |
| `team.tasks` | úkol: komu, zakázka (nepovinně, D-T15), název, zadání, termín, naplánováno na, stav, kdo zadal |
| `team.task_events` | historie úkolu: kdo, kdy, co (zadáno, přijato, naplánováno, rozpracováno, odevzdáno, schváleno, vráceno s důvodem, zrušeno) |
| `team.deliveries` | odevzdání úkolu: co jsem udělal, jak, odkazy, přílohy (bucket `tym-podklady`, soukromý) |
| `team.work_log` | zápis práce (D-T4): kdo, zakázka, úkol nebo položka Procesu, kdy, **co**, **jak**, **kde** (stránka, část webu, odkaz), přílohy, minuty (nepovinně) |
| `team.calls` | hovor s klientem (D-T6): zakázka, kdy, kdo volal, délka, co se domluvilo, další krok |
| `team.google_oauth` | token Googlu člověka, šifrovaný jako dnes (`GOOGLE_TOKEN_KEY`) |
| `team.audit` | záznam akcí (oddíl 4) |
| `portal.messages.author` | nová hodnota `team` + `team_member_id`; `author_name` dál ukládá jméno v době odeslání |
| `portal.work_items` | stav „čeká na Kryštofa“ (D-T3) a `team_member_id` u položek, které člověk vytvořil |
| `work_time_entries.team_member_id` | čí jsou stopky |
| `calendar_events.organizer_member_id` | schůzku založil člověk z týmu (D-T7) |
| `ws.product_news.audience` | publikum `team` |

Všechno, co člověk z týmu vytvoří, nese jeho id. Proto jde v adminu filtrovat „co udělal Petr“ a počítat jeho přehled.

## 6. Co uvidí člověk z týmu (`/tym`)

Vzhled podle Dílků (R-081), menu jako v adminu, na telefonu spodní lišta. Jedna hlavní akce na obrazovce, obyčejná čeština.

| Část | Obsah |
|---|---|
| **Přehled** | Dnes: úkoly s termínem dnes a po termínu, nepřečtené zprávy, dnešní schůzky, co čeká na klienta a co mi Kryštof vrátil. Čísla: hotové zakázky pro VIZEON (celkem, tento měsíc), rozpracované podle fáze, úkoly včas a po termínu, hodiny tento týden a měsíc. |
| **Zakázky** | seznam přidělených zakázek s fází a termínem; detail: zadání, etapy, Proces, podklady, obrázky živého webu, dokumenty (bez faktur), kontakt klienta, chat, zápisy práce, hovory. |
| **Harmonogram** | zakázky a jejich etapy na časové ose, termíny úkolů, co se kryje. |
| **Úkoly** | od Kryštofa: přijmout, naplánovat na den, začít (stopky), odevzdat s podklady; vrácené s důvodem nahoře. |
| **Zprávy** | chaty s klienty přidělených zakázek; píše svým jménem (D-T3, D-T12), přílohy, hlas jako u klienta (KP15). |
| **Kalendář a schůzky** | úkoly, etapy, schůzky a konzultace; Nová schůzka z vlastního Google účtu (D-T7); Volno pro klienty (D-T14). |
| **Hovory** | záznam hovorů s klienty, Zavolat (`tel:`), další krok s termínem. |
| **Zapsat práci** | tlačítko v hlavičce všude: co, jak, kde, obrázek, čas; nebo stopky u úkolu či zakázky. |
| **Novinky** | novinky s publikem Tým a oznámení od Kryštofa. |
| **Profil** | jméno a fotka pro klienty, telefon (nepovinně), heslo, ověřovací aplikace, propojení Googlu. |

Hotová práce pro klienta: u položky Procesu nebo zápisu práce **Poslat klientovi ke schválení** → stav „čeká na Kryštofa“
→ Kryštof Schválí (jde klientovi, ten vidí Sedí / Ještě upravit) nebo Vrátí s poznámkou.

## 7. Co uvidí Kryštof (admin › Tým)

| Část | Obsah |
|---|---|
| **Lidé** | seznam lidí z týmu se stavem, počtem zakázek a úkolů po termínu; Pozvat (e-mail, jméno), Vypnout se Zpět, připomínka NDA (D-T16). |
| **Detail člověka** | jeho zakázky, úkoly, zápisy práce, hovory, schůzky, výkaz času, chaty; čísla jako v jeho Přehledu. |
| **Co se děje** | živý přehled všech zápisů práce, odevzdání, zpráv klientům, hovorů a schůzek týmu: kdo, co, jak, kde, kdy, odkaz na živý web a obrázek. Filtr podle člověka a zakázky. Obnovuje se sám jako chat. |
| **Ke kontrole** | odevzdané úkoly (Schválit / Vrátit s důvodem) a hotová práce čekající na poslání klientovi (Schválit a poslat / Vrátit). |
| **Zadat úkol** | z detailu člověka, ze zakázky i z Dnes: komu, zakázka, co, termín. |
| **Zakázka** | v detailu „Na zakázce pracuje: Petr“ a Přidělit / Přeřadit; zápisy práce a hovory člověka v záložce Proces. |
| **Dnes a zvonek** | karta Tým (ke kontrole, po termínu, nový zápis práce u rozpracované zakázky); zvonek u odevzdání, vrácení klientem a zprávy od klienta, na kterou nikdo neodpověděl do 24 h. |

Klient (`/klient`): u zpráv jméno a fotka pisatele, v panelu zakázky „Na vaší zakázce pracuje Petr“. Jinak beze změny.

## 8. Rizika

- **Únik dat klienta**: nejvyšší riziko. Proto vlastní role, funkce s kontrolou přidělení, test oddělení dvou lidí a dvou zakázek
  nad PGlite, hlídací test na peníze, povinný druhý faktor, záznam akcí a okamžité vypnutí.
- **Google Internal** (D-T13): bez účtu @vizeon.cz vlastní Meet nepůjde. Rozhodnout v TM01, TM08 na tom stojí.
- **Klient neví, kdo je kdo**: jméno, fotka a „VIZEON“ u každé zprávy, v zásadách ochrany údajů zmínka o spolupracovnících
  (texty `/klient/soukromi` a smlouvy s klientem; Kryštof schválí).
- **GDPR**: člověk z týmu zpracovává údaje za VIZEON, potřebuje NDA nebo pověření (D-T16). Po odchodu se účet vypne, jeho zápisy
  zůstávají jako evidence práce; výmaz kontaktu klienta (Z3) maže i zprávy, hovory a zápisy u jeho zakázek.
- **Rozsah**: deset sezení. Pořadí je zvolené tak, aby po TM05 šlo pozvat prvního člověka a pracovat (zakázky, chat, úkoly, zápis
  práce, Kryštofův přehled); kalendář, schůzky a statistiky přijdou potom.
- **Plán Supabase Free a Vercel Hobby**: noví uživatelé zvednou provoz jen málo; hlídat strop databáze (R-200).

## 9. Sezení

Každé sezení = jedna konverzace, větev `admin/tym` (worktree `.claude/worktrees/tym`), commit po uceleném kroku, push na `main`
jen se souhlasem. Na konci sezení: testy (Vitest + PGlite, vždy i test oddělení), `npx tsc --noEmit`, `npm run build:check`,
vzhled na 390 a 1280 px (Dílky), changelog a stav v oddílu 11. Změna, kterou uvidí klient, nese novinku (R-195).

| Sezení | Obsah | Závisí na |
|---|---|---|
| TM01 | Model a přístup: potvrdit D-T10–D-T16, migrace, role `team_app`, funkce s kontrolou přidělení, testy oddělení; admin › Tým: lidé, pozvat, vypnout, přidělit zakázku | — |
| TM02 | Přihlášení a kostra `/tym`: pozvánka, heslo, ověřovací aplikace, menu, Zakázky (seznam a detail bez peněz), Profil | TM01 |
| TM03 | Chat s klientem jménem: Zprávy v `/tym`, pisatel `team`, jména a fotky u klienta a v adminu, upozornění, přílohy | TM02 |
| TM04 | Úkoly: zadání z adminu, přijmout, naplánovat, začít, odevzdat s podklady, schválit / vrátit, zvonky a e-maily | TM02 |
| TM05 | Zápis práce a hotová práce přes Kryštofa: zápis (co, jak, kde, obrázek), stopky člověka, Poslat klientovi ke schválení → Ke kontrole → klient | TM03, TM04 |
| TM06 | Kryštofův přehled: Co se děje (živě), detail člověka, filtry, karta na Dnes, zvonky | TM05 |
| TM07 | Kalendář, harmonogram a hovory v `/tym` | TM04 |
| TM08 | Schůzky z vlastního Google účtu a volno pro klienty (D-T7, D-T13, D-T14); Kryštof je vidí ve svém kalendáři | TM07 |
| TM09 | Přehled člověka s čísly, novinky s publikem Tým, statistiky týmu v adminu | TM06 |
| TM10 | Bezpečnost a GDPR (`web-security-review`, export a výmaz, zásady), ostrý průchod s jedním člověkem, nasazení se souhlasem | TM01–TM09 |

### TM01 — Model a přístup

**Cíl:** data mají kam se ukládat a nikdo neuvidí cizí zakázku.
1. Projít s Kryštofem D-T10–D-T16 (krátké otázky), výsledek do R-214.
2. Migrace z oddílu 5 (jedna, idempotentní) + test nad PGlite dvakrát: člověk A nevidí zakázku B, vypnutý člověk nevidí nic,
   po přeřazení starý člověk nevidí nic, žádná funkce `team.*` nevrací peníze, `team_app` nemá přístup do `public`.
3. Skript role `scripts/team-create-role.js` (jako `portal-create-role.js`), env `DATABASE_URL_TEAM`, `TEAM_INVITE_PEPPER`
   do `.env.example` a reference.
4. Admin › Tým (menu Práce): seznam lidí, Pozvat (e-mail z Resendu, odkaz `/tym/pozvanka/<kód>`), Vypnout se Zpět;
   v detailu zakázky Přidělit / Přeřadit.
5. Hook `before_user_created` pustí pozvaný e-mail. DECISIONS a STATE.
**Hotovo, když:** testy oddělení zelené, Kryštof v adminu pozve člověka a přidělí mu zakázku (ověřeno v prohlížeči na dočasné stránce).

### TM02 — Přihlášení a kostra `/tym`

**Cíl:** člověk se přihlásí a vidí jen své zakázky.
1. `/tym/pozvanka/<kód>` → heslo → ověřovací aplikace (D-T10) → Přehled; `/tym/prihlaseni`, zapomenuté heslo, odhlášení.
2. Proxy: `/tym` jen člen týmu, člen týmu nikam jinam.
3. Kostra s menu (oddíl 6), nehotové části skryté (R-043).
4. Zakázky: seznam a detail (zadání, etapy, Proces jen ke čtení, podklady, obrázky, kontakt klienta), Profil.
**Hotovo, když:** dva testovací lidé vidí každý svou zakázku a nic víc; 390 a 1280 px.

### TM03 — Chat s klientem jménem

**Cíl:** člověk píše klientovi svým jménem, Kryštof všechno vidí.
1. Zprávy v `/tym` nad `portal.messages` (pisatel `team`, `team_member_id`), přílohy a hlas jako v KP15.
2. Klient vidí jméno, fotku a „VIZEON“ (D-T12); admin › Zprávy ukazuje u každé zprávy, kdo psal.
3. Upozornění: člověku na zprávu od klienta (zvonek, e-mail, když nemá chat otevřený), Kryštofovi zvonek, když klientovi nikdo
   neodpověděl do 24 h.
**Hotovo, když:** klient, člověk z týmu i Kryštof si píšou v jednom chatu a každý vidí, kdo co napsal.

### TM04 — Úkoly

**Cíl:** Kryštof zadá úkol a člověk ho dotáhne do konce.
1. Zadat úkol (admin: detail člověka, zakázka, Dnes): komu, zakázka nebo bez ní (D-T15), co, termín.
2. `/tym` › Úkoly: Přijmout, Naplánovat na den, Začít (stopky), Odevzdat (co jsem udělal, jak, odkazy, soubory).
3. Admin › Ke kontrole: Schválit / Vrátit s důvodem; historie úkolu.
4. Zvonek a e-mail: nový úkol, den před termínem, po termínu, odevzdáno, vráceno.
**Hotovo, když:** úkol projde zadáním, odevzdáním, vrácením i schválením a historie sedí.

### TM05 — Zápis práce a hotová práce přes Kryštofa

**Cíl:** každá změna na webu je popsaná a hotová práce jde ke klientovi přes Kryštofa (D-T3, D-T4).
1. Zapsat práci (hlavička všude): co, jak, kde (stránka, část webu, odkaz), obrázek, čas; vazba na úkol nebo položku Procesu.
2. Stopky člověka (`work_time_entries.team_member_id`).
3. Poslat klientovi ke schválení → stav „čeká na Kryštofa“ → Schválit a poslat (klient vidí Sedí / Ještě upravit) / Vrátit.
**Hotovo, když:** zápis práce se objeví u zakázky v adminu, hotová práce dojde ke klientovi až po Kryštofově schválení.

### TM06 — Kryštofův přehled

**Cíl:** Kryštof na jednom místě vidí, co tým dělá.
1. Admin › Tým › Co se děje: živý přehled (oddíl 7), filtry, odkaz na živý web a obrázek, obnovení bez načtení stránky.
2. Detail člověka se vším, co udělal; karta Tým na Dnes; zvonky.
**Hotovo, když:** zápis člověka z jiného okna se Kryštofovi objeví do několika sekund.

### TM07 — Kalendář, harmonogram a hovory

1. Kalendář člověka: úkoly, etapy, schůzky (zatím jen ke čtení).
2. Harmonogram zakázek a etap.
3. Hovory: zapsat hovor, další krok s termínem, Zavolat; Kryštof je vidí v detailu člověka a u zakázky.

### TM08 — Schůzky z vlastního Google účtu

1. Propojit Google v Profilu (token na člověka, D-T13 rozhodnuté v TM01).
2. Služba schůzek s organizátorem: Nová schůzka z `/tym` (klient jako host, Meet z účtu člověka), přesun, zrušení, připomínky.
3. Volno pro klienty člověka a konzultace z `/klient` u přidělené zakázky (D-T14).
4. Kryštof vidí schůzky týmu ve svém kalendáři (filtr Tým) a může se připojit.

### TM09 — Přehled a statistiky

1. Přehled člověka s čísly (oddíl 6).
2. Novinky s publikem Tým (`novinky/` s `pro: tym`, R-195) a oznámení od Kryštofa.
3. Admin: statistiky týmu (hotové zakázky, úkoly včas, hodiny, po lidech).

### TM10 — Bezpečnost, GDPR, ostrý průchod

1. `web-security-review` celé oblasti, AUDIT-LOG, STATE.
2. Export a výmaz: kontakt klienta (Z3) zahrne zprávy, hovory a zápisy; odchod člověka (vypnout, co zůstává).
3. Texty pro klienty (zásady ochrany údajů) ke schválení Kryštofem.
4. Ostrý průchod s jedním skutečným člověkem a jedním zkušebním klientem, pak nasazení se souhlasem.

## 10. Později (mimo TM01–TM10)

- **Odměna procentem** (D-T5): procento u přidělené zakázky nebo u člověka, z čeho se počítá (cena bez DPH, zaplacené faktury),
  kdy vzniká nárok (zaplaceno klientem, předáno). Pozor: procento z ceny prozradí cenu, kterou člověk podle D-T2 nevidí —
  rozhodnout, jestli uvidí jen částku odměny.
- Napojení na Claude Code nebo GitHub jako pomůcka k zápisu práce (předvyplnění z commitu nebo hlášení), kdyby ruční zápis zdržoval.

## 11. Stav

| Sezení | Stav |
|---|---|
| TM01 | v kódu 2026-12-23: migrace 195 (schéma `team`, `projects.team_member_id`, funkce `team.*`, RLS, druh odkladu `team_invite`), role `team_app` (`scripts/team-create-role.js`, `team-grants.sql`), `lib/team/{db,invite}.ts`, admin › Tým (pozvat se Zpět, vypnout se Zpět, NDA) a karta Tým v detailu zakázky (přidělit / přeřadit se Zpět), hook registrace s pozvánkou do týmu; test `tym-oddeleni` (19), celá sada 3593 zelená, build prošel, vzhled na dočasné stránce 390 a 1280 px. Migrace a role nikde neaplikované, odkaz v pozvánce vede na `/tym/pozvanka/…`, které přidá TM02 |
| TM02 | v kódu 2026-12-23: přihlášení heslem a ověřovací aplikací (povinná), pozvánka, zapomenuté heslo, `/tym/overeni`, `requireTeam()` v každé stránce a akci, proxy (admin z `/tym` ven, účet týmu ze `/klient` a `/w` ven přes značku v `app_metadata`), kostra v Dílkách (Přehled, Zakázky, Profil, spodní lišta), Zakázky (seznam s etapou a termínem, detail: zadání, etapy s úkoly, Proces jen ke čtení, obrázky, dokumenty a podklady bez smluv, kontakt klienta), Profil (jméno v chatu, telefon, fotka, heslo, výměna telefonu s aplikací). Migrace 196 (stav „Zaplaceno" = hotovo, smlouvy se nevydávají, upřesnění D-T2), routy `/api/tym/*`. Testy `tym-zakazky` (10) a `tym-pristup` (17), celá sada 3620 zelená, build prošel, vzhled na dočasné stránce 390 a 1280 px. Migrace 195, 196 a role `team_app` na testovacím Neonu od 2026-12-23 (produkce ne); veřejné stránky a přesměrování ověřené lokálně. Přihlášená část prošla lokálně 2026-12-23 s testovacím účtem (heslo, zapnutí aplikace, jen vlastní zakázky, cizí 404, Profil, odhlášení a kód, vypnutý na „bez přístupu“). Jen na produkci zbývá registrace z pozvánky (hook), značka účtu a fotka (klíč service role) a zapomenuté heslo |
| TM03 | v kódu 2026-12-23: migrace 197 (pisatel `team` a `team_member_id` u zpráv, strana `team` ve stavu vlákna, `team.notifications`, funkce `team.chat_*`, `portal.team_photo`), `/tym/zpravy` (stejné vlákno jako admin a klient: přílohy, hlas, přečteno, živé obnovení), `/tym/upozorneni` (zvonek), klient vidí u zprávy jméno, fotku a „VIZEON", admin › Zprávy jméno a „z týmu", upozornění člověku (zvonek, e-mail když chat nemá otevřený) a Kryštofovi po 24 h bez odpovědi (jen zakázky s člověkem z týmu). Test `tym-chat` (16), celá sada 3636 zelená, build prošel, vzhled ve všech třech prostorech na dočasné stránce 390 a 1280 px. Migrace 197 na testovacím Neonu od 2026-12-23 (produkce ne); funkce chatu ověřené proti ní rolí `team_app` (zpráva, cizí zakázka odmítnutá, přečteno, zvonek, záznam akce). V prohlížeči s přihlášením neprošlo |
| TM04 | v kódu 2026-12-24 (migrace 198 na testovacím Neonu 2026-12-24): migrace 198 (`team.tasks`, `task_events`, `deliveries`, `delivery_files`, funkce `team.*` úkolů, `badges` s úkoly, typy upozornění `task_*`, druh odkladu `team_task_notice`), `/tym/ukoly` a detail (Přijmout, Naplánovat, Začít, Odevzdat s odkazy a soubory, historie), úkoly na Přehledu a u zakázky, admin › Tým (Ke kontrole, Zadat úkol, Úkoly v práci), detail úkolu, karta u zakázky a na Dnes, upozornění člověku přes frontu (Zpět), e-mail a zvonek Kryštofovi po odevzdání, denní připomínky den předem a po termínu. Soubory v bucketu `chat-prilohy` (složka `tym-ukoly/`) místo `tym-podklady`. Test `tym-ukoly` (19), celá sada zelená, build prošel, vzhled na dočasné stránce 390 a 1280 px. Migrace 198 nikde neaplikovaná, s přihlášením neprošlo |
| TM05 | v kódu 2026-12-24: migrace 199 (`team.work_log`, `work_log_files`, `work_time_entries.team_member_id` a `team_task_id`, jedny stopky na člověka, „čeká na Kryštofa“ jako sloupce `portal.work_items.team_review_*` místo nového stavu, projekce `sync_work_note` bez záznamů týmu, funkce `team.*` zápisu a stopek), Zapsat práci všude v `/tym`, pruh stopek, zápisy a Poslat ke schválení u zakázky, stopky u úkolu, hodiny na Přehledu; admin › Tým › Ke kontrole › Hotová práce pro klienta (Schválit a poslat / Vrátit, Zpět), karta Práce týmu v záložce Proces, Dnes, zvonek a e-mail. Kryštofův výkaz a sazba bez času týmu. Test `tym-prace` (19), celá sada zelená, build prošel, vzhled na dočasné stránce 390 a 1280 px. Migrace 199 (i 150 a 151, které tam chyběly) na testovacím Neonu 2026-12-24, produkce ne; s přihlášením neprošlo |
| TM06 | v kódu 2026-12-24: Tým › Co se děje (`/dashboard/tym/deje`, proud zápisů, odevzdání, zpráv klientům a hotové práce ke schválení, filtr člověk / zakázka / druh, obnova po 5 s přes ETag), detail člověka `/dashboard/tym/clovek/[id]` (zakázky, úkoly, Ke kontrole, Zadat úkol, výkaz po týdnech, chaty, poslední práce), náhled Co se děje na `/dashboard/tym`, karta Tým na Dnes s dnešními zápisy, upozornění člověku po rozhodnutí klienta; migrace 200 (druhy upozornění a indexy) na testovacím Neonu, produkce ne. Odchylka: karta Tým na Dnes zůstává ve vlastním Suspense mimo dávku Dnes (vzor CC05), ne v dávce (R-092 tím neporušuje, Dnes se nezdrží). Test `tym-prehled` (8), celá sada zelená, build prošel, vzhled na dočasné stránce 390 a 1280 px; s přihlášením a „z jiného okna“ naostro neprošlo (obnova ověřena testem otisku a 304) |
| TM07 | v kódu 2026-12-24: migrace 201 (`team.calls`, funkce `add_call`, `undo_call`, `set_call_step`, `call_list`, `my_calendar`), `/tym/kalendar` (měsíc, na telefonu seznam dnů) a Harmonogram (deset týdnů, etapy, značky, co se kryje), `/tym/hovory` (další kroky, moje hovory, Zapsat hovor), Hovory se Zavolat u zakázky, kroky na Přehledu; Kryštof vidí hovory u zakázky (Práce týmu), v detailu člověka a v Co se děje. Schůzky v kalendáři člověka jen s časem a obecným názvem (DECISIONS #110). Kalendář a Hovory jsou v liště jen na počítači, na telefonu z Přehledu a od zakázky (spodní lišta má dál pět položek). Test `tym-hovory` (12), celá sada zelená, build prošel, vzhled na dočasné stránce 390 a 1280 px. Migrace 201 na testovacím Neonu, produkce ne; s přihlášením neprošlo |
| TM08 | část v kódu 2026-12-24: migrace 202 (`team.google_oauth`, `calendar_events.organizer_member_id`, hlídače kolizí, trigger proti změně schůzky týmu adminem, funkce `save_google`, `my_google`, `forget_google`, `add_meeting`, `move_meeting`, `cancel_meeting`, `my_meetings`, nový `my_calendar`), propojení Googlu v Profilu, Naplánovat schůzku u zakázky, Schůzky s klienty v Kalendáři, Kryštofův kalendář je ukáže jen ke čtení se jménem (bez samostatného filtru Tým). Pozvánky, přesun a zrušení posílá Google z účtu člověka, připomínky ZakazIQ ne (DECISIONS #111). Test `tym-schuzky` (11). Migrace 202 na testovacím Neonu, produkce ne; s přihlášením a se skutečným Googlem neprošlo. **Bod 3 (D-T14) v kódu 2026-12-24 jako TM08b** (větev `admin/tym-volno`): migrace 206, Volno pro klienty v `/tym` › Kalendář, klient v `/klient` u přidělené zakázky vidí volno člověka, Meet, přesun a zrušení v jeho Googlu, člověk konzultaci posune a zruší svou schůzkou (DECISIONS #112). Test `tym-volno` (8). Migrace 206 na produkci i testovacím Neonu, kód na produkci od 2026-12-24; s přihlášením a se skutečným Googlem neprošlo |
| TM09 | v kódu 2026-12-24: migrace 203 (`team.member_stats` jen pro admin, `team.my_stats`, `team.news`, publikum novinek `tym`), Přehled › Vaše čísla a Co je nového, `/tym/novinky` (v menu na počítači, na telefonu z Přehledu), admin › Tým › Čísla týmu po lidech a táž čísla v detailu člověka, Novinky › Pro koho › Tým, `pro: tym` v `novinky/`. Oznámení od Kryštofa = novinka pro Tým z adminu. Test `tym-statistiky` (8). Migrace 203 na testovacím Neonu, produkce ne; s přihlášením neprošlo |
| TM10 | kódová část 2026-12-24: `web-security-review` celé oblasti bez nálezu (AUDIT-LOG), GDPR výmaz a export kontaktu klienta s daty týmu (migrace 204 `team.erase_for_contact`, schůzky týmu v Googlu tokenem člověka), odchod člověka popsaný v AGENTS-ADMIN, texty pro klienty ke schválení `docs/admin/TYM-TEXTY-KE-SCHVALENI.md`. Test `tym-gdpr` (4). Migrace 204 na testovacím Neonu. **Na produkci 2026-12-24** (`f23089af`): migrace 195–204, role `team_app`, env ve Vercelu; texty schválené a v `/klient/soukromi`, anonymizace po 3 letech na produkci (migrace 205). **Zbývá:** Redirect URL v Supabase a přesměrování Googlu (Kryštof), odstavec na vizeon.cz, ostrý průchod s jedním člověkem, `web-security-audit` |

## 12. Startovací prompty (vložit do nové konverzace)

Celé prompty po sezeních jsou v `new - area of zakaziq/prompty/tym/` (TM01–TM10, společná pravidla v `00-README.md`).
Kryštofovy odpovědi k D-T10–D-T16 se doplňují v `docs/UKOLY-KRYSTOF.md` → oddíl 4, Tým. Zkrácená verze:

> **TM01:** Sezení TM01 Tým podle `docs/admin/TYM-PLAN.md` (R-214). Načti plán celý, `rozhodnuti.md` → R-214, skilly
> `zakaziq-memory`, `zakaziq-workspace-backend` a `web-security-memory`. Začni krátkými otázkami k D-T10–D-T16, pak migrace,
> role `team_app`, testy oddělení a admin › Tým. Větev `admin/tym` ve worktree `.claude/worktrees/tym`.

> **TM02–TM10:** Sezení TM0X Tým podle `docs/admin/TYM-PLAN.md` (R-214), oddíl 9 → TM0X. Navaž na stav v oddílu 11, přečti
> dotčený kód, dodělej „Hotovo, když“, ověř (vždy i test oddělení) a zapiš stav. Větev `admin/tym`.
