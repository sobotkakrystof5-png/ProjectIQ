# Rozhodnutí projektu

> Číslovaná rozhodnutí s důvody a důsledky. Nepřečíslovávat; zrušené se nemaže, dostane `**Nahrazeno:**`.
> Soubor se **nenačítá** do každého sezení (R-171, R6): v `memory.md` je jen rejstřík. Než v kódu „opravíš" něco,
> co je tu zapsané, přečti celé rozhodnutí a zeptej se. Formát: [`pravidla.md`](pravidla.md) §3.


### R-001 · Osobní nástroj s jedním adminem (2026-06-14)
**Rozhodnutí:** jediný admin účet v env (`ADMIN_EMAIL` + bcrypt hash), NextAuth Credentials, JWT. Žádná registrace, žádné role.
**Proč:** první fáze = nástroj pro vlastní potřebu; multi-user by zdržel.
**Důsledek:** žádné `user_id` v jádře zakázek. Kdyby se z toho dělal SaaS, je to velká migrace.

### R-002 · Neon místo Supabase (2026-06-14)
**Rozhodnutí:** DB je Neon serverless Postgres přes `sql` tag z `lib/db.ts`, bez ORM.
**Důsledek:** `sql` tag neumí skládat fragmenty → sdílené podmínky žijí jako DB funkce (`is_vizeon_pending()`), viz AGENTS.md.

### R-003 · Rebrand ProjectIQ → ZakazIQ (2026-06-15)
**Důsledek:** starší dokumenty (`docs/CLAUDE_BOOKING_PROMPT.md`) a historie mluví o ProjectIQ — je to tentýž projekt.

### R-004 · Emaily přes Gmail SMTP, ne Resend (2026-06-15)
**Rozhodnutí:** veškeré emaily přes nodemailer + Gmail v `lib/email.ts`.
**Výjimka:** hromadné launch emaily na waitlist ve Startupu stále přes Resend (`RESEND_API_KEY`).
**Proč:** odesílání z vlastní schránky, bez ověřování domény u Resendu.

### R-005 · Kolize termínů řeší databáze (2026-06-15, rozšířeno migracemi 043/044)
**Rozhodnutí:** UNIQUE/overlap guard v DB + catch `23505`, nikdy „zkontroluj a pak vlož". Guard platí napříč tabulkami i byznysy.
**Proč:** jeden člověk = jeden diář; race condition při souběžných rezervacích.

### R-006 · Crony maximálně 1× denně (2026-06-25)
**Rozhodnutí:** všechny crony ve `vercel.json` běží denně (tax-news týdně). Hodinový cron pro připomínku „2 h před" byl vrácen.
**Proč:** Vercel Hobby plán nedovolí častější crony.
**Důsledek:** připomínky „2 h před konzultací" nejdou přes Vercel cron — viz Otevřené problémy.
**Upřesněno:** R-171 (2026-12-01) — připomínky konzultací a hovorů (i „2 h předem") jdou přes minutový spouštěč z pg_cron (R-137), denní cron je jen pojistka.

### R-007 · Projekty patří do Hubu, ne do VIZEON dashboardu (2026-06-23)
**Rozhodnutí:** osobní projekty žijí v `/hub/projekty`; odkaz z navigace dashboardu odstraněn.
**Důsledek:** `/dashboard/projekty/**` je legacy — viz Otevřené problémy.

### R-008 · Dva byznysy nad jedním datovým modelem (2026-08-14)
**Rozhodnutí:** VIZEON a ALTENO sdílí kód i tabulky, liší se sloupcem `business`, cestami a brandingem z `lib/business.ts`. ALTENO má záměrně jen jádro (zakázky + inbox).
**Proč:** jeden software místo dvou kopií, které by se rozjely.
**Důsledek:** každý nový dotaz nad `projects`/`calendar_events` filtruje `business`; Hovory, Dokončené, Hodnocení, Náklady a Kalendář jsou jen VIZEON (emaily tam natvrdo `business: 'vizeon'`).

### R-009 · VIZEON má vlastní emailovou schránku (2026-08-18)
**Rozhodnutí:** VIZEON posílá z info@vizeon.cz (vlastní transporter), admin notifikace jdou na `VIZEON_ADMIN_EMAIL`. Chybí-li kompletní dvojice env, fallback na výchozí účet.

### R-010 · Kalendář a Hovory jsou párově propojené (2026-09-03)
**Rozhodnutí:** kalendářní událost automaticky zakládá lead v Hovorech a naopak se mažou spolu. Kalendář z `client_leads` bere jen řádky bez `calendar_event_id`.
**Proč:** jeden termín nesmí být v kalendáři dvakrát.

### R-011 · Finance, faktury a daně (2026-09-11)
**Rozhodnutí:** viz sekce „Zafixovaná rozhodnutí" v `docs/FINANCE_SYSTEM_PLAN.md` — tam je kompletní seznam. Nejdůležitější: dvě linie příjmů (příznak `declared` na transakci, default `false`), rok = datum zaplacení, OSVČ vedlejší činnost + neplátce DPH + 60% paušál, měny se nikdy nesčítají, AI přepis nikdy neblokuje ruční uložení.

### R-012 · Evidence faktur napříč byznysy ve VIZEONu (2026-09-18)
**Rozhodnutí:** `/dashboard/faktury` ukazuje faktury VIZEON i ALTENO; logika zůstává v `app/hub/finance/invoice-actions.ts`.
**Proč:** jedno IČO, jedno daňové přiznání — rozdělený archiv = hledání dokladu na špatném místě.

### R-013 · Paměťový systém projektu (2026-10-08)
**Rozhodnutí:** `CLAUDE.md` (chování) + `AGENTS.md` (technická fakta, přejmenováno z původního `Claude.md`) + `memory/` (index, pravidla, živý stav). Každá dokončená změna se zapisuje do changelogu.
**Proč:** kontinuita mezi sezeními a mezi AI nástroji; aby se znovu neodvozoval kontext ani „neopravovala" záměrná rozhodnutí.

### R-014 · ZakazIQ Workspace jako SaaS ve stejném repu (2026-10-08)
**Rozhodnutí:** vedle admin konzole vzniká Workspace pro malé firmy (`/w/*`, `/api/ws/*`, `/api/public/v1/*`, Clerk, schéma `ws`, jeden tarif 249 Kč/měsíc přes Stripe) a landing page (`app/(marketing)/`). Admin konzole se nemění — co se přebírá, kopíruje se do `lib/ws/` / `components/ws/`. Izolace dat přes `requireWorkspace()` + `account_id`. Pravidla jsou v `CLAUDE.md` → „Workspace — tvrdá pravidla".
**Proč:** produkt pro cizí firmy nesmí rozbít osobní produkční nástroj; R-001 (jeden admin) platí dál pro admin konzoli.
**Důsledek:** paměť zůstává v `memory/` (R-013), původně navržená struktura `.claude/memory/` (STATE, SESSION-LOG, DECISIONS, OPEN-QUESTIONS) se nezavádí. Pravidla Workspace jsou v `AGENTS.md` → Hranice v repu + Část B; při rozporu CLAUDE.md × AGENTS.md platí AGENTS.md.

### R-015 · Git podle oblasti (2026-10-08)
**Rozhodnutí:** Workspace + landing page na větvi `workspace`, commit po každém uceleném kroku, zpráva `ws/oblast: …`. Admin konzole dál na `main`, commit jen na požádání, `feat: …` / `fix: …`. Push na `main` jen se souhlasem.
**Proč:** výstavba SaaS nesmí jít rovnou do produkčního deploye adminu; admin údržba zůstává jako dřív.
**Důsledek:** `AGENTS.md` → Společné → Git; větev `workspace` zatím neexistuje, založí se s prvním kódem Workspace.

### R-016 · Cesty veřejných částí Workspace (2026-10-08)
**Rozhodnutí:** aplikace `/w/*`, objednávací stránka `/r/[slug]`, widget `/embed/[slug].js`, klientský portál Workspace `/z/[token]`, veřejné API `/api/public/v1/*`. Admin portál `/p/[token]` zůstává.
**Proč:** widget pod `/w` by kolidoval s aplikací (Clerk), portál pod `/p` s admin portálem.
**Důsledek:** `AGENTS.md` → Hranice v repu (`app/r/`, `app/embed/`, `app/z/`).

### R-017 · Jedna doména, aplikace na /w (2026-10-08)
**Rozhodnutí:** landing page i aplikace na jedné doméně (`/` a `/w/*`), ne subdoména.
**Proč:** jedna Clerk instance, jeden deploy, jednodušší cookies, CORS a CSP.
**Důsledek:** `NEXT_PUBLIC_APP_URL` je jedna adresa pro landing i aplikaci; `AGENTS.md` → B4.

### R-018 · 249 Kč je konečná cena (2026-10-08)
**Rozhodnutí:** tarif 249 Kč měsíčně je konečná cena bez připočtení DPH.
**Proč:** provozovatel je neplátce DPH (R-011). Až se stane plátcem, řeší se nová cena ve Stripe.
**Důsledek:** ceník na landing page „249 Kč měsíčně", bez „+ DPH"; `AGENTS.md` → B5.

### R-019 · Zkušební doba 14 dní bez karty (2026-10-08)
**Rozhodnutí:** po registraci 14 dní zdarma bez zadání karty, pak výzva k platbě přes Stripe Checkout; bez předplatného režim jen pro čtení (data se nemažou, poptávky se ukládají dál).
**Proč:** nejnižší bariéra pro malé firmy.
**Důsledek:** trial se počítá v `ws` (ne Stripe trial s kartou); `hasActiveSubscription` musí znát i běžící zkušební dobu. `AGENTS.md` → B5.
**Nahrazeno:** R-038 (2026-10-09) — 14 dní zdarma s kartou.

### R-020 · V ceně 1 byznys a neomezeně pracovníků (2026-10-08)
**Rozhodnutí:** jeden účet = jedno předplatné = jeden byznys; pracovníků neomezeně.
**Proč:** jednoduché vysvětlit, drží „jeden tarif".
**Důsledek:** datový model si `business_id` nechává (plán), ale UI nenabízí založení druhého byznysu; S08/S13. `AGENTS.md` → B5.
**Nahrazeno:** R-026 (2026-10-08) — „další byznys = další účet" nebylo rozhodnuto.

### R-026 · Další byznys na účtu zatím vypnutý (2026-10-08)
**Rozhodnutí:** v ceně 249 Kč je 1 byznys a neomezeně pracovníků. Struktura účtu s více byznysy z plánu zůstává (`business_id`, `/w/[byznys]`, přepínač), jen přidání dalšího byznysu je v UI vypnuté.
**Proč:** upřesnění R-020 podle plánu (účet = firma s libovolným počtem byznysů); cena za další byznys není rozhodnutá.
**Důsledek:** S07/S13 stavějí datový model a URL pro víc byznysů, průvodce „Nový byznys" jen pro první. `AGENTS.md` → B5.

### R-021 · Design systém Dílky je závazný (2026-10-08)
**Rozhodnutí:** Workspace, klientský portál, objednávací stránka, e-maily a landing page vypadají podle mockupu LP-D (barvy a dílky z loga, Instrument Sans/Serif, JetBrains Mono). Starší mockupy (A–D, C2–C5, LP-A–A3) platí jen pro rozložení a funkce. Admin si nechává svůj vzhled.
**Proč:** jednotná identita podle loga; převzato ze sady (rozhodl Kryštof).
**Důsledek:** skill `zakaziq-design-dilky`, `AGENTS.md` → B8.

### R-022 · SEO skilly pro landing page (2026-10-08)
**Rozhodnutí:** S05 používá `seo` + `seo-quality-principles`, klíčová slova případně přes `seo-collabim-keyword-loop`.
**Důsledek:** prompt `S05-landing-seo-texty.md` a `00-README.md` upraveny.

### R-023 · Landing bez sekce „Kdo za tím stojí", právní texty zástupně (2026-10-08)
**Rozhodnutí:** sekce „Kdo za tím stojí" se na landing page nedělá (odchylka od řádku 10 v `docs/workspace/PLAN.md`). IČO a právní stránky jsou v S04 jako `[DOPLNIT]`, skutečné texty nejpozději v S19.
**Důsledek:** prompt `S03-landing-brief.md` upraven.
**Nahrazeno:** R-079 (2026-11-03) v části právních textů a údajů provozovatele.

### R-024 · Napojení webů klientů primárně přes Claude Code (2026-10-08)
**Rozhodnutí:** klientské weby se staví v Claude Code; hlavní cesta je skill `zakaziq-napojeni` → serverová akce webu → `POST /api/public/v1/requests` s tajným klíčem. Záložně objednávací stránka (odkaz, QR) a jednořádkový widget pro cizí weby.
**Proč:** převzato ze sady (rozhodl Kryštof) — weby staví Kryštof sám.

### R-025 · Segmenty zákazníků (2026-10-08)
**Rozhodnutí:** segmenty Noví, Stálí, Jednorázoví, Spící, Ukončení; hranice podle oboru, nastavitelné.
**Proč:** převzato ze sady (rozhodl Kryštof). Detail v `docs/workspace/PLAN.md`.

### R-027 · Oddělení Dílků od admin konzole (2026-10-08)
**Rozhodnutí:** tokeny Dílků platí jen uvnitř `[data-app="ws"]` (`app/ws-tokens.css`, importované jen v layoutech `app/w` a `app/(marketing)`); písma přes `next/font` jen tam; Tailwind dostal jen nové klíče (`navy`, `ground`, `surface`…, adminové `brand`/`card`/`muted`/rádiusy/`font-sans` beze změny). Kořen `WsRoot` je i kontejner pro Radix portály, aby dialogy a menu nebyly v `<body>` bez tokenů. Tmavý režim = `data-theme="dark"`, `darkMode` v Tailwindu rozšířen o tenhle selektor (`.dark` zůstal). Toasty Workspace jdou přes adminův `<Toaster>` v `app/layout.tsx` (sonner 1.x neumí víc toasterů) jako `toast.custom` s vlastním `data-app="ws"`. Bez pluginu `tailwindcss-animate`.
**Proč:** admin se nesmí změnit ani o pixel; plugin `tailwindcss-animate` přidával `animation-duration` do existujících tříd `duration-*`/`ease-*` (ověřeno porovnáním zkompilovaného CSS). Kořenový `app/layout.tsx` se neměnil.
**Důsledek:** `AGENTS.md` → B8 (tabulka „Jak je systém v kódu"). Ověřeno: všech 1011 existujících CSS selektorů beze změny, screenshoty `/login`, `/dashboard`, `/hub`, `/alteno` (1280 i 390 px) bajtově shodné.

### R-028 · Závislosti UI kitu (2026-10-08)
**Rozhodnutí:** `@radix-ui/react-{slot,label,select,checkbox,switch,dialog,popover,dropdown-menu,tabs,tooltip,separator}`, `class-variance-authority`, `cmdk` (⌘K), `react-day-picker` 10 (kalendář, česká lokalizace z balíčku). shadcn komponenty psané ručně (bez `shadcn` CLI, které by přepsalo `tailwind.config.ts` a `globals.css`).
**Proč:** standardní základ shadcn/ui, přístupnost (klávesnice, ARIA) zadarmo; Radix je jen v kódu Workspace, admin ho nenačítá.

### R-029 · Bezpečnostní základ celého repa (2026-10-08)
**Rozhodnutí:** jeden `middleware.ts` (admin NextAuth → místo pro Clerk → CSP s nonce a `strict-dynamic`), statické hlavičky v `next.config.mjs`, logika v `lib/security/`. CSP pro admin a vše mimo Workspace jen Report-Only, pro `/w`, `/r`, `/z` vynucená (layout `/w` je proto dynamický). Bezpečnostní stav a kompromisy se vedou v `.claude/security/` (STATE, DECISIONS, CSP-LOG, AUDIT-LOG), do `memory/` jen odkaz.
**Proč:** admin běží v produkci a `/login` je statický (bez nonce) — vynucení by rozbilo přihlášení; nová část se staví rovnou do politiky. Podrobně `.claude/security/DECISIONS.md` #001–#006.
**Důsledek:** `AGENTS.md` → Hranice (řádek Bezpečnost) a B13 (plná pravidla); `CLAUDE.md` → Bezpečnost.

### R-030 · Doména zakaziq.cz a bezpečnostní kontakt (2026-10-08)
**Rozhodnutí:** Workspace i landing poběží na `zakaziq.cz` (rozhodl Kryštof). Kontakt pro hlášení zranitelností v `security.txt` je `info@vizeon.cz`.
**Důsledek:** `public/.well-known/security.txt` (Canonical na `zakaziq.cz`, `Expires` 2027-10-01); DNS doporučení pro `zakaziq.cz` v `.claude/security/STATE.md`.

### R-034 · `/` je landing page, admin přes /login (2026-10-08)
**Rozhodnutí:** `app/page.tsx` (přesměrování na `/hub`/`/login`) smazán (povoleno promptem S04). Přihlášený admin vidí v hlavičce landing „Do administrace“ místo „Přihlásit“ (`useSession` z kořenového SessionProvideru). Komponenty landing page v `components/marketing/`.
**Proč:** dvě stránky pro `/` nejdou; landing nemá importovat NextAuth na serveru.

### R-031 · Sekce landing page: LP-D + Proč to řešit (2026-10-08)
**Rozhodnutí:** landing má pořadí z mockupu LP-D a navíc sekci „Proč to řešit“ (srovnání dnes / se ZakazIQ) hned za pásem oborů: hero · pás oborů · 01 Proč to řešit · 02 Co to umí · 03 Jak to funguje · 04 Funkce · 05 Napojení · 06 Ceník · 07 Dotazy · footer. Ostatní sekce z `docs/workspace/PLAN.md` (Pro koho, Zákazníci se vracejí, Peníze a daně, Kontakt) se nedělají samostatně, pokryje je pás oborů a karty v Co to umí.
**Proč:** rozhodl Kryštof v S03. LP-D je kratší a soustředěnější, srovnání „před a po“ v něm chybělo.
**Důsledek:** `docs/landing/PROJECT-BRIEF.md` § 4, čísla sekcí posunutá oproti mockupu.

### R-032 · Landing bez kontaktního formuláře, místo něj e-mail podpory (2026-10-08)
**Rozhodnutí:** místo „Domluvit hovor“ a formuláře do Hovorů je na landing odkaz „Napište nám“ (`mailto:` na e-mail podpory) v hero, dotazech a footeru. Adresa zatím `[DOPLNIT]`, firemní e-mail se řeší. Kdyby se formulář vrátil: vlastní server action v `app/(marketing)/actions.ts` (Zod, honeypot, rate limit, zápis do `client_leads` přes `lib/db.ts` s vlastním popisem), ne volání `/api/public/leads`.
**Proč:** rozhodl Kryštof v S03, landing má vést na registraci a dotazy na podporu. `/api/public/leads` chce tajný `N8N_API_KEY`, poptávky natvrdo značí „z chatbota“ a rate limit by se počítal na IP serveru.
**Důsledek:** landing nemá žádný veřejný vstup. Odchylka od `PLAN.md` (sekce 11 Kontakt) i od promptu S03. Brief § 5.

### R-033 · Landing dynamická s vynucenou CSP (2026-10-08)
**Rozhodnutí:** `app/(marketing)/layout.tsx` bude `force-dynamic` a `/` + právní stránky dostanou vynucenou CSP (profil `workspace`) jako **přesné cesty**, ne prefix `/`. Statické generování z `PLAN.md` se nepoužije.
**Proč:** rozhodl Kryštof v S03. Nonce dostanou jen dynamické stránky, Report-Only nic nechrání. Cena je o něco horší TTFB a HTML bez cache na CDN.
**Důsledek:** provede S04. `.claude/security/DECISIONS.md` #007, brief § 3.

### R-035 · Schéma ws a oddělení účtů (2026-10-08)
**Rozhodnutí:** 33 tabulek ve schématu `ws` (migrace 064–075). Každá tabulka s daty účtu má `account_id` a RLS politiku `account_id = ws.current_account()` (`set_config('app.account_id')` v transakci). Vazby jsou složené cizí klíče `(account_id, x_id)`. Zákazník patří účtu, skupina (segment) se počítá pro zákazník × byznys (`customer_segments`). Blokace a dovolené jsou termíny `kind = 'block'`, takže je hlídá stejné `EXCLUDE` jako návštěvy. Před známým účtem jen úzké `SECURITY DEFINER` funkce (`ws.account_by_clerk_org`, další přidají S11/S16). Systémové tabulky bez RLS a bez osobních údajů: `stripe_events`, `webhook_events`, `rate_limits`. Aplikace se připojuje rolí `ws_app` založenou **přes SQL** skriptem, nikdy v Neon konzoli. `lib/ws/db.ts` má vlastní tag `q` a ovladač nad Neon HTTP transakcí (neinteraktivní, interaktivní přes Pool přidá S10, pokud bude potřeba).
**Proč:** odsouhlaseno v S06. Kontrola cizího klíče RLS obchází (bez `account_id` v klíči by šlo připojit cizí řádek přes UUID). Role z Neon konzole dostávají `neon_superuser` s BYPASSRLS (ověřeno na `neondb_owner`). Po transakci vrací `current_setting` prázdný řetězec, proto `NULLIF` ve funkci. Hranice skupin má každý byznys vlastní. Jedno `EXCLUDE` je jednodušší než trigger přes dvě tabulky (R-005).
**Důsledek:** `AGENTS.md` → B3 „Jak je to v kódu“, `docs/workspace/SETUP.md`, `.claude/security/DECISIONS.md` #008. Nová tabulka = řádek v `seedAccount()` v testovém helperu.

### R-036 · Testy DB proti PGlite (2026-10-08)
**Rozhodnutí:** vývojová závislost `@electric-sql/pglite` (Postgres 18 ve WASM). Testy Workspace pouští migrace 064+ do čisté DB dvakrát po sobě a ověřují pravidla jako `ws_app`.
**Proč:** Docker neběží, lokální Postgres není a Neon branch by potřebovala přihlašovací údaje a síť. PGlite umí role, RLS, `set_config` i `btree_gist`. Neon běží na PG 18.6, rozdíl verzí je zanedbatelný. Testy jsou součástí běžného `npm test` (asi 2 s).
**Důsledek:** `lib/ws/__tests__/helpers/ws-pglite.ts`, `docs/workspace/SETUP.md` → Testy. Do produkčního bundlu se nedostane.

### R-037 · Clerk jen pod /w, účet zakládá průvodce (2026-10-09)
**Rozhodnutí:** `@clerk/nextjs` 6.39.7 (verze 7 vyžaduje Next 15) + `@clerk/localizations`. Clerk běží jen pro `/w` a `/api/ws` (middleware i `ClerkProvider` v `app/w/layout.tsx`), admin a landing ho nespouští. `clerk init` se nepoužil — přepsal by kořenový layout adminu a `middleware.ts`. Účet (`ws.accounts`) zakládá jen průvodce `/w/novy` spolu s byznysem a šablonou oboru; webhook účty nezakládá, jen drží název a členy. Má-li uživatel organizaci s účtem, nový se nezakládá a průvodce ji jen aktivuje (Clerk po přihlášení aktivní organizaci nevybere). Odhlášení vlastním tlačítkem, ne `UserButton` (správa účtu se vykresluje mimo tokeny Dílků). Nastavení instance Clerku jde přes CLI (`clerk config patch`), ne ručně.
**Proč:** odsouhlaseno v S07. Admin se nesmí změnit; účet bez byznysu nedává smysl; jedno místo založení = jedna transakce bez závodu s webhookem. R-026 (jeden byznys v ceně).
**Důsledek:** `AGENTS.md` → B4 „Jak je to v kódu“, `.claude/security/DECISIONS.md` #009, CSP v3. Krok 2 průvodce (platba) přidá S08 do `app/w/novy`.

### R-038 · 14 dní zdarma s kartou, zkušební doba ve Stripe (2026-10-09)
**Rozhodnutí:** registrace končí krokem 2 průvodce, kde se ve Stripe Checkoutu zadá karta. Prvních 14 dní je zdarma (`trial_period_days` ve Stripe), první platba 249 Kč proběhne po zkušební době. Zkušební doba jen jednou na účet. Účet, který Checkout nedokončil, nemá přístup do aplikace (průvodce ho vrátí na krok 2). Po zrušení nebo nezaplacení jen čtení, data se nemažou. Při nezaplacené platbě (`past_due`) se nový Checkout nezakládá, jen výměna karty v Portalu.
**Proč:** rozhodl Kryštof 2026-10-09 („14 dní zdarma s kartou“). Zkušební doba s kartou plynule přejde v placené předplatné bez další výzvy. Nový Checkout při `past_due` by vedle nezaplaceného předplatného založil druhé a hrozila by dvojí platba.
**Důsledek:** `ws.accounts.trial_ends_at` se nepoužívá. Landing („bez karty“ pryč, nová odpověď v Dotazech s připomínkou 7 dní předem, kterou musí zapnout nastavení Stripe), brief, průvodce. `AGENTS.md` → B5. Odchylka od `docs/workspace/PLAN.md` (export, řádky o zkušební době bez karty), platí tohle rozhodnutí.

### R-039 · Stripe SDK a vývojové prostředí (2026-10-09)
**Rozhodnutí:** závislost `stripe` 22.6.2 (API `2026-08-26.dahlia`, verze se mění jen s upgradem balíčku). Vývoj v samostatném sandboxu „ZakazIQ“, ne ve sdíleném test módu ani v sandboxu jiného projektu. Tajný klíč jako omezený klíč `rk_…` s minimálními právy. Bez `payment_method_types` (metody z dashboardu) a bez Stripe Tax (neplátce, R-018). Předplatné se při každé události znovu načítá ze Stripe, ne z payloadu.
**Proč:** oficiální SDK s typy pro aktuální API, doporučení Stripe pro nové integrace. Načítání ze Stripe odstraní problém s pořadím událostí.
**Důsledek:** `docs/workspace/SETUP.md` → Stripe, `AGENTS.md` → B5 „Jak je to v kódu“, `.claude/security/STATE.md`.

### R-040 · Kostra aplikace: stav v URL, zástupné části (2026-10-09)
**Rozhodnutí:** obrazovky byznysu jsou pod `/w/[byznys]` se společným layoutem (`AppFrame`). Detail čehokoli = pravý panel řízený `?detail=<druh>:<id>` (sdílitelný odkaz, Zpět v prohlížeči ho zavře), výběr karty na Dnes `?zakaznik=`, týden `?tyden=`. Všechno se kreslí na serveru, v prohlížeči jen kostra, panel, ⌘K a menu. Nepostavené části menu řeší jedna dynamická zástupná stránka `[section]` (vypnutá funkce = 404). Poslední byznys si pamatuje HttpOnly cookie `ws_byznys` (jen slug, vždy znovu ověřený). Pevné cesty pod `/w` jsou rezervované slugy, nový byznys s takovým názvem dostane koncovku. Příkaz v ⌘K rozpoznává jen parser s pravidly (bez AI). Na telefonu místo týdenní mřížky seznam termínů do konce týdne. `requireWorkspace`/`requireBusiness` obalené `React.cache`.
**Proč:** prompt S09 a B9 (detail v panelu, 2 kliky, ⌘K); server components kvůli rychlosti bez blokujícího JS. Zástupná stránka drží menu funkční, dokud S10–S14 nepostaví skutečné obrazovky. Bez rezervace by byznys „Nový“ dostal slug `novy` a jeho Dnes by zakryl průvodce.
**Důsledek:** `AGENTS.md` → B9 „Jak je to v kódu (S09)“. Nová obrazovka = `app/w/[business]/<část>/page.tsx` (přebije zástupnou), nový detail = `DetailRef` + větev v `detail-slot.tsx`, nová pevná cesta pod `/w` = `RESERVED_BUSINESS_SLUGS`.

### R-041 · Ukázková data skriptem, jasně označená (2026-10-09)
**Rozhodnutí:** `scripts/ws-seed.mjs <slug> [--smazat] --ano` vloží (nebo smaže) fiktivní zákazníky „Testová, Ukázková…“ s telefony `+420000000xxx` a e-maily `@example.cz`, poptávky, termíny, skupiny, razítka a upozornění kolem dneška pro jeden byznys. Označení: poznámka `[ukázková data]`, `external_id 'ws-seed-*'`, pracovnice „Ukázková pracovnice“, odměna „Ukázková odměna“. Seed vždy nejdřív smaže starou ukázku. Zápis jde rolí `ws_app` pod RLS, byznys se dohledá rolí vlastníka. Bez `--ano` jen vypíše, co by udělal. Skript je `.mjs` (ne `.ts` z promptu): Node 24 spustí `lib/ws/demo-seed.ts` bez překladu, ten proto nemá runtime importy a časy počítá Postgres.
**Proč:** jiná databáze než produkční Neon zatím není; data musí jít bezpečně odstranit a nesmí se plést se skutečnými zákazníky (B10, žádné vymyšlené údaje vydávané za skutečné). `tsx` v projektu není a `.ts` skript s příponami importů by neprošel kontrolou typů Nextu.
**Důsledek:** pouštět jen na vlastním testovacím účtu a se souhlasem. Testy `ws-today.test.ts` používají stejná data.

### R-042 · Popis adminu mimo AGENTS.md, kratší paměť (2026-10-09)
**Rozhodnutí:** popis kódu admin konzole (dřív `AGENTS.md` → Část A) žije v `docs/admin/AGENTS-ADMIN.md` a čte se jen před změnou adminu. V `AGENTS.md` z části A zůstalo shrnutí, příkazy a env proměnné. Changelog v `memory.md` drží jen poslední den práce, starší dny a měsíce jdou do `memory/archiv/` (upřesnění pravidel §4).
**Proč:** rozhodl Kryštof po auditu tokenů 2026-10-09. `CLAUDE.md` s importy měl ~45,8k tokenů a čte se v každém kroku každé relace; popis adminu (~9k) potřebují jen sezení na adminu, ne Workspace. Úprava R-013 (struktura paměti zůstává, mění se jen to, co se importuje).
**Důsledek:** nová admin tabulka, routa nebo API → `docs/admin/AGENTS-ADMIN.md`; env a příkazy dál do `AGENTS.md`. Workspace pravidla beze změny v části B.
**Upřesněno:** R-171 (2026-12-01, R6) — do každého sezení se načítá jen rejstřík rozhodnutí; plné znění je v `memory/rozhodnuti.md` mimo import.

### R-043 · Nehotové akce se neukazují (2026-10-09)
**Rozhodnutí:** akce, které kostra umí nabídnout, ale ještě nefungují, jsou vypnuté přepínači `WS_FEATURES` v `lib/ws/features.ts`: odkaz na objednání (`/r/[slug]` vrací 404 do S11), Nová rezervace (ukládání S10), Nová faktura (S14). Vypnutá akce není v „+ Nová“, ⌘K (ani příkaz „rezervace …“), uvítání ani v pravém panelu, ani když přijde sdílený odkaz `?detail=nova-…`. Bez žádné hotové akce chybí tlačítko „+ Nová“ i „+“ ve spodní liště. Zástupné obrazovky v menu zůstávají (R-040). Build při běžícím `next dev` jen přes `npm run build:check` (kopie repa).
**Proč:** rozhodl Kryštof 2026-10-09 — neposílat zákazníkům odkaz na 404 a nenabízet formuláře, které nic neuloží. Menu se zástupnými stránkami ukazuje strukturu aplikace. Build v repu přepsal `.next` běžícímu dev serveru.
**Důsledek:** S10, S11 a S14 zapnou svůj přepínač ve `WS_FEATURES` (test `ws-app-shell.test.ts` hlídá, že dnes jsou všechny vypnuté — při zapnutí ho upravit). `AGENTS.md` → B9 „Jak je to v kódu (S09)“, příkazy, B12.


### R-044 · Poptávky a termíny: jak se potvrzuje a vrací (2026-10-10)
**Rozhodnutí:** (1) „Jiný čas“ = se zákazníkem už domluvený jiný termín, potvrdí se rovnou (stav `rescheduled`), nečeká na souhlas zákazníka — návrh termínu, který zákazník přijme v e-mailu nebo portálu, je až S15/S16. (2) S kalendářem vznikne potvrzením termín, se zakázkami zakázka (s časem v prvním stavu „rozpracováno“, bez času v prvním stavu „nová“). Byznys jen s kalendářem potvrzuje vždy s časem. (3) Byznys bez pracovníků dostane při prvním termínu jednoho se jménem byznysu (`ensureStaff`, zámek na byznys), sloupce a výběr pracovníka se ukazují až od dvou. (4) „Zpět“ (8 s) mají odmítnutí, zrušení, přesun termínu a přesun zakázky; potvrzení ne (termín jde zrušit, zakázka by se musela mazat). (5) Živé obnovení pollingem po 10 s s ETagem, žádný WebSocket. (6) Přetažení termínu jen myší na počítači, na telefonu Přesunout v detailu. (7) Neinteraktivní transakce Neon HTTP stačí: každý zápis je jeden SQL příkaz (CTE), Pool se nepřidával.
**Proč:** prompt S10 a B9 (jeden klik, Zpět místo dialogů, 15 s); e-maily zákazníkům zatím nejsou (S15), tak nejde čekat na jejich odpověď. Návštěva musí mít pracovníka (migrace 068), šablony oborů pracovníky nezakládají a tým je až S13. Pool by znamenal WebSocket na Vercelu a další závislost.
**Důsledek:** `AGENTS.md` → B9 „Jak je to v kódu (S10)“. S13 (tým) přejmenuje nebo nahradí automaticky založeného pracovníka; S15 doplní e-mail zákazníkovi po potvrzení, změně a zrušení.

### R-045 · Příjem poptávek z webů (2026-10-10)
**Rozhodnutí:** (1) Jedna cesta `ingestRequest` pro API s tajným klíčem, widget s veřejným klíčem, objednávací stránku i „Ověřit napojení“. (2) Bez otevírací doby si zákazník čas navrhne sám (den + čas po 30 min, 7–20 h, 60 dní, bez kontroly obsazenosti); s otevírací dobou se nabízí volné časy (21 dní, nejdřív za hodinu, termíny, blokace pracovníka i celého byznysu) a obsazený čas vrátí `SLOT_TAKEN`; bez kalendáře bez času. (3) Neaktivní předplatné: poptávka se uloží, API vrátí `202` s `notice: SUBSCRIPTION_INACTIVE` (ne chybu — web by zákazníkovi ukázal chybu u uložené poptávky). (4) Zkušební poptávky (`requests.is_test`, `test: true`, Ověřit napojení) se uloží, ale nezakládají zákazníka ani upozornění a nejsou v Dnes, Poptávkách, kalendáři ani hledání. (5) Záznam požadavků `ws.intake_log` (bez IP a osobních údajů, 30 dní). (6) „Poslat návod webáři“ otevře e-mail (`mailto:`) s kódem widgetu, bez tajného klíče — e-maily Workspace jsou až S15. (7) Tajný klíč s hlavičkou `Origin` API odmítne. (8) API přijímá i pražské `date` + `time` místo `start` (widget a weby bez časových pásem). (9) Napojení (veřejný klíč) se zakládá otevřením Nastavení › Napojený web; bez něj widget vrací 404, objednávací stránka funguje vždy. (10) Bez captchy, honeypot + rate limit (DECISIONS #010). (11) QR kód přes existující `qrcode.react`, PNG/SVG se skládá v prohlížeči.
**Proč:** odsouhlaseno v S11 (migrace 076, otevírací doba „navrhne si sám“, mailto, 202 + upozornění). B5: poptávky se ukládají vždy. Plán: zkušební poptávka a zelená fajfka. Bez nové závislosti.
**Důsledek:** `AGENTS.md` → B6 „Jak je to v kódu (S11)“, `docs/workspace/API.md`, `.claude/security/DECISIONS.md` #010, CSP-LOG v4. S13 (otevírací doba) přepne byznys z režimu `free` na `slots` automaticky. S15 doplní e-maily v `afterSave` (`lib/ws/intake/intake.ts`). Nový výpis poptávek musí mít `AND NOT r.is_test`.

### R-046 · Společný proces pro Claude Code a Codex (2026-10-10)
**Rozhodnutí:** společná komunikace a protokol sezení jsou v `AGENTS.md`; `CLAUDE.md` přidává importy a specifika Claude Code. `.claude/skills/` a `.claude/security/` jsou společný zdroj, `.agents/` drží identické kopie pro Codex synchronizované přes `scripts/sync-agent-context.mjs`. Paměť zůstává jediná v `memory/`. Projektová konfigurace Codexu má limit instrukcí 96 KiB a lokální setup/akce; setup instaluje závislosti, neklonuje klíče a nemění skutečnou DB.
**Proč:** Kryštof chce používat projekt stejně v obou nástrojích; nezávislé instrukce a bezpečnostní historie by se rozcházely. AGENTS.md přesahuje výchozí limit Codexu 32 KiB.
**Důsledek:** `AGENTS.md` → Komunikace a protokol sezení / Codex, `docs/CODEX.md`, `.codex/`, `memory/pravidla.md`. Globální skilly a připojení služeb se na jiné prostředí automaticky nepřenášejí.

### R-047 · Stručné vstupní instrukce, podrobnosti podle úlohy (2026-10-10)
**Rozhodnutí:** AGENTS.md obsahuje stručné společné instrukce, kritické zásady a povinné čtení podle úlohy. Úplný původní kontext, postupy a katalogy jsou zachované v závazné docs/AGENTS-REFERENCE.md s číslováním A/B1–B13; mění se tam technická fakta. Paměť a pravidla zůstávají společné pro všechny agenty.
**Proč:** Kryštof požaduje co největší zkrácení AGENTS.md bez ztráty účelu a kontextu; katalogy se nemají načítat při každé úloze.
**Důsledek:** aktualizované odkazy v CLAUDE.md, docs/CODEX.md, memory/index.md a pravidla údržby. Rozhodnutí R-046 dál platí; limit 96 KiB je nyní rezerva, podrobnosti se čtou výslovně podle úlohy.

### R-048 · Částková věrnost jen v korunách bez kurzu (2026-10-10)
**Rozhodnutí:** pravidlo „každých X Kč“ a minimální útrata se použijí jen pro návštěvy v CZK. Návštěva v jiné měně může dostat razítko podle pravidla „zaplacená návštěva“, ale ne podle částky.
**Proč:** bez uloženého kurzu by porovnání EUR s Kč vytvářelo nepravdivé nároky na odměnu.
**Důsledek:** `lib/ws/loyalty.ts`; budoucí práce s cizími měnami vyžaduje samostatné rozhodnutí o kurzech.

---

### R-049 · Peníze: atomické doklady a ověřené sazby (2026-10-10)
**Rozhodnutí:** číslo YYYY-NNNNNN za účet a faktura vzniknou ve stejné transakci se zámkem účtu; platba i převzetí stejné platby zakázky jsou atomické pod RLS. PDF používá stávající Puppeteer/Chromium a lokální písma, bez nové závislosti. Sazby 2026 jsou oddělené od adminu a ověřené na oficiálních zdrojích (docs/workspace/MONEY.md); sociální minimum a první pásmo paušální daně berou zpětnou novelu 2026.
**Proč:** souběh nesmí tvořit duplicitní čísla, díry ani dva příjmy za stejnou platbu; admin předpokládá studentovu vedlejší činnost a má historické pravidlo DPH.
**Důsledek:** DPH za kalendářní rok se dvěma hranicemi, posledních 12 měsíců jsou přehled. Příjmy jsou jen vodítko obratu DPH. Odhad skrytý pro jiný rok, EUR bez kurzu a plátce DPH; výjimky a zaměstnání nejsou zahrnuté. Koncept fakturačního e-mailu odešle až S15; ICS připomíná 7 dní předem.

### R-050 · E-maily: fronta bez častého cronu, vlastní šablony (2026-10-10)
**Rozhodnutí:** (1) E-mail se zařadí do `ws.outbound_messages` a odešle hned po akci (limit 2,5 s, akce na něj nečeká déle), při živém obnovení otevřené aplikace a jednou denně cronem `/api/cron/ws-email` (5:00 UTC). Připomínka termínu odchází den předem ráno, ne přesně 24 h. (2) Šablony jsou vlastní tabulkové HTML v TypeScriptu (`lib/ws/email/layout.ts`), ne React Email — bez nové závislosti a stejná funkce dělá náhled v Nastavení i odeslaný e-mail. (3) Web Push až v S18. (4) Odesílá se jen s `WS_EMAIL_FROM` (ověřená doména), do té doby zprávy čekají; prošlé (připomínka po termínu) se zruší. (5) Odmítnutí, zrušení a přesun čekají 60 s, „Zpět“ e-mail zruší. (6) Zákazníkům jen s aktivním předplatným (R-045), majiteli vždy.
**Proč:** rozhodl Kryštof v S15 (Vercel Hobby = cron 1× denně, R-006; doména zatím neověřená). React Email = 2 závislosti pro pár šablon. Toast „Zpět“ by jinak nestihl zastavit e-mail.
**Důsledek:** `docs/AGENTS-REFERENCE.md` → B7 „Jak je to v kódu (S15)“, `.claude/security/DECISIONS.md` #011, `docs/workspace/SETUP.md` → E-maily. Odchylka od plánu (React Email, přesně 24 h). Při přechodu na Vercel Pro nebo externí cron stačí volat `flushAll` častěji.

### R-051 · Klientský portál: trvalý náhodný odkaz a pravidla změn (2026-10-10)
**Rozhodnutí:** Termín i zakázka mají náhodné UUID v DB pro `/z/[token]`. Odkaz platí, dokud existuje záznam a je zapnutý portál. Zákazník smí termín přesunout nebo zrušit jen do nastaveného počtu hodin předem (výchozí 24 h); konečné kolize hlídá DB. Viditelné zprávy jsou pouze v `ws.job_updates`, interní poznámky se nepublikují.
**Proč:** Odkaz bez přihlášení musí fungovat z e-mailu i telefonu a zůstat jednoduchý; oddělená tabulka zpráv brání náhodnému zveřejnění poznámek.
**Důsledek:** migrace 082, `lib/ws/portal.ts`, `/z/[token]`, Nastavení › Funkce a tlačítka v e-mailech. Veřejné akce mají Zod a limity; bezpečnostní kompromis je v `.claude/security/DECISIONS.md` #012.

### R-052 · Admin nad Workspace: pozvání, novinky, „Učesat text“ bez AI (2026-10-10)
**Rozhodnutí:** (1) Admin čte `ws` vlastníkem tabulek (`lib/ws/admin/db.ts`), zapisuje jen novinky, interní poznámky (`ws.account_admin_notes`, `ws_app` bez práv) a audit (`actor = 'admin'`, bez e-mailu); data klienta mění přes `lib/ws` pod RLS. (2) „Pozvat klienta“ založí Clerk organizaci bez vlastníka, účet s byznysem ze šablony a pozvánku `org:admin`; člena zapíše průvodce `/w/novy` (`ensureMember`), takže to funguje i bez webhooku Clerku. Pozvaný klient platí jako každý jiný (R-038). (3) Novinky: koncept → Zveřejnit v aplikaci → Poslat e-mailem všem (jednou, s potvrzeným počtem příjemců, jen `news_emails`, jen účty existující v okamžiku odeslání). Denní cron posílá jen výslovně odeslané novinky — S15 posílal každou zveřejněnou. (4) Obrázek novinky v DB (PNG/JPEG/WebP do 600 kB podle bajtů), servíruje `/z/novinky/[id]/obrazek`. (5) „Učesat text“ = návod a místní tipy podle pravidel `humanize-text-cs` (`newsTextHints`), žádné volání AI. (6) Kromě 2 položek navigace (layout + `MobileNav`) se admin nemění.
**Proč:** prompt S17 (pozvat bez SQL, novinka v aplikaci i e-mailem, „Učesat text“ jen návod — rozhodnout). AI volání by znamenalo náklady, latenci a text, který by stejně musel projít člověk; pravidla stylu jdou zkontrolovat místně. Obrázek z cizí domény by zablokovala CSP aplikace (`img-src 'self'`), úložiště souborů v projektu není. Webhook Clerku zatím není nastavený.
**Důsledek:** `docs/AGENTS-REFERENCE.md` → B3 „Admin nad Workspace (S17, R-052)“, `.claude/security/DECISIONS.md` #013, migrace 083, `docs/workspace/SETUP.md`.

### R-053 · Next.js 16.4 a React 19 (2026-10-17)
**Rozhodnutí:** celé repo (admin, Workspace, landing) je na `next` 16.4.2 s Turbopackem a `react` 19. Kód přešel na async request API, `middleware.ts` na `proxy.ts` (Node runtime). `@clerk/nextjs` zůstal na 6.39.7 a `next-auth` na 4.24 (obojí podporuje Next 16 a React 19), `lucide-react` zůstal na řadě 0.x, `forwardRef` v `components/ui/*` se nepřepisoval.
**Proč:** Kryštof chtěl Next 16.2. Nejnovější patch té řady 16.2.12 ale podle `npm audit` obsahuje známé zranitelnosti (3× critical: `next/og`, Image Optimization, Windows hosting; opravy až od 16.3.8), proto Kryštof schválil 16.4.2. Aplikace `next/image` ani `next/og` nepoužívá a běží na Vercelu, takže reálné riziko bylo nižší, ale CI audit by zůstal červený. Jeden skok 14 → 16 bez mezistupně 15 zvládly codemody.
**Důsledek:** `proxy.ts` je jediné místo pro Clerk + NextAuth + CSP (logika beze změny). `next lint` v Next 16 není (skript smazán; kontrolu dělá `tsc`). `next.config.mjs` má explicitní `turbopack.root`/`outputFileTracingRoot` — bez něj padá Turbopack na cestě s diakritikou a hlásí cizí lockfile. Další velká verze (Next 17, Tailwind 4, Clerk 7, nodemailer 10) je samostatný krok. Odchylka: R-037 psal, že Clerk 7 vyžaduje Next 15 — upgrade Clerku nebyl při přechodu na Next 16 potřeba.

### R-054 · Nastavení: otevírací doba, pracovníci, dovolené, pořadí (2026-10-17)
**Rozhodnutí:** (1) Bez nové migrace: otevírací doba a směny v `ws.opening_hours` (staff NULL = firma), dovolené a „zavřeno“ jako celodenní blokace v `ws.appointments`, přiřazení v `ws.service_staff`. (2) Uložení nahradí celý týden; pracovník bez vlastních směn pracuje podle firmy, prázdná doba firmy = zákazník si čas navrhne sám (R-045). (3) Posledního aktivního pracovníka skrýt nejde (jinak by `ensureStaff` založil nového se jménem firmy); pracovník se nemaže, jen skryje — termíny zůstávají. (4) „Kdo ji dělá“ se ukazuje až od dvou aktivních pracovníků, prázdný výběr = kdokoli. (5) Pořadí se ukládá hned po puštění (bez tlačítka Uložit), při chybě se vrátí. Kratší blokace (hodiny) zůstávají v kalendáři. (6) `build:check` je od Next 16 obyčejný build v repu — kopie repa pod Turbopackem nefungovala (odkaz na `node_modules` mimo `turbopack.root`) a `next dev` má vlastní `.next/dev`.
**Proč:** prompt S13 (směny, dovolené, kdo dělá, přetažení); datový model z S06 to už unesl a kalendář i volné časy blokace i směny čtou. Ověřeno: build v repu při běžícím dev, dev dál vrací 200.
**Důsledek:** `docs/AGENTS-REFERENCE.md` → B9 „Jak je to v kódu (S13, R-054)“, `lib/ws/hours.ts`, `lib/ws/settings.ts`, `components/ws/settings/{sortable-list,week-hours-editor,team-settings,service-settings}.tsx`, test `ws-settings.test.ts`.

### R-054 · GDPR: výmaz zákazníka, lhůty a zrušení účtu (2026-10-17)
**Rozhodnutí:** (1) Výmaz zákazníka na žádost: zákazník, věrnost, hodnocení, zprávy z portálu, upozornění a e-maily s jeho id se smažou; poptávky, termíny a zakázky zůstanou bez osobních údajů („Smazaný zákazník“, bez kontaktů, poznámek a odpovědí z formuláře), částky a příjmy zůstanou. (2) Vystavené faktury zůstanou s povinnými údaji (jméno, adresa, IČO/DIČ, PDF), smaže se jen e-mail odběratele a vazba na zákazníka; koncepty faktur se smažou. Po 10 letech od konce roku vystavení je denní cron anonymizuje úplně. (3) Zrušení účtu: předplatné ve Stripe skončí hned (bez vrácení nevyčerpané části), byznysy se archivují (zavře se objednávací stránka, widget, API, portál), data 30 dní, během nich obnovení, pak cron smaže účet celý i organizaci v Clerku. (4) Export: ZIP s CSV a PDF bez nové závislosti. (5) Vzhled v cookie pro zařízení, ne v DB. (6) S18 staví na `chore/next-16` ve větvi `ws/s18`.
**Proč:** rozhodl Kryštof 2026-10-17 (pravidla výmazu, 10 let, větev). Faktura je daňový doklad (zákon o DPH § 35, zákon o účetnictví § 31), GDPR čl. 17 odst. 3 písm. b výmaz nevyžaduje; e-mail není povinná náležitost a PDF ho netiskne. Čísla v historii drží přehledy a daně.
**Důsledek:** migrace 084, `lib/ws/gdpr.ts`, `docs/AGENTS-REFERENCE.md` → B3 „GDPR, vzhled a PWA (S18)“, `.claude/security/DECISIONS.md` #014. Nový výpis zákazníků nemusí nic filtrovat (vymazaný zákazník neexistuje); nové osobní údaje v jiné tabulce = doplnit do `ws.erase_customer` a do exportu.

### R-055 · Základní SEO landing page bez klíčových slov (2026-10-17)
**Rozhodnutí:** (1) S05 = jen základní technické SEO: metadata, canonical, Open Graph/Twitter, OG obrázek, ikony, `robots.txt`, `sitemap.xml`, JSON-LD `Organization` + `WebSite` + `SoftwareApplication` (249 CZK měsíčně, bez hodnocení). Výzkum klíčových slov a přepis textů kvůli nim se nedělá. (2) Neveřejné cesty (`/w`, `/r`, `/z`, `/embed`, `/api`, admin) mají `X-Robots-Tag: noindex, nofollow`; `robots.txt` zakazuje jen `/api/`. (3) Právní stránky `noindex, follow` a mimo sitemapu, dokud mají `[DOPLNIT]` (od R-079 indexované a v sitemapě). (4) Bez `FAQPage`. (5) Oborové podstránky se nestaví, jen návrh.
**Proč:** rozhodl Kryštof 2026-10-17 („základní SEO, klíčová slova nepotřebujeme“). Zákaz v `robots.txt` by robotovi nedovolil noindex přečíst a adresa z cizího odkazu by mohla skončit ve výsledcích bez obsahu (odchylka od briefu § 11). Bohaté výsledky FAQ Google v roce 2026 zrušil a jedna odpověď má `[DOPLNIT]`.
**Důsledek:** `components/marketing/seo.ts`, `app/{robots,sitemap}.ts`, `app/(marketing)/{opengraph-image,twitter-image}.tsx`, `next.config.mjs`, `.claude/security/STATE.md`. `SITE_URL` bere `NEXT_PUBLIC_APP_URL` — musí to být hlavní produkční host (apex, nebo www). Po vyplnění právních textů odstranit `LEGAL_ROBOTS` a přidat stránky do sitemapy.

### R-056 · Nodemailer 10 přes legacy peer resolver (2026-10-17)
**Rozhodnutí:** `nodemailer` 10.1.2 se používá pro `lib/email.ts`; `.npmrc` nastavuje `legacy-peer-deps=true`, protože NextAuth 4 deklaruje volitelný peer Nodemailer 7 pro EmailProvider. Aplikace používá jen CredentialsProvider.
**Proč:** Nodemailer 7 obsahoval high zranitelnost; Vercel `npm install` bez resolveru odmítl neshodu peer rozsahu.
**Důsledek:** instalace ignoruje peer rozsahy obecně; při změnách auth/e-mailů znovu ověřit kompatibilitu. Tailwind 3 high nálezy zůstávají, Tailwind 4 je samostatná major migrace.
**Upřesněno:** Z4 (2026-12-01) — `legacy-peer-deps` z `.npmrc` odešel; next-auth v repu od R-105 není a `npm ci` projde bez něj.

### R-057 · Redesign Landing a Workspace: kalendář, příběh poptávky, produktové kapitoly (2026-10-17)
**Rozhodnutí:** nový vizuální směr kombinuje (1) kalendář jako hlavní produktovou plochu, (2) jednu ovladatelnou příběhovou ukázku poptávky na Landing od přijetí po termín, zákazníka a peníze a (3) několik výrazných produktových kapitol. Rozložení a hierarchie se mění, barvy, logo a vizuální identita Dílky zůstávají. Příběhové ukázky na Landing jdou ovládat scrollováním a kliknutím a nepřehrávají se opakovaně automaticky. Směr 4 (přepínání oborů) a 5 (pracovní nástroj jako samostatný vizuální koncept) nebyly vybrány. Backend, produktová pravidla a neodsouhlasené funkce jsou mimo rozsah.
**Proč:** Kryštof 2026-10-17 schválil kombinaci směrů 1–3, zachování vlastní palety a vizuálů a požádal o implementaci v projektu po předání plného kontextu.
**Důsledek:** `docs/REDESIGN-HANDOFF.md` je startovací kontext pro implementaci. V otázkách layoutu a opakovaného přehrávání ukázek má toto rozhodnutí přednost před staršími pokyny v briefu; pravdivá fakta, obsahové limity a systém Dílky zůstávají v platnosti. Před implementací nejprve prověřit současné komponenty a zachovat cizí neuložené změny.

### R-058 · Redesign aplikace Workspace: rozsah, pořadí a rozhodnutí D-1–D-10 (2026-10-18)
**Rozhodnutí:** redesign aplikace `/w/[byznys]` + objednávky `/r` a widgetu podle `docs/workspace/REDESIGN-APP-PLAN.md`, sezení RD00–RD16 (pořadí v plánu, sekce 5; RD16 doporučeně za RD12, RD09 volitelné). Kryštof odsouhlasil 2026-10-18:
- **D-1 soukromí:** úroveň 1 (admin nečte osobní údaje zákazníků klientů, audit + test; sahá na admin, jen s výslovným souhlasem v RD11) + úroveň 2 (režim soukromí v aplikaci). Šifrování sloupců se nedělá.
- **D-2 Návody:** záložky + malé „?“ v záhlaví obrazovek. **D-3 Dnes:** karta zákazníka z třetího sloupce do pravého panelu.
- **D-4 kapacita:** nejdřív více služeb (RD08); skupinové termíny / souběžní zákazníci až v RD09 a rozhodne se znovu.
- **D-5:** QR platba (SPAYD) na fakturách (potřebuje IBAN v profilu dodavatele) i opakované rezervace jsou v rozsahu.
- **D-6:** region Vercelu `fra1` po ověření v dashboardu; projeví se po deployi, ten jen se souhlasem.
- **D-7:** rozpracované změny na `ws/s18` jdou do tří commitů (bezpečnost + migrace 080 + balíčky · landing + redesign R-057 · paměť a dokumenty), po konkrétních souborech a se schválením Kryštofa.
- **D-8:** redesign se vyvíjí na Neon branch s ukázkovými daty (R-041), ne na produkčním Neonu.
- **D-9:** Nastavení z hlavního menu do Účtu, adresy zůstávají.
- **D-10 kontakt zákazníka:** povinný aspoň jeden údaj (telefon nebo e-mail); zatím `mailto:`, přímé odeslání z ZakazIQ po ověření domény v Resendu; osobní zpráva k obsluze smí odejít vždy, nabídky jen se souhlasem.
**Proč:** zadání Kryštofa 2026-10-18 (rychlost, jednoduchost, rezervace pro všechny obory, fakturace, věrnost, daně a soukromí, nastavení, Návody, kontakt jedním klikem); rozfázování a doporučení v plánu.
**Důsledek:** větev `ws/redesign-app` z `ws/s18` (RD00); migrace od 085 se při implementaci připravují a aplikují až po výslovném souhlasu. Kryštof 2026-10-19 schválil aplikaci 080 a 087–091 na produkci; 085/086 byly už dříve aplikované; 084 aplikoval Kryštof 2026-10-31. Admin se nemění (výjimka jen RD11); stav sezení v plánu, sekce 5. Navazuje na R-057.

### R-059 · Kalendář a Zakázky (RD05, RD06): rady k času, barvy, délka, filtry, historie (2026-10-18)
**Rozhodnutí:** (1) Rady k času (`getSlotAdvice`, `lib/ws/slot-advice.ts`) počítá stejná funkce jako objednávka (`computeSlots`), ale bez předstihu (majitel smí zapsat i hned); hledá kolem zadaného času (2 dny zpět, 14 dní dopředu), nikdy do minulosti. Bez nastavené otevírací doby kolizi ověří, návrhy ne a UI odkáže do Nastavení › Otevírací doba. Mimo otevírací dobu je jen upozornění, zapsat jde. (2) Délku termínu jde změnit tažením za spodní okraj nebo výběrem „Délka“ v detailu: začátek se nemění, kolizi rozhodne DB, „Zpět“ 8 s, 15 min až 12 h; **zákazník o změně délky e-mail nedostane**. (3) Barva pracovníka v kalendáři jen při víc pracovnících: uložená `ws.staff.color`, jinak tokeny `--staff-1…5` (světlé i tmavé); nastavení barvy v UI čeká na RD13. (4) Filtry zakázek: *Čeká na mě* = otevřená zakázka v prvním stavu „nová“; *Po termínu* = otevřená zakázka, jejíž poslední termín proběhl a žádný další není; *Bez termínu* = otevřená zakázka bez jediného termínu; otevřená = není uzavřená ani hotovo/zaplaceno/zrušeno. Pohled a filtr jsou v URL (`?pohled=`, `?filtr=`), na telefonu je bez volby výchozí seznam. (5) Historie stavů zakázky se zapisuje do `ws.audit_log` (`job.stage_changed`, názvy stavů opsané) **bez migrace**; starší změny nejsou zaznamenané, zakázka má v historii aspoň den vzniku.
**Proč:** zadání RD05 a RD06 nechalo pojmy otevřené („nová, nepřiřazená“, „po termínu“, „historie stavů beze změny datového modelu“); zvolil jsem nejmenší výklad, který jde ověřit testy a vrátit. E-mail při změně délky by zákazníka rušil bez nové informace (čas začátku je stejný).
**Důsledek:** `docs/AGENTS-REFERENCE.md` → B9 „Jak je to v kódu (RD05, RD06)“. Kdyby se mělo posílat upozornění o prodloužení, doplnit `notify` v `resizeAppointment` (`app/w/[business]/poptavky/actions.ts`). Když se začne psát historie i jinými cestami (potvrzení poptávky, portál), použít stejnou akci `job.stage_changed`.

### R-060 · Objednávka RD07, výběr pracovníka a portál poptávky (2026-10-18)
**Rozhodnutí:** `/r` a widget sdílejí `OrderFlow`; widget vkládá `/r/<slug>?embed=1` přes sandboxovaný iframe. U objednávky lze vybrat „Kdokoli“ (sjednocení volných časů způsobilých pracovníků) nebo konkrétního pracovníka; volba se ukládá do `requests.requested_staff_id` a při potvrzení se předvolí, pokud je pracovník stále aktivní a službu nabízí. `GET /api/public/v1/schema` přidává nepovinné `booking.staff` a `staffId` pro filtrování časů; `POST /requests` přijímá volitelné `staffId`. Poptávka dostane `public_token`; dokud čeká, portál ukáže pouze stav, službu a požadovaný čas bez kontaktních údajů. Jakmile vznikne termín, stejný token ukáže běžný portál termínu. Předběžný soubor ICS z objednávky má `STATUS:TENTATIVE` a neblokuje kalendář.
**Proč:** čas od zákazníka je poptávka, nikoli potvrzený termín; stejný formulář ve stránce i widgetu omezuje rozdíly v pravidlech, přístupnosti a dalších úpravách.
**Důsledek:** migrace `087_ws_objednavka_pracovnik_a_portal.sql` je připravená, na Neonu se nespouštěla. RD10 následně obsadilo číslo 088; pro RD08 je nově 089 (R-061).

### R-061 · Fakturace RD10: profil účtu, bezpečné vrácení platby a pořadí migrací (2026-10-18)
**Rozhodnutí:** profil dodavatele ukládá jedno `ws.accounts.invoice_profile` pro celý účet; vystavená faktura dál nese neměnný snímek údajů. Migrace 088 přidává `invoices.payment_origin` a SECURITY INVOKER `money_unpay`. „Zpět“ smaže jen příjem vytvořený platbou faktury, pokud jej mezitím nepoužila návštěva; převzatou platbu zakázky nebo příjem navázaný na termín od faktury odpojí a zachová. UI nabízí „Zpět“ 8 sekund, databáze odmítne platbu starší než 60 sekund. SPAYD QR se generuje jen pro nezaplacenou vystavenou fakturu v CZK s validním IBANem. Migrace 088 je před RD08; RD08 se posouvá na 089.
**Proč:** dodavatel i faktura jsou společné účtu, ale účetní doklady musí zachovat údaje platné při vystavení. Převzaté/kalendářem využité platby jsou skutečné příjmy a nesmějí se při vrácení omylem smazat.
**Důsledek:** profil mění pouze vlastník přes Nastavení › Firma a fakturace. `scripts/ws-grants.sql` uděluje `ws_app` spouštění obou platebních funkcí; migrace 088 je připravená, neaplikovaná. Rozsah a stav RD10: plán redesignu sekce 5 a `docs/workspace/MONEY.md`.

### R-062 · Kontakt zákazníka (RD16) a pět částí Nastavení (RD13) (2026-10-18)
**Rozhodnutí:** RD16 zachovává D-10: při nové poptávce stačí telefon nebo e-mail; zákaznickou kartu lze doplnit později. Duplicitní kontakt nikdy nepřepisuje jiné záznamy potichu, nabídne sloučení. Ruční zprávy mají pět typů; osobní zpráva k obsluze není blokována odhlášením z nabídek, marketingová nabídka vyžaduje souhlas a při čekání ve frontě se pravidla ověří znovu těsně před odesláním. Odeslání do fronty předchází 60s možnost „Zpět“; bez připraveného Resend transportu se otevře `mailto:` a nic se nevykáže jako odeslané. RD13 seskupuje nastavení do Firma, Nabídka, Objednávky, Zákazníci a Komunikace; původní adresy zůstávají přes přesměrování.
**Proč:** kontakt musí jít doplnit u zákazníka bez ztráty jeho vazeb a nabídka musí respektovat odhlášení; pět sekcí snižuje počet samostatných voleb, aniž by rozbilo uložené odkazy.
**Důsledek:** migrace 089 rozšiřuje pouze `message_settings_type_check`; je připravená, na Neonu neaplikovaná. Vložení RD16 přesunulo budoucí migraci RD08 z 089 na 090 (předchozí odhad v R-061 už neplatí). RD13 nemá migraci. Bezpečnostní review opravilo kódování adresy `mailto:` proti vložení parametrů a skončilo bez otevřených nálezů. Plán a technické podrobnosti jsou v `docs/workspace/REDESIGN-APP-PLAN.md` a `docs/AGENTS-REFERENCE.md`.

### R-063 · Skupinové lekce a soukromí v adminu (2026-10-18)
**Rozhodnutí:** Kryštof schválil RD09: majitel vypisuje jednotlivé budoucí lekce z kalendáře, každá má jednu službu, jednoho pracovníka a kapacitu 2–30 míst. Přihlášky sdílejí jediný blok pracovníka a místo se rezervuje atomicky už při podání; majitel může registraci zavřít/otevřít a každého účastníka potvrdit/odmítnout. Odmítnutí místo uvolní. Čekací listina ani souběžné termíny více zákazníků u pracovníka nejsou v rozsahu. Tím se upřesňuje D-4 z R-058. RD11 zároveň omezuje kód adminu: přestává číst poznámky, volný obsah auditu a osobní/finanční obsah zákaznických tabulek; agregace a údaje účtu, byznysů a členů týmu zůstávají. Vlastník tabulek má stále širší technický přístup.
**Proč:** skupinová lekce dostává pevnou kapacitu bez dvojího blokování pracovníka; omezení adminu naplňuje D-1 bez změny databázové role a její správy.
**Důsledek:** migrace 090/091 jsou aplikované na produkci i testovací DB; RD11 migraci nemá. Technické podrobnosti a omezení ověření jsou v redesign plánu a referenci B9; bezpečnostní rozhodnutí #017.

### R-064 · QR platba v PDF přes balíček qrcode (2026-10-31)
**Rozhodnutí:** SPAYD QR v PDF faktury kreslí `qrcode` 1.5.4 (`QRCode.toString(…, {type:'svg'})`), ne `qrcode.react`. `qrcode.react` zůstává jen pro QR v prohlížeči (Nastavení › Napojený web).
**Proč:** route handlery a server actions běží s React serverovým buildem bez hooků; `QRCodeSVG` volá `useMemo` a PDF s QR na Vercelu padalo (`Cannot read properties of null (reading 'useMemo')`). Vitest to nezachytil, běží s běžným Reactem. Kryštof vybral balíček (MIT) před vložením generátoru do repa.
**Důsledek:** `lib/ws/money/pdf.ts`; v kódu pro server nepoužívat React komponenty s hooky přes `renderToStaticMarkup`.

### R-065 · Kontaktní formulář na landing page (2026-10-31)
**Rozhodnutí:** Kryštof vrací na landing formulář, který zapíše dotaz do Hovorů (`client_leads`) s úkolem odpovědět e-mailem do 24 hodin. Podpora používá adresu `info@vizeon.cz`; hero i footer vedou na formulář a e-mail zůstává jako přímá záloha. Vstup chrání serverová Zod validace, honeypot, časový filtr a rate limit `landing_contact`; `/api/public/leads` se nepoužije.
**Proč:** návštěvník může poslat dotaz bez otevření e-mailového klienta a dotaz se objeví v existujícím pracovním seznamu.
**Důsledek:** implementace v `app/(marketing)/actions.ts` a `components/marketing/`; admin soubory se nemění. Rozhodnutí nahrazuje část R-032, která formulář odkládala. Retence kontaktů a právní popis zůstávají součástí právní přípravy spuštění.

### R-066 · Bezplatný pilotní klient (2026-10-31)
**Rozhodnutí:** první pilotní klient ZakazIQ nebude platit.
**Proč:** Kryštof to potvrdil při přípravě launch plánu.
**Důsledek:** délku pilotu a způsob nastavení ve Stripe je nutné doplnit před vytvořením live nabídky; konkrétní pilotní firmu určit samostatně.

### R-067 · Výraznější rozložení při zachování Dílků (2026-10-31)
**Rozhodnutí:** Kryštof požádal o výraznou změnu kompozice, hierarchie a hustoty Landing i Workspace při zachování identity Dílky. Příběh v úvodu má otevřený kalendář s detailem a střídmé pole dílků; na Dnes je kalendář na široké obrazovce hlavní plochou vedle věcí k vyřízení, na telefonu je časově řazená agenda. Široký postranní panel používá popisky vedle ikon.
**Proč:** původní celoplošné pole dílků a velká ukázka s rovnocennými pilulkami působily podle Kryštofa šablonovitě a překrývaly hierarchii obsahu.
**Důsledek:** pravidla a rozměry jsou v `DESIGN.md`, scéně `components/marketing/live-demo.tsx` a sdílené kostře `components/ws/app/`; produktová fakta a stavová pravidla R-057 se nemění.

### R-068 · Interaktivní pole a otevřenější Landing (2026-10-31)
**Rozhodnutí:** R-068 upřesňuje pouze Landing z R-067: v hero zůstává plná interaktivní mřížka Dílků v původních barvách; mohou ji doplnit jemné perspektivní, světelné a stavové pohyby. Odstranit dekorativní rámečky, které neukazují skutečné rozhraní. CTA pravdivě uvádí 14 dní zdarma, kartu při registraci, potom 249 Kč měsíčně a možnost zrušit.
**Proč:** Kryštof chce zachovat živý motiv a produktovou osobitost, ale omezit opakované AI šablonové panely. Přesvědčivý dojem má vycházet z konkrétních ukázek a jasných podmínek.
**Důsledek:** výjimka platí jen pro Landing; Workspace a barvy Dílků se nemění. Pohyb respektuje `prefers-reduced-motion`; bez nové závislosti. Podrobnosti v `docs/landing/PROJECT-BRIEF.md`.

### R-069 · Požadavky klientů z portálu, zadání vkládá člověk (2026-11-01)
**Rozhodnutí:** Kryštof schválil první krok většího nápadu: klient na stávajícím portálu `/p/[token]` (bez přihlášení) napíše nebo nadiktuje požadavek; systém z něj udělá shrnutí a návrh zadání pro Claude Code, upozorní Kryštofa (zvonek, e-mail) a ten zadání zkontroluje a vloží do projektu sám. Hlas se přepisuje přes OpenAI (výchozí `gpt-4o-transcribe`, název modelu v env), audio se neukládá, ukládá se jen text. Automatické spuštění Claude Code z klientova textu (Channels, Routines API) se nedělá. Odloženo a nerozhodnuto: přihlášený klientský prostor, automatické hlášení práce z Claude Code do systému, redesign adminu.
**Proč:** inbox s ručním vložením je nejbezpečnější varianta (text klienta je nedůvěryhodný vstup pro agenta s přístupem k počítači) a nejlevnější; hlas stojí asi 0,07–0,14 Kč za minutu podle agregátorů, ceník OpenAI jsem neověřil. Přihlášený prostor a hlášení z Claude Code potřebují samostatné rozhodnutí o umístění (rozšířit Workspace, nebo samostatný modul) a Workspace ještě nemá produkční Clerk, Stripe live ani ověřený Resend.
**Důsledek:** migrace 092 je připravená, neaplikovaná. Funkce běží na větvi `ws/redesign-app`, na produkci půjde až s jejím sloučením. Poskytovatel přepisu je zpracovatel osobních údajů: doplnit do právních textů a ověřit DPA a evropskou rezidenci. `.claude/security/DECISIONS.md` #018.

### R-070 · Klientský prostor, hlášení práce a nový admin: rozsah a rozhodnutí D-K1–D-K11 (2026-11-01)
**Rozhodnutí:** Kryštof zadal „implementuj veškeré kroky“ plánu `docs/klientsky-prostor/PLAN.md`; tím jsem přijal **doporučení z plánu** u všech D-K1–D-K11 (každé zvlášť nepotvrzoval, napravit lze kdykoli): D-K1 `/klient` s Clerkem a schématem `portal`; D-K2 `/p/[token]` zůstává jako čtení; D-K3 víc členů na klienta; D-K4 součást zakázky (zdarma); D-K5 hlášení se vždy schvalují (automatické publikování nezavedeno); D-K6 layout + Dnes + detail zakázky, Hub stranou; D-K7 úroveň 1 a 2, úroveň 3 ne; D-K8 soubory odloženy (KP08 nezačato); D-K9 práce na `ws/redesign-app`; D-K10 retence 3 roky (nezavedeno, patří do KP10); D-K11 firma klienta je `portal.clients`. Platí zásada: cokoli zvenku je koncept ke schválení, nic se nespustí ani nepublikuje samo.
**Proč:** zadání Kryštofa 2026-11-01; plán počítal s těmito doporučeními.
**Důsledek:** `docs/klientsky-prostor/PLAN.md` (stav sezení v sekci 6), R-071–R-073, `.claude/security/DECISIONS.md` #019–#020. Navazuje na R-069.

### R-071 · Kostra administrace na Dílky, obsah beze změny (2026-11-01)
**Rozhodnutí:** `/dashboard` a `/alteno` mají společnou kostru (`components/admin/admin-shell.tsx`): postranní menu, spodní lišta na telefonu, hledání ⌘K. Kostra používá barevné tokeny Dílků v samostatném rozsahu `data-app="admin"` (`app/admin-tokens.css`, bez přepsání proměnných shadcn); obsah stránek zůstává na původním vzhledu (Inter, `brand-*`) a přepíná se po stránkách. Hub si nechává vlastní postranní panel. `/dashboard` je nově Dnes, seznam zakázek je `/dashboard/zakazky` (obě firmy), detail zakázky má záložky. Starý `MobileNav` smazán.
**Proč:** zadání „admin je škaredý a roztříštěný“ (KP01/KP02) při minimálním riziku pro produkční admin: žádná stránka neztratila funkci, staré adresy fungují.
**Důsledek:** upřesňuje R-027 (admin se vzhledově mění jen v kostře). `docs/admin/AGENTS-ADMIN.md` → Kostra administrace. Nová stránka adminu = položka v `lib/admin-nav.ts`.
**Nepřevedeno:** změna stavu a fáze jedním klikem se „Zpět“ (`updateProject` posílá klientovi e-mail, „Zpět“ by ho poslal podruhé).

### R-072 · Aktivita zakázky a hlášení z Claude Code (2026-11-01)
**Rozhodnutí:** zprávy „co se udělalo“ jsou v `project_activity` (migrace 093) jako koncept → schválit → klient je vidí na `/p` i `/klient`. Souhrnný e-mail klientovi max. 1× za 24 h. Klíč projektu pro Claude Code (`project_agent_keys`, migrace 094, vlastní `AGENT_KEY_PEPPER`) umí jen uložit koncept; server zakrývá klíče, tokeny, connection stringy, `.env` řádky a cesty v domovské složce a takový koncept nejde schválit bez úpravy. Skript `scripts/zakaziq-report.mjs`, skill `zakaziq-hlaseni`, návod `docs/klientsky-prostor/NAPOJENI-CLAUDE-CODE.md`.
**Proč:** KP03/KP04; klíč leží v cizím projektu a může uniknout, proto nejmenší možná síla (DECISIONS #019).
**Důsledek:** hlášení dělá člověk po člověku schválením. Automatické publikování (D-K5) až po důvěře. Hook v návodu je jen připomenutí na konci sezení (`SessionEnd`); pole vstupu hooků jsem nečetl celá.

### R-073 · Klientský prostor: schéma portal, pozvánky, Clerk bez organizací (2026-11-01)
**Rozhodnutí:** `/klient` pro přihlášené klienty (Clerk, bez organizací), data ve schématu `portal` a role `portal_app` bez práv do `public` (migrace 095, 096; `scripts/portal-create-role.js`, `DATABASE_URL_PORTAL`). Do `portal` jde jen schválené triggerem (vybrané sloupce zakázky, aktivita `published`). Klient zapisuje požadavek, zprávu a hodnocení jen funkcemi `portal.submit_*` (členství, limity, zápis i do interních tabulek admina). Vstup přes jednorázovou pozvánku (HMAC hash, 14 dní, volitelně vázaná na ověřený e-mail, uplatnění tlačítkem). Hodnocení se nabídne samo, když je zakázka hotová nebo zaplacená (jednou na člena). Správa v adminu `/dashboard/klientsky-prostor`. Předání do Claude Code úroveň 2: tlačítko „Příkaz pro terminál“ (text v souboru přes heredoc, ne v `$(…)`; první verze s `$(…)` se při zkoušce v bash 3.2 dala zneužít řádkem `)"` v textu).
**Proč:** KP05–KP07, KP09; oddělení klientů nesmí záviset na jedné podmínce v kódu (DECISIONS #020).
**Důsledek:** `proxy.ts` má pro `/klient` a `/api/klient` vlastní Clerk middleware, CSP `workspace` s Clerkem i na `/klient` (CSP-LOG v6), `microphone=(self)` i na `/klient/*`. Odchylka od plánu: formulář požadavku v prostoru je společná komponenta `ClientRequestBlock` v původním vzhledu (`brand-*`), ne přepsaná do Dílků.

### R-074 · Zrušení účtu ke konci zaplaceného období (2026-11-01)
**Rozhodnutí:** (D5) po zrušení účtu doběhne předplatné do konce zaplaceného období (`cancel_at_period_end` ve Stripe, i během zkušební doby), nic se nevrací ani nedoplácí. Až předplatné skončí, účet se zavře (archivace byznysů) a teprve pak běží 30denní lhůta do výmazu. Nezaplacené předplatné (`past_due`, `unpaid`…) končí hned. Před koncem období jde zrušení vzít zpět („Nechat účet“), obnovení předplatného v Portalu naplánování zruší.
**Proč:** rozhodl Kryštof 2026-11-01 (doporučená varianta): zákazník nepřijde o zaplacené dny a odpadá spor o vrácení i poplatky za refundace.
**Důsledek:** migrace 097 (`accounts.close_scheduled_at`, `ws.schedule_close_account`, `unschedule_close_account`, `finish_scheduled_close`, `scheduled_closings`), dokončení z webhooku Stripe a záložně z cronu `ws-gdpr`. Customer Portal ve Stripe live nastavit na zrušení ke konci období. Upravuje R-054 bod 3. Reference B3 „Zrušení účtu“, `/podminky`.

### R-075 · Hlavní host www.zakaziq.cz (2026-11-01)
**Rozhodnutí:** (D1) hlavní adresa je `https://www.zakaziq.cz`, apex přesměrovává na www. `NEXT_PUBLIC_APP_URL`, webhooky Stripe a Clerku, canonical, sitemap a `security.txt` míří na www.
**Proč:** rozhodl Kryštof 2026-11-01; Stripe webhook nenásleduje přesměrování, Vercel už www používá.
**Důsledek:** `.env.example`, výchozí `SITE_URL`, kód widgetu na landing a `security.txt` přepnuté na www. `NEXT_PUBLIC_APP_URL` ve Vercelu Production se mění až s nasazením Workspace (dnes ho používá starý admin build).

### R-076 · Retence dat klientů: 3 roky od posledního pohybu dokončené zakázky (2026-11-01)
**Rozhodnutí:** (D-K10) dokončená zakázka (`done`/`paid`), na které se 3 roky nic nestalo (změna zakázky, aktivita, požadavek ani zpráva), přijde o aktivitu, požadavky (`client_requests`, `portal.requests`), zprávy a slovní hodnocení. Zakázka, cena, platby a číselné hodnocení zůstávají. Pozvánky do klientského prostoru se mažou 90 dní po použití, zrušení nebo vypršení. Rozpracované zakázky se nemažou. Žádost GDPR se řeší okamžitě ručně.
**Proč:** Kryštof 2026-11-01 odsouhlasil návrh („pojďme do toho“) k D-K10 z R-070. Lhůta od posledního pohybu chrání klienta, který se ke staré zakázce vrátí.
**Důsledek:** migrace 098 (`public.purge_client_retention`, jen vlastník tabulek), cron `/api/cron/client-retention` denně 3:30 UTC, `lib/client-retention.ts`, test `lib/__tests__/client-retention.test.ts`. Zmínit v právních textech (KP10).


### R-077 · Objednávací stránka jen po dokončené registraci (2026-11-03)
**Rozhodnutí:** `/r/[slug]` a widget podle slugu fungují jen pro účet, který aspoň jednou dokončil Stripe Checkout (má řádek ve `ws.subscriptions`). Po skončeném nebo nezaplaceném předplatném se poptávky přijímají dál (R-045, B5). Nedokončené registrace se nemažou (AGENTS.md: účty ani data se kvůli neplacení nemažou); případný úklid je samostatné rozhodnutí.
**Proč:** review před spuštěním 2026-11-03, opravu Kryštof zadal („oprav vše“). Účet s byznysem vzniká před Checkoutem (R-038). Kdokoli by tak dostal zdarma veřejnou objednávku na zakaziq.cz pod libovolným názvem firmy a poptávky skutečných lidí by nikdo nečetl.
**Důsledek:** migrace 099 (`ws.business_by_public_slug`), test v `ws-intake.test.ts`. Klíče webu (API, widget s klíčem) se nemění. Pozvaný klient (S17) má objednávací stránku až po dokončení Checkoutu. `.claude/security/STATE.md` → Aplikace.
### R-078 · Nadpisy landing page bez vzhledu AI šablony (2026-11-03)
**Rozhodnutí:** nadpis na landing page je jedna obyčejná věta jedním písmem (Instrument Sans). Nemá kurzívu Instrument Serif v druhé půlce ani štítek nebo číslo sekce nad sebou („01 — Proč to řešit“, „01 / 04“). Popisek „Ukázka“ je malým textovým písmem, ne verzálkami v JetBrains Mono. Hero zůstává „Každá poptávka na svém místě.“ (bez kurzívy). Nové nadpisy: „Den, kdy máte plné ruce.“, „Co vám zůstane po návštěvě.“, „Od objednávky po zaplacení.“, „Zapněte si jen to, co použijete.“, „Web vám postavím a rovnou napojím.“, „Všechny funkce za jednu cenu.“, „Než se zaregistrujete.“, „Máte ještě nějaký dotaz?“, v patičce „První poptávku můžete přijmout ještě dnes.“
**Proč:** Kryštof 2026-11-03 chtěl, aby landing nepůsobila jako vygenerovaná. Kontrola skillem `design-taste-frontend` našla kurzívu ve 12 nadpisech, 64 drobných štítků verzálkami a stejný vzorec „Věta. Druhá věta.“ v každé sekci.
**Důsledek:** upravuje R-021 (serifová kurzíva se na nadpisech landing page nepoužívá, ve Workspace zůstává) a R-031 (pořadí sekcí platí, čísla se nezobrazují). Mono jen pro časy, data a částky. `SectionHead` nemá `number`, `label` ani `accent`. Upraveno v `docs/landing/PROJECT-BRIEF.md`, `DESIGN.md` a `.impeccable/design.json`.

### R-079 · Právní texty připravil agent, schvaluje Kryštof (2026-11-03)
**Rozhodnutí:** obchodní podmínky, ochrana údajů a zpracovatelská smlouva (čl. 28 GDPR) jsou na webu v plném znění. Napsal je agent podle skutečného chování aplikace a zákona, na zadání Kryštofa („pojďme to vyřešit“). Provozovatel podle ARES: Kryštof Sobotka, Kamenice 64, 294 04 Dobšín, IČO 29977231, živnostenský úřad Magistrát města Mladá Boleslav, neplátce DPH. Volby, které agent zvolil a Kryštof 2026-11-03 potvrdil: služba jen pro podnikatele (ne spotřebitele); odpovědnost omezená na zaplacené za 12 měsíců (ne úmysl, hrubá nedbalost, přirozená práva); změna podmínek, ceny i odebrání funkce oznámení 30 dní předem; nový zpracovatel 14 dní předem s možností ukončit; porušení zabezpečení oznámit do 48 h; audit 1× ročně na náklady správce; ukončení služby z naší strany s výpovědí 3 měsíce a vrácením předplaceného; dotazy z kontaktního formuláře nejdéle 3 roky od poslední komunikace; ze záloh databáze data zmizí nejpozději do 30 dní (maximum historie Neonu).
**Proč:** blokovalo spuštění (LAUNCH-PLAN stopa A). Fakta ověřená v kódu (lhůta po nezaplacení 7 dní, zrušení R-074, výmaz R-054, IP u formuláře 1 den, otisk IP u poptávek, odhlášení v nabídkách) a v ARES; region Neonu podle záznamu RD00 (eu-central-1).
**Důsledek:** nahrazuje R-023 v části „právní texty se negenerují“. Údaje provozovatele a seznam zpracovatelů jen v `components/marketing/legal.ts` (patička, tři stránky, záznam o zpracování v Účtu); nový zpracovatel nebo změna chování = upravit text a `LEGAL_VERSION` a oznámit e-mailem. Souhlas s podmínkami pod tlačítkem „Pokračovat k platbě“. Stránky jsou indexované a v sitemapě (konec `LEGAL_ROBOTS` z R-055). Neon nesmí držet historii, snímky ani větve s produkčními daty déle než 30 dní, jinak upravit text. Kontrolu právníkem Kryštof nechce (2026-11-03), texty platí tak, jak jsou.

### R-080 · Řemeslné skilly třetích stran: co se vzalo, co ne a čím jsou omezené (2026-11-10)
**Rozhodnutí:** (1) `impeccable` zůstává v repu (4.8.2, engine 0.1.22) a synchronizuje se do `.agents/`. (2) Ostatní řemeslné skilly jsou **uživatelské** (`~/.claude/skills/`, `~/.agents/skills/`), nejsou součástí repa a nepřenesou se na jiný počítač ani do worktree; `design-taste-frontend` (tasteskill 2.5.1) tím z repa odešel. (3) Nainstalováno 9 skillů z `emilkowalski/skills` (pohyb, telefon, odolnost UI, sonner), 4 z `vercel-labs/agent-skills`, 5 z `affaan-m/ecc` a `grill-me` + `grilling` z `mattpocock/skills`. (4) Žádný z nich nepřebíjí pravidla projektu; kdy co a čím je to omezené je v referenci → Skills. (5) tasteskill má ze `SKILL.md` odstraněný Stop hook, gate (`scripts/gate.mjs`) se pouští ručně.
**Proč:** Kryštof 2026-11-10 vybral „vybraná sada + pár z ECC“, „upgrady v repu, nové uživatelsky“ a „bez Stop hooku“. 37 MB assetů tasteskill by se synchronizací do `.agents/` zdvojilo a zůstalo natrvalo v git historii, a jeho hlavní hodnota je stavba nových webů (weby klientů), ne hotová landing page ZakazIQ s Dílky. Harness `affaan-m/ecc` (314 skillů, 71 agentů, 98 příkazů, 7 hooků, vlastní `CLAUDE.md` a `AGENTS.md`) se nebral celý: šel by do křížku s R-013, R-046 a R-047 a popisky všech skillů se načítají do každého sezení. Stop hook tasteskill by pouštěl Node a Chrome po každém zastavení (timeout 600 s) i v sezeních, kde se landing neřeší.
**Důsledek:** záměrně **nenainstalováno** — `deploy-to-vercel` a `vercel-cli-with-tokens` (deploy jen se souhlasem, B12), `writing-guidelines` a `copy-lint` tasteskill jako pravidlo (pravidla anglické prózy; na české texty platí `zakaziq-ux-texty-cs` a `humanize-text-cs`), `conventional-commit-review` (commity jsou `ws/oblast: …`, R-015), `architecture-decision-records` a `design-system` z ECC (rozhodnutí patří do `memory/memory.md` jako `R-xxx`, vzhled do `DESIGN.md` a Dílků), `security-review` z ECC (překrývá B13 a `web-security-review`), `react-performance` z ECC (je to kopie `react-best-practices`), `animate-expo`, `write-swift`, `react-native-skills`, `react-view-transitions`. `e2e-testing` **není** schválení Playwrightu — nová závislost potřebuje vlastní rozhodnutí. Po reinstalaci počítače je nutné uživatelské skilly nainstalovat znovu. Zdroje: `leonxlnx/taste-skill`, `emilkowalski/skills`, `vercel-labs/agent-skills`, `affaan-m/ecc`, `mattpocock/skills` (MIT), `pbakaus/impeccable` (Apache-2.0).

### R-081 · Dílky jsou vizuální systém i v admin konzoli (2026-11-10)
**Rozhodnutí:** design systém Dílky platí pro celé repo včetně admin konzole (VIZEON, ALTENO, Hub). Paleta Dílků se přesouvá na `:root` (nový `app/tokens-dilky.css`), Inter z Google Fonts se ruší, admin dědí Instrument Sans a `components/ui/*` se v adminu odemkne (`PortalContainerProvider`, shadcn proměnné v rozsahu `[data-app="admin"]`). Admin **nemá** tmavý režim. Rozsah: mechanické sjednocení všude (`brand-*` → `navy-*`, odznaky, rádiusy, písmo) + ruční překreslení denně používaných obrazovek. Hub je v rozsahu.
**Proč:** Kryštof 2026-11-10: „je to moc retro, škaredé CRM oproti tomu SaaS, nechci se za to stydět." Dva vizuální systémy v jednom repu zdražují každou změnu. Hodnoty `brand-50…950` jsou shodné s `--navy-*` ve všech 11 odstínech (ověřeno), takže přejmenování je opticky neutrální.
**Důsledek:** **přepisuje R-027** („admin se nesmí změnit ani o pixel") a **rozšiřuje R-071** (dosud jen kostra). Ruší zákaz v `DESIGN.md` i obě výjimky `inter` v `.impeccable/config.json`. Past: `navy-*` je `var(--navy-…)` jen v `[data-app]`, zatímco `brand-*` je pevný hex — bez palety v `:root` by přejmenování rozbilo barvy klientům v portálu `/p`, `/h` (importuje `StatusBadge`, `FeedbackBlock`, `SurveyForm`, `BookingCTA`, `ClientRequestBlock`). Plán: `docs/admin/MODERNIZACE-ADMIN-PLAN.md` sekce 4.

### R-082 · Modernizace adminu paralelně se spuštěním Workspace (2026-11-10)
**Rozhodnutí:** admin se modernizuje na vlastní větvi `admin/modernizace` a **neblokuje** spuštění Workspace. Rozfázováno do sezení AD00–AD18 (`docs/admin/MODERNIZACE-ADMIN-PLAN.md`, prompty `new - area of zakaziq/prompty/admin/`). Migrace se jen připraví, aplikuje je Kryštof, číslování od 100. Žádný nový npm balíček. Testovací data: admin migrace na testovací Neon + `scripts/admin-seed.mjs` po vzoru `ws-seed.mjs`.
**Proč:** Kryštof 2026-11-10 vybral „paralelně"; zbývající kroky launche jsou hlavně na jeho straně (Stripe live, Google OAuth, migrace 097–099, Vercel Pro).
**Důsledek:** **otevřené:** nová kostra adminu (R-071) leží jen na `ws/redesign-app` (92 commitů před `main`, opačně 0 → sloučení je fast-forward), takže admin se na produkci dostane až s jejím sloučením. Varianty a doporučení jsou v plánu, sekce 8 (otázka A) — rozhodnutí o nasazení Kryštof ještě neudělal. Soubory `app/globals.css`, `tailwind.config.ts`, `next.config.mjs`, `lib/security/csp.ts` a `app/layout.tsx` mění jen admin větev, Workspace si je bere rebasem.

### R-083 · Faktury se budou vystavovat v adminu (2026-11-10)
**Rozhodnutí:** admin bude faktury vystavovat, ne jen archivovat cizí PDF. Rozšíří se tabulka `invoices` (`kind` s `DEFAULT 'archived'`, `items jsonb`, `issuer jsonb`), ne nová evidence; číslo přidělí atomická funkce `admin_invoice_issue` se zámkem po vzoru `ws.money_issue`; profil dodavatele v `admin_settings`, na dokladu snímek. PDF se **sdílí** s Workspace (`lib/invoice-pdf/render.ts` vytažený z `lib/ws/money/pdf.ts`), QR přes už přítomný `qrcode`. Archiv cizích PDF a dnešní `syncInvoiceTransaction` zůstávají funkční.
**Proč:** Kryštof 2026-11-10: „zjednodušit fakturaci, nemuset furt něco opisovat." Dnes dělá fakturu v jiném nástroji a do adminu nahrává PDF; číslo, splatnost, IČO a odběratel vypisuje ručně u každé faktury znovu, IČO/DIČ klienta v DB vůbec není.
**Důsledek:** migrace 103 a 104; `DEFAULT 'archived'` nechá každý existující řádek archivem, takže dnešní obrazovky se nemění. Opraví se i to, že **EUR faktura se v ledgeru sčítá s korunami** (`finance_transactions` bez `currency`). Vědomě se nechává: `updateProject` přepisující `declared`, dvě sady daňových sazeb, `pdf_data bytea` v řádku. ARES lookup potřebuje vlastní rozhodnutí (R-086 v AD12).

### R-084 · AI v adminu navrhuje, člověk potvrzuje; kontakt odkazy, ne VoIP (2026-11-10)
**Rozhodnutí:** (1) AI asistent z věty udělá **strukturovaný návrh akce** (Zod + `messages.parse`, ne tools), uloží ho jako koncept do `ai_suggestions` a provede ho až server action po kliknutí; nikdy nezapíše, neodešle ani nesmaže nic sám. (2) Modely na jednom místě (`lib/ai/models.ts`): haiku na odvozování a čtení PDF **místo dnešního `claude-opus-5`** (~50× dražší na tutéž práci), sonnet na asistenta. (3) Kontakt jedním klikem přes `tel:`, `mailto:`, `sms:` a WhatsApp + šablony zpráv, které plní odkaz a neposílají samy. **VoIP se nedělá.**
**Proč:** Kryštof 2026-11-10 vybral „navrhne, potvrdím klikem" a „jedním klikem přes telefon/Mac". Text od klienta je nedůvěryhodný vstup (R-069), takže AI nesmí konat; strukturovaný výstup navíc obchází to, že vynucené `tool_choice` na opus-5-5 a sonnet-5-5 vrací 400.
**Důsledek:** migrace 105. Povinná součást: oprava `app/api/ai-assistant/route.ts`, který dnes přijímá `systemPrompt` i `messages` z prohlížeče bez validace (jediná ochrana je přihlášení) — zápis do `.claude/security/`. Seznam „co asistent nesmí" je v plánu, sekce 5 (AD14).

### R-085 · Paměť projektu: předvyplnění z historie a AI shrnutí odděleně (2026-11-10)
**Rozhodnutí:** dvě oddělené vrstvy. (1) **Deterministické předvyplnění** (`lib/admin/memory/facts.ts`) — čistě SQL nad historií, bez AI, nikdy se neukládá jako text; **jen tohle plní formuláře.** (2) **AI shrnutí kontextu** (`project_memory`, scope projekt/kontakt/globální) — zapisuje se na kliknutí, nebo cronem jako „Návrh paměti" s `confirmed_by IS NULL`; nepotvrzené je označené a vyprší za 90 dnů. Do paměti se nesmí dostat klíče ani connection stringy — každý text projde `redact()` z `lib/project-activity.ts`.
**Proč:** Kryštof 2026-11-10 vybral „paměť + shrnutí od AI". Do předvyplněného pole ale nesmí vstoupit text, který napsal model — jinak by se vymyšlený údaj tvářil jako historický fakt (B10).
**Důsledek:** migrace 105 společně s R-084. Retence 3 roky od posledního pohybu podle R-076, smazání kontaktu maže i jeho paměť (`ref_id` je polymorfní, FK to neudělá), řádky paměti patří do exportu údajů.

### R-087 · Hub se ruší, admin má jednu navigaci (2026-11-10)
**Rozhodnutí:** `/hub` zaniká. Finance a daně, Projekty a Startup se přesouvají do hlavní navigace (`/dashboard/finance`, `/dashboard/projekty`, `/dashboard/startup`), `/hub/*` trvale přesměrovává. Admin má jedno menu se čtyřmi skupinami: Přehled, Práce, Peníze, Osobní. `components/HubSidebarNav.tsx`, `app/hub/layout.tsx` i `app/hub/page.tsx` se mažou; maže se i mrtvé `app/dashboard/projekty/**` (559 ř., duplikát po R-007). Dnes dostane sloupec „Jak se daří tenhle měsíc" z existujících `getBusinessIncome`, `calculateTax` a `getInvoices`.
**Proč:** Kryštof 2026-11-10 večer: „pro celou appku platí jeden přehled". Dvě navigace a tři layouty znamenaly dva světy a žádné společné číslo. Zrušený Hub se navíc nemusí překreslovat do Dílků, takže to ubírá práci v AD05 i AD17.
**Důsledek:** **mění R-081** v části „Hub je v rozsahu modernizace" — modernizuje se celý admin, ale Hub se místo překreslení ruší. Provádí AD03; plán `docs/admin/MODERNIZACE-ADMIN-PLAN.md`.
**Provedeno 2026-11-11 (AD03), se třemi upřesněními:** (1) kalkulačka **Výkonnost podnikání** z `/hub/byznys` se nemazala, přesunula se do Finance › Podnikání — rozcestník s dlaždicemi byl duplicitní s menu, ale kalkulačka počítá z reálných dat. (2) **Kontakty v menu zatím nejsou**: obrazovku staví AD09 a menu nemá slibovat, co neexistuje; Dokončené a Hodnocení v Práci zůstávají do AD11/AD16 (R-090). (3) Skupin je nakonec **pět** (SaaS část Klienti zůstala zvlášť) a na spodní liště telefonu je místo Požadavků klientů hlavní inbox **Poptávky z webů**.

### R-088 · Alteno není byznys, ale zdroj poptávky (2026-11-10)
**Rozhodnutí:** VIZEON a ALTENO přestávají být dva byznysy. Zůstává jeden byznys se třemi zdroji poptávek: **vizeon.cz, alteno.cz, prvotka.cz** (estetik.cz má být jeden řádek konfigurace). Sloupec `business` se **přejmenuje na `lead_origin`** (nezahazuje se — ruční zakázka z `/alteno` má `source='manual'` a informace o původu je jen tam). Funkce `is_vizeon_pending()` a `is_alteno_pending()` nahradí generovaný sloupec `lead_pending`. Sekce `/alteno/**` zaniká a přesměrovává; `lib/business.ts` se mění na `lib/lead-origins.ts`. Veřejná API `/api/public/booking/alteno` a `/api/public/alteno-leads`, jejich payload i klíče `ALTENO_API_KEY` a `ALTENO_LEAD_WEBHOOK_SECRET` **zůstávají beze změny** — volá je cizí repozitář.
**Proč:** Kryštof 2026-11-10: „Alteno neruším, poptávka furt přijít může, jen to chci dát jako součást Vizeonu." Kryštof dnes dělá weby, e-shopy, design i automatizace — je to jeden byznys. Dvojí model stál sedm míst s natvrdo zapsaným `business: 'vizeon'` (tabulky `completed_projects`, `project_surveys` a `client_leads` sloupec nikdy neměly) a ALTENO zakázky kvůli němu neměly fakturaci ani dokončení.
**Důsledek:** **mění R-008.** Staré ALTENO zakázky získají fakturaci, dokončení i poznámky schůzek; historická ALTENO data se objeví v kalendáři a Hovorech, odkud byla dosud filtrovaná. Rate limit zůstává per zdroj. Migrace 102, provádí AD02.
**Provedeno 2026-11-11 (AD02), s dvěma upřesněními:** (1) místo slití `alteno_confirmed` do `vizeon_confirmed` vznikl **jeden nový příznak** `lead_confirmed` + `lead_confirmed_at`; staré příznaky zůstávají a drží je v souladu trigger, takže se zahodí samostatnou migrací až po provozu. (2) Přejmenování sloupce je nekompatibilní se starým buildem adminu, proto se **migrace 102 aplikuje na produkci jen spolu s nasazením větve** `admin/modernizace`, ne dřív. Názvy env proměnných s klíči jsou v `LEAD_ORIGIN_KEYS` odděleně od `LEAD_ORIGINS`, protože ten se importuje i do klientských komponent.

### R-089 · Škola, Sport a zdraví, Plány a Šablony webu se mažou (2026-11-10)
**Rozhodnutí:** z adminu mizí celé sekce Škola (`/hub/school`), Sport a zdraví (`/hub/sport`), Plány (`/hub/plany`) a Šablony webu (knihovna i bloky u zakázek) — kód i **tabulky**: 23 tabulek `school_*`, `nutrition_logs`, `workout_logs`, `health_scores`, `weight_logs`, `plan_*`, `plans_legacy_archived` (migrace 100) a `project_blocks` + `block_templates` (migrace 101). Odchází i cron `scrape-school`, `lib/lernsax.ts`, `lib/besteschule.ts` a `lib/fatsecret.ts`. **Před spuštěním migrací se obsah vyexportuje do CSV mimo repo.**
**Upřesněno 2026-11-11 (AD01):** závislost `@dnd-kit/*` **zůstává** — používá ji `components/ws/settings/sortable-list.tsx` (pořadí služeb, stavů, kolonek a pracovníků v Nastavení Workspace, R-054). Odstranění by rozbilo Workspace.
**Proč:** Kryštof 2026-11-10: „to už nemá absolutně žádný smysl". Nepoužívané moduly by jinak v AD04 vstoupily do codemodu přes 143 souborů a v AD17 do překreslování.
**Důsledek:** `puppeteer-core` a `@sparticuz/chromium` **zůstávají** — scraper školy byl jejich jediný dnešní konzument, ale PDF faktur v AD12 je potřebuje. `DROP TABLE` je jediná nevratná věc celého plánu, proto až po potvrzeném exportu. Provádí AD01.

### R-090 · Dokončené se slučují do zakázky, hodnocení chodí samo (2026-11-10)
**Rozhodnutí:** zakázka ve stavu `done` nebo `paid` **je** dokončená. `completed_projects` (dnes plná kopie zakázky s vlastní cenou) se přejmenuje na `completed_projects_archiv`, hodnocení se přepojí na `project_id`, zakázka dostane `closed_at` a `project_type`. Stránky Dokončené a Hodnocení mizí z menu — obojí je v zakázce a na kartě kontaktu. Dotazník odejde **automaticky** při uzavření zakázky, jedna připomínka po sedmi dnech, pak už nic; z hodnocení se souhlasem jde jedním klikem vzít text reference pro web (ke zkopírování, ne automatická publikace). Přibývá **předávací dokument** pro klienta („co bylo dodané") generovaný stejnou cestou jako PDF faktury.
**Proč:** Kryštof 2026-11-10. `createCompletedProject` umí založit příjem znovu nezávisle na zakázce — odtud riziko dvojího započtení; Dokončené a Hodnocení přitom čtou týž dataset a liší se jen filtrem. Dotazník se dnes posílá jen při ručním kliknutí a při nereagujícím klientovi se odkaz kopíruje ručně.
**Důsledek:** migrace 106 a 110. **Součet příjmů za 2026 a 2025 musí po migraci sedět na korunu**, jinak se migrace vrací; `completed_projects_archiv` se nemaže, dokud to neplatí. Odpadá dluh z `AGENTS-ADMIN.md:355` (změna stavu jedním klikem) — e-mail klientovi jde přes `after()` s 60s odkladem a „Zpět" ho zruší. Provádí AD11 a AD16.

### R-091 · Tón odznaku nese naléhavost, ne druh (2026-11-11)
**Rozhodnutí:** admin má pět tónů odznaků (`lib/admin-status.ts`): `neutral` (nic se neděje, kategorie), `info` (běží), `signal` (čeká na vás), `success` (uzavřeno), `danger` (konec bez výsledku). Vykresluje je `components/ui/badge.tsx`. Stav zakázky: `new` a `review` = `signal`, `in_progress` a `done` = `info`, `paid` = `success`. **Kategorie** (typ akce v Hovorech, druh změny, oblast života, kategorie nákladu, zdroj daňové novinky) jsou vždy `neutral`. Škála (náročnost 1–10) roste tmavostí, ne odstínem. Obrazovka si vlastní barvu odznaku nedefinuje.
**Proč:** pět stavů zakázky se na pět tónů 1:1 namapovat nedá, takže tón musí znamenat něco obecnějšího než konkrétní stav. Deset vlastních palet ve 40 kombinacích znamenalo, že stejný odstín říkal na dvou obrazovkách něco jiného, a barvy u kategorií z nich dělaly stavy, kterými nejsou. Dílky mají jednu paletu a jedinou teplou barvu (`signal`) vyhrazenou pro „čeká na vás“.
**Důsledek:** nový stav = řádek v `lib/admin-status.ts`, ne nová třída v komponentě. Ztratilo se rozlišení „hotovo“ × „běží“ barvou (rozlišuje je popisek) — kdyby to vadilo, přidá se šestý tón, ne vlastní paleta. Barvy událostí ve `SmartCalendar` (`CHANNEL_COLORS`, `KIND_COLORS`) stojí mimo: nejsou to odznaky stavu, řeší je AD08. `docs/admin/AGENTS-ADMIN.md` → Kostra administrace.


### R-092 · Admin čte z databáze v dávkách; kolo = požadavek, ne dotaz (2026-11-11)
**Rozhodnutí:** obrazovky adminu čtou přes `lib/admin/db.ts` — `adminDb.batch([...])` pošle víc
dotazů jedním požadavkem (Neon HTTP transakce). `lib/db.ts` zůstává pro zápisy a zhruba padesát
starších souborů; **nové a přepisované čtení jde přes `adminDb`**. Chybějící tabulku snese
`batchTolerant` (transakce padá celá, tak se dotazy zkusí jednotlivě). Měřítko rychlosti je
od teď **počet požadavků**, ne počet dotazů: osm dotazů v jedné dávce je po síti jedno volání.
`pg_trgm` a trigramové indexy v migraci 103 se zakládají dřív, než je kdo použije (hledání
v databázi staví AD07).
**Proč:** admin byl jediná datová vrstva v repu bez dávkování — `lib/ws/db.ts`, `lib/ws/admin/db.ts`
i `lib/portal/db.ts` ji mají. Každý dotaz byl samostatný HTTPS požadavek, takže detail zakázky
stál dvanáct cest tam a zpět v pěti vlnách za sebou. Počítat dotazy by po dávkování mátlo:
číslo by kleslo, i kdyby se nic nezrychlilo, nebo naopak.
**Důsledek:** `docs/admin/AGENTS-ADMIN.md` → „Jak admin čte z databáze"; strop drží
`lib/__tests__/admin-db-rounds.test.ts`, naměřené hodnoty plán modernizace sekce 11. Čísla kol
z AD00 nejsou s pozdějšími přímo porovnatelná. Nezaměňovat `lib/admin/db.ts` (tabulky adminu
ve schématu `public`) s `lib/ws/admin/db.ts` (admin nad schématem `ws`, R-052).

### R-093 · Kalendář čte okno, zobrazení zůstává v prohlížeči (2026-11-12)
**Rozhodnutí:** `/dashboard/calendar` stáhne jen **měsíc kotvy ± 7 dní** (`windowFor`); proklik mimo
načtené okno dotáhne server action `loadCalendarMonth` a `replaceRange` vymění, co do okna padá.
Rozsah si počítá server z kotvy `'YYYY-MM-DD'`, nikdy nepřijde z prohlížeče. Který měsíc a jaké
zobrazení je vidět, zůstává ve **stavu komponenty**, ne v adrese. Dotazy nad `timestamptz`
porovnávají okamžiky (`starts_at >= $1`), ne `AT TIME ZONE … ::date`. Vykreslování počítá v pražské
zóně nad `'YYYY-MM-DD'` a minutách (`pragueDayOf`, `pragueMinutesOf`, `isoWeekday`), ne nad `Date`.
**Proč:** do prohlížeče šla celá historie `calendar_events`, `consultation_slots`, deadlinů
a plánovaných hovorů a objem rostl s délkou provozu (tři roky dat = 4 380 řádků, okno 176).
Stav v adrese — jak to po AD07 má zbytek adminu — by při každém kroku o měsíc problikl
kostlivcem z `loading.tsx`, protože změna searchParams je navigace. `AT TIME ZONE` v podmínce
zahodí index z migrace 103. `getHours()` zahazuje minuty i zónu (jedna ze tří chyb z AD08).
**Důsledek:** nový dotaz kalendáře **musí** mít podmínku okna, hlídá to `admin-bundle-guard.test.ts`.
Zobrazený měsíc nejde poslat odkazem (dřív to taky nešlo). Kdyby byl stav v adrese potřeba,
musí se nejdřív vyřešit kostlivec. `docs/admin/AGENTS-ADMIN.md` → `/dashboard/calendar`.

### R-094 · `next/dynamic` v adminu ne, Framer Motion líně přes `LazyMotion` (2026-11-12)
**Rozhodnutí:** admin animuje výhradně přes `m` a balíček Framer Motion se načítá líně
z `AdminRoot` (`LazyMotion` + `lib/admin/motion-features.ts`), stejně jako Workspace od RD03.
`next/dynamic` se **nepoužívá**. Výjimka z `m` je `BookingModal` na portálu `/p`, který kořen
adminu nemá.
**Proč:** plán AD08 chtěl `next/dynamic` na šest míst. Zkusil jsem to a změřil: nic to neušetřilo,
protože komponenta se vykresluje na serveru a její chunk zůstane v HTML — na Financích to
přidalo 1,4 kB. `LazyMotion` naopak sebrala 28,3 kB z Hovorů a 28,4 kB z Kalendáře (jen tyhle
dvě trasy balíček nesly), za cenu +0,4 kB na ostatních.
**Důsledek:** `components/admin/__tests__/admin-bundle-guard.test.ts` zakazuje `motion` mimo
zapsané výjimky a hlídá, že `loadMotionFeatures` zůstane u `domAnimation` (`domMax` by balíček
zdvojnásobil). Kdo bude chtít `next/dynamic` znovu, musí přinést měření — a kontrolu, že žádný
skript z HTML na disku nechybí (bez ní vyšlo první měření falešně o 18–27 % lépe).

### R-095 · Sloučení kontaktů nepřesměrovává, jen ukazuje kam patří (2026-11-12)
**Rozhodnutí:** sloučení dvou kontaktů nastaví `contacts.merged_into` a **nic víc** — `contact_id`
v zakázkách, hovorech, dokončených, konzultacích a poptávkách zůstává, kde je. Čtení vede na cíl
přes `COALESCE(merged_into, id)` a dotazy počítají s *rodinou* kontaktu (on sám + co je do něj
sloučené). „Zpět" je smazání té jedné hodnoty. Řetěz je vždy plochý (A → B, nikdy A → B → C) —
kdo slučuje do už sloučeného kontaktu, dostane jeho kořen; drží to trigger `contacts_before_write`.
Unique na telefon a e-mail je **částečný** (`WHERE merged_into IS NULL`), takže sloučený kontakt
své údaje uvolní.
**Proč:** zadání AD09 chtělo obojí — „přesměruje `contact_id`" a „Zpět = smazat `merged_into`
(nic se nemazalo, takže sloučení nepotřebuje zálohu)". To dohromady nejde: po přesměrování by
smazání `merged_into` sloučení nevrátilo a bylo by potřeba evidovat, které řádky se přesměrovaly.
Vyhrála reverzibilita — spojení dvou lidí do jednoho je omyl, který se pozná až později, a vrátit
ho musí jít beze zbytku.
**Důsledek:** hotové dotazy jsou v `lib/admin/contacts.ts`, nové čtení kontaktu musí počítat
s rodinou, ne jen s `contact_id = $1`. Odchylka od plánu, zapsaná i v `docs/admin/MODERNIZACE-ADMIN-PLAN.md`
→ AD09. Fyzické přesměrování se nikdy nedělá; kdyby bylo potřeba (výkon při tisících sloučení),
je to samostatné rozhodnutí včetně toho, čím se nahradí „Zpět".


### R-096 · Rezervace se zrcadlí do Hovorů, Hovory nečtou kalendář (2026-11-12)
**Rozhodnutí:** rezervace z portálu dostane v téže transakci **kalendářní událost a zrcadlený
kontakt v `client_leads`** — stejnou dvojici, jakou od migrace 051 zakládá ruční termín. Dotaz
Hovorů se nemění a `calendar_events` nečte. Dvojice má obě strany
(`consultation_slots.calendar_event_id` i `calendar_events.consultation_slot_id`) a křížový
překryvový guard z migrace 044 ji pozná podle odkazu na vkládaném řádku. V kalendáři se dvojník
vynechává v TypeScriptu podle zakázky a okamžiku, ne podmínkou nad novým sloupcem. Blokace se
do Hovorů dál nezrcadlí.
**Proč:** zadání AD10 chtělo „rozšířit dotaz Hovorů, aby četl `calendar_events` podle typu".
Hovory jsou ale po AD07 sdílená tabulka s řazením, stránkováním, poznámkami a akcemi nad
`client_leads`; druhý druh řádku by to všechno musel umět taky. Zrcadlení naopak nestojí nic
navíc a drží jediné pravidlo (R-010). Obě strany dvojice musí existovat proto, že guard
rozhoduje **v okamžiku vkládání události**, kdy rezervace ještě na nic neukazuje — odkaz proto
nese vkládaný řádek. Dvojník se zahazuje v TypeScriptu, aby kalendář fungoval i na databázi
bez migrace 105 (aplikuje ji Kryštof, může to být až po nasazení větve).
**Důsledek:** nová časová tabulka v adminu se zrcadlí přes `calendar_events`, ne přidáním
dalšího druhu řádku do Hovorů. Kdo bude chtít v Hovorech i blokace, musí nejdřív rozhodnout,
co s tím, že blokace je soukromá nedostupnost bez kontaktu (AD08). `docs/admin/AGENTS-ADMIN.md`
→ `consultation_slots` a `calendar_events`; plán modernizace → AD10.

### R-086 · Odběratel z ARES: ověřený endpoint, překlep se do sítě nedostane (2026-11-12)
**Rozhodnutí:** `lib/ares.ts` se ptá **ze serveru** na
`https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/{ico}` (ověřeno živým
požadavkem 2026-11-12, ne odhadnuto) a bere z odpovědi jen jméno, adresu sídla a DIČ. IČO se
nejdřív ověří kontrolní číslicí mod 11, takže překlep neodejde do sítě; `redirect: 'error'`,
timeout 3 s, odpověď přes Zod se stropy délek, výsledek 24 h v paměti procesu (nedostupnost se
nepamatuje), nikdy se nevykresluje jako HTML. **Selhání nikdy neblokuje vystavení faktury** —
uživatel odběratele vyplní ručně. CSP se nemění, protože prohlížeč na ares.gov.cz nesahá.
**Proč:** jediná nová vnější závislost celé modernizace adminu (plán AD12). Bez ní se IČO, jméno
a adresa opisují do každé faktury znovu.
**Důsledek:** `.claude/security/DECISIONS.md` #023, test `lib/__tests__/ares.test.ts`. Kdyby se
odpovědi měly ukládat do databáze, je to nové rozhodnutí (firemní údaje v cizí tabulce).
### R-097 · Dokončenost je stav zakázky; odklad e-mailu místo zámku v paměti (2026-11-12)
**Rozhodnutí:** zakázka ve stavu `done`/`paid` s `closed_at` **je** dokončená; `completed_projects`
se přejmenovala na `completed_projects_archiv` a nečte se z ní. Pět odchylek od zadání AD11:
(1) **Osobní projekty z Dokončených se převádějí na zakázky** s `project_type='personal'`
a ve výpisu je schovává výchozí filtr „Pro klienty" (rozhodl Kryštof) — jinak by z aplikace
zmizely i s příjmem a hodnocením. (2) **Přehled výkonnosti a souhrn hodnocení jsou na
`/dashboard/profil`**, ne na Dnes (rozhodl Kryštof). (3) **Odklad e-mailu u změny stavu je 15 s,
ne 60 s**, a „Zpět" ho ruší tím, že se stav před odesláním přečte z databáze znovu. (4) Hodnoty
`project_type` jsou `client`/`personal`, ne `client`/`vlastni` z plánu. (5) Karta kontaktu přišla
o řádek „Dokončená práce".
**Proč:** Dnes má zůstat „co dnes udělat" a od AD03 už jeden blok čísel má; Profil je obrazovka
čísel a sám Dokončené četl. Příznak v paměti by „Zpět" neuhlídal — undo může doletět na jinou
instanci funkce, sdílenou paměť mezi nimi nemáme, ale databázi ano; a minuta spícího `after()`
je na Hobby plánu na hraně limitu doby běhu. Hodnoty `client`/`personal` už v archivu leží
a jsou v `lib/types.ts`. Kontakt by po slití ukazoval tytéž zakázky dvakrát.
**Důsledek:** `app/closed-actions.ts` nahradil `app/completed-actions.ts`; nová cesta, která by
uměla založit druhý příjem k téže zakázce, neexistuje a hlídá to test
(`lib/__tests__/admin-pruvodka.test.ts` → „příjem ke stejné zakázce může vzniknout jen jednou").
**Migrace 106 je jako 102 nekompatibilní se starým buildem** — pořadí je nasadit větev, pak 102,
pak 106; a **103 musí jít před 106**, protože zakládá index nad `completed_projects`.
`docs/admin/AGENTS-ADMIN.md` → „Zakázka je jediná pravda (AD11)" a „Průvodka zakázky (AD11)".

### R-098 · Vystavená faktura je neměnná, číslo `YYYYNNN`, PDF se nevyrábí dopředu (2026-11-12)
**Rozhodnutí:** (1) Doklad vystavený v adminu pozná databáze podle `number_seq IS NOT NULL`;
trigger `admin_invoice_locked` (migrace 107) na něm odmítne změnu čísla, částky, DPH, měny, dat,
položek, dodavatele i odběratele a nedovolí vzít zpět storno. Měnit jde zaplacení, storno,
poznámku, odeslání a vazby. Oprava = storno a nová faktura, číslo se nerecykluje. (2) Číslo má
formát **`YYYYNNN`** (`2026001`), ne `YYYY-NNNNNN` — variabilní symbol smí být jen z číslic a
nejvýš deset znaků, takže tohle jde do VS přímo (Workspace si kvůli pomlčce musí nečíslice
odstraňovat). 999 faktur ročně stačí. (3) Částku a DPH počítá `admin_invoice_issue` z položek
a poslanou hodnotu jen ověří (`admin_invoice_amount_mismatch`), aby se do daňového základu
nedostalo číslo z prohlížeče. (4) **PDF se neukládá** — vyrábí se při otevření z položek
a snímku dodavatele; opakované otevření drží ETag z obsahu dokladu, takže Chromium neběží
zbytečně. (5) Vystavení **nezakládá příjem**; ten vzniká až zaplacením přes nezměněnou
`syncInvoiceTransaction` (R-011, hotovostní princip). (6) Archiv cizích PDF, AI přepis
a `/api/public/invoices` se nemění: všechny staré řádky jsou `direction='issued'`,
`number_seq IS NULL` a trigger se jich netýká.
**Proč:** AD12. Vystavenou fakturu dnes přepíše cokoli — formulář archivu i AI přepis z PDF;
doklad, který odešel klientovi, se ale opravuje stornem. Kontrola v aplikaci nestačí (migrace 046
přidala UNIQUE právě proto, že kontrola v kódu byla TOCTOU).
**Důsledek:** `.claude/security/DECISIONS.md` #024, `docs/admin/AGENTS-ADMIN.md` → Fakturace,
testy `lib/__tests__/admin-fakturace.test.ts`. Upřesňuje R-083 (tam ještě `kind`, `YYYY-NNNNNN`
a migrace 103/104 — platí tenhle zápis). Admin běží rolí vlastníka tabulek, takže si trigger může
vypnout; je to pojistka proti omylu, ne proti záměru.

### R-099 · Index proti dvojímu příjmu jen na zakázku; migrace na duplicitách nepadá (2026-11-13)
**Rozhodnutí:** šest odchylek od zadání AD13.
(1) Migrace má číslo **109** (prompt psal 104, to zabraly Kontakty), takže **AD14/AD15 jdou
na 110 a AD16 na 111**.
(2) Částečný unikátní index proti dvojímu příjmu platí **jen pro `income_origin = 'project'`**
(zakázka si zapíše nejvýš jeden zálohový a jeden doplatkový příjem) a vedle něj stojí index
„jeden příjem na doklad". Příjmů z faktur se netýká.
(3) `CREATE UNIQUE INDEX` běží v `DO` bloku, který `unique_violation` odchytí a vypíše `WARNING`;
migrace na existujících duplicitách **nepadá**.
(4) Převzetí příjmu zůstává automatické, ale jen když je **jednoznačné** (jeden kandidát, stejná
částka i měna). Jinak se zeptá člověka.
(5) Konstanta sloupců se jmenuje `invoiceColumns(L)`, ne `invoiceSelect`.
(6) Opakované náklady nemají nový cron, volá je týž denní `send-reminders`.
**Proč:** (2) Zadání chtělo index přes **všechny** příjmy zakázky. To by zablokovalo zakázku
fakturovanou po etapách: druhá zaplacená faktura by si nemohla zapsat příjem a peníze by
v ledgeru **chyběly** — horší chyba než ta, kterou index řeší. Dvojí započtení u faktur řeší
vazba na doklad a výslovné „Je tohle ta platba?". (3) Kdyby na duplicitách padla celá migrace,
nedoběhla by ani měna v ledgeru, což je nejdůležitější oprava celého plánu. (4) „Zaplaceno" je
od AD08 akce na jeden klik ve výpisu; ptát se u každé faktury by ji rozbilo. (5) Je to funkce,
protože `payment_reviewed_at` existuje až po migraci 109.
**Důsledek:** `docs/admin/AGENTS-ADMIN.md` → „Náprava financí (AD13, R-099)", plán modernizace
→ AD13 (seznam odchylek). Nový součet nad `finance_transactions` **musí** mít `L.czkOnly()`
(`lib/admin/ledger.ts`), jinak se vrátí sčítání měn. Nová cesta k příjmu musí nastavit
`income_origin`, jinak ji index nehlídá. Duplicity v datech najde
`node scripts/admin-prijmy-duplicity.mjs` (jen čte); po úklidu se migrace 109 pustí znovu.

### R-100 · Asistent navrhuje, nekoná; migrace 110 je jen pro AD14 (2026-11-13)
**Rozhodnutí:** pět odchylek od zadání AD14.
(1) Migrace má číslo **110** (prompt psal 105, to zabralo AD10) a je **jen pro AD14** — plán
chtěl jednu společnou s AD15. **AD15 tím jede na 111 a AD16 na 112.**
(2) Tělo požadavku na `/api/ai-assistant` nese kromě `mode`, `text` a `contextRef` i **krátkou
historii hovoru** (role jen `user`/`assistant`, text do 2000 znaků, nejvýš 20 replik, všechno
přes `redactSensitive()`).
(3) `create_invoice_draft` a `send_message` **nic nezapisují ani neodesílají** — vracejí odkaz
(předvyplněný formulář faktury, `mailto:`/`sms:`/`wa.me`).
(4) Sjednocení návrhů je **zanořené v objektu** (`{ proposal, confidence, assumptions, missing }`),
ne v kořeni odpovědi.
(5) Expirace nevyřízených návrhů **nedostala vlastní cron** — volá ji denní `send-reminders`.
**Proč:** (1) Společná migrace je past: běhoun vede `public.schema_migrations` podle názvu souboru,
takže kdyby Kryštof pustil 110 po AD14 a AD15 do téhož souboru dopsalo další DDL, nikdy by
neproběhlo. (2) Konzultanti u startupového projektu jsou rozhovor, ne jedna otázka; bez historie
by každá další zpráva začínala od nuly. Díra, kterou AD14 zavírá, byl **systémový prompt** a tělo
bez jakýchkoli mezí, ne existence historie. (3) Admin žádný koncept faktury nemá a vystavený
doklad je neměnný (R-098) — jediný bezpečný „koncept" je rozepsaný formulář; odeslání zprávy je
na seznamu „asistent nesmí" (R-084). (4) Strukturovaný výstup si s `anyOf` na nejvyšší úrovni
nerozumí všude stejně. (5) Vercel Hobby dovolí cron jednou denně (R-006) a stejně to v AD13
vyřešily opakované náklady.
**Důsledek:** `docs/admin/AGENTS-ADMIN.md` → „AI asistent: navrhne, člověk potvrdí (AD14)",
plán modernizace → AD14 (seznam odchylek), `.claude/security/DECISIONS.md` #025. **Název modelu
se od teď nikde v repu nepíše** mimo `lib/ai/models.ts` — hlídá to test, který prochází `app`,
`lib`, `components` a `scripts`. Nový druh návrhu = nová větev v `z.discriminatedUnion` **a**
executor v `lib/admin/suggestion-apply.ts`; bez executoru se návrh neprovede. Retenci
`ai_suggestions` doplní AD15 spolu s pamětí projektu.

### R-101 · Paměť se neuloží děravá a mazání hlídá databáze (2026-11-13)
**Rozhodnutí:** šest odchylek od zadání AD15.
(1) Do paměti se **neuloží text, ve kterém `redactSensitive()` cokoli našlo** — ne jen text
se značkou `[skryto]`.
(2) Smazání zakázky i kontaktu bere paměť s sebou **triggerem v databázi**
(`trg_projects_forget_memory`, `trg_contacts_forget_memory`), ne úklidem v akci mazání.
(3) `valid_until` se **zapisuje** (90 dnů návrh, 3 roky potvrzené) a potvrzeným řádkům ho pak
**prodlužuje** denní úklid podle posledního pohybu; nepočítá se při čtení.
(4) Úklid visí na cronu **`client-retention`**, ne na „`/api/cron/admin-denne` z AD08" — ten
nikdy nevznikl.
(5) Návrhy paměti dělá denní **`send-reminders`**, taky bez vlastního cronu.
(6) **Řádky paměti nejsou v exportu údajů** — admin žádný export údajů kontaktu nemá.
**Proč:** (1) Zprávu o práci jde před schválením ještě ručně opravit; paměť se čte **potichu**
do promptu asistenta, takže je bezpečnější ji nemít než mít ji s dírou po zakrytém úseku.
(2) Cest ke smazání je víc než jedna a **výmaz kontaktu v adminu zatím vůbec neexistuje**
(otevřený problém z AD09) — trigger platí i pro ruční SQL při žádosti GDPR, což je dnes jediná
skutečná cesta. Cizí klíč to neumí: `ref_id` míří podle `scope` do dvou různých tabulek.
(3) Počítat „poslední pohyb" při každém čtení paměti by znamenalo stejný dotaz jako v migraci
098 na každé otevření obrazovky. (4) a (5) Vercel Hobby dovolí jeden běh cronu denně (R-006)
a obojí patří k běhu, který už existuje. (6) Všechen kód GDPR exportu je ve Workspace
(`lib/ws/gdpr.ts`); postavit ho pro admin je samostatná práce (AD16/KP10), **výmaz** pokrytý je.
**Důsledek:** `docs/admin/AGENTS-ADMIN.md` → „Paměť projektu: fakta a věty zvlášť (AD15)",
plán modernizace → AD15 (seznam odchylek), `.claude/security/DECISIONS.md` #026. **Nové
předvyplnění formuláře smí brát hodnotu jen z `lib/admin/memory/facts.ts`** — nikdy
z `project_memory`; jinak se vymyšlený údaj od modelu začne tvářit jako historický fakt (B10).
Nová tabulka s osobními údaji navázaná polymorfně = trigger, ne spoléhání na akci mazání.
Při AD16 (migrace 112) nezapomenout, že `project_memory` do retence patří a `purge_client_retention`
z migrace 098 o ní **neví** — úklid paměti dělá `purge_memory_retention` z migrace 111.

### R-102 · Dotazník má razítka na zakázce a souhlas je dobrovolný (2026-11-13)
**Rozhodnutí:** osm odchylek od zadání AD16.
(1) `survey_requested_at` a `survey_reminded_at` jsou na **`projects`**, ne na `project_surveys`
(prompt nechal volbu na sezení).
(2) Dotazník posílá i `setProjectStatus` na `done`/`paid` a v tu chvíli **nahrazuje** obvyklou
zprávu o změně stavu.
(3) **Souhlas se zveřejněním je nově dobrovolný** — veřejný formulář `/h/[token]` ho už
nevyžaduje k odeslání.
(4) Migrace 112 nese i `agent_leads.handled_at`, `client_lead_id` a `project_id`, ne jen dotazník.
(5) Zakázka z AI leadu vzniká **přes Hovory** (`convertAgentLeadToCall` → stávající
`convertLeadToProject`), ne vlastní cestou.
(6) PDF předávacího dokumentu chodí na **`POST`** se shodným `Origin`, ne na GET.
(7) Reference zůstává na `/dashboard/profil`, kam hodnocení přesunulo AD11.
(8) Předávací dokument má vlastní obsah (`projects.handover`, jsonb), ne jen složení z položek
zakázky.
**Proč:** (1) `project_surveys` je **odpověď** klienta — hvězdičky `NOT NULL` a od migrace 106
nejvýš jedna na zakázku. Dokud klient nevyplnil, žádný řádek neexistuje, a právě tehdy je
potřeba vědět, kdy se kdo zeptal; prázdný řádek dopředu by si vyžádal NULL u hodnocení, nebo
nuly v průměrech. (2) Jinak by díra zůstala otevřená právě tam, kde ji zadání popisuje; dvě
zprávy klientovi během patnácti vteřin jsou hluk. (3) Bez toho by „se souhlasem" z bodu 3
zadání neznamenalo nic — formulář si souhlas vynutil u každého, kdo chtěl odeslat hodnocení.
(4) Bez stopy po vyřízení by pruh AI leadů rostl donekonečna. (5) Zadání chtělo „stejnou cestu
jako z ostatních"; druhá cesta do `projects` by měla vlastní pravidla o kontaktu, poznámkách
a uvítacím e-mailu. (6) Vystavení **zapisuje** `handover_issued_at` a zápis na GET by šel
vyvolat obrázkem na cizí stránce (nález bezpečnostního review, DECISIONS #027) — AD08 tutéž
třídu rušila ve Financích. (7) Hodnocení je po AD11 na Profilu a detail zakázky žádné
neukazuje. (8) Přístupy ani dvě strany údržby se z položek faktury odvodit nedají.
**Důsledek:** `docs/admin/AGENTS-ADMIN.md` → „Hodnocení, reference a předání (AD16)", plán
modernizace → AD16 (seznam odchylek), `.claude/security/DECISIONS.md` #027. **Nové předvyplnění
předávacího dokumentu smí brát hodnotu jen z toho, co v databázi je** — nikdy z modelu (B10).
Nová cesta, která zakázku uzavře, musí zavolat `sendSurveyRequest`, jinak dotazník neodejde.

### R-103 · Barva v adminu něco znamená, jinak tam není (2026-11-13)
**Rozhodnutí:** šest odchylek od zadání AD17.
(1) **`/hub` a `/hub/finance` z promptu neexistují** — Hub zanikl v AD03 (R-087), překreslilo
se `/dashboard/finance`, obě záložky.
(2) Kategorie událostí v kalendáři dostaly **tóny termínů `--staff-1…5`** z Dílků, ne vlastní
paletu; R-091 je nechalo otevřené.
(3) **Příjem a výdaj se rozlišují tvarem** (příjem plná plocha, výdaj obrys), ne zelenou
a červenou. Červená zůstává jen pro chybu — bilance v minusu, ztráta, daň k doplacení.
(4) **`SectionLabel` z `components/ws/brand` se nerozšiřoval.** Volitelné `as` v něm rozbilo
hydrataci (server `p`, prohlížeč `h3`); admin má místo toho třídu `SECTION_LABEL`
v `components/admin/card.tsx` a element si volí sám. **Popisek pole je `label` psaný větou**,
ne mono verzálky.
(5) **Detail v pravém panelu se nedělal** a **`Money` ani `TimeRange` se nepoužily.**
(6) **Tři vědomé výjimky z pravidla 44 px:** bloky v kalendáři, odkazy na e-mail a číslo
faktury uvnitř řádku a skrytý „Přeskočit na obsah".
**Proč:** (2) DESIGN.md u tónů termínů říká přesně to, co je tu potřeba — rozlišují vlastníky
termínů a **nikdy** nenesou naléhavost ani chybu; druh události je kategorie, ne stav.
Devět vlastních odstínů od zelené po fialovou dělalo z kategorií stavy. (3) Dílky zelenou
nemají a červená je v nich chyba; `components/ws/money/chart.tsx` řeší totéž tvarem od S14.
(4) Hydratace se rozcházela na každé obrazovce s formulářem zakázky; mono verzálky přes celý
formulář navíc vypadají jako terminál, zatímco DESIGN.md je vyhrazuje pro data a značky sekcí.
(5) Detail zakázky je po AD11 celá obrazovka s průvodkou a pěti záložkami — přestavět ji do
panelu je jiné zadání než překreslení vzhledu; `Money` a `TimeRange` berou měny a čas
Workspace (`lib/ws/money`, `lib/ws/time`), admin má vlastní `lib/money-currency.ts` a pražský
čas, takže se použilo `font-num` (totéž písmo). (6) Výška bloku v kalendáři **je** údaj (čas)
a DESIGN.md hustému rozvrhu vlastní odsazení povoluje; e-mail a číslo faktury v řádku jsou
texty, ne akce, a vedle nich stojí 44px tlačítka.
**Důsledek:** `docs/admin/AGENTS-ADMIN.md` → „Denní obrazovky v Dílkách (AD17)", plán
modernizace → AD17. **Nový panel adminu se kreslí přes `Card`/`CardHead`
z `components/admin/card.tsx`**, ne vlastním řetězcem tříd; stín do klidového stavu nepatří.
**Nová barva se nebere z duhy** — stav má tón v `lib/admin-status.ts`, kategorie v kalendáři
tón termínu, chyba `danger`. Zbývající duhové třídy jsou v osobní části adminu a na `/p`
a `/h`; uklízí je AD18.

### R-104 · Modál se nekreslí ručně; ukazatel měří jen admin (2026-11-14)
**Rozhodnutí:** sedm odchylek od zadání AD18.
(1) **Z devíti vyjmenovaných modálů existovalo sedm** — `app/hub/school/{AddGradeModal,AddDeadlineModal}.tsx`
smazal AD01 s modulem Školy. Místo nich se převedly dva překryvy kostry, které v zadání
nebyly: spodní nabídka „Více" na telefonu (`Sheet`) a ⌘K hledání (`Dialog`).
(2) **`aria-modal` Radix nenastavuje** a nebude. Místo něj dává `aria-hidden` celému okolí
(ověřeno: s otevřeným ⌘K je `aria-hidden` i `<main>`) a zamyká rolování — nehledat ho tedy
v testech ani v review.
(3) **Rozsah ukazatele tříd se zúžil** o `components/{ws,marketing,ui}`. Komentář u testu je
z rozsahu vylučoval od AD04, pathspec `components/*.tsx` je ale v gitu rekurzivní, takže se
počítaly taky — a `bg-white` v nich je **správně** (bílé tlačítko v hero, dílky loga, razítko
věrnostní karty, palec přepínače).
(4) **`muted-foreground` se počítá jen jako třída** (`text-`, `bg-`, …), ne jako výskyt
řetězce. Proměnná `--muted-foreground` v `app/globals.css` je shadcn téma, které komponenty
`components/ui/*` potřebují.
(5) **Strop `border-border` je 1, ne 0** — `@apply border-border` v základní vrstvě je
výchozí barva okraje pro celé repo a řídí se motivem (AD04 ji tam nechal záměrně).
(6) **Gradient v adminu zůstal logu.** `.brand-gradient` (44×) se smazala, ale přihlášení,
portál `/p`, dotazník `/h` a avatar kreslí čtvereček loga dál gradientem — tentokrát tím
z Dílků (`from-navy-600 to-navy-800`). Tlačítka a ukazatele postupu dostaly plnou `navy-700`.
(7) **Měřil se i stav před AD18.** Commit `cabe01c` se kvůli tomu samostatně přeložil
a změřil, protože mezi AD08 a AD17 nikdo neměřil a bez toho by se růst balíčku připsal AD18.
**Proč:** (1) a (2) jsou fakta, na která zadání nemohlo vědět; zbytek je o tom, aby ukazatel
měřil to, co měřit má. Nula dosažená zahrnutím cizích souborů by znamenala přepsat ve
Workspace bílou na `bg-surface`, tedy **rozbít** vzhled kvůli číslu v testu.
**Důsledek:** `docs/admin/AGENTS-ADMIN.md` → „Dokončení sjednocení: modály a přístupnost (AD18)",
plán modernizace → AD18 a sekce 11. **Nové modální okno jde přes `components/ui/{dialog,sheet}.tsx}`**
— `DialogTitle` je povinný, `DialogDescription` jedna věta (klidně `sr-only`), vlastní „×"
do záhlaví nepatří. Nová barva, třída ani emoji z duhy se do adminu nevejdou: hlídá to
`components/admin/__tests__/admin-classes.test.ts` se stropem nula.

### R-105 · Přihlášení do adminu vede Supabase Auth, data zůstávají v Neonu (2026-11-15)
**Rozhodnutí:** admin konzole se přihlašuje přes **Supabase Auth** (projekt `zakaziq`,
eu-central-1) — e-mail, heslo a dvoufázové ověření ověřovací aplikací (TOTP). NextAuth,
`ADMIN_PASSWORD_HASH` i závislosti `next-auth` a `bcryptjs` z repa odešly. Kryštof 2026-11-15
vybral: **jen admin** (Workspace `/w` a klientský prostor `/klient` zůstávají na Clerku),
**Neon zůstává databází** (Supabase je jen poskytovatel identity, do jeho databáze se nic
nečte ani nepíše) a **heslo + TOTP** (ne magic link ani Google). Pravidlo jednoho admina
(R-001) drží `ADMIN_EMAIL`: dovnitř projde jen session, jejíž e-mail se mu rovná, a prázdná
hodnota nepustí nikoho. Kdo má zapsaný faktor, nemůže ho přeskočit — session s `aal1` se do
adminu nedostane. Přihlášení i nastavení TOTP běží **výhradně v server actions**, takže
prohlížeč na Supabase vůbec nesahá, browser klient v repu není a **CSP se nemění**.
**Proč:** zadání Kryštofa. Zavírá otevřený problém „admin bez dvoufázového ověření" (od
2026-11-03) bez nové závislosti na TOTP knihovnu a bez správy sdíleného tajemství v naší
databázi. Admin čte data všech klientů rolí vlastníka tabulek, takže druhý faktor je tam
potřebnější než kdekoli jinde.
**Důsledek:** nové `lib/supabase/{config,cookies,server,proxy}.ts`, přepsané `lib/auth.ts`
(`getAdminSession`, `adminActorEmail`, `requireAuth`, `loadAdminSession`), `app/(auth)/login/`
se dvěma kroky, `app/totp-actions.ts` + `components/admin/totp-card.tsx` v Profilu, admin část
`proxy.ts` a 30 upravených call sites. **Dvě pasti, na které se při čtení kódu naráží:**
(1) `@supabase/ssr` dává cookie ve výchozím stavu `httpOnly: false` a platnost **400 dní** —
obojí je u konzole s daty klientů krok zpět proti NextAuthu, proto je v `lib/supabase/cookies.ts`
zpevnění na `httpOnly`, `secure` a 12 h; kdo bude chtít browser klienta Supabase, musí
`httpOnly` zrušit a přidat `connect-src` do CSP, tedy politiku oslabit. (2) Session se ověřuje
`getClaims()` (podpis ES256 lokálně, bez volání Supabase), **nikdy `getSession()`** — ten jen
přečte obsah cookie. Env se čte **ve funkci, ne do konstanty při načtení modulu** (jinak záleží
na tom, kdy se modul poprvé naimportoval — odhalil to test). `NEXTAUTH_URL` v repu zůstává,
ale už jen jako záložní adresa aplikace pro odkazy v e-mailech. Rozhodnutí **mění R-001** jen
v tom, čím se admin přihlašuje; jeden admin a žádné role platí dál. Bezpečnostní podrobnosti
a přijatá rizika: `.claude/security/DECISIONS.md` #029.

### R-106 · Co je v Supabase placené, řeší kód a hook (2026-11-15)
**Rozhodnutí:** dvě věci, které R-105 nechalo jako „nastavit v dashboardu", jsou v Supabase
**placené funkce** (Pro) a náš projekt je na Free — Kryštof na to upozornil. Řeší se tedy jinak,
bez placení:
1. **Veřejná registrace** se nezavírá přepínačem „Allow new users to sign up", ale **hookem
   `before_user_created_jen_admin`** (Postgres funkce v Supabase). Běží *před* vložením do
   `auth.users`, takže cizí účet vůbec nevznikne, a vrací `403 Registrace není povolená`.
   Zdroj je v repu jako **generátor** `scripts/supabase-auth-sql.mjs`, který SQL vypíše
   s e-mailem z `ADMIN_EMAIL` — aby e-mail nemusel být natvrdo v gitu.
2. **Délka session** se nedrží přes „Time-box user sessions", ale v kódu
   (`lib/supabase/session-age.ts`): strop **12 h od přihlášení** se počítá z `amr`
   v podepsaných claims a uplatňuje se v `getAdminSession()` i v `proxy.ts`.
**Proč:** Free plán ty volby nenabízí a platit Pro kvůli dvěma nastavením nemá smysl, když je
obojí v naší moci. `amr` je pro strop lepší než `iat`: **při obnovení tokenu se nemění**, takže
nese skutečný čas přihlášení. Cookie (R-105) má taky 12 h, ale ta se každým obnovením
prodlouží — je to klouzavé okno, zatímco tohle je pevný strop od přihlášení.
**Důsledek:** hook **v databázi je a je ověřený** proti živé DB (cizí e-mail odmítnut,
`ADMIN_EMAIL` i velkými písmeny povolen, `security definer` vypnuté podle doporučení Supabase,
spouštět smí jen `supabase_auth_admin`), ale **musí se ještě zapnout** v Authentication → Hooks
→ Before User Created; dokud to nikdo neudělá, je to nepoužité SQL a registrace je otevřená.
Hook je dostupný i na Free (tabulka dostupnosti: „Free, Pro"). Past do budoucna: strop session
stojí na tom, že Supabase posílá v `amr` čas metody — kdyby to přestal, platí jen klouzavá
cookie; hlídá to test, ale jen na vymyšlených claims. Změna `ADMIN_EMAIL` znamená pustit
generátor znovu a SQL nahrát — hook si e-mail drží sám. Navazuje na R-105,
`.claude/security/DECISIONS.md` #029 (doplnění).

### R-107 · Veškeré přihlašování přes Supabase, klienti e-mailem a heslem (2026-11-15)
**Rozhodnutí:** z Clerku na Supabase Auth přechází **všechno** — po adminu (R-105) klientský
prostor `/klient` (F1) a pak Workspace `/w` (F2), nakonec se Clerk z repa odstraní (F3).
Kryštof 2026-11-15 vybral rozsah „i Workspace" a přihlášení klientů **e-mailem a heslem**.
Všichni jsou v jednom projektu `zakaziq` (Free plán dovolí dva aktivní projekty a oba jsou
obsazené); do adminu dál pustí jen `ADMIN_EMAIL` a TOTP. Účet vzniká **jen přes náš hook**
„Before User Created" (HTTPS `/api/auth/supabase-hook`), který chce otisk platné pozvánky
a shodný e-mail; pozvánka do `/klient` je proto **vždy vázaná na e-mail** a nesmí znít na
`ADMIN_EMAIL`. Confirm email se vypíná — důkazem e-mailu je pozvánka. Data zůstávají v Neonu.
**Proč:** zadání Kryštofa; `/klient` na produkci běžel na vývojové instanci Clerku (audit
2026-11-15). HTTP hook nechává pravdu o pozvánkách v Neonu a nepotřebuje `service_role` klíč.
**Důsledek:** mění R-073 (klientský prostor už není na Clerku) a R-105 v části „jen admin";
R-106 v části hooku — Postgres hook `before_user_created_jen_admin` nahrazuje HTTPS hook
a zapnutý smí být jen jeden. Migrace 113 (sloupec `portal.members.clerk_user_id` nese id ze
Supabase, název zůstal kvůli opakovanému běhu migrace 095). Plán a kroky v dashboardu
`docs/AUTH-SUPABASE-PLAN.md`, bezpečnost `.claude/security/DECISIONS.md` #031.

### R-109 · Dokončené zakázky mají vlastní položku menu (2026-11-15)
**Rozhodnutí:** Zakázky (`/dashboard/zakazky`) ukazují jen rozpracovanou práci (Nová,
V řešení, Čeká na schválení). Hotové a zaplacené zakázky jsou v nové položce menu
**Dokončené** (`/dashboard/zakazky/dokoncene`) v Práci hned pod Zakázkami. Dokončená =
`closed_at IS NOT NULL OR status IN ('done','paid')`, stejně jako u dotazníku.
**Proč:** Kryštof 2026-11-15: zaplacené zakázky se mu míchaly s aktuálními.
**Důsledek:** mění R-090/R-097 v části „Dokončené mizí z menu" — dokončenost dál je stav
zakázky (žádná nová tabulka), jen má vlastní výpis. Adresa je pod `/zakazky`, ne
`/dashboard/dokoncene`: ta měla trvalé přesměrování na `?status=uzavrene`, které si
prohlížeč mohl uložit; teď vede do Dokončených a Zakázky staré `?status=uzavrene|done|paid`
přesměrují samy. „Hotovo" bez zaplacení je v Dokončených, souhrn nahoře ukazuje „Nezaplaceno".

### R-110 · Víc záloh na zakázku, ruční příjmy v Podnikání, kalendář na Dnes a v Hovorech (2026-11-15)
**Rozhodnutí:** (1) Ve Finance › Podnikání jde zapsat **zálohu k zakázce** (libovolně mnoho na
jednu zakázku) nebo **jednorázový příjem** bez zakázky. Záloha je řádek `finance_transactions`
s `category = 'záloha'`, `source_project_id`, `deposit_transaction = true`, `area = 'byznys'`,
`income_origin = 'manual'`; linie (přiznané/nepřiznané) se bere ze zakázky (`invoiced_on_ico`).
Jednorázový příjem má `category = 'jednorázový příjem'` a linii z formuláře. (2) Zbývá doplatit
= cena − vlastní záloha zakázky (je-li zaplacená) − ruční zálohy, **všude stejně**
(`lib/admin/project-payments.ts`): doplatek při „Peníze dorazily", Nezaplacené zakázky
v Podnikání, souhrn ve výpisu zakázek, částka nové faktury. Linie v Podnikání ukazuje „Z toho
zálohy". (3) Na Dnes je pod úkoly týdenní kalendář, v Hovorech záložka `?pohled=kalendar`;
je to tentýž `SmartCalendar` (prop `defaultView`). Rozhodl Kryštof 2026-11-15 (obě doporučené
varianty).
**Proč:** klient platí po částech a jediná záloha na zakázce to neuměla; příjem bez zakázky
nešel v Podnikání zapsat vůbec.
**Důsledek:** bez migrace — ruční záloha se pozná podle kategorie, ne podle `income_origin`
(funguje i bez 109). Záloha vyšší než zbývá se neuloží (`INSERT … SELECT … WHERE`). Kontrola
„má zakázka už vlastní zálohu" v `updateProject` ruční zálohy vynechává, jinak by vlastní zálohu
zablokovaly. Ruční záloha je kandidát pro „Je tohle ta platba?" u faktury zakázky. Smazat jde
jen ruční příjem, který si nepřevzala faktura. Nová cesta, která počítá doplatek, musí použít
`remainingSql`/`remainingToPay`. Opakované příjmy z podnikání se nedělaly (`recurring_cash_flow`
nemá linii přiznané/nepřiznané).

### R-111 · Asistent akce provádí sám, člověk je vrací (2026-11-16)
**Rozhodnutí:** asistent v adminu přestává jen navrhovat a **provádí vratné akce sám** (kontakt, termín, poznámka, stav zakázky, zakázka, záloha a platba, náklad, „faktura zaplacena") s tlačítkem **Zpět** a historií. **Jedno klepnutí** zůstává u odeslání zprávy klientovi, vystavení faktury a mazání. Vystavenou fakturu nelze upravit (R-098), oprava je storno + nová. Je-li v kontextu text napsaný klientem, auto-provedení se vypne. Přibude hlas a plovoucí tlačítko. Plán `docs/admin/ASISTENT-PLAN.md`.
**Proč:** Kryštof 2026-11-16: „aby to dělal všechno on za mě, jenom mu to řeknu textem". Třídy akcí jsou výchozí návrh k potvrzení.
**Důsledek:** **mění R-084 a R-100** v části „asistent nekoná". Náklady odhadem 50–600 Kč měsíčně (ceník neověřený u přepisu hlasu). **Model nevrací strukturovaný výstup se schématem** — API ho odmítlo jako moc složité (ověřeno živě 2026-11-16); vrací JSON podle popisu v promptu a jedinou bránou je `lib/ai/plan-format.ts`. Pojistka proti cizímu textu platí pro každý kontext záznamu (na detailu zakázky/kontaktu nic samo). Bezpečnost DECISIONS #032, technika `docs/admin/AGENTS-ADMIN.md` → „AI asistent koná sám".

### R-112 · Hovory od AI asistenta z Growth OS patří do adminu (2026-11-17)
**Rozhodnutí:** výsledky hovorů z Growth OS (`vizeon-autopilot`: ElevenLabs, ukázkové weby,
Resend) se vyřizují v **adminu**, ne ve Workspace. Growth OS posílá snímky stavu firem na
`POST /api/public/outreach`, admin z nich staví frontu Hovory › Od asistenta. **D1 v Growth OS
zůstává pravdou o tom, komu volá robot**; admin drží kopii a to, co s firmou udělal Kryštof.
Další kroky (Google Meet, e-mail jedním klikem, asistent, zpětný kanál) podle
`docs/admin/GROWTH-OS-PLAN.md`.
**Proč:** Kryštof 2026-11-17: „vše chci propojit a postavit v admin" — admin je jeho CRM
s Hovory, kalendářem a kontakty; Workspace je produkt pro klienty. Snímek místo událostí:
opakované poslání nic nezdvojí a dorazí i změny, které hovor nespouští.
**Důsledek:** migrace 114 (`outreach_leads`); 113 drží větev `auth/supabase-klient`, takže test
číslování `ws-schema` je na téhle větvi červený, dokud se obě nesloučí. Nová cesta k zakázce
z Growth OS se nepíše — firma se převezme do Hovorů a dál jede stávající `convertLeadToProject`.
Rezervace termínů přes Workspace API (D-055 v Growth OS) se nemění. Bezpečnost DECISIONS #033.

### R-113 · Asistent je chat s přehledem firmy, umí upravovat a ptá se dřív, než něco udělá (2026-11-17)
**Rozhodnutí:** (1) Asistent v adminu vede **rozhovor**: každé otevření panelu po 15 minutách bez práce (nebo „Nový chat") je nová session, uvnitř si pamatuje předchozí repliky. (2) Ke každé větě dostane **přehled firmy** — rozpracované zakázky, kontakty, termíny na 14 dní a obecnou paměť (`lib/ai/workspace-snapshot.ts`). (3) Umí **upravit** kontakt, zakázku a termín a **zapamatovat si** větu do `project_memory` (vše se „Zpět"). (4) **Než cokoli udělá, má mít všechno potřebné** — u termínu den a přesný čas, u kontaktu telefon nebo e-mail, u zakázky druh práce, cenu a kontakt, u platby částku; jinak se zeptá a nic neprovede (`lib/ai/action-requirements.ts` zadrží celý plán). (5) Hlavní model je `smart` (Sonnet), `fast` je jen záchrana. (6) **Čas:** ke každé větě blok `<cas>` (`lib/ai/time-context.ts`) — kolik je teď v Praze, část dne, tabulka dnů na 14 dní, začátek příštího týdne a předpočítané „za hodinu“ (model to sám počítal špatně). Prompt: „ráno/odpoledne“ není čas, dnešní čas, který proběhl → otázka, kolize s termínem v přehledu → otázka s nabídkou volna, mimo 8–18 jen upozornění. Termín nebo další krok v minulosti se nikdy neprovede sám (`pastActions`), jen klepnutím.
**Proč:** Kryštof 2026-11-17: „dodej mu paměť a souvislosti o projektu, každý chat jako nová session s kontextem, ať může vše upravovat, rozumněji, na čas a číslo se vždy zeptej dřív, než něco uděláš".
**Důsledek:** rozšiřuje R-111. Shrnutí kola (co se provedlo, s id záznamů) jde do prohlížeče a zpět jako historie; údaje pro „Zpět" zůstávají v DB. Přehled nese jen strukturované údaje, takže samostatné provádění nevypíná; kontext záznamu a dotazy na data ho vypínají pro celý chat (`tainted`). Nový druh akce = schéma, `actionGaps`, řádky, executor a undo token. Cena ~0,3–0,5 Kč za větu místo ~0,07. Bezpečnost `.claude/security/DECISIONS.md` #034, plán `docs/admin/ASISTENT-PLAN.md` oddíl 8.

### R-114 · Schůzka s Google Meet a e-mail klientovi z vizeon.cz přes Resend (2026-11-17)
**Rozhodnutí:** „Domluvit schůzku" u firmy od AI asistenta založí událost s Google Meet v Google
Kalendáři Kryštofa (Workspace vizeon.cz, OAuth „Internal", scope jen `calendar.events`),
událost v kalendáři adminu s odkazem a pošle klientovi e-mail **z krystof@vizeon.cz přes Resend**
(vlastní klíč `VIZEON_RESEND_API_KEY`). **Pozvánku od Googlu klient nedostává** — událost
v Googlu nemá hosty; klient se připojí rovnou z našeho e-mailu. E-mail čeká 15 s na „Zpět".
**Proč:** Kryštof 2026-11-17: „poslat z krystof@vizeon.cz, resend z vizeon.cz", „je to
workspace", „můj e-mail s odkazem na Meet … klient se rovnou připojí z e-mailu".
**Důsledek:** **mění R-004** pro e-maily klientům VIZEONu ze schůzek — jdou přes Resend, ne Gmail
SMTP (ten od 2026-08 stejně neposílá). Migrace 115 (`calendar_events.meet_url`, `invite_*`,
`admin_settings.google_oauth`). Odkaz na Meet je v e-mailu, v Google Kalendáři a v detailu
události v adminu („Připojit se"). Nová cesta, která zakládá schůzku s klientem, má jít přes
`lib/admin/meetings.ts` (pořadí Google → admin → e-mail). Bezpečnost DECISIONS #035.

### R-115 · Playwright CLI jako vývojová závislost (2026-11-17)
**Rozhodnutí:** `@playwright/cli` **0.1.23** (Microsoft, `microsoft/playwright-cli`) je vývojová
závislost s přesně připnutou verzí. Slouží agentům k ovládání prohlížeče z terminálu (`npx
playwright-cli …`) — nastavení služeb v prohlížeči a kontrola obrazovek. Agent ho pouští mimo repo
(scratchpad), ať se snímky stránek (`.playwright-cli/`) neukládají do gitu; `.gitignore` je pro
jistotu má taky. Hesla, kódy a tajné klíče do stránek nezadává agent, ale Kryštof.
**Proč:** Kryštof 2026-11-17: „dáme Playwright CLI, nainstaluj do projektu", když se rozšíření
Claude pro Chrome nepřipojilo. Verze 0.1.24 vyšla před týdnem, proto o jednu starší (víc než
dva týdny stará). `npm audit` nepřibyl žádný nález (11 vysokých je dál řetězec picomatch).
**Důsledek:** upřesňuje R-080 — tohle **je** schválení Playwrightu, ale jen CLI pro agenty, ne
testovací sady (`@playwright/test` a e2e testy v CI by byly nové rozhodnutí). Do produkčního
balíčku se nedostane (devDependency, nikde se neimportuje). Upgrade jen vědomě, ne podle hlášky
„Update available".

### R-116 · Všechna pošta adminu přes Resend z vizeon.cz (2026-11-17)
**Rozhodnutí:** `lib/email.ts` posílá přes `sendVizeonMail` (Resend, klíč
`VIZEON_RESEND_API_KEY`, jen odesílání z vizeon.cz). Upozornění jdou od `ZakazIQ <info@vizeon.cz>`,
osobní zprávy a faktury od `krystof@vizeon.cz`, odpovědi na krystof@vizeon.cz. Gmail SMTP zůstává
jen jako záloha, když klíč chybí.
**Proč:** Kryštof 2026-11-17 hlásil „Nepodařilo se odeslat email" v Hovorech; Gmail od 2026-08
odmítal heslo aplikace (535) a z adminu neodcházelo nic. Resend s ověřenou vizeon.cz už běží pro
schůzky (R-114).
**Důsledek:** **nahrazuje R-004** (Gmail SMTP). Nová cesta pro e-mail adminu jde přes `deliver()`
v `lib/email.ts`; test `lib/__tests__/email-resend.test.ts`.
**Upřesněno:** R-171 (2026-12-01, R7) — záloha přes Gmail SMTP a balíček `nodemailer` odešly; bez `VIZEON_RESEND_API_KEY` e-mail adminu neodejde a zapíše se do logu.

### R-117 · Koncepty faktur ke schválení a „Schválit a poslat" jedním kliknutím (2026-11-17)
**Rozhodnutí:** faktura se připraví sama jako **koncept** do Faktur › Ke schválení: (1) když zakázku přepnete na Hotovo nebo ji uzavřete (doplatek = cena − zálohy, e-mail ze zakázky; jen pro klienta, jen když k zakázce není platná faktura, jen jednou — ani zahozený se nevrátí), (2) tlačítkem „Uložit jako koncept" ve formuláři, (3) od asistenta („vyfakturuj…" je teď vratná akce `auto` se Zpět), (4) z **pravidelné faktury** jednou měsíčně (denní cron `send-reminders`, den 1–28). Koncept nemá číslo; „Schválit a poslat" ho po 10 s na „Zpět" vystaví (teprve teď číslo z řady) a pošle s PDF z krystof@vizeon.cz. Odběratel má na faktuře nově e-mail (`invoices.client_email`), formulář ho předvyplní ze zakázky.
**Proč:** Kryštof 2026-11-17: „dashboard faktur, kam se mi exportne a po mém souhlasu se jedním klikem odešle klientovi", spouštěče vybral všechny čtyři, „Vystavit + poslat" jedním klikem. Číslo až při schválení, aby zahozený koncept nenechal v řadě díru (R-098).
**Důsledek:** migrace 117 (`invoice_drafts`, `invoice_recurring`, `invoices.client_email`), `lib/admin/{invoice-drafts,invoice-draft-schema,invoice-send}.ts`, `app/api/invoices/drafts/[id]/send`, `app/dashboard/faktury/{koncepty-actions.ts,pravidelne/}`, `components/admin/invoices/{drafts-panel,recurring-manager}.tsx`. **Mění R-100/R-111** v části `issue_invoice`: asistent fakturu nevystavuje, připraví koncept. Nová cesta, která zakázku uzavře, má volat `prepareProjectDoneDraftLater`. Bez migrace 117 se Faktury chovají jako dřív (panel se neukáže). Bezpečnost DECISIONS #037.

### R-118 · Sekce AI asistent: kontakty od robota, denní reporty a analýza (2026-11-17)
**Rozhodnutí:** v adminu je nová sekce **AI asistent** (`/dashboard/ai-asistent`) se záložkami Kontakty,
Reporty a Analýza. (1) Firma, která robotovi odsouhlasí ukázku, je v ZakazIQ **hned** (autopilot
pouští synchronizaci po souhlasu, D-105) s předvyplněným e-mailem: ukázka, den hovoru, vizeon.cz,
termín a Meet; jedním klikem odejde a zapíše se do kalendáře a Hovorů (R-114). Do kalendáře se
termín **nezapisuje sám** — až odesláním. (2) Growth OS posílá report po každém kole a souhrn dne
na `POST /api/public/outreach/reports` (migrace 116), historii dotáhne `zakaziq:report`.
(3) **Přepisy** spojených hovorů se ukládají na **90 dní**, hovory 12 měsíců, telefony a e-maily
v kontraktu nejsou. (4) **Prompt pro Claude Code** skládá šablona z čísel a přepisů — žádný model
v adminu; rozbor a návrh oprav dělá Claude Code v repu autopilota a implementuje až po souhlasu.
**Proč:** Kryštof 2026-11-17: „chci novou sekci… ať se to hned migruje do ZakazIQ a vznikne
automaticky šablona", „reporty z konkrétních dní, úspěšnost a analýza, kde hovory váznou,
automaticky připravíš prompt pro Claude Code". Volby (šablona, přepisy 90 dní) vybral sám.
**Důsledek:** Hovory › Od asistenta zůstává (tatáž fronta). „Kde hovory váznou" ukazuje jako
hlavní problém jen krok, který ovlivní agent (úvod, slyšitelnost, nabídka, námitky); „nezvedli"
je dosah. Bezpečnost DECISIONS #036, technika `docs/admin/AGENTS-ADMIN.md` → „AI asistent".

### R-119 · Dotazník spokojenosti na jednu minutu, z krystof@vizeon.cz (2026-11-17)
**Rozhodnutí:** (1) Dotazník má jednu povinnou otázku „Doporučili byste mě známému?" (0–10, NPS)
a čtyři nepovinné oblasti hvězdičkami: **Výsledek, Komunikace, Termín, Cena**. Šest starých
povinných hvězdiček zůstává jen v historii. (2) **První otázka je přímo v e-mailu**: řada 0–10,
každé číslo otevře formulář s vybranou známkou. Známka se uloží hned, i když klient zbytek
nevyplní, ale **ukládá ji až prohlížeč, ne otevření odkazu**. (3) Další otázka podle známky:
9–10 reference s návodnými otázkami, souhlas ve třech úrovních (se jménem a firmou / bez jména /
nezveřejňovat) a po odeslání „Napsat recenzi na Googlu" (text se zkopíruje); 7–8 „Co by z toho
udělalo desítku?"; 0–6 „Co jsem měl udělat jinak?" a Kryštofovi přijde upozornění do zvonku
i e-mailem, **jednou**. (4) E-mail klientovi jde **z krystof@vizeon.cz přes Resend** (`sendVizeonMail`),
bez záložního Gmailu. (5) Dotazník odchází sám po dokončení zakázky všemi cestami: uzavření,
rychlá změna stavu i **úprava zakázky formulářem** (ta dosud posílala jen „projekt byl aktualizován").
(6) V Hodnocení je NPS za období (Letos / 12 měsíců / Vše), průměr čtyř oblastí s nejslabší
oblastí a seznam nespokojených s „Ozval jsem se" (se Zpět). Odkaz na Google recenzi je pole v Profilu.
**Proč:** Kryštof 2026-11-17 schválil návrh „takto to přesně udělej", s automatickým odesláním po
dokončení zakázky z krystof@vizeon.cz. Šest otázek se překrývalo a nesedělo na e-shop ani
automatizaci; bez NPS nešlo poznat spokojené od nespokojených a nic se podle toho nedělo.
Ukládání při otevření odkazu by známky vyráběly roboty, které odkazy v e-mailech procházejí
(firemní filtry pošty), a falešná upozornění na nespokojené klienty.
**Důsledek:** migrace 118 (aditivní, **před** nasazením — bez ní nový dotazník odpověď neuloží).
Model a výpočty `lib/admin/survey-model.ts` (čte se přes `to_jsonb`, admin tedy běží i bez 118),
zápisy `lib/admin/survey-answers.ts`, e-mail `lib/admin/survey-email.ts`. Server sám drží větvení:
reference a souhlas jen u 9–10. Druhý dotaz po 2–3 měsících („přinesl web poptávky?") se nestavěl.
Zakázka zapsaná rovnou jako hotová (`createProject`) dotazník neposílá, často jde o starou práci.
Upravuje R-102 bod 3 (souhlas má tři úrovně). Bezpečnost `.claude/security/DECISIONS.md` #038.


### R-120 · AI asistent jako CRM: detail klienta a kontrakt v2 s Growth OS (2026-11-18)
**Rozhodnutí:** (1) Sekce AI asistent má čtyři pohledy: **Přehled** (výchozí), Kontakty, Reporty,
Analýza, a **detail klienta** `/dashboard/ai-asistent/kontakt/[id]` se vším z Growth OS. (2) Growth OS
posílá **kontrakt v2**: ke snímku firmy všechny hovory (s `conversation_id`, cenou, daty z hovoru
a kritérii), e-maily s textem, historii stavů a rešerši; **hned po každém hovoru** jednu firmu
s přepisem, hodinově bez přepisu. Chybějící hodnota v ZakazIQ nic nepřepíše. (3) **Nahrávky ne,
stačí přepis** (Kryštof 2026-11-18: „nepotřebuji nahrávky, stačí mi přepis hovoru") — ZakazIQ do
ElevenLabs nesahá, `conversation_id` je jen pro dohledání. (4) **Náhled ukázky** jen z `navrhy.vizeon.cz`, přes náš server.
(5) **Zpětný kanál je pull:** Growth OS se ptá `GET /api/public/outreach/handled`, koho Kryštof
převzal nebo odložil; ZakazIQ nikam nevolá. Odložení „nemá zájem" robot bere **vratně**, ne jako
nevratné „nevolat". (6) Odorik je jen SIP linka; skutečnou cenu a kredit má dodat Growth OS z API
Odoriku, ZakazIQ jen ukazuje (`cost_source` odorik/odhad).
**Proč:** Kryštof 2026-11-18: „kontakty, kam jsem poslal ukázku, se okamžitě propíšou do admina;
když kliknu na klienta, uvidím ukázku, všechny údaje a detail hovoru… kompletní dashboard". Snímek
v1 nesl jen poslední hovor a hovory chodily až po kole, takže detail nešel složit. Náhled ukázky
přes proxy drží CSP beze změny. Přehrávání nahrávek bylo připravené, ale vypuštěné — bez potřeby by
přineslo další tajemství a další přístup k hlasu lidí, kterým se volalo nevyžádaně. Pull je jednodušší než push: ZakazIQ nemusí
držet adresu a klíč autopilota a výpadek se dožene sám.
**Důsledek:** migrace 119 (aditivní; bez ní v2 uloží jako v1). Hovory se ukládají jedinou cestou
`lib/admin/outreach-calls.ts` pro snímek i report. Nové čtení dat z Growth OS přes `to_jsonb(řádek)`,
ať admin běží i bez nových sloupců. Odkaz na ukázku z adminu nese `?od=admin` (Growth OS ho nemá
počítat). Strana Growth OS je zadání `new - area of zakaziq/prompty/admin/growth-os-ai-asistent-crm.md`,
tam rozhodnutí D-106. Bezpečnost `.claude/security/DECISIONS.md` #039. Rozšiřuje R-112 a R-118.

### R-121 · Klientský prostor 2: heslo z pozvánky, etapy ze šablon, konzultace z volna, peníze (2026-11-18)
**Rozhodnutí:** (1) Klient si heslo nastaví sám z pozvánky vázané na jeho e-mail (F1, R-107).
Hesla nevymýšlí Kryštof ani agent; pozvání je jedno tlačítko u zakázky. (2) Etapy zakázky vycházejí
ze šablony podle druhu služby. Obsah šablon píše Kryštof, u nové zakázky se předvyplní a jdou upravit.
(3) Konzultaci si klient rezervuje **jen v časech, které Kryštof v kalendáři ZakazIQ označí jako volno
pro klienty**; pevné hodiny `getHourSlots` končí. (4) Každý klient ve svém prostoru vidí u svých zakázek
cenu, co zaplatil, co zbývá, faktury a co bylo uděláno, bez přepínače u zakázky. Online platba se nedělá.
**Proč:** Kryštof 2026-11-18 („vlastní e-mail a heslo… přehled faktur, co bylo zaplacené… rozfázované,
deadline… kdykoli si se mnou rezervovat konzultaci" a odpovědi na doplňující otázky). Heslo, které zná
ještě někdo jiný a přišlo e-mailem, není klientovo. Volno místo pevných hodin drží kalendář v Kryštofových rukou.
**Důsledek:** **mění R-070 a plán** v tom, že klient vidí cenu a faktury (KP06 „žádná cena", plán
sekce 10). Sezení KP11–KP17 a D-K12–D-K18 v `docs/klientsky-prostor/PLAN.md` (4.7, 6, 7), prompty
KP11–KP16. Volno pro klienty je vlastní tabulka, ne `calendar_events` — guard z 008/044 bere každou
událost jako obsazený čas. Interní údaje (poznámky, `invoiced_on_ico`, koncepty faktur) do `portal`
nikdy. Otevřené: délka a lhůty konzultace (D-K13, KP14), postup v % z etap (D-K14, KP12), co je
„analýza" (D-K16).

### R-122 · Chat s klientem jako přes WhatsApp pro veškerou zpětnou vazbu (2026-11-18)
**Rozhodnutí:** v klientském prostoru je u každé zakázky chat mezi Kryštofem a klientem, kde se
probírá web a návrh a klient tam dává veškerou zpětnou vazbu (co upravit a co ne). Kryštof má
v adminu jednu schránku přes všechny klienty. Chat má živé obnovení, přečteno, e-mailová upozornění
na nepřečtené, hlasové zprávy, obrázky a PDF, odpověď na zprávu, „Ke schválení" a v adminu „Udělat
z toho zadání" (AI shrnutí a prompt pro Claude Code, R-069).
**Proč:** Kryštof 2026-11-18: „chatový prostor mezi mnou a klientem, kde probíráme věci jako přes
WhatsApp… klient mi zde bude dávat veškerou zpětnou vazbu k projektu". Dnešní „Zprávy" (`portal.messages`,
migrace 096) jsou jen formulář bez upozornění klientovi, bez obnovení a bez příloh.
**Důsledek:** sezení KP15, přehled klienta se posouvá na KP16, analýza na KP17. Zadání z chatu se nikdy
nespustí samo, Kryštof ho zkontroluje a vloží (R-069, R-070). Obnovení dotazováním, ne WebSocket (R-044).
Otevřené: sloučit sekci Požadavky do chatu (D-K17, doporučeno) a úložiště příloh (D-K18, nová závislost
a CSP jen se souhlasem; nahrazuje D-K8 pro přílohy v chatu).

### R-123 · Klientský prostor rozvržený jako Slack, přečteno jako WhatsApp (2026-11-18)
**Rozhodnutí:** celý klientský prostor je jedna aplikace ve stylu Slacku, jen jednodušší: vlevo firma,
Přehled, zakázky jako kanály s nepřečtenými, Faktury a Konzultace; uprostřed chat zakázky; vpravo panel
O zakázce. Na telefonu se chová jako WhatsApp (seznam → chat → detail). U zpráv je odesláno a přečteno
jako ve WhatsAppu a Messengeru (jedna a dvě fajfky, „Přečteno 14:32 · jméno", čára „Nové zprávy").
Schránka Zprávy v adminu má stejné rozvržení. Vzhled podle Dílků, ne podle Slacku.
**Proč:** Kryštof 2026-11-18: „v podobném stylu jako Slack, kompletní klientský dashboard… přečtené
i nepřečtené zprávy jako na WhatsApp a Messenger… v podobném stylu, ale jednodušší v rámci mého systému".
**Důsledek:** KP15 staví kostru prostoru i chat, KP16 do ní doplní Přehled, panel O zakázce, Faktury
a Konzultace. Ze Slacku záměrně ne: vlákna v odpovědích, reakce, vlastní kanály, přímé zprávy mezi
členy klienta, „píše…", hovory, stavy. Krok „doručeno" není. Náčrt v `docs/klientsky-prostor/PLAN.md` 4.7.
Otevřené: zda klient vidí Kryštofovu aktivitu (D-K19, doporučeno ne).

### R-124 · Postup zakázky v % z hotových etap; čtyři prázdné služby (2026-11-18)
**Rozhodnutí:** (1) Zakázka s etapami má postup v % = hotové etapy / všechny etapy, počítá ho
databáze (trigger nad `project_phases`) a ruční posuvník u ní zmizí. Zakázka bez etap si nechá
ruční % jako dřív (D-K14). (2) Prázdný stav Nastavení › Služby nabídne jedním kliknutím prázdné
služby Web, E-shop, Design a Automatizace; etapy do nich píše Kryštof. (3) Etapy jdou do
klientského prostoru hned, bez schvalování (DECISIONS #041).
**Proč:** Kryštof 2026-11-18 vybral obě doporučené varianty. Ruční % vedle etap by si odporovalo.
**Důsledek:** `updateProject` u zakázky s etapami `progress` nepřepisuje; nová cesta, která mění
stav etapy, nemusí počítat % sama. Migrace 121, `docs/admin/AGENTS-ADMIN.md` → „Služby a etapy
zakázky (KP12)". Upřesňuje R-121 a uzavírá D-K14.

### R-125 · Zaplacená faktura snižuje „zbývá doplatit"; klient vidí tatáž čísla (2026-11-18)
**Rozhodnutí:** (1) Společný výpočet doplatku (`lib/admin/project-payments.ts`) odečítá kromě vlastní
zálohy a ručních záloh i **zaplacené korunové faktury zakázky** — jen příjem, který faktura v ledgeru
sama založila (`source_invoice_id`); faktura, která převzala už zapsanou zálohu, se nepočítá dvakrát.
Zaplacená zakázka („Peníze dorazily") nezbývá nic. (2) Klient v prostoru vidí u svých zakázek cenu,
zaplaceno (= cena − zbývá) a zbývá v Kč, tímtéž výpočtem v databázi (`portal.refresh_project_money`,
migrace 122), a seznam faktur s PDF a QR platbou. Eurové faktury jsou v seznamu, do součtu ne.
**Proč:** Kryštof 2026-11-18 vybral „započítat faktury". Dřív zaplacená faktura „zbývá" nesnížila
(nulovalo ho jen „Peníze dorazily"), zatímco průvodka ji už brala jako zaplacenou — klient by po
zaplacení faktury dál viděl dluh.
**Důsledek:** **mění chování adminu** (upřesňuje R-110): nižší „Nezaplaceno" ve výpisu zakázek
a v Podnikání, předvyplněná částka druhé faktury, horní mez ruční zálohy a odpovědi asistenta.
Výpočet je ve dvou kopiích (TypeScript `remainingSql` a SQL v migraci 122) — změna jedné = změna
druhé, porovnává je `lib/__tests__/kp13-penize-faktury.test.ts`. Bezpečnost DECISIONS #042.

### R-126 · Konzultace jen ve volnu: 30 minut, předstih 2 h, změna do 24 h, bez limitu počtu (2026-11-20)
**Rozhodnutí:** (1) Volno pro klienty je **vlastní tabulka** `client_availability` v pražském nástěnném
čase (den, od–do, délka konzultace, týdenní opakování do data, vynechané dny), ne událost v kalendáři.
(2) Výchozí konzultace **30 minut** (u volna jde změnit 15–120), nejdřív **2 hodiny** předem, klient ji
sám přesune nebo zruší do **24 hodin** před začátkem, **počet budoucích konzultací se neomezuje**
(technicky jen 10 rezervací za hodinu na člena a 5 přesunů jedné konzultace proti zneužití).
(3) Volné časy = volno − události − konzultace − plánované hovory (30 min), po délce konzultace —
jediná funkce `consultation_free_slots`, ze které čte `/klient` i `/p`; pevné hodiny `getHourSlots`
na `/p` skončily. (4) Rezervace z prostoru je vždy Google Meet; potvrzení jde z krystof@vizeon.cz
na e-mail člena, u `/p` dál jen na e-mail ze zakázky. Meet ani pošta rezervaci neruší.
**Proč:** Kryštof 2026-11-20 zvolil 30 minut, předstih 2 h, změnu do 24 h a „kolik bude klient chtít
konzultací". Vlastní tabulka proto, že překryvový guard (008/044/105) by rezervaci ve volnu bral jako
kolizi s volnem samotným; nástěnný čas proto, aby opakování drželo „čtvrtek 14:00" přes změnu času.
**Důsledek:** migrace 123 (aplikována: ne), `lib/admin/{availability,consultations,consultation-email}.ts`,
`lib/portal/consultations.ts`, `lib/consultations/rules.ts` (čísla jsou i v migraci — změna jedné =
změna druhé). Nová cesta k rezervaci jde přes `consultation_book`, ne přímým INSERT. Smazání volna
existující rezervace neruší. Bezpečnost DECISIONS #043.

### R-127 · Chat s klientem: Požadavky v chatu, přílohy v Supabase Storage, aktivitu vidí jen Kryštof (2026-11-20)
**Rozhodnutí:** (1) **D-K17:** sekce Požadavky v klientském prostoru zmizela, klient dává veškerou
zpětnou vazbu do chatu u zakázky (text, hlas, obrázek, PDF); zadání pro Claude Code dělá Kryštof
ve schránce Zprávy z vybraných zpráv. Staré požadavky zůstaly ve vlákně. (2) **D-K18:** přílohy
v soukromém bucketu `chat-prilohy` v Supabase Storage (projekt `zakaziq`), soubory jen přes náš
server; 4 MB na odeslání (limit Vercelu), větší fotky prohlížeč zmenší. (3) **D-K19:** přečteno
(dvě fajfky) vidí obě strany, kdy byl klient naposledy v prostoru vidí jen Kryštof, Kryštofovu
aktivitu klient ne. (4) Stav zadání u zprávy má tři hodnoty (Přijato, Hotovo, Uzavřeno) podle
`client_requests.status` — „Dělám na tom" ze zadání KP15 by potřeboval nový stav, nedělal se.
**Proč:** Kryštof 2026-11-20 vybral doporučené varianty všech tří. Supabase Storage proto, že projekt
už existuje a klíč je ve Vercelu, Neon by rostl soubory a Vercel Blob na Hobby nejde komerčně.
**Důsledek:** migrace 124 (aplikována: ne), `lib/chat/`, `lib/{portal,admin}/chat.ts`,
`components/chat/`, `components/portal/client-shell.tsx`, schránka `/dashboard/zpravy`. Před
nasazením založit bucket a ověřit `SUPABASE_SERVICE_ROLE_KEY` ve Vercelu. Nová zpráva jde jen přes
`portal.post_message` / `portal_admin_post`. Schválení zatím nesplní úkol etapy (KP12) a smazání
vlastní zprávy do 10 minut se nedělalo. Bezpečnost DECISIONS #044.

### R-128 · Přehled klienta: „Čeká na vás" nahoře, hodnocení přes dotazník R-119, e-mail o hotové etapě (2026-11-20)
**Rozhodnutí:** (1) Přehled v `/klient` začíná jedinou kartou „Čeká na vás" v pořadí: schválení
návrhu, úkol z nehotové etapy (s „Mám hotovo" přímo v řádku), nepřečtené zprávy, faktura **po
splatnosti**, hodnocení hotové zakázky; když nic, klidná věta. Faktura před splatností se ukáže jen
na kartě zakázky. Úkoly hotové etapy už nečekají. (2) Po přihlášení bez `next` vede `/klient/start`
do chatu s nejnovější nepřečtenou zprávou, jinak na Přehled; položka Přehled v menu vede vždy na
Přehled. (3) Hodnocení jde přes dotazník R-119 (stejný token jako v e-mailu, `portal.client_surveys`),
jedna odpověď na zakázku, kterýkoli člen klienta; stará `FeedbackCard` a `sendFeedback` (do
`client_feedback`, kterou Hodnocení v adminu nečte) zmizely. (4) E-mail klientovi jen když etapa
přejde na **Hotovo** (ne při změně termínu ani při startu etapy), 15 s po kliknutí kvůli „Zpět",
všem aktivním členům, nejvýš 1× za 24 h na zakázku; co se nevešlo, pošle ranní cron. Etapy hotové
před migrací se nehlásí. (5) Faktury a Konzultace v levém sloupci jsou souhrn přes všechny
zakázky; u konzultace si klient vybere zakázku, `?zakazka=` z panelu ji předvybere.
**Proč:** zadání KP16 (klient má do 5 s vědět, jestli po něm něco chcete). Otázky nebyly — agent
zvolil výklad, který jde ověřit testy a vrátit. Faktura před splatností jako „čeká na vás" by
klienta zbytečně honila; e-mail při každé změně termínu by byl hluk.
**Důsledek:** migrace 125 (aplikována: ne), `lib/portal/{overview,survey,format}.ts`,
`lib/admin/phase-email.ts`, `components/portal/{overview,project-aside,aside-sheet,survey-card}.tsx`,
`app/klient/{page,start,faktury,konzultace}`. Nová cesta, která etapu dokončí jinak než
`setPhaseStatusAction`, e-mail spustí až ranní cron. Bezpečnost DECISIONS #045.

### R-129 · Analýza pro klienta = poptávky z jeho webu (D-K16, 2026-11-20)
**Rozhodnutí:** KP17 ukáže klientovi, kolik lidí napsalo nebo se objednalo přes jeho web, po
měsících. Návštěvnost webu se teď nedělá; kolik práce a peněz projekt stál, ukazují KP13 a KP16.
**Proč:** vybral Kryštof 2026-11-20 (otázka D-K16 v jiném sezení, předané sem).
**Důsledek:** weby klientů se **nesmí** napojit na `lib/web-leads.ts` ani `LEAD_ORIGINS` — ten příjem
zakládá zakázky v Kryštofově schránce Poptávky, zákazníci klienta by se tvářili jako jeho poptávky.
Jak se poptávka z webu klienta do ZakazIQ dostane, je otevřené rozhodnutí **D-K20**
(`docs/klientsky-prostor/PLAN.md` oddíl 7; doporučení: jen počet bez osobních údajů s klíčem
zakázky). Prompt `new - area of zakaziq/prompty/klientsky-prostor/KP17-poptavky-z-webu-klienta.md`.

### R-130 · Poptávky z webu klienta jen jako počet, klíč webu na zakázku (D-K20, 2026-11-20)
**Rozhodnutí:** (1) **D-K20 = (a) jen počet** (vybral Kryštof 2026-11-20): server webu klienta po
odeslání formuláře pošle `POST /api/public/web-udalost` s klíčem webu zakázky a druhem `poptavka`
nebo `objednavka`; jméno, kontakt ani text do ZakazIQ nejdou, poptávka jde klientovi e-mailem jako
dřív. (2) Ukládají se jednotlivé události (`project_web_events`: zakázka, klíč, druh, čas, příznak
zkoušky), ne měsíční součty v projekci; měsíce počítá při čtení funkce `portal.web_lead_months`
a admin. Události žijí se zakázkou, vlastní retenci nemají. (3) Klíč `zk_web_…` hashuje stejný
`AGENT_KEY_PEPPER` jako klíče pro Claude Code — žádná nová proměnná ve Vercelu. (4) Graf je jedna
řada (oba druhy dohromady), rozdělení na poptávky a objednávky je textem. (5) Sekci má jen zakázka
s platným klíčem nebo událostí za 12 měsíců; zkušební událost (`test: true`) se uloží, ale nepočítá.
**Proč:** zadání KP17 a doporučení v plánu. Jednotlivé události s `key_id` dovolí po úniku klíče
smazat přesně to, co přes něj přišlo; projekce by k tomu potřebovala trigger a přepočet a čísla
jsou malá. Dva odstíny navy pro dva druhy neprošly validátorem barev (stejný odstín, slabá sytost).
**Důsledek:** odchylka od promptu KP17 (projekce `portal.web_lead_months` jako tabulka, retence
13 měsíců). Migrace 126, `lib/client-web/`, `lib/portal/web-leads.ts`, `app/api/public/web-udalost/`,
karta v detailu zakázky, návod `docs/klientsky-prostor/NAPOJENI-WEBU-KLIENTA.md`. Nový zdroj
událostí jde jen přes `recordWebEvent`. Bezpečnost `.claude/security/DECISIONS.md` #046.

### R-131 · GDPR v klientském prostoru: výmaz a export skriptem, retence i pro nová data (2026-11-20)
**Rozhodnutí:** (1) Žádost člena klienta o kopii nebo výmaz vyřizuje Kryštof skriptem
`scripts/portal-gdpr.mjs` (`--export`, `--vymaz`, `--ano`, `--ponechat-zpravy`) nad funkcemi
`portal_export_member` a `portal_erase_member` z migrace 127; tlačítko v adminu není. (2) Výmaz
standardně maže i zprávy člena s přílohami a jeho účet v Supabase; faktury, dotazník za firmu
a události v Google Kalendáři ne (postup `docs/klientsky-prostor/GDPR.md`). (3) Retence R-076 nově
maže téma konzultací, slovní části dotazníku a stav čtení vláken. (4) Klient má stránku
`/klient/soukromi`. (5) Kritéria spuštění pilotu a prostoru pro všechny jsou v plánu, oddíl 11.1.
**Proč:** zadání KP10. Do teď neexistovala žádná cesta k výmazu člena a retence neznala data
z KP14–KP16. Agent zvolil výklad, který jde vrátit; text stránky a výklad ověří Kryštof (R-079).
**Důsledek:** nová tabulka s údaji člena = doplnit `portal_export_member`, `portal_erase_member`
a `purge_client_retention` (zvažovat i v testu `kp10-gdpr`). Bezpečnost DECISIONS #047.

### R-132 · E-maily z Hovorů: tři šablony a schůzka s Meetem bez odkladu (2026-11-20)
*Schůzka v okně e-mailu nahrazena R-177 (2026-12-01, SC02): šablona Schůzka otevře formulář schůzky, pozvánka za 15 s se Zpět; `sendLeadEmail` ji odmítne.*
*Na `main` vzniklo jako R-121 (a DECISIONS #040); obě čísla už měl klientský prostor, přečíslováno při sloučení 2026-11-20.*
**Rozhodnutí:** v Hovorech tlačítko „Poslat e-mail" otevře okno se třemi šablonami — **Portfolio**
(dosavadní text), **Nabídka** (cena za tuhle zakázku) a **Schůzka s Google Meet** (termín, tlačítko
Připojit se, vizeon.cz). Výběr šablony → text se načte a jde přepsat → Odeslat, jeden krok. Schůzka
vytvoří skutečný odkaz na Meet, přepíše příští akci kontaktu na „Schůzka přes Google Meet", posune
propojenou událost v kalendáři a pošle e-mail z krystof@vizeon.cz **hned**, bez 15s odkladu a „Zpět"
(na rozdíl od firem od asistenta, R-114): text vidí Kryštof v okně. Postup je všechno nebo nic —
selže-li Google nebo e-mail, termín se vrátí a Meet se smaže. Adresát je vždy e-mail uloženého
kontaktu.
**Proč:** zadání Kryštofa 2026-11-20 („mít možnost poslat e-mail s nabídkou a e-mail s datem,
vizeonem a odkazem na Google Meet, celkem tři šablony, vyberu a odešlu"). Třetí šablonu zadání
nejmenovalo — zvolil jsem dosavadní Portfolio, ať nic z toho, co Kryštof používal, nezmizelo.
Cena v nabídce se **nebere z ceníku na webu** (Kryštof 2026-11-20: ceník je jen rozmezí, u každé zakázky
říká cenu jinak): píše se do pole u každé nabídky, výchozí je odhadovaná hodnota kontaktu.
**Rozšíření téhož dne:** okno je nejen v Hovorech, ale i v **Kontaktech** (seznam a karta kontaktu)
a v **AI asistentu** (fronta Od asistenta, detail klienta); Zakázky zatím ne. Adresát je kontakt z Hovorů,
kontakt z `contacts` nebo firma od asistenta. Obyčejný e-mail nic nezakládá; schůzka adresáta bez řádku
v Hovorech v Hovorech založí (a při neúspěchu zahodí), firmu od asistenta převezme z fronty až po úspěchu.
**Důsledek:** zanikla rychlá akce „Poslat portfolio (odešle ihned)" a okno „Napsat jinou zprávu"
(`sendPortfolioEmail`, `sendCustomLeadEmail`, `PortfolioEmailModal`). Nabídka bez ceny nejde
odeslat. Schůzka z Hovorů nepotřebuje migraci
(použije 105 a 115, které na produkci jsou), ale bez propojeného Googlu a `VIZEON_RESEND_API_KEY`
je karta schůzky vypnutá. Bezpečnost `.claude/security/DECISIONS.md` #048, technika
`docs/admin/AGENTS-ADMIN.md` → „Poslat e-mail z Hovorů".
### R-133 · Vercel zůstává na plánu Hobby, bez Pro (2026-11-21)
**Rozhodnutí:** Kryštof 2026-11-21: Vercel Pro platit nebude, projekt zůstává na Hobby.
**Proč:** náklad není ospravedlněný; rozhodl Kryštof.
**Důsledek:** DPA Vercelu platí podle jeho podmínek jen pro Pro a Enterprise, takže zpracování u Vercelu (provoz, logy požadavků) **nemá smlouvu o zpracování** — kritérium 8 v `docs/klientsky-prostor/PLAN.md` 11.1 je u Vercelu vědomě přijaté riziko, ne splněné. Hobby je podle podmínek Vercelu jen pro nekomerční použití; riziko přijal Kryštof (otevřený bod výše). Vypadne i to, co Pro přinášelo: častější crony (R-006, R-050) a Observability. Kdyby se rozhodnutí měnilo (první placení klienti, tlak klienta na DPA), vrátit se k tomu přes nový R-xxx.
**Upřesněno:** R-135 (2026-11-21) — při prvním platícím klientovi přesun na Cloudflare.

### R-134 · Klienti webu do Workspace osobně, nabídka bez nátlaku (2026-11-21)
**Rozhodnutí:** Kryštof prošel D-KV1–D-KV9 z `docs/klientsky-prostor/KONVERZE-PLAN.md`:
(1) prvních 5 klientů webu převádí osobně — připraví jim Workspace přes „Pozvat klienta" a projde
ho s nimi na 20minutové konzultaci, samoobsluha z prostoru až s daty (D-KV1);
(2) **Workspace se spustí až na Supabase** (R-107, F2), produkční Clerk se nedělá; do té doby vede
hlavní akce landing page na formulář „Chci to vyzkoušet", ne do registrace (D-KV2);
(3) klienti webu dostanou **30 dní** zkušební doby místo 14 a nastavení s Kryštofem, cena 249 Kč
beze slevy (D-KV3); (4) karta hned na začátku zůstává (R-038) s poctivou připomínkou před první
platbou (D-KV4); (5) nabídka Workspace **jen v prostoru a osobně**, e-mailem jen výsledky webu bez
nabídky (D-KV5); (6) aktivně jen klientům označeným v adminu jako vhodný obor a bez hodnocení 0–6
(D-KV6); (7) weby se na Workspace napojují **až na přání klienta**, ne předem (D-KV7);
(8) ZakazIQ je Kryštofův produkt, VIZEON jeho studio, nabídka jde od Kryštofa osobně (D-KV9).
**Proč:** klientů webu je málo a Kryštofovi věří; osobní rozhovor je převede líp než automat
a nepoškodí vztah (doporučení, údržba). Produkční Clerk by byla práce, kterou F2 zahodí, a F2 dá
klientovi jeden účet na prostor i Workspace. 14 dní je pro malou firmu málo poptávek na aktivaci.
**Důsledek:** upřesňuje R-038 (delší zkušební doba jen pro pozvané klienty webu, nastaví se
v Checkoutu podle zdroje účtu) a R-107 (F2 je předpoklad spuštění Workspace). KV07 se nedělá jako
výchozí stav webů. Pořadí sezení a prvky v plánu, oddíl 8.

### R-135 · Při prvním platícím klientovi z Vercelu na Cloudflare (2026-11-21)
**Rozhodnutí:** až přijde první platící klient Workspace, provoz se přesune z Vercelu na Cloudflare.
Přesun se **dopředu nepřipravuje**, řeší se až v tu chvíli (D-KV8).
**Proč:** rozhodl Kryštof místo přechodu na Vercel Pro; Hobby je podle podmínek Vercelu jen pro
nekomerční provoz.
**Důsledek:** upřesňuje R-133. Do dokončení přesunu běží placený provoz na Hobby (riziko přijal
Kryštof). Přesun není na jeden den: PDF faktur a předávacích dokumentů vyrábí `puppeteer-core`
s `@sparticuz/chromium`, které na Cloudflare Workers neběží; šest cronů z `vercel.json`, `after()`,
`proxy.ts`, regiony a DPA Cloudflare je potřeba ověřit samostatným plánem. Detail plán konverze,

### R-136 · Poptávky z formuláře vizeon.cz chodí do adminu vlastním vstupem (2026-11-22)
**Rozhodnutí:** kontaktní formulář vizeon.cz posílá poptávky do **adminu**, ne do Workspace: `POST
https://www.zakaziq.cz/api/public/vizeon-leads` (`webLeadPostHandler('vizeon')`) s vlastním klíčem
`VIZEON_LEAD_WEBHOOK_SECRET` v hlavičce `x-vizeon-lead-signature`; ve webu se jmenuje `ZAKAZIQ_LEAD_SECRET`.
VIZEON žádný byznys ve Workspace nemá (na produkci je jen testovací „ahoj“). Rozhodl Kryštof 2026-11-22
(„ne na admin“, „Nový vstup v adminu“) místo tajného klíče `sk_live_…` do Workspace i místo návratu přes
`vizeon-lead-agent`.
**Proč:** R-088 — vizeon.cz je zdroj poptávek adminu, Workspace je produkt pro klienty. Rozpracovaná úprava
webu posílala do Workspace API v1, kde VIZEON nemá účet. Vlastní klíč místo `VIZEON_API_KEY`, protože ten
zakládá termíny v kalendáři.
**Důsledek:** admin u kontaktní poptávky neposílá e-mail zákazníkovi ani majiteli, jen oznámení do zvonku;
web posílá e-mail jen jako zálohu při chybě. Vstup nemá idempotenci (opakovaný pokus webu může založit
poptávku dvakrát). Web musí volat **www** — apex přesměrovává 308 a `fetch` hlavičku s klíčem zahodí;
web má `redirect: "error"`, takže chybná adresa skončí záložním e-mailem. Mimo produkci web nic neposílá.
Bezpečnost `.claude/security/AUDIT-LOG.md` 2026-11-22.
oddíl 10.

### R-137 · Schůzky z kalendáře s připomínkami e-mailem a SMS (2026-11-23)
**Rozhodnutí:** (1) Událost v kalendáři jde přepínačem označit jako **schůzku přes Google Meet**:
klient hned dostane pozvánku z krystof@vizeon.cz (text Kryštof před odesláním upraví, 15 s na
„Zpět", příloha `.ics`). (2) **Připomínky**: den předem e-mail a SMS, hodinu předem e-mail,
10 minut předem SMS; připomínka do 6 h po pozvánce se vynechá. (3) Po přesunu se připomínky
přepočítají a klient dostane **zprávu o změně** (volba v okně, výchozí zapnutá; asistent ji
neposílá). (4) **SMS přes Odorik** (účet už je kvůli Growth OS), text bez diakritiky do jedné
SMS, odesílatel jen „Odorik.cz"/„smsinfo"/„5517". (5) **Spouštěč každou minutu je pg_cron v Supabase**
(úloha `zakaziq-meeting-reminders`, pg_net, klíč `MEETING_REMINDERS_SECRET` z Vault), Vercel Pro ne. (6) Smazaná schůzka zmizí i z
Google Kalendáře. Potvrzení účasti klientem (stránka schůzky) je další krok, zatím nepostavený.
**Proč:** Kryštof 2026-11-23: „aby klienti nezapomínali a opravdu jednali", 24 h, hodinu
a 10 minut předem SMS i e-mailem, zprávu upravit a odeslat; „Vercel Pro není třeba". Kanály
rozložené tak, aby nepřišlo sedm zpráv (návrh přijat „pojďme na to"). Odložené SMS Odoriku nejdou
zrušit a naplánované e-maily Resendu by SMS nepokryly — jedna fronta pro obojí. cron-job.org bez účtu Kryštofa
nešlo nastavit z terminálu, Supabase už běží pro přihlášení.
**Důsledek:** migrace 128 (`meeting_reminders`, `calendar_events.meeting_phone`, `reminders_on`,
`admin_settings.reminders_tick_at`). **Každá změna času události musí jít přes `updateCalendarEvent`**,
jinak se Google ani připomínky nepřesunou. Nová zpráva klientovi ke schůzce = nový `kind`
ve frontě a text v `lib/admin/meeting-email.ts`, ne vlastní odesílání. Mění R-114 v části
„schůzka jen z AI asistenta" a zavírá jeho přijaté riziko (smazaná schůzka v Googlu). Technika
`docs/admin/AGENTS-ADMIN.md` → „Schůzky přes Google Meet z kalendáře", bezpečnost DECISIONS #049.

### R-138 · Ochrana proti XSS a DDoS: vrstvy místo jedné pojistky (2026-11-20, v `main` 2026-11-23)
*Na větvi vzniklo jako R-121 a DECISIONS #040; obě čísla už měl klientský prostor, přečíslováno při sloučení.*
**Rozhodnutí:** (1) Cizí text do HTML jen přes `lib/security/html.ts`; test `xss-guard.test.ts` hlídá zdroják a nová výjimka je nové rozhodnutí. (2) DDoS se řeší ve vrstvách: Vercel WAF (zatím nenastavený) → brána v `proxy.ts` → paměťová předbrána před databázovými limity → limity vstupů; Chromium přes semafor, těla nahrávek a formulářů se stropem i bez `content-length`.
**Proč:** zadání Kryštofa 2026-11-20 („zohledňovat XSS a postavit ochranu proti DDoS"). Aplikace sama útok, který stojí funkce už tím, že se spouštějí, nezastaví (landing je dynamická kvůli nonce, R-033) — proto WAF; to, co zastavit umí, je zahlcení databáze a paměti.
**Důsledek:** `.claude/security/STATE.md` → „Ochrana proti XSS a DDoS", `docs/AGENTS-REFERENCE.md` → B13, DECISIONS #050. Nový endpoint na IP limit používá `isApiRateLimited`/`hitLimit` (předbrána je v nich), nová drahá operace semafor, nové tělo `readJsonLimited`/`readFormDataLimited`. Nový `href` z cizího zdroje `safeHttpUrl`. Nový e-mail **nesmí mít vlastní `escapeHtml`** — test spadne. Vypínač brány `FRONT_GATE=off`.

### R-139 · Text e-mailu s fakturou je šablona z Údajů dodavatele (2026-11-20, v `main` 2026-11-23)
*Na větvi vzniklo jako R-121 s migrací 120; obě čísla už byla obsazená, přečíslováno při sloučení.*
**Rozhodnutí:** předmět a text e-mailu, kterým faktura odchází klientovi, jsou šablona uložená v
`admin_settings.invoice_email_template` (migrace 129), upravuje se v Faktury › Údaje dodavatele s náhledem na
ukázkových údajích. Proměnné `{cislo}`, `{castka}`, `{splatnost}`, `{odberatel}`, `{dodavatel}`; překlep v proměnné
se neuloží. Bez uložené šablony, bez migrace i s poškozeným záznamem se použije **přesně dosavadní text** (čtení
nikdy nespadne). Platí pro „Poslat e-mailem" i „Schválit a poslat" (obojí jde přes `sendIssuedInvoice`);
`subject`/`text` zadané přímo v požadavku mají přednost. Zůstává prostý text bez brandové hlavičky.
**Proč:** Kryštof 2026-11-20 („Ano, udělat") chtěl mít obecný text od VIZEONu bez zásahu do kódu; 2026-11-23
„Dokončit a sloučit". Prostý text: faktura má dorazit jako osobní e-mail, ne jako notifikace (R-116). Dosazuje se
jedním průchodem, takže `{cislo}` ve jménu odběratele se nerozbalí; předmět je vždy jeden řádek.
**Důsledek:** `lib/admin/invoice-email-template.ts` (schéma, dosazení, náhled, formát částky),
`lib/admin/invoice-email-settings.ts` (čtení/zápis), `components/admin/invoices/email-template-form.tsx`,
`app/dashboard/finance/invoice-actions.ts` (`getInvoiceEmailTemplate`, `saveInvoiceEmail`). Nový text e-mailu
s fakturou se píše tam, ne v `invoice-send.ts`. Neřešeno: úprava textu pro jednu fakturu před odesláním. Upřesňuje R-117.

### R-140 · Schůzka přes Google Meet je v kalendáři vždy fialová (2026-11-23)
*Vzniklo lokálně jako R-138; to číslo mezitím dostala ochrana XSS a DDoS v `main`, přečíslováno 2026-11-24.*
**Rozhodnutí:** (1) V okně „Událost / schůzka" je hned pod výběrem typu otázka „Schůzka přes
Google Meet?" s volbami Ne / Ano (dřív přepínač až pod kontaktem). (2) Každá schůzka přes
Google Meet je v kalendáři fialová (`--staff-3`): ruční událost s odkazem na Meet i konzultace
přes Meet. Fialovou nemá nic jiného, konzultace přes Teams přešla na růžovou (`--staff-4`).
**Proč:** Kryštof 2026-11-23: „chci určit, zda se jedná o Google Meet, a schůze budou vždy fialové".
**Důsledek:** upřesňuje R-103 (kategorie v kalendáři berou tóny termínů): fialová je vyhrazená
schůzkám. Nový druh události nedostane `MEETING_TONE`. Ostatní události bez Meetu zůstávají
olivové. Bez migrace.

### R-141 · Jeden klient, jedny údaje: kontakt je zdroj e-mailu a telefonu (2026-11-24)
**Rozhodnutí:** (1) E-mail a telefon klienta drží **kontakt** (`contacts`); Hovory, zakázka a budoucí
schůzka (`invite_to`, `meeting_phone`) z něj berou údaje. (2) Jedno pravidlo propisu všemi směry:
nová hodnota nahradí **prázdné místo nebo starou hodnotu**, jinou ručně zadanou nechá být. (3) Odkud
změna přijde: oprava v Kontaktech → všude; úprava e-mailu či telefonu v Hovorech → do kontaktu (když
tam byla stará hodnota nebo nic) a dál; Growth OS → do kontaktu, jen když ho kontakt pořád drží z minula
(Kryštofova oprava má přednost); e-mail zadaný v okně schůzky → do kontaktu, když žádný neměl.
(4) **Firma od AI asistenta, která řekla ano** (stavy `ACCEPTED_STATUSES`, hotová ukázka, nebo převzatá),
dostane kontakt sama při příjmu snímku (`source = 'growth-os'`); firma bez souhlasu do Kontaktů nejde.
Fronta i detail firmy pak ukazují e-mail a telefon z kontaktu. (5) Nový i upravený řádek Hovorů se na
kontakt napojí (`createLead`, `updateLead`). (6) Okno události v kalendáři má našeptávač z Kontaktů.
(7) Doklady se nemění, nesou údaje z doby vystavení; `projects.client_email` a `client_phone` doklad
nejsou a propisují se.
**Proč:** Kryštof 2026-11-24: „ten systém zná údaje toho konkrétního klienta… chci, aby se přepsaly úplně
všude… abych to nemusel furt kopírovat". Údaj žil na pěti místech zvlášť: e-mail z Growth OS se do okna
schůzky nedostal, `ensureContact` existujícímu kontaktu nic nedoplnil a schůzky neměly telefon pro SMS
(changelog 2026-11-24). Přepsat i jinou ručně zadanou adresu by smazalo vědomou výjimku (kancelářský
e-mail u jedné zakázky), proto jen prázdné místo nebo stará hodnota.
**Důsledek:** migrace 130 (`outreach_leads.contact_id`, jednorázové doplnění prázdných míst). Upřesňuje
pravidlo z migrace 104 („`contact_id` = kdo to je, text = co bylo tehdy napsáno") — u Hovorů, zakázek
a schůzek už text sleduje kontakt, u dokladů dál ne. Nová cesta, která mění e-mail nebo telefon klienta,
volá `propagateContact` nebo `absorbIntoContact` z `lib/admin/contact-sync.ts`; nové zobrazení firmy od
asistenta čte údaje přes `outreachContactOverlay`. Sloučení kontaktů propisuje jen do prázdných míst
(sloučení jde vrátit, propis ne). Uzavírá otevřený problém „Nový kontakt v Hovorech se na `contacts`
nenapojuje". Strana Growth OS: nadiktovaný e-mail (`email_jiny`) musí jít do `leads.email`, jinak ho ZakazIQ
nedostane — zadání `new - area of zakaziq/prompty/admin/growth-os-email-z-hovoru.md`. Bezpečnost DECISIONS #051.

### R-142 · Faktura splňuje povinné náležitosti, nese značku VIZEON a vždy „Vystaveno v systému ZakazIQ" (2026-11-24)
**Rozhodnutí:** (1) Každá faktura z ZakazIQ (admin, Workspace, klientský prostor) obsahuje všechny povinné
údaje dokladu: číslo a druh, dodavatele s právním jménem, adresou, IČO (DIČ, má-li) a **údajem o zápisu do
rejstříku nebo jiné evidence** (§ 435 OZ), odběratele, datum vystavení, **datum uskutečnění plnění vždy**,
předmět, množství, cenu za kus a částku; u plátce DPH „daňový doklad", sazbu a rekapitulaci po sazbách,
u neplátce „Dodavatel není plátcem DPH." (2) Dodavatel má **obchodní značku** (VIZEON) velkou v hlavičce,
právní jméno (Kryštof Sobotka) zůstává u dodavatele. (3) Na **každé stránce** je patička „Vystaveno
v systému ZakazIQ · zakaziq.cz" a „Faktura <číslo> · strana X z Y". (4) Zaplacená a stornovaná faktura to
mají napsané nahoře i v souhrnu a nenabízejí platbu. (5) Profil dodavatele bez údaje o zápisu nejde uložit.
**Proč:** Kryštof 2026-11-24: „chci, aby moje faktury splňovaly všechny body, co každá faktura v Česku povinně
musí splňovat… doplň moji firmu VIZEON… profesionální, důvěryhodné… vydáno systémem ZakazIQ vždy uváděj".
Údaj o zápisu u podnikatele zapsaného v jiné evidenci (živnostenský rejstřík) vyžaduje § 435 odst. 1 OZ.
**Důsledek:** `lib/invoice-pdf/render.ts`, nová pole profilu `tradeName`, `registry`, `phone`, `web`
(`lib/admin/invoice-issue-schema.ts`, `.default('')` kvůli starým profilům), migrace 131 (do klientského
prostoru jde značka, zápis a web, ne e-mail a telefon — DECISIONS #042). Technika `docs/admin/AGENTS-ADMIN.md`
→ „Vzhled a povinné údaje faktury (R-142)". Workspace profil pole `registry` zatím nemá (Otevřené problémy).

### R-143 · Před fakturou se vybírá druh, faktury jdou po procentech z ceny zakázky (2026-11-24)
**Rozhodnutí:** (1) Před každou fakturou v adminu se vybere druh: **Za celé dílo**, **Zálohová** (výchozí 30 %),
**Částečná** (další část, třeba 30 / 30 / 40) nebo **Finální** (doplatek všeho, co zbývá). Nic se nepředvyplní,
bez volby faktura nevznikne. (2) Procento je z ceny zakázky, částku počítá server z databáze a nikdy nepustí víc,
než zbývá vyfakturovat; po záloze už nejde „za celé dílo", finální až když je co odečíst. (3) Pruh „zaplaceno /
čeká na zaplacení / zbývá vyfakturovat" je ve formuláři i v detailu zakázky (Fakturace › Platby za zakázku,
tlačítka pro každý druh). (4) Na PDF nadpis podle druhu (Zálohová / Částečná / Konečná faktura), u zálohové bez
data plnění a s větou, že není daňový doklad, a „Rozpis ceny zakázky" s předchozími fakturami. (5) Jedna číselná
řada pro všechny druhy (VS = číslo). (6) Hotová zakázka se zálohou připraví koncept **finální** faktury na zbytek.
**Proč:** Kryštof 2026-11-24: „chci vždy rozhodnout, zda se jedná o zálohovou, finální, nebo fakturu za dílo…
systém zbývá doplatit… přímka… vystav mi fakturu na zbývajících 30 %… 30, 30, 40". Vlastní řada pro zálohy by
rozbila VS (jen číslice) a pro neplátce nemá oporu v zákoně. Zbytek pod 1 Kč se dorovná, ať 30/30/40 z lichých
korun sedí na cenu.
**Důsledek:** migrace 132 (`invoices.invoice_kind`, `share_percent`, `settlement` + koncepty, nová těla
`admin_invoice_issue` a `admin_invoice_locked`) a 133 (`portal.invoices.document`). `lib/admin/invoice-kinds.ts`
(čisté výpočty), `project-billing.ts`, `prepareKindIssue`. **Mění R-117** v části „k zakázce s fakturou se koncept
nepřipravuje" — s migrací 132 vznikne finální koncept na zbytek. Nová cesta k vystavení faktury musí projít
`prepareKindIssue`, jinak se druh neuloží. Technika `docs/admin/AGENTS-ADMIN.md` → „Druh faktury a rozpis ceny
zakázky (R-143)", DECISIONS #042 doplnění.

### R-144 · Schůzky z Wispr Flow: přepis v ZakazIQ, shrnutí jako koncept v Gmailu (2026-11-24)
**Rozhodnutí:** (1) Nová sekce **Schůzky** v adminu (`/dashboard/schuzky`): každá schůzka nahraná ve
Wispr Flow („všechny, kde ho použiju") s doslovným přepisem, shrnutím od AI, body „na čem jsme se
domluvili", kroky obou stran a otevřenými body. (2) **Přepis zůstává jen v ZakazIQ**, nijak se
neupravuje. (3) Klientovi jde **jen koncept e-mailu v Gmailu** krystof@vizeon.cz se shrnutím,
dohodami a kroky; odešle ho Kryštof sám. (4) AI pozná klienta, ale **sám se přiřadí jen jistý
klient bez AI** (e-mail účastníka s kontaktem, jediná událost v kalendáři ve stejný čas s kontaktem);
návrh AI potvrzuje Kryštof jedním kliknutím, potvrzení doplní do kontaktu jen prázdná pole a založí
koncept. (5) Most z Wispr Flow je **naplánovaná úloha Clauda** (každou hodinu, konektor Wispr Flow,
klíč `MEETING_NOTES_API_KEY` jako network secret) → `POST /api/public/schuzky`; náhradou ruční
„Vložit přepis". (6) Retence 3 roky po schůzce, skrytá po roce, výmaz kontaktu bere přepisy s sebou.
**Proč:** zadání Kryštofa 2026-11-24 („přepis hovoru, poslat klientovi sumarizaci, nová sekce, kde AI
pozná o koho jde a doplní údaje"; odpovědi: „jenom v konceptech v emailu", „celý přepis jde do ZakazIQ,
sekce schůzky/přepisy", „všechny, kde ho použiju"). Wispr Flow nemá API ani webhook a konektor se
přihlašuje jen v prohlížeči, server ZakazIQ si data stáhnout neumí. Přepis mluvil klient, takže podle
R-111 se z něj nic nevykoná bez kliknutí; podvržené jméno v hovoru by jinak poslalo shrnutí cizímu.
**Důsledek:** migrace 134 (`meeting_notes`), Google propojení s novým oprávněním `gmail.compose`
(jen koncepty) — po nasazení propojit Google znovu a zapnout Gmail API. Body pro klienta píše AI
rovnou ve tvaru do e-mailu (já / vy), poznámky jen pro Kryštofa jdou do `internalNotes` a do e-mailu
nikdy. Mění R-114/R-116 v tom, že e-mail po schůzce nejde přes Resend, ale jako koncept do Gmailu.
Technika `docs/admin/AGENTS-ADMIN.md` → „Schůzky a přepisy z Wispr Flow", nastavení a text úlohy
`docs/admin/SCHUZKY-WISPR.md`, bezpečnost `.claude/security/DECISIONS.md` #052.
**Upřesněno 2026-11-25:** bod (5) neplatí — naplánovaná úloha přepis nepřenesla (opsání dlouhého textu
modelem zastavil bezpečnostní filtr). Most je skript na Macu `scripts/wispr-local-most.mjs`: čte lokální
data aplikace Wispr Flow (`flow.sqlite`, `meetings/<id>/refined.ndjson`) a posílá bez modelu, LaunchAgent
každou hodinu, klíč v Klíčence. Běží jen při zapnutém Macu; formát lokálních dat není veřejné rozhraní.
**Nahrazeno:** R-145 (2026-11-25) — funkce zrušená.

### R-145 · Schůzky z Wispr Flow zrušené, uložené přepisy zůstávají (2026-11-25)
**Rozhodnutí:** funkce Schůzky z Wispr Flow (R-144) se z aplikace odstraňuje celá: obrazovka
`/dashboard/schuzky`, vstup `/api/public/schuzky`, AI shrnutí, koncepty v Gmailu, karta schůzek
u kontaktu, typ upozornění `meeting_note` a most na Macu. Google propojení žádá zase jen kalendář.
Tabulka `meeting_notes` (migrace 134) **zůstává i s daty**; denní úklid ji dál maže 3 roky po schůzce.
**Proč:** Kryštof 2026-11-25: „zruš ten kód z aplikace", vybral „celé Schůzky" a „nechat v databázi".
**Důsledek:** jediný kód nad `meeting_notes` je `lib/admin/meeting-notes-retention.ts` (cron
`client-retention`). Funkci jde vrátit z historie gitu (`ddba729`) bez migrace. Migrace 134 se neupravuje
ani nemaže (B3); kdyby se měla smazat i data, je to nová migrace s `DROP TABLE`. Bezpečnost DECISIONS #052 (zrušeno).

### R-146 · Doručení pozvánek podle webhooku Resendu (2026-11-25)
**Rozhodnutí:** (1) U pozvánky na schůzku kalendář ukazuje i doručení: „dorazila" (poštovní server klienta
e-mail přijal; otevření se nesleduje), „nedorazila" (vrátila se, adresa je u Resendu zablokovaná, nebo se
nedoručila) a „odešla", dokud zpráva o doručení nepřišla. (2) Zdrojem je webhook Resendu `/api/resend/vizeon`
s vlastním tajemstvím. Každý e-mail ze `sendVizeonMail` nese štítek `zakaziq=admin` a nic bez něj se neukládá.
(3) Ukládá se jen id e-mailu, stav, čas a druh vrácení (`email_deliveries`), a to u všech e-mailů z adminu;
zobrazuje se zatím jen u pozvánek. (4) Pozvánka na nadcházející schůzku, která nedorazila, založí upozornění
do zvonku a nabídne „Poslat e-mail znovu" na adresu, která je u schůzky teď. (5) Otevření e-mailu (sledovací
pixel) se nesleduje.
**Proč:** Kryštof 2026-11-25 vybral „Sledovat doručení", protože „Odešla" říkalo jen, že e-mail převzal Resend.
`VIZEON_RESEND_API_KEY` umí jen odesílat, takže stav nejde zjistit dotazem; webhook je jediná cesta bez
plného klíče v aplikaci. Štítek je nutný, protože webhook platí pro celý účet Resendu a posílá z něj i Growth OS.
**Důsledek:** migrace 135. Nový e-mail z adminu musí jít přes `sendVizeonMail` (kvůli štítku), jinak jeho
doručení neuvidíme. U faktur, připomínek a dotazníků se doručení už ukládá, chybí jen zobrazení. Nastavení
v Resendu a pořadí nasazení: `docs/admin/AGENTS-ADMIN.md` → „Doručení pozvánek", DECISIONS #054.

### R-147 · Navrhovač nabídek: cena podle hodnoty pro klienta, AI navrhne, Kryštof potvrdí (2026-11-25)
**Rozhodnutí:** (1) V adminu vznikne navrhovač nabídek: tlačítko „Připravit nabídku" u kontaktu, firmy od
asistenta a v Hovorech pustí na pozadí rozbor webu firmy, rešerši firmy a trhu z veřejných zdrojů, odhad
hodnoty pro klienta a návrh ceny ve třech variantách (Základ, Doporučená, Plus). (2) **Cena se odvozuje
z hodnoty, kterou zakázka klientovi přinese, ne z hodin**; systém hodiny nepočítá ani neukazuje a návrh
ukazuje jen cenu a zdůvodnění. (3) Spouští se **ručně** (D-N1). (4) Běží na **Managed Agents** od
Anthropicu (D-N2). (5) Učí se zpětnou vazbou, ne dotrénováním: poslaná cena a odpověď klienta na jedno
klepnutí, měsíční vyhodnocení, návrhy úprav cenových pravidel, které potvrdí Kryštof. (6) Nic neodejde samo
(R-084, R-111), každé tvrzení o firmě má zdroj (B10).
**Proč:** Kryštof 2026-11-25: „navrhli vhodnou cenu na základě různých dat… přesně mi bude říkat ceny na míru…
trénovat, aby to byl plnohodnotný člen týmu"; „neúčtujeme si dle hodiny, účtujeme si podle toho, co to
klientovi přinese, jakou hodnotu". Na dotrénování nejsou data: na produkci je 14 klientských zakázek s cenou
a žádný záznam o poslaných nabídkách. Managed Agents proto, že na Vercel Hobby má funkce časový strop a provoz
se má stěhovat na Cloudflare (R-135).
**Důsledek:** plán `docs/admin/NABIDKY-PLAN.md` (kroky N0–N4, otevřené D-N5 retence). Nová cesta k ceně
nabídky jde přes cenová pravidla v `admin_settings.pricing_rules`, ne natvrdo v kódu. Rozbor osoby (OSVČ) je
osobní údaj: retence a trigger při smazání kontaktu jsou součástí N1.
**Upřesněno:** R-149 (2026-11-26) — rozbor neběží na Managed Agents, ale v Claude Code na předplatném.

### R-148 · Oprava vystavené faktury = nová faktura s údaji staré a automatické storno (2026-11-26)
**Rozhodnutí:** vystavená faktura se dál na místě nemění (R-098). Tlačítko „Opravit fakturu“ otevře formulář
nové faktury vyplněný údaji té staré; po vystavení dostane nová další číslo a stará se v témže příkazu stornuje.
Na nové je poznámka „Nahrazuje fakturu N.“ Jen u platné nezaplacené faktury; zaplacenou opraví ruční storno
a nová faktura. Klientovi se nová posílá ručně z detailu. K tomu „Stáhnout PDF“ u každé faktury.
**Proč:** Kryštof 2026-11-26 chtěl fakturu „stáhnout a upravovat“ a vybral variantu „Opravit = předvyplněná
nová“ před úpravou na místě (stejné číslo, dokud neodešla) i úpravou vždy. Klient má v e-mailu původní verzi,
takže přepsat doklad pod stejným číslem by znamenalo dvě různé faktury se stejným číslem.
**Důsledek:** `issueCorrection` (CTE storno + `admin_invoice_issue`), `loadCorrectionSource`,
`loadProjectBilling(…, excludeInvoiceId)`, `issueNewInvoice(raw, email, replacesId)`, `?oprava=` na
`/dashboard/faktury/nova`, `?stazeni=1` na PDF. Bez migrace. Upřesňuje R-098 (ruční storno zůstává).
Technika `docs/admin/AGENTS-ADMIN.md` → „Oprava vystavené faktury (R-148)“.

### R-149 · Rozbor firmy běží v Claude Code na předplatném, ne na placeném API (2026-11-26)
**Rozhodnutí:** (1) Rozbor firmy pro navrhovač nabídek dělá **cloudová úloha Claude Code** na claude.ai/code
v předplatném Kryštofa, ne Managed Agents ani jiné placené API. (2) „Připravit rozbor" zařadí rozbor do fronty
a úlohu **hned spustí** přes její API trigger; **ráno v 7:00** ji spustí rozvrh jako zálohu. (3) Vedoucí běží na
**Opusu**, dva subagenti (web firmy, veřejná rešerše) na **Sonnetu**. (4) Úloha si zadání vyzvedne a výsledek
odevzdá přes `/api/public/rozbory` s klíčem, který přidává cloudové prostředí; server výsledek zkontroluje stejně
jako dřív (B10).
**Proč:** Kryštof 2026-11-26: „jde mi čistě o subagenty, nepotřebujeme drahé SDK agenty od Anthropicu… klidně
samostatné subagenty, které se spustí samy, v rámci mého předplatného". Spouštění a modely vybral z nabídnutých
variant. Managed Agents (první verze N1) se nikdy nezaložily, nic se nezaplatilo.
**Důsledek:** mění D-N2 v `docs/admin/NABIDKY-PLAN.md`. Migrace 137 (fronta `queued`, `claimed_at`, odkaz na běh),
`lib/admin/offers/routine.ts`, vstupy `app/api/public/rozbory/`, skill `.claude/skills/zakaziq-rozbor-firmy/`, env
`OFFER_RESEARCH_API_KEY`, `OFFER_RESEARCH_ROUTINE_ID`, `OFFER_RESEARCH_FIRE_TOKEN`. Rozbory se počítají do limitu
předplatného (strop 15 denně, 5 za běh). Postup úlohy se mění v repu (skill), ne v nastavení úlohy. Bezpečnost
`.claude/security/DECISIONS.md` #056.

### R-150 · ZakazIQ Voice: diktování z Macu, zpracování v adminu, text natrvalo (2026-11-25)
**Rozhodnutí:** vlastní diktování jako Wispr Flow podle `docs/admin/VOICE-PLAN.md` (oddíl 2, D-V1–D-V13).
Kryštof potvrdil: (1) zpracování na **serveru ZakazIQ** (admin), Mac jen nahrává, ukazuje lištu a vkládá
(D-V2); (2) aplikace pro Mac ve **Swiftu bez cizích balíčků ve složce `voice-mac/` v repu** (D-V5);
(3) **text diktátů na serveru natrvalo, dokud ho sám nesmaže** — jeden diktát, období, vše; automatická
lhůta jen volitelná, výchozí vypnutá; zvuk se neukládá nikdy (D-V7, změna proti doporučeným 90 dnům);
(4) slovo se naučí **samo** po 3 stejných opravách, pravidla stylu a blokované fráze **jen po schválení**
(D-V8). Ostatní body oddílu 2 podle doporučení (Groq `whisper-large-v3-turbo`, čištění rolí `fast`,
Fn ≥ 0,3 s, offline fronta bez pozdního vkládání, limity, Dílky). Je to **výslovné zadání změny adminu**
v rozsahu, který jmenují sezení VO01–VO12.
**Proč:** Kryštof 2026-11-25 („vlastní Wispr Flow v barvách ZakazIQ, učí se z logů, statistiky v adminu");
u textu chce celou historii k dohledání. Klíče poskytovatelů jen na serveru a jedno místo pro logy,
učení a statistiky. Čísla R-144–R-147 mají rozdělané větve (doručení pozvánek, Wispr Flow, navrhovač
nabídek).
**Důsledek:** migrace 138 (VO01) bude mít `text_retention_days` výchozí NULL a `voice_corrections`
navázané na diktát kaskádou, bez vlastní lhůty. Admin musí umět diktáty mazat a hledat v nich (VO10),
jinak žádost GDPR o výmaz zmínky o klientovi nejde splnit. Nová pojistka **G12** (ozvěna nápovědy):
test VO00 ukázal, že přepis s nápovědou slovníku na tichu vrátí celou nápovědu. Názvy modelů Claude jen
v `lib/ai/models.ts`, ceny v `lib/admin/voice/costs.ts`. Zpracovatel Groq do `.claude/security/DECISIONS.md`
ve VO02. Žádný nový npm balíček.

### R-151 · Schůzky v ZakazIQ Voice: dvě stopy, přepis natrvalo, shrnutí na kliknutí (2026-11-27)
**Rozhodnutí:** (1) ZakazIQ Voice umí nahrát **online** schůzku s klientem (Meet, Zoom, WhatsApp v počítači)
až na **2 hodiny**: mikrofon (Kryštof) a zvuk počítače (druhá strana) zvlášť, takže je jisté, kdo mluví. Osobní
schůzky u jednoho stolu se nedělají. (2) Přepis a shrnutí jsou **na Macu i v adminu** (Voice › Schůzky, přiřazení
ke kontaktu). (3) Text schůzek zůstává **natrvalo, dokud ho Kryštof nesmaže**. (4) Shrnutí dělá Claude `smart` jen
na kliknutí; přepis se nečeše modelem. (5) Během schůzky se nediktuje.
**Proč:** Kryštof 2026-11-27 („přepisuje mně i klienta, na konci uvidím přepis a nechám si to shrnout"); volby
„Jen online", „Mac i admin", „Natrvalo". Dvě stopy jsou přesnější a levnější než rozpoznávání hlasů modelem.
Promluvy se posílají během hovoru, aby byl přepis po konci hned.
**Důsledek:** migrace 139 (`voice_meetings`, `voice_meeting_turns`), vstupy `/api/public/voice/meetings/**`,
nové oprávnění na Macu (Nahrávání zvuku systému, macOS 14.2+). Zrušené Schůzky z Wispr Flow (R-145) se nevrací,
tabulka `meeting_notes` s nimi nesouvisí. Bezpečnost DECISIONS #058, technika `docs/admin/AGENTS-ADMIN.md` → Schůzky.

### R-152 · ZakazIQ Voice pozná hovor a nabídne nahrání schůzky (2026-11-27)
**Rozhodnutí:** (1) Mac pozná hovor podle toho, že aplikace na hovory (Zoom, Teams, WhatsApp, FaceTime, Slack,
Discord, Webex, Telegram…) nebo prohlížeč začne brát zvuk z mikrofonu (Core Audio, bez nového oprávnění); u prohlížeče
pozná službu (Google Meet, Teams, Zoom…) z názvu okna přes Zpřístupnění. Kalendář se nečte. (2) Po 3 s se nad lištou
ukáže „Nahrát a přepsat schůzku?" s Nahrát schůzku / Teď ne; **nahrávat začne až po kliknutí**. Teď ne platí do konce
hovoru, karta zmizí po minutě nebo když aplikace mikrofon pustí. Prohlížeč se nabízí i bez poznané služby (hlavička
jen „Chrome"). (3) Když se nahrává a aplikace hovoru pustí mikrofon na 15 s, karta „Hovor skončil?" s Ukončit /
Nahrávat dál; **bez odpovědi nahrávání po 2 minutách skončí**. (4) Přepínač Nastavení › Schůzky › Nabízet nahrání
hovoru, výchozí zapnutý.
**Proč:** Kryštof 2026-11-27 („jako ve Wispr Flow: když zahájím schůzku přes Meet nebo Teams s externím účastníkem,
ať se nabídne nahrání a přepis"). Mikrofon v aplikaci hovoru pozná i hovor bez události v kalendáři (WhatsApp, rychlý
Meet) a nechce další oprávnění. Konec po 2 minutách, protože zapomenutý tap nahrává všechno, co Mac přehraje, až 2 h
(DECISIONS #058 b). Body (2) prohlížeč bez služby a (3) dvě minuty zvolil agent, Kryštof je může změnit.
**Důsledek:** jen Mac, server ani migrace beze změny (do schůzky jde jako aplikace název služby). Logika `CallDetector`
v `ZakazIQVoiceCore` s testy, hlídání `CallWatcher`, `MicUsage`, karta `CallPromptPanel`. Nová aplikace na hovory =
řádek v `CallCatalog.apps`. Navazuje na R-151; tap dál běží jen po kliknutí. DECISIONS #058 doplnění (6)–(8).

### R-153 · Fakturační údaje klienta na jednom místě, propis oběma směry (2026-11-27)
**Rozhodnutí:** (1) Po výběru zakázky ve formuláři nové faktury se doplní jméno, sídlo, IČO, DIČ, e-mail a telefon
odběratele: poslední nestornovaná faktura téhož kontaktu → kontakt → zakázka; sídlo (a bez minulé faktury i právní
jméno a DIČ) podle IČO z ARES. Ručně přepsané pole se při změně zakázky nemění. (2) **E-mail a telefon odběratele
jsou na faktuře** a po vystavení se nemění (`invoices.client_contact`); `client_email` zůstává „kam poslat“.
(3) **Kontakt má sídlo** (`contacts.address`) a v kartě „Načíst z rejstříku“. (4) **Propis oběma směry** pravidlem
R-141: úprava kontaktu → Hovory, zakázky, schůzky a nově nevystavené koncepty a pravidelné faktury jeho zakázek;
vystavená faktura (i schválený koncept) → kontakt: IČO, DIČ, sídlo, telefon na prázdné místo nebo místo hodnoty,
kterou formulář předvyplnil (= oprava); e-mail jen na prázdné místo (fakturační adresa bývá účtárna); firma jen na
prázdné. Vystavené faktury se nemění. (5) Koncepty z cronu a asistent se do ARES neptají.
**Proč:** Kryštof 2026-11-27: „systém by už měl mít kompletní přehled o kontaktu… ať se to propíše do políček“
a pak „chci, aby to takto fungovalo všude, aby se to v celém systému ihned na sebe propisovalo“ (ano i telefonu
na faktuře). Kontakt adresu neměl, výběr zakázky dřív načetl jen cenu a zálohy.
**Důsledek:** migrace 140 (**před nasazením**, aditivní; bez ní se telefon a e-mail na fakturu nezapíšou a sídlo
kontaktu se neuloží, zbytek běží). `lib/admin/{invoice-issue,invoice-prefill,contact-sync,contacts}.ts`,
`getProjectIssueDraft`, formuláře faktury a kontaktu. Nová cesta, která vystavuje fakturu k zakázce, volá
`rememberCounterpartyOnContact`; nová tabulka s údaji klienta k zakázce patří do `propagateContact`.
Bezpečnost DECISIONS #023 a #042 doplnění.

### R-154 · Celý projekt jen na Supabase Auth, Clerk pryč; nejlepší přihlášení pro klienty (2026-11-27)
**Rozhodnutí:** (1) Workspace `/w` se přihlašuje přes Supabase Auth jako admin a klientský prostor; Clerk
(balíčky, webhook, zdroje v CSP, env) z projektu odchází celý (F2 + F3 z R-107). (2) Účet firmy a členství
jsou jen v Neonu: `ws.members.clerk_user_id` nese id ze Supabase (název kvůli opakovanému běhu migrace 064),
role z `ws.members`, jeden vlastněný účet na člověka. (3) Tentýž účet v Supabase platí pro `/klient` i `/w`.
(4) Přihlášení **heslem, nebo jednorázovým kódem z e-mailu** (bez hesla); zapomenuté heslo, první heslo, odhlášení
všude. (5) „Pozvat klienta" z adminu založí účet a pošle z krystof@vizeon.cz pozvánku s kódem (14 dní, jen pro
ten e-mail); registrace z landing page je připravená s ověřením e-mailu kódem, ale **zavřená** (`WS_SIGNUP_OPEN`)
do spuštění plateb — Kryštof 2026-11-27 odpověděl „YES" na zavření `/w/registrace`. (6) Po smazání zrušeného
účtu cron smaže i přístup v Supabase, když ho člověk nepotřebuje jinde.
**Proč:** Kryštof 2026-11-27: „chceme pouze Supabase pro celý projekt… od Clerku se dnes úplně odvracíme… pro
klienty pouze Supabase a nejlepší možnou autentizaci a maximální službu". Workspace na produkci běžel na
vývojové instanci Clerku a registrace byla veřejně otevřená. Kód z e-mailu = nic, co by šlo zapomenout, a zároveň
ověření e-mailu při registraci.
**Důsledek:** migrace 141 (před nasazením). Nahrazuje R-037 a v části přihlášení R-014 a R-017. Nová cesta, která
zakládá účet v Supabase, musí nést oprávnění, které zná hook (`lib/supabase/signup-hook.ts`). Google přihlášení
a volitelné dvoufázové ověření pro firmy nejsou postavené — vyžadují Google OAuth klienta (Kryštof) a samostatný
krok. Technika reference B4, bezpečnost DECISIONS #059, CSP-LOG v11.

### R-155 · Navrhovač nabídek N2–N4: cenu počítá server z pravidel, klient vybírá na stránce (2026-11-27)
**Rozhodnutí:** (1) Z hotového rozboru vznikne sám koncept nabídky se třemi variantami. **Cenu nepočítá model:**
rozbor dodá odhad hodnoty pro klienta a pozici v pásmu (dolní / střední / horní třetina), ceny spočítá server
z cenových pravidel v `admin_settings.pricing_rules` (střed třetiny, celé tisíce, Základ < Doporučená < Plus,
nad 50 000 Kč jen s potvrzením). (2) Kryštof koncept upraví na kartě kontaktu a pošle e-mailem Nabídka s odkazem
na stránku `/nabidka/<token>` ve značce VIZEON; klient tam vybere variantu a správu. (3) Výsledek: výběr na
stránce, zakázka u kontaktu do 120 dní a 14 dní bez odpovědi se zapíšou samy, Kryštof kliká jen „odmítl"
a „smlouvá"; cena kvůli referenci se z učení vynechá. (4) Jednou měsíčně vyhodnocení a návrhy úprav pravidel,
platí až po přijetí, cenu nikdy nenavrhují snížit. (5) Horní meze Plus a rozložení e-shopu doplnil agent
(plán, oddíl 12), mění se v editoru pravidel.
**Proč:** Kryštof 2026-11-27 („okamžitě pojďme na to a dokončeme to") po popisu N2–N4; pravidla z rozhovoru
2026-11-25 (oddíl 5 plánu). Cena z modelu by se nedala vysvětlit ani hlídat, pravidla Kryštof mění sám.
**Důsledek:** migrace 142 (`offer_proposals`, `offer_rule_suggestions`, trigger na `projects`), výsledek rozboru
verze 2, nová veřejná stránka (DECISIONS #060), menu Práce › Nabídky. Nová cesta k ceně nabídky jde přes
`lib/admin/offers/pricing.ts`, ne natvrdo jinde. Přepisy schůzek do rozboru dál nejdou (DECISIONS #056).
Technika `docs/admin/AGENTS-ADMIN.md` → „Navrhovač nabídek: nabídka, stránka pro klienta a vyhodnocení".

### R-156 · Opravy z testu klientského prostoru: zakázka „firma · druh práce", zrušení konzultace si pamatuje přesuny (2026-11-28)
**Rozhodnutí:** (1) Zakázka se v klientském prostoru jmenuje „firma · druh práce" (`service_type`), bez druhu
práce jen jménem firmy (`portal.project_display_name`). (2) `projects.updated_at` má výchozí `now()` a kopie do
`portal` bere `coalesce(updated_at, now())`; staré řádky se nepřepisují. (3) Pozvání do prostoru zakládá klienta,
propojuje zakázku a vytváří pozvánku jednou transakcí (`adminDb.batch`). (4) Zrušení konzultace z prostoru si na
den zapamatuje zakázku a počet přesunů (`consultation_cancellations`, bez osobních údajů); nová rezervace téže
zakázky do 15 minut převezme počet přesunů a zrušení z poslední hodiny se počítají do limitu 10 rezervací za hodinu.
**Proč:** Kryštof 2026-11-28 „oprav vše co zde nesedí" po testu 2026-11-27 (název navrhl agent, Kryštof vybral).
Pozvání čerstvé zakázky padalo (23502), protože žádný INSERT do `projects` čas úpravy nenastavuje, a po pádu zůstala
prázdná firma. „Vrátit" po zrušení vynulovalo strop pěti přesunů a smazané rezervace se nepočítaly do limitu.
**Důsledek:** migrace 143 a 144 (aplikované jen na testovacím Neonu). Nový zápis do `portal.projects` bere název
z `portal.project_display_name`. Sloupec `date` z databáze se převádí `pgDate` z `lib/pg-date.ts`, nikdy
`toISOString().slice(0, 10)` (v Praze dá předchozí den). Testy prostoru, které chtějí produkční tvar `projects`,
staví na `lib/__tests__/klient-opravy.test.ts` (`updated_at` bez výchozí hodnoty).

### R-157 · Pásmo ceny nabídky určuje přínos webu za měsíc, ne jen cena zakázky (2026-11-28)
*Číslo R-156 už má na `main` oprava klientského prostoru.*
**Rozhodnutí:** (1) Pásmo ceny webu = **zakázky z webu za měsíc × cena jedné typické zakázky klienta**, hranice
20 000 / 100 000 / 500 000 Kč měsíčně. Počet zakázek = střed odhadu poptávek z rozboru × podíl zakázek; Kryštof
ho i cenu zakázky přepíše v editoru z hovoru. (2) Když počet zakázek odhadnout nejde, pásmo se vybere podle ceny
jedné zakázky (dosavadní hranice 10 000 / 100 000 / 1 000 000 Kč, v pravidlech `jobUpTo`). (3) Rozmezí variant
v pásmech se nemění; horní meze Plus (18–24 / 30–40 / 45–55 / 55–70 tisíc) a e-shop (30–40 / 40–50 / 50–80 tisíc)
Kryštof potvrdil.
**Proč:** Kryštof 2026-11-28: „chceme se zaměřovat jak na cenu jedné zakázky, tak i na počet těch zakázek… hraje
velkou roli, je to u nás velmi důležitý faktor". Z nabídnutých variant vybral „Co web přinese za měsíc" (příklady:
zámečník 10 zakázek × 4 000 Kč → Doporučená 22 000 místo 14 000). Hranice přínosu navrhl agent.
**Důsledek:** odhad poptávek a podílu v rozboru (skill `zakaziq-rozbor-firmy`) teď přímo hýbe cenou, proto
v něm pokyn odhadovat střízlivě podle kapacity firmy. Bez migrace; koncepty uložené dřív dostanou počet zakázek
při čtení (`normalizeInputs`). Upřesňuje R-147 a R-155 (pásmo už není jen podle ceny zakázky). Plán oddíl 5.3 a 12.

### R-158 · Rozbor firmy se spouští sám, vstupy nabídky navrhne AI ze schůzky (2026-11-28)
**Rozhodnutí:** (1) Rozbor firmy se spustí bez tlačítka, když firma od AI asistenta nově řekne ano, a po každé
poptávce z webu vizeon.cz, alteno.cz a prvotka.cz. (2) Když není podle čeho hledat (poptávka bez webu firmy
a bez e-mailu na vlastní doméně, kontakt bez webu a IČO), rozbor se nespustí a přijde upozornění; stejně když
úloha o firmě nic spolehlivého nenajde nebo nedoběhne. (3) U konceptu nabídky AI z přepisu poslední schůzky ve
Voice navrhne cenu jedné zakázky klienta, web / e-shop, jazyky, spěch a rozpočet, každé s citací; do nabídky jde
až kliknutím. Výklad agenta: strop 10 automatických rozborů za 24 h uvnitř 15, kontakt sám nejvýš jednou za rok,
u poptávky z webu jeden zvonek s větou místo dvou, firmy se souhlasem z doby před N4 se samy nespouštějí.
**Proč:** Kryštof 2026-11-28 („když firma řekne ano i nová poptávka z webu, když nebude možné nic najít, vykašli
se na to a dej mi oznámení v ZakazIQ"; u schůzek vybral „AI navrhne vstupy").
**Důsledek:** **mění D-N1 z R-147** (dřív jen ručně). Poptávka z webu s webem firmy nově zakládá kontakt
(`source = 'web'`) a napojí na něj poptávku; existujícímu kontaktu nic nedoplní (`fillMissing: false`). Přepis
schůzky jde do modelu ze serveru, ne do cloudové úlohy s webem (DECISIONS #056, #058 doplnění). Rozbory ukrajují
z limitu předplatného víc (zkouška N1: ~2–2,7 min a ~540 tisíc tokenů subagentů na rozbor). Technika
`docs/admin/AGENTS-ADMIN.md` → N4, plán oddíl 13.

### R-159 · Ochrana proti SQL injection a prompt injection ve vrstvách (2026-11-28)
**Rozhodnutí:** (1) Hodnota do databáze jen jako parametr, do textu dotazu jen kód; `LIKE` jen přes `likeContains()`
(`lib/security/sql.ts`). (2) Každý cizí text pro jazykový model projde `lib/ai/untrusted.ts`: neviditelné znaky pryč,
**každá** značka zneškodněná (`<x>` → `‹x›`, ne seznam známých), rozpoznání pokynů pro AI a nebezpečných žádostí
pro agenta. (3) Rozpoznání nic neblokuje: vypne samostatné provádění asistenta, ukáže varování u požadavku klienta
a v zadání pro Claude Code, vynechá zprávu z návrhu paměti. (4) Zadání pro Claude Code z textu klienta má vždy pevná
bezpečnostní pravidla od našeho kódu. (5) Obojí hlídají testy nad zdrojákem (`sql-guard`, `prompt-guard`).
**Proč:** zadání Kryštofa 2026-11-28 („ochraň appku před SQL injection a prompt injection, zaveď všechna možná
opatření"). SQL injection v kódu nebyla; prompt injection měla dvě skutečné díry. Blokovat text se známkami pokynu
by zahazovalo běžné věty klientů (falešný poplach), proto jen varování a klepnutí člověka.
**Důsledek:** nový dotaz s `${…}` mimo tagovanou šablonu projde testem jen jako konstanta, nebo s řádkem v `REVIEWED`
(`lib/security/__tests__/sql-guard.test.ts`). Nové volání modelu musí importovat `lib/ai/untrusted` nebo
`lib/ai/markers` a hodnotu do rámce čistit (`prompt-guard.test.ts`). `stripMarkers` už značky nemaže, zneškodňuje je.
Otevřené: samostatná role admina bez DDL (`.claude/security/STATE.md` → Otevřené položky). Bezpečnost DECISIONS #062.

### R-160 · Navrhovač: firma zadaná v Nabídkách, ukázka od Growth OS, rozbor ceny jen pro Kryštofa (2026-11-28)
*Vzniklo jako R-157; to číslo mezitím dostala cena podle přínosu za měsíc, R-158 N4 a R-159 ochrana proti injection, přečíslováno při přeskládání na `main`.*
**Rozhodnutí:** (1) Nabídka začíná v **Nabídky › Nová nabídka**: web, IČO nebo název; ZakazIQ firmu najde mezi
kontakty (e-mail, telefon, IČO, web firmy od robota), nebo ji založí (`source = 'nabidka'`), a pustí rozbor; návrh
nabídky se po rozboru připraví sám (R-155). (2) **Ukázku webu staví Growth OS** (vizeon-autopilot) v témže stylu
jako ukázky od robota; ZakazIQ si ji vyžádá, Growth OS vrátí odkaz, e-mail klientovi neposílá. Firma od robota
s hotovou ukázkou se nestaví znovu. (3) U nabídky Kryštof zaškrtne **cenovou nabídku, ukázku, nebo obojí**;
e-mail je předepsaný, jde upravit a **odejde až jedním kliknutím** (nic samo, R-084, R-111). (4) U každé nabídky
je **rozbor ceny jen pro Kryštofa**: čísla variant, záloha, první rok se správou, návratnost, jak nabídku poskládat
a kde ustoupit rozsahem. Počítá ho server z pravidel, ne model.
**Proč:** Kryštof 2026-11-28 („tvořič chci vždy spustit tak, že nahraju firmu a agenti ji prohledají a určí nabídku
přímo v ZakazIQ sami… klient chce ukázku, pošli ukázku v našem stylu a celý e-mail… a mně osobně podrobnou analýzu,
jak nakombinovat pricing"); vybral Novou nabídku v Nabídkách, ukázku od Growth OS, odeslání po kliknutí s volbou
a analýzu u každé nabídky.
**Důsledek:** migrace 145 (`offer_demos`), vstup `POST /api/public/nabidky/ukazka`, env `GROWTH_OS_DEMO_URL`
a `GROWTH_OS_DEMO_KEY`, upozornění `offer_demo`. Tlačítko „Poslat nabídku" s oknem na kartě nabídky nahradil panel
„Co poslat klientovi". Nová cesta k e-mailu s ukázkou jde přes šablonu `ukazka` v `sendLeadEmail`. Rozbor ceny vysvětluje
pásmo podle R-157 (přínos za měsíc, záloha cena zakázky); nové pravidlo ceny se do něj musí propsat taky. Strana Growth OS
je zadání `new - area of zakaziq/prompty/admin/growth-os-ukazka-k-nabidce.md`. Technika
`docs/admin/AGENTS-ADMIN.md` → „Navrhovač nabídek: nová nabídka pro firmu, ukázka webu a rozbor ceny",
bezpečnost DECISIONS #061, plán oddíl 14.

### R-161 · Pozvánka do prostoru už při potvrzení poptávky, přihlášení jen e-mailem z pozvánky (2026-11-28)
**Rozhodnutí:** (1) „Potvrdit jako zakázku" v Poptávkách z webů založí klientovi prostor, propojí zakázku
a pošle pozvánku vázanou na e-mail z poptávky; klient dostane z krystof@vizeon.cz jeden e-mail „Vaše poptávka je
potvrzená" s tlačítkem Vytvořit přístup místo dřívějšího odkazu na `/p/<token>`. (2) Přístup si vytvoří jen s tímhle
e-mailem (platí od R-107) a do prostoru se pak přihlásí jen s ním: člen musí mít v tokenu stejný e-mail, na jaký
přišla pozvánka (migrace 146). (3) E-mail, který už zná jiný prostor, se k němu potichu nepřipojí: potvrzení jde jako
dřív a admin zakázku připojí v detailu (Pozvat do prostoru). Bez e-mailu v poptávce pozvánka není.
**Proč:** Kryštof 2026-11-28: „než klient vstoupí do klientského prostoru, musí se zaregistrovat… přihlásit se může
pouze e-mailem, na který mu byl poslán odkaz, když byla potvrzena jeho poptávka". Do teď potvrzení posílalo jen
odkaz na `/p` bez přihlášení a pozvánka šla zvlášť tlačítkem. E-mail z formuláře je nedůvěryhodný, proto (3).
**Důsledek:** jádro pozvání je `lib/portal/client-space-invite.ts` (tlačítko i potvrzení), nová cesta, která zve do
prostoru, jde přes něj. `/p/<token>` zůstává (D-K2), jen ho potvrzení už neposílá. Nové čtení člena musí brát
e-mail z tokenu (`portal.member_lookup(text, text)`). Bezpečnost DECISIONS #063.
### R-162 · Klientský prostor 3. vlna: společný kalendář, kontakt, obrázky projektu, Proces se záznamem práce (2026-11-28)
**Rozhodnutí:** (1) Klient vidí v kalendáři své konzultace, termíny (etapy, předání, úkoly, splatnost faktur)
a události, u kterých Kryštof v adminu zaškrtne „Vidí klient" a vybere zakázku; ostatní Kryštofovy události
nevidí. Rezervace konzultace kliknutím do volného okna (D-K21). (2) Proces: položka vzniká, když klient
u zprávy zaškrtne „Chci tohle udělat" nebo ji Kryštof přidá a klient potvrdí; stavy a časová osa; čas práce
stopkami i ručně, hlášení z Claude Code k položce samo (D-K22). (3) Klient vidí jen co a kdy se udělalo,
hodiny jen Kryštof (D-K23). (4) Obrázky: automatický snímek živé verze (počítač, telefon) i nahraná galerie
(D-K24). (5) Kontakt pro klienty (telefon, Zavolat, Napsat, WhatsApp) z vlastního nastavení, ne z profilu
dodavatele faktur. (6) Přehled přeskládaný: stavový řádek místo „Teď od vás nic nepotřebujeme", živá verze,
Na tahu jste vy, Termíny, Proces, Peníze, Co je nového.
**Proč:** Kryštof 2026-11-28 („vypadá to opravdu hrozně… kalendář jen mě a klienta… telefon, okamžité
zavolání… fotky projektu a live verze… sekce Proces… eviduje se, kdy a jak jsem na tom pracoval"),
volby D-K21–D-K24 vybral z doporučených.
**Důsledek:** plán `docs/klientsky-prostor/TRETI-VLNA-PLAN.md`, fáze a sezení KP18–KP25 v
`TRETI-VLNA-FAZE.md`, migrace od 149 (spuštění skončilo na 148). Týž den Kryštof rozhodl D-K26 (všechny návrhy N1–N10, N1 = shrnutí
klientovi po každé schůzce, ne v pátek), D-K27 (snímek se po hlášení obnoví sám, vypnutelné) a D-K28
(Zavolat vždy, mimo dostupnost s větou). Hodiny práce,
interní popis události a cesty k souborům do `portal` nikdy. D-K19 platí: Proces ukazuje, co a kdy se
udělalo, ne „Kryštof právě pracuje". D-K25 (2026-11-28): dohoda = položka Procesu potvrzená oběma stranami + PDF.

### R-163 · Pilot a klient webu 30 dní zdarma, zdroj účtu volí jen admin (2026-11-28)
**Rozhodnutí:** (D-S4) pilotní klient dostane 30 dní zkušební doby, stejně jako klient webu (R-134); běžná registrace 14 dní. Účet nese zdroj `ws.accounts.origin` (`self`, `web_client`, `pilot`), nastavuje ho jen „Pozvat klienta" v adminu (volba Typ účtu, výchozí Klient webu). Kdo předplatné už měl, zkušební dobu nedostane.
**Proč:** Kryštof 2026-11-28 vybral 30 dní místo doporučených 90. Jeden mechanismus (trial ve Stripe) místo kupónu.
**Důsledek:** migrace 147, délka jen v `trialDaysFor` (`lib/ws/billing.ts`), trigger brání změně zdroje roli `ws_app`. Upřesňuje R-066 (pilot zdarma) a R-134. Reference B5.

### R-164 · Hosting zůstává Vercel Hobby, pilot až po přesunu na Cloudflare; hlídání vlastním souhrnem (2026-11-28)
**Rozhodnutí:** (D-S1) Vercel Pro se nekupuje, placený provoz poběží na Cloudflare podle R-135 a **pilot ani ostrý průchod se nespustí, dokud přesun nebude hotový** (napřed sezení SP-CF). (D-S5) hlídání chyb = vlastní denní souhrn e-mailem, bez Observability a Sentry.
**Proč:** Kryštof 2026-11-28 („Cloudflare později"). Hobby je podle podmínek Vercelu jen nekomerční.
**Důsledek:** potvrzuje R-133 a R-135, mění je v tom, že přesun se teď připraví (SP-CF) před pilotem. SP06 čeká na SP-CF i na Stripe live (K1). Souhrn SP04 nepotřebuje žádnou závislost a poběží i na Cloudflare.

### R-165 · Neon zůstává Free, admin dostane roli `admin_app` před pilotem (2026-11-28)
**Rozhodnutí:** (D-S2) tarif Neonu Free, obnova ze zálohy jen 6 hodin zpět (ověřeno 2026-11-28, `AUDIT-LOG.md`). (D-S6) admin poběží rolí `admin_app` bez DDL a bez BYPASSRLS ještě před pilotem; vlastník tabulek jen na migrace (`DATABASE_URL_OWNER`).
**Proč:** Kryštof 2026-11-28. Chybu v datech, kterou si všimnete až druhý den, Free nevrátí — přijaté riziko.
**Důsledek:** po každé migraci s novou tabulkou pustit `scripts/admin-create-role.js` znovu (DECISIONS #064). D-S3 (Supabase Free) a D-S7 (registrace až po pilotu) zatím nikdo výslovně nerozhodl, platí doporučení z plánu.

### R-166 · Po diktátu se text vždy vloží, karta ke zkopírování je navíc (2026-11-30)
**Rozhodnutí:** ZakazIQ Voice vkládá přepis automaticky tam, kde se píše (chat, e-mail, pole), a nad lištou nechá kartu
se Zkopírovat; schůzku jde začít kdykoli, i během dokončování předchozí.
**Proč:** Kryštof 2026-11-30: kopírovat ručně z karty je zdlouhavé, chce Wispr Flow (vložit sám, kopírovat jen navíc).
**Důsledek:** výchozí volba `pasteAndShow`; změna proti 2026-11-27 („jen ukázat"). Vše se dál ukládá do Historie na Macu
(90 dní) a na server (admin `/dashboard/voice`, natrvalo), schůzky v záložce Schůzky.

### R-167 · Shrnutí schůzky jde klientovi e-mailem s PDF nebo přes WhatsApp, Schůzky mají vlastní sekci (2026-11-30)
**Rozhodnutí:** (1) U schůzky se shrnutím je karta „Poslat e-mailem nebo přes WhatsApp": e-mail se vezme z kontaktu
schůzky (kořen sloučených), zpráva je předepsaná ze shrnutí (o čem jsme mluvili, na čem jsme se domluvili, co udělám já,
co prosím udělejte vy, co zůstává otevřené), jde upravit a odejde jedním kliknutím z krystof@vizeon.cz; výchozí s PDF
„Shrnutí schůzky" v příloze. (2) Tentýž text jde zkopírovat pro WhatsApp nebo otevřít ve WhatsAppu (číslo z kontaktu).
(3) Klientovi nikdy nejde přepis ani poznámky „Jen pro mě". (4) Schůzky jsou vlastní položka menu Práce › Schůzky
(`/dashboard/schuzky`), záložka ve Voice přesměrovává; karta KP21 „Shrnutí pro klienta" (do klientského prostoru) je
na stejné stránce. (5) Odeslání se zapíše do `summary.shares` (bez migrace); nové shrnutí záznamy smaže. E-mail zadaný
ručně ke kontaktu bez e-mailu se uloží do kontaktu (R-141). (6) Klientovi se nikde neříká, že se hovor nahrával (PDF,
e-mail ani WhatsApp nezmiňují přepis ani záznam). PDF má vzhled ZakazIQ (logo, patička „Vytvořeno v ZakazIQ ·
zakaziq.cz" na každé stránce), e-mail drobnou patičku s odkazem na zakaziq.cz: shrnutí je zároveň reklama ZakazIQ.
**Proč:** Kryštof 2026-11-30: „jedním klikem poslat klientovi shrnutí, na čem jsme se domluvili, nebo zkopírovat
na WhatsApp… schůzky evidovat v sekci Schůzky… kompletní dokument do PDF jako přílohu", „nechci sdělovat, že se hovor
nahrával… ve stylu ZakazIQ, je to zároveň i reklama pro mě". Text zprávy se skládá ze shrnutí bez dalšího volání modelu
(zdarma, nic nového si nevymyslí, B10).
**Důsledek:** `lib/admin/voice/{meeting-share,meeting-send}.ts`, `lib/invoice-pdf/meeting.ts`, routy
`/api/voice/meetings/[id]/{send,pdf}` (Chromium v `next.config.mjs`), `components/admin/voice/meeting-share.tsx`,
`app/dashboard/schuzky/page.tsx`. Nový kanál ke klientovi bere text jen ze shrnutí bez `internalNotes`. Překryv s KP21
(dvě shrnutí u jedné schůzky) je otevřený — Otevřené problémy.

### R-168 · Workspace jen pro obory péče o tělo, řemeslníci pryč (2026-11-30)
**Rozhodnutí:** cílovka Workspace jsou obory, které pracují přímo na těle zákazníka, na objednávku, v časových blocích a s opakovanými návštěvami: kadeřnictví, barber, kosmetika, nehty (manikúra, pedikúra), řasy a obočí, masáže, tetování a piercing, fyzioterapie a rehabilitace, chiropraxe. Řemeslníci (zámečnictví, studnařství, azbest, autoservis, úklid, stavba) už cílovka nejsou: zmizely jejich šablony, pás oborů na landing i ukázky.
**Proč:** Kryštof 2026-11-30: „na řemeslníky od teď kašlem a zaměříme se pouze na toto".
**Důsledek:** šablony v `lib/ws/templates/pece.ts` (všude kalendář, připomínky, stavy návštěvy, ceny prázdné). Starý klíč `kadernictvi-kosmetika` se čte jako `kadernictvi`, řemeslné klíče jako Jiný obor (sloupec `ws.businesses.industry` nemá CHECK, bez migrace). Kolonky o zdraví (masáže, fyzio, chiro) záměrně nejsou: zvláštní kategorie údajů (čl. 9 GDPR), chce samostatné rozhodnutí. Přebíjí seznam oborů v `docs/workspace/PLAN.md`. Týká se jen Workspace, ne VIZEONu a Growth OS (weby dál pro kohokoli).

### R-169 · Shrnutí schůzky se připraví samo, poslat jde i z Macu (2026-11-30)
**Rozhodnutí:** (1) Po konci schůzky ve Voice se ze přepisu samo udělá shrnutí a z něj předvyplněná zpráva klientovi
(e-mail i WhatsApp); u kontaktu s jedinou zakázkou v klientském prostoru i návrh „Shrnutí pro klienta" (KP21). Totéž
po přiřazení schůzky ke kontaktu. Přepis pod 20 slov se neshrnuje (výpadek nahrávání). (2) Klientovi nic neodejde samo,
odeslání je dál jedno kliknutí. (3) Na Macu je u schůzky karta „Poslat klientovi" (komu, předmět, zpráva, PDF, Poslat
e-mailem, Zkopírovat pro WhatsApp, Otevřít WhatsApp), stejná jako v adminu.
**Proč:** Kryštof 2026-11-30: „ať to předvyplní z přepisu a napíše odpověď, abych nic nemusel psát… do Schůzek i do
ZakazIQ Voice".
**Důsledek:** `lib/admin/voice/meeting-auto.ts` přes `after()` ve `finish` a po přiřazení kontaktu, nový vstup
`POST /api/public/voice/meetings/[id]/send` (klíč zařízení, 10/h), Mac dostává e-mail a telefon kontaktu schůzky.
Upřesňuje R-151 (shrnutí už ne jen na kliknutí) a R-167. Bez migrace. DECISIONS #072.

### R-170 · U schůzky je jedno shrnutí, posílá se třemi cestami (2026-11-30)
**Rozhodnutí:** (1) Schůzka ve Voice má jediné shrnutí (`voice_meetings.summary`): předmět, úvod, dohody, co udělám já,
co od klienta, co zůstalo otevřené, jen pro mě. Kryštof ho upraví na stránce Schůzky a z něj jde e-mail s PDF, zpráva do
WhatsAppu i shrnutí do klientského prostoru. (2) Shrnutí dělá jedno volání modelu a každý bod pro klienta má citaci
z přepisu; body bez opory server vyřadí (kontrola z KP21). (3) Samostatný návrh „Shrnutí pro klienta" ze schůzky
(KP21 draft z přepisu) zanikl; do prostoru jde přes frontu KP21 tentýž text (15 s Zpět, chat, e-mail členům, položky
Procesu), jednou na schůzku. Konzultace bez nahrávky a ruční shrnutí v záložce Proces zůstávají.
**Proč:** Kryštof 2026-11-30: „sjednoť ty dvě shrnutí do jednoho".
**Důsledek:** `app/meeting-summary-actions.ts`, `components/admin/voice/meeting-summary-editor.tsx`, `saveMeetingSummaryEdits`,
`lib/admin/client-summary/draft-ai.ts` a `components/admin/client-summary/meeting-panel.tsx` smazané. Nový kanál ke klientovi
bere text ze shrnutí schůzky, ne vlastní. Bez migrace. Upřesňuje R-167 a R-169, mění R-162 (D-K26) v tom, odkud se bere
návrh pro schůzku z Voice. DECISIONS #072 doplnění.

### R-171 · Rozhodnutí z auditu R1–R7 podle doporučení (2026-11-30)
**Rozhodnutí:** Kryštof přijal všechna doporučení z `plans/ukoly-z-auditu.md`: (R1) rychlé „Zaplaceno" nastaví i „Peníze
dorazily" a zapíše doplatek, odškrtnutí doplatek z ledgeru smaže; (R2) asistent mění e-mail nebo telefon kontaktu
a „zapamatuj si" až po klepnutí; (R3) konzultace se v Hovorech nepřesouvá (hláška), zpráva o změně schůzky jde jako
z kalendáře; (R4) připomínky konzultací a hovorů přes minutovou frontu `meeting_reminders`; (R5) hesla databází
waitlistu otočí Kryštof; (R6) rozhodnutí z `memory.md` do `memory/rozhodnuti.md` mimo import, v paměti rejstřík;
(R7) Gmail SMTP záloha a `nodemailer` pryč až po prvním ověřeném odeslání přes Resend.
**Proč:** Kryštof 2026-11-30 („Ano, všechna") při startu plánu `plans/zbyvajici-funkce.md` (Z0).
**Důsledek:** mění R-111 a R-113 (R2), R-042 a pravidla §4 (R6), R-116 (R7). Provádí sezení Z5.

### R-172 · Rozhodnutí D-Z1–D-Z8 k plánu zbývajících funkcí (2026-11-30)
**Rozhodnutí:** (D-Z1) plátce DPH ve Workspace nevystaví fakturu v eurech, kurz ČNB se nedělá; (D-Z2) výmaz kontaktu
v adminu zakázky anonymizuje (částky zůstanou), faktury nechá; (D-Z3) `outreach_leads` a kontakty od Growth OS bez
zakázky se mažou 12 měsíců od posledního snímku; (D-Z4) výmaz a export kontaktu tlačítkem v kartě kontaktu;
(D-Z5) potvrzení účasti na schůzce odkazem v pozvánce, zprávě o přesunu a připomínce den předem; (D-Z6) upozornění
v telefonu (KP25) vlastním podpisem VAPID bez nové závislosti; (D-Z7) PageSpeed s klíčem `PAGESPEED_API_KEY`;
(D-Z8) klient může mít víc prostorů a přepíná mezi nimi.
**Proč:** Kryštof 2026-11-30 („Ano, všechna"). Cílovka Workspace jsou salony (R-168), eura u plátce skoro nikdo nepotřebuje.
**Důsledek:** sezení Z1–Z3, Z7, Z8 v `plans/zbyvajici-funkce.md`. D-Z8 mění R-161 v tom, že stejný e-mail už není
držen v jednom prostoru.

### R-173 · Klientský prostor: vlastní limit pokusů o přihlášení, víc firem pro jednoho člověka (2026-11-30)
**Rozhodnutí:** (1) Přihlášení, odkaz na nové heslo a založení přístupu v `/klient` počítají pokusy samy, na IP i na e-mail, stejně jako Workspace (R-154). (2) Kdo je členem víc prostorů, vybere si firmu po přihlášení (`/klient/prostor`) a přepíná v menu („Přepnout firmu"); výběr si pamatuje cookie a platí jen pro vlastní prostor. Odkaz na zakázku z jiné firmy přepne sám. (3) Admin při pozvání e-mailu, který už prostor má, nově volí „Přidat do tohoto prostoru", „Je to jiná firma, nový prostor", nebo „Nepřidávat"; výchozí zůstává zeptat se.
**Proč:** zadání Kryštofa 2026-11-30 („Z2 — začni") a D-Z8 z R-172; otevřené problémy z 2026-11-18 a 2026-11-27. Supabase vidí jen IP Vercelu; člověk ve dvou firmách viděl jen tu první. Výklad (cookie, ne firma v adrese; nový prostor jen výslovnou volbou) zvolil agent, jde vrátit.
**Důsledek:** `lib/portal/auth-limits.ts`, `lib/portal/context.ts` (`spaceCount`, `listPortalSpaces`, `otherSpaceOfProject`, `notFoundOrOtherSpace`), `app/klient/prostor/`, volba `newSpace` v `lib/portal/client-space-invite.ts`. Nová stránka zakázky v `/klient` při nenalezení volá `notFoundOrOtherSpace`, ne `notFound`. Bez migrace. Bezpečnost DECISIONS #074.

### R-174 · Potvrzení účasti na schůzce odkazem, stav drží databáze (2026-12-01)
**Rozhodnutí:** (1) Schůzka s Google Meet má odkaz `/schuzka/<token>`: klient potvrdí účast, nebo napíše, že potřebuje jiný termín (zpráva nepovinná, do 500 znaků). Odkaz jde v pozvánce, ve zprávě o přesunu a v připomínce den předem; SMS odkaz nemají. (2) Token a stav (`pending` / `confirmed` / `reschedule`) drží trigger v databázi: přesun vydá nový token a starý odkaz vrací 404, zrušení Meetu stav smaže. (3) Kalendář adminu ukazuje Potvrdil / Chce jiný termín / Nepotvrdil vedle značky pozvánky; zvonek hned při jiném termínu a jednou 3 h před nepotvrzenou schůzkou („zavolejte mu"). (4) Token je náhodné UUID jako u `/nabidka`, `/p`, `/h`, ne otisk.
**Proč:** plán Z7 a D-Z5 z R-172; R-137 posílalo pozvánky, ale nebylo poznat, jestli klient přijde. Odkaz se skládá až při odeslání připomínky, takže otisk by si server musel odvozovat z tajemství; stránka přitom ukazuje jen to, co je v e-mailu.
**Důsledek:** migrace 157; nová cesta, která přesouvá schůzku, nic dělat nemusí (trigger). Bezpečnost DECISIONS #075, technika `docs/admin/AGENTS-ADMIN.md` → „Potvrzení účasti na schůzce (Z7, R-174)".

### R-175 · Přesun a zrušení schůzky jedním kliknutím se zprávou klientovi (2026-12-01)
**Rozhodnutí:** (1) Detail ručně zapsané události v kalendáři má sekci Posunout: „o 15 min", „o 30 min", „o hodinu" a „Jiný čas" (den a čas). Přesun zachová délku, posune Hovory i Google Kalendář a přepočítá připomínky. (2) U budoucí schůzky s Meetem je tam „Zrušit schůzku" (nahrazuje koš) a zaškrtávátko „Dát klientovi vědět e-mailem a SMS", výchozí zapnuté, jen když klient pozvánku dostal. (3) Zpráva o přesunu i zrušení čeká 15 s, toast nabízí 12 s „Zpět"; zrušení pošle i soubor, který schůzku klientovi z kalendáře odebere. (4) Text je neutrální („přesouváme", „rušíme"), hodí se, ať změnu chtěl klient, nebo Kryštof.
**Proč:** Kryštof 2026-12-01: „klient řekne pušneme o 30 minut, jednou změnou upravím a klientovi přijde zpráva o posunutí, nebo o zrušení". Přesun šel jen přes celý formulář, zrušení klientovi nic neposlalo.
**Důsledek:** `moveCalendarEvent`, `undoMoveCalendarEvent` a `deleteCalendarEvent(id, { notifyClient })` v `app/calendar-actions.ts`, komponenta `components/admin/meeting-reschedule.tsx`, druh `meeting_cancel_notice` ve frontě odkladů (migrace 159). Konzultace z klientského prostoru se tudy nepřesouvají (mají vlastní pravidla R-126). Bezpečnost DECISIONS #077.

### R-176 · Každá poptávka z webu má kontakt a jde rovnou do Hovorů nebo na schůzku (2026-12-01)
**Rozhodnutí:** (1) Každá poptávka z webu (formulář i objednávka s termínem) hned po příjmu založí nebo najde kontakt v Kontaktech s telefonem a e-mailem, ne jen ta s webem firmy kvůli rozboru (R-158). Existujícímu kontaktu se z formuláře nic nedoplní. (2) Karta poptávky má vedle „Potvrdit jako zakázku" ještě „Do Hovorů" (den a čas hovoru) a „Naplánovat schůzku" (okno kalendáře předvyplněné, Google Meet zapnutý). Obojí je pak v kalendáři: hovor s termínem kalendář čte z Hovorů, schůzka je událost s dvojicí v Hovorech (R-010). Termín z objednávky se nezakládá podruhé, stane se dvojicí hovoru nebo se upraví na schůzku. (3) Poptávka se tím z Poptávek smaže, její text (web, den, druh práce, zpráva) jde do poznámky řádku v Hovorech; zakázka z něj vznikne převodem v Hovorech jako dosud. (4) „Zpět" u schůzky z poptávky jen zruší Meet a pozvánku, událost a řádek v Hovorech zůstanou, aby se text poptávky neztratil.
**Proč:** Kryštof 2026-12-01: „když někdo pošle poptávku, chci aby se kontakty evidovaly – číslo a email, a možnost tuto poptávku okamžitě zapsat buď do Hovorů nebo jako schůzku, obojí zpět do kalendáře". Smazání poptávky a „Zpět" bez smazání události zvolil agent, jde vrátit.
**Důsledek:** `lib/admin/web-lead-handoff.ts` (`linkWebLeadContact`, `moveWebLeadToCalls`, `finishWebLeadMeeting`), `app/web-lead-actions.ts`, `components/LeadCard.tsx`, `AdminEventModal` dostal `prefill` a `onSaved`. Bez migrace.

### R-177 · Jednotný systém schůzek s Google Meet (2026-12-01)
**Rozhodnutí:** (1) Schůzka je jeden řádek `calendar_events` s Meetem, ať vznikne v Kalendáři, Schůzkách, Hovorech, Kontaktu, AI asistentovi, oknem Poslat e-mail, nebo ji klient zarezervuje v prostoru. (2) Schůzka má víc hostů (`meeting_guests`); každý dostane vlastní pozvánku s Meetem, `.ics`, připomínky a odkaz na potvrzení účasti, přidaný host automaticky jen svou pozvánku (15 s, Zpět). (3) Zakládání, přesun, zrušení a přeposlání jde jen přes službu `lib/admin/meetings/`. (4) Šablona Schůzka v okně Poslat e-mail jde stejnou cestou jako kalendář (konec okamžitého odeslání z R-132). (5) Konzultace z klientského prostoru jsou plnohodnotné schůzky: admin je posune i zruší, stejné připomínky a účast; pravidla klienta z R-126 platí dál jen pro klienta. (6) Zrušení schůzky lead v Hovorech nemaže, přepíše příští akci na „Domluvit nový termín". (7) Sekce Schůzky má Nadcházející, Kalendář (propojený s hlavním) a Proběhlé s nahrávkou Voice; u každé schůzky Připojit se. (8) Jeden lead na kontakt.
**Proč:** Kryštof 2026-12-01: „chci jednotný systém všech schůzek, abych s nimi manipuloval vždy jednotně všude". Průzkum našel šest cest vzniku, čtyři zakladatele Meetu, čtyři SQL přesunu a dva systémy připomínek; schůzka z okna e-mailu nebyla v kalendáři, zrušení v kalendáři mazalo kontakt v Hovorech, konzultace nešly z adminu změnit. Schůzka z poptávky (R-176) jde přes formulář kalendáře a do systému patří taky.
**Důsledek:** plán `docs/admin/SCHUZKY-PLAN.md`, sezení SC01–SC06 (`new - area of zakaziq/prompty/schuzky/`). Mění R-132 (schůzka v okně e-mailu), upřesňuje R-010 a R-096 (zrušení schůzky lead nemaže) a R-175 (konzultace se přesouvají i z adminu).
**Upřesnění SC01 (2026-12-01):** kontakt v Hovorech má jen hlavní (první) host, protože unikáty z migrace 051 dovolí jednu dvojici událost–lead; ostatní hosté mají jen kontakt. Stav použitého kontaktu před schůzkou drží `calendar_events.lead_before` (pro „Zpět"). Migrace 162 jde nasadit jen s kódem SC01 nebo po něm.

### R-178 · Nezaplacenou vystavenou fakturu jde zrušit i smazat (2026-12-01)
**Rozhodnutí:** u vystavené faktury, která není zaplacená (i u stornované), nabízí detail **Zrušit fakturu** (dosavadní storno, doklad zůstane v evidenci) a **Smazat fakturu** (doklad zmizí celý). Když je smazaná faktura poslední v roce a nikomu neodešla, číslo se vrátí do řady a dostane ho další faktura; jinak v řadě zůstane vynechané. Zaplacená faktura se dál nemaže (je v příjmech a daních), opravuje se stornem a novou fakturou.
**Proč:** Kryštof 2026-12-01: „u faktur, které ještě nejsou označené jako zaplacené, dát i možnost zrušit fakturu, odstranit fakturu". Omylem vystavené faktury a zbytky po opravách se jinak z evidence nedaly uklidit.
**Důsledek:** mění R-098 bod 1 a migraci 108 (vystavený doklad se nemaže) pro nezaplacené. Migrace 161 (trigger `admin_invoice_undeletable` jen pro `paid_on IS NOT NULL`), `deleteIssuedInvoice` v `app/dashboard/finance/invoice-actions.ts` (smazání a vrácení počítadla jedním příkazem), `components/admin/invoices/issued-actions.tsx`. Archivní `deleteInvoice` posílá vystavené faktury stejnou cestou.

### R-179 · Cold calling jako samostatná sekce adminu s měřením (2026-12-04)
**Rozhodnutí:** (1) Nová sekce Cold calling, oddělená od Hovorů: Hovory jsou teplé kontakty, kterým má Kryštof zavolat; obvolávaná firma se do Hovorů a Kontaktů dostane až jako warm nebo se schůzkou. (2) Seznamy se nahrávají jako CSV (středník, čárka, tabulátor; UTF-8 i Windows-1250) nebo vložením tabulky z Excelu či Google Sheets; `.xlsx` ne, kvůli nové závislosti. (3) Každý pokus o hovor je jeden řádek (`cold_calls`) a je zdrojem všech čísel; výsledky Nezvedl, Špatné číslo, Nezájem, Zavolat znovu, Warm, Schůzka, Nevolat. (4) Schůzka jen přes službu `lib/admin/meetings/` (R-177) s novým zdrojem `cold`; domluvení, termín a výsledek schůzky (proběhla, nepřišel, zrušena) drží cold lead, protože zrušení v kalendáři řádek maže. (5) Model je připravený na další obchodníky (tabulka volajících, každý hovor nese volajícího), volá zatím jen Kryštof a admin má dál jednoho přihlášeného uživatele (R-001). (6) První verze: volací režim, trychtýř až po klienta, obory s značkou funguje / nefunguje, nejlepší čas na volání a srovnání s AI asistentem, kde se data Growth OS jen čtou.
**Proč:** Kryštof 2026-12-04: chce si nahrávat kontakty z CSV, zapisovat vyšlo / nevyšlo / warm / schůzka / příští termín, bookovat schůzky s Meetem jako jinde a hlavně měřit schůzky, počet hovorů, proběhlé schůzky, book rate a které obory fungují. Hovory nemají historii pokusů ani obor, `outreach_leads` je snímek Growth OS a lidské hovory by v něm přepsal.
**Důsledek:** plán `docs/admin/COLDCALLING-PLAN.md`, sezení CC01–CC06 (`new - area of zakaziq/prompty/cold-calling/`), větev `admin/cold-calling`. Nové tabulky `cold_callers`, `cold_lists`, `cold_leads`, `cold_calls` (migrace od 165), rozšíření `calendar_events_source_check` a `MEETING_SOURCES` o `cold`. Navazuje na R-176 a R-177.

### R-180 · Cold calling: retence s měsíčním souhrnem, výmaz na žádost úplný, telemarketing jako přijaté riziko (2026-12-05)
**Rozhodnutí:** (1) Firma ve stavu Nezájem, Vzdáno nebo Špatné číslo se 12 měsíců po posledním hovoru (nebo výsledku schůzky) smaže i s hovory; ze stavu Nevolat zůstane jen telefon se značkou `anonymized_at`, aby ji import znovu nenabídl. Před smazáním se hovory a firmy přičtou do měsíčního souhrnu `cold_stats_monthly` (měsíc, obor, volající, seznam, den a hodina, počty), takže Přehled za „Vše" ukazuje pořád stejná čísla. (2) Výmaz na žádost (Kontakty › Smazat na žádost) smaže firmu z cold callingu celou, i stav Nevolat a telefon; čísla se předtím přičtou do souhrnu. Firma se hledá podle vazby na kontakt, jeho Hovorů, telefonu a e-mailu. Export údajů ji obsahuje i s hovory. (3) Telemarketing: podle ÚOOU a odborných zdrojů platí od 1. 1. 2022 (novela ZEK č. 374/2021 Sb., § 96) pro nabídkové hovory předchozí souhlas, i vůči právnickým osobám, s výjimkou kontaktu od vlastního zákazníka. Kryštof riziko bere na sebe: sekce se nasadí, koho volat rozhoduje on. Plné znění § 96 nikdo neověřil, `[DOPLNIT]` ověření právníkem.
**Proč:** Plán oddíl 10 nechal souhrn, nebo zmizení starých měsíců, na CC06. Kryštof 2026-12-05 vybral souhrn místo anonymizovaného řádku firmy, úplný výmaz místo ponechaného telefonu a nasazení s přijatým rizikem.
**Důsledek:** migrace 167 (`cold_stats_monthly`, `cold_leads.anonymized_at`, funkce `cold_archive_leads`, `purge_cold_retention`, `admin_erase_cold_for_contact`), `lib/admin/contact-gdpr.ts` (`eraseContact`, `exportContactData`, `purgeColdRetention`), `lib/admin/cold/archive.ts` (souhrn v Přehledu jen za „Vše"), cron `client-retention`. Souhrn neumí den a týden: hovory firmy smazané na žádost dřív než za 12 měsíců chybí v obdobích 7/30/90 dní a ve vývoji po týdnech. Upřesňuje R-179, plán oddíl 10 a 11, DECISIONS #081.

### R-181 · Faktury rozlišují klienty plátce a neplátce DPH (2026-12-05)
**Rozhodnutí:** u faktury se eviduje, jestli je odběratel plátce DPH (`invoices.client_vat_payer`, migrace 168). Zdroj v pořadí: ruční volba v detailu faktury (platí pro všechny faktury téhož klienta), rejstřík ARES podle IČO (`seznamRegistraci.stavZdrojeDph = AKTIVNI`; doplní se sám po načtení evidence, nejvýš 8 IČO najednou, v `after()`), a faktura bez IČO i DIČ se počítá jako neplátce bez zápisu. Klient = IČO, jinak jméno odběratele. Evidence `/dashboard/faktury` má nad tabulkou tři dlaždice Plátci DPH / Neplátci DPH / Zatím nevíme: počet klientů, zaplaceno a vyfakturováno po měnách, bez storna, pro tentýž rok, stav a hledání; dlaždice jsou zároveň filtr `?dph=`. U řádku je pod jménem „Plátce DPH" nebo „Neplátce".
**Proč:** Kryštof 2026-12-05: „chci zde odlišovat klienty podle toho zda se jedná o plátce DPH či neplátce… kolik klientů jsou plátci, kolik neplátci, kolik jsem vydělal u plátců a kolik u neplátců". Údaj je na faktuře, ne na kontaktu, protože evidence obsahuje i odběratele z nahraných PDF bez zakázky a kontaktu; „vydělal" = zaplaceno, vyfakturováno je vedle.
**Důsledek:** migrace 168, `lib/admin/invoice-vat.ts`, `lib/admin/invoices.ts` (filtr, přehled), `components/admin/invoices/{vat-panel,client-vat}.tsx`, `app/dashboard/faktury/dph-actions.ts`, `lib/ares.ts` (`vatPayer`), DECISIONS #023 doplněné. Ruční volba přebije rejstřík a rejstřík ji nepřepíše. Zařazení je stav dnes, ne v den faktury (ARES historii registrace nevrací).

### R-182 · Plátce DPH u kontaktu, přehled ve Financích, hranice přiznání 50 000 Kč (2026-12-06)
**Rozhodnutí:** (1) Plátce / neplátce DPH jde označit u kontaktu (`contacts.vat_payer`, migrace 169). Zápis u kontaktu přepíše faktury klienta (přes zakázky kontaktu a kontaktů sloučených do něj, nebo stejné IČO) se zdrojem `rucne`; nová faktura a koncept, kterému se doplní zakázka nebo IČO, převezmou hodnotu triggerem `trg_admin_invoice_vat_contact` (ruční volbu ani rejstřík na faktuře nepřepíše); ruční volba v detailu faktury zapíše i kontakt (u sloučeného cílový). Bez hodnoty u kontaktu se ukazuje údaj z jeho faktur, kontakt bez IČO i DIČ je neplátce. (2) Finance › Podnikání ukazuje dlaždice Klienti podle DPH za faktury vystavené v daném roce, proklik do Faktur s filtrem roku a DPH. Je to jen přehled. (3) Kalkulačka daní ukazuje podmínky (vedlejší činnost, paušál 60/40, student, přiznání od 50 000 Kč) a hranici přiznání podle § 38g: do 50 000 Kč příjmů za rok se přiznání nepodává a daň je nulová (`taxReturnRequired`), zdravotní se platí dál ze skutečného základu a přehledy pro ČSSZ a pojišťovnu se podávají i tak. Hlídač limitů má čtvrtou hranici „Daňové přiznání".
**Proč:** Kryštof 2026-12-05: „u každého klienta označit plátce/neplátce, ať se to automaticky propíše do dat… převeď do sekce DPH" a „přidej podmínky: vedlejší činnost 60/40, student, ze 50 000 Kč nemusíš přiznávat". Požadavek zdaňovat jen příjmy od plátců DPH agent odmítl: daň z příjmů se platí ze všech příjmů bez ohledu na to, jestli je klient plátce, takže přiznání by bylo neúplné. Proto je přehled podle DPH jen informativní a daň dál počítá ze všech přiznaných příjmů. Hranice 50 000 Kč ověřená v § 38g odst. 1 ZDP (znění od 1. 8. 2026); zaměstnanec s prohlášením má pro ostatní příjmy hranici 20 000 Kč (odst. 2), kalkulačka ji jen zmiňuje.
**Důsledek:** migrace 169, `lib/admin/contact-vat.ts`, `lib/admin/invoice-vat.ts` (`isContactVatReady`, `setClientVat` přepisuje kontakty, `loadVatSplitForYear`), `components/admin/contacts/contact-vat.tsx`, `components/admin/invoices/vat-toggle.tsx`, `app/dashboard/kontakty/dph-actions.ts`, `app/dashboard/finance/{page,BusinessSection}.tsx`, `lib/{tax,tax-constants}.ts`, `components/{TaxCalculator,TaxLimitWatch}.tsx`. Bez migrace 169 se sekce DPH u kontaktu neukáže a faktury fungují jako dřív.

### R-183 · Rezervace hovoru z prvotka.cz z Volna pro klienty (2026-12-07)
**Rozhodnutí:** web prvotka.cz má rezervační kalendář na 60minutový hovor s Kryštofem přes Google Meet. Volné termíny jsou jen z Volna pro klienty v kalendáři adminu (stejná funkce `consultation_free_slots` jako konzultace z prostoru); hovor na hodinu vznikne i z volna po 15/30/45 minutách, když na sebe sloty navazují (ne přes půlnoc). ZakazIQ dává dva serverové endpointy pro zdroj `prvotka` (výpis začátků a rezervace), volá je jen server webu s `PRVOTKA_API_KEY`. Rezervace = nepotvrzená poptávka v Poptávkách + událost 60 min + Meet přes službu schůzek (bez hostů, pozvánek a připomínek). Potvrzení s Meetem a `.ics` posílá klientovi web Prvotky, ZakazIQ jen admin e-mail a oznámení. Jeden e-mail smí mít jen jednu budoucí rezervaci. Selže-li Google, rezervace platí a Kryštof pošle odkaz sám.
**Proč:** zadání Kryštofa 2026-12-07 (přes koordinátora sezení webu Prvotky): rezervace z webu nesmí jít mimo volno a nesmí zablokovat kalendář.
**Důsledek:** `lib/booking-hours.ts` (jediná logika začátků), `bookingSlotsGetHandler` a `verifiedBookingPostHandler` v `lib/web-leads.ts`, routy `app/api/public/booking/prvotka/{route,slots/route}.ts`, `LEAD_ORIGIN_KEYS.prvotka.booking = 'PRVOTKA_API_KEY'`. Zámek stejný jako `consultation_book` (`hashtext('public.consultation_book')`), Meet jen přes `convertToMeeting` (R-177). Bez nové migrace. vizeon/alteno beze změny chování. Bezpečnost: DECISIONS #082.

### R-184 · Cold calling: úspěch je schůzka, denní cíl 30 hovorů, výkon a motivace (2026-12-08)
**Rozhodnutí:** (1) Úspěch cold callingu je jen domluvená schůzka. Výsledky se sčítají do skupin Ano (Schůzka), Ne (Nezájem, Nevolat), Nedovoláno (Nezvedl, Špatné číslo) a Rozjednané (Warm, Zavolat znovu). (2) Denní cíl 30 hovorů na volajícího (`cold_callers.daily_goal`, migrace 171, nastavitelný 1–500), minimum, nad ním se počítá a slaví dál. (3) Sleduje se úspěšnost po dnech a měsících, skóre proti minulému úseku, série pracovních dnů se splněným cílem, rekordy a milníky; nic z toho se neukládá, počítá se z historie. (4) Motivace „mezi střídmě a naplno": pruh dneška s dílky, krátké hlášky a jemná animace v Dílkách, bez emoji a konfet. Vidět v hlavičce volacího režimu, v Přehledu a na Dnes. (5) Rozbory bez placeného API: věty z pravidel v kódu a tlačítko „Zkopírovat rozbor pro Claude", které čísla poskládá do zadání pro Claude Code.
**Proč:** Kryštof 2026-12-08: „cíl cold calling je si domluvit schuzi", „denne chci minimalne 30 hovoru ale sky is the limit… trackovat uspesnost jednotlivych dnu mesicu… analyzy… dashboardy", motivace „neco mezi střídmě a naplno". AI práce jde přes předplatné Claude Code, ne přes placené API.
**Důsledek:** migrace 171, `lib/admin/cold/{progress,progress-load,insights,analysis-prompt,goal}.ts`, `components/admin/cold/progress/`, `setColdDailyGoalAction`, volací režim, karta na Dnes, plán oddíl 15. Bez migrace 171 platí cíl 30 a změna cíle vrátí hlášku. Upřesňuje R-179 a plán oddíl 13 bod 2.

### R-186 · Cold calling: firmu jde smazat natrvalo, čísla v Přehledu zůstanou (2026-12-08)
**Rozhodnutí:** V panelu firmy (Firmy, Historie, volací režim) je **Smazat firmu**: firma zmizí z cold callingu i se všemi hovory a poznámkami. Před smazáním se její hovory a výsledek přičtou do měsíčního souhrnu `cold_stats_monthly` (bez jména a telefonu, stejně jako retence R-180), takže Přehled za „Vše" ukazuje pořád stejná čísla. Vrátit nejde, proto je to jediná akce v panelu s potvrzením místo Zpět. Kontakt, řádek v Hovorech, schůzka a zakázka, které z firmy vznikly, zůstávají; ty maže výmaz na žádost v kartě kontaktu. Telefon se nepamatuje, takže smazanou firmu jde znovu naimportovat (kdo ji volat nechce, dá Nevolat).
**Proč:** Kryštof 2026-12-08: „chci, aby ty jednotlivé kontakty mohu úplně odstraňovat". Souhrn místo mazání čísel, aby smazání nezkreslilo výkon a srovnání.
**Důsledek:** `deleteColdLead` v `lib/admin/cold/manual.ts` (dávka `cold_archive_leads` + `DELETE`, na Neonu jedna transakce), `deleteColdLeadAction`, `DeleteColdLead` v `components/admin/cold/lead-panel.tsx`, test `cold-delete`. Bez migrace, potřebuje 167. Upřesňuje R-180.

### R-185 · Cold calling: Historie jako složky po dnech volání, proklik na hovor (2026-12-08)
**Rozhodnutí:** (1) Cold calling má pohled **Historie**: každý den, kdy se volalo nebo nahrál seznam, je složka; v ní podsložky podle nahraného seznamu (souboru), v nich jednotlivé hovory v pořadí, jak šly. Seznam volaný ve víc dnech je v každém z nich, nahraný a ten den nevolaný je ve dni nahrání, firmy přidané ručně mají složku „Přidané ručně". Den je pražský. (2) Proklik na hovor otevře panel firmy s tím hovorem zvýrazněným a celou historií, poznámku k hovoru jde dopsat nebo opravit (výsledek ani stav firmy se tím nemění) a **Zavolat znovu** dá firmu ve volacím režimu hned na řadu (kromě Nevolat). (3) Nic nového se neukládá: zdrojem je dál `cold_calls`, jeden řádek na pokus.
**Proč:** Kryštof 2026-12-08: „aby se dělaly jednotlivé složky v každém dni podle těch souborů, které jsem nahrál, abych se mohl proklikem vrátit k jednotlivému hovoru, a aby se vše trackovalo". Ze dvou variant (den volání / den nahrání) vybral den volání, u prokliku detail + Zavolat znovu.
**Důsledek:** `lib/admin/cold/history.ts`, `components/admin/cold/{history-views,call-note}.tsx`, `loadColdLeadByCall`, `updateColdCallNote(Action)`, `?pohled=historie&den=&hovor=`, volací režim `?firma=`. Bez migrace. Upřesňuje R-179 (pohledy sekce).

### R-187 · Cold calling: nové výsledky hovoru, Zavolat jindy ručně, portfolio e-mailem (2026-12-08)
**Rozhodnutí:** volací režim má šest výsledků: Zavolat jindy (1), Warm call (2), Schůzka (3), Nezájem (4), Nemá cenu volat – web bez chyb (5), Nevolat (6). Nezvedl, Zavolat znovu a Špatné číslo tlačítko nemají; staré hovory a firmy s nimi zůstávají a fronta je dál zpracuje (Nedovoláno se vrací za dva pracovní dny). Zavolat jindy dá firmě stav `later` mimo frontu; Kryštof ji vrací sám v pohledu Zavolat jindy (jednu, nebo 10 nejdéle čekajících), vrácená firma dostane Zavolat znovu s termínem „teď" a přijde na řadu mezi domluvenými hovory. Warm call se ptá na den a čas (nebo Bez termínu) a řádek v Hovorech dostane příští akci Zavolat s tímto termínem, takže je i v kalendáři. Poslat portfolio (klávesa E, i v panelu firmy) je nepovinný e-mail ze šablony „děkuji za náš dnešní odpolední hovor kolem 14:30. Domluvili jsme se…" s odkazy na vizeon.cz a poslední práci; e-mail napsaný v okně se uloží k firmě a odejde na uložený.
**Proč:** zadání Kryštofa 2026-12-08: méně výsledků, co odpovídají praxi (web bez chyb nemá cenu obvolávat), Nezvedl nahradit odložením, které řídí sám, a po hovoru mít po ruce portfolio pro ty, kdo chtějí (přednost má schůzka).
**Důsledek:** migrace 172 (stavy `later`, `no_point`, výsledky tamtéž, `cold_leads.portfolio_sent_at`, retence a souhrn z 167 s novými seznamy). V číslech je Zavolat jindy nedovoláno (jako Nezvedl), Nemá cenu volat dovoláno; retence maže Nemá cenu volat po 12 měsících jako Nezájem, Zavolat jindy nemaže. Kód: `lib/admin/cold/{model,calls,later,portfolio,portfolio-mail}.ts`, `components/admin/cold/{call-mode,portfolio-dialog,later-return,views,lead-panel}.tsx`, akce v `app/cold-calling-actions.ts`. Bezpečnost: DECISIONS #083.

### R-188 · Přijatá nabídka sama vytvoří zakázku a koncept zálohy (2026-12-09)
**Rozhodnutí:** Klient na `/nabidka/<token>` vybere variantu a hned vznikne zakázka (stav Nová, D-NZ1) s cenou, kterou klient viděl (`sent_variants`, D-NZ2), názvem podle firmy, popisem „Web – varianta …" a rozsahem v poznámce (D-NZ3), s etapami ze šablony služby Web / E-shop (D-NZ4). K ní koncept zálohové faktury podle `deposit_percent` nabídky, výchozí 30 % (D-NZ5); pošle ho Kryštof jedním klepnutím, nic neodchází samo. Klient smí variantu změnit, dokud záloha neodešla a nic není zaplacené (D-NZ6). Chce-li správu, zakázka ji nese v poznámce, po Správě webů vznikne i web ve správě (D-NZ7). Na stránce nabídky věta „Děkujeme. Do 24 hodin vám pošleme zálohovou fakturu." (D-NZ8, NZ02).
**Proč:** Kryštof 2026-12-09 přijal všechna doporučení z `docs/admin/NABIDKA-ZAKAZKA-PLAN.md`. Řetěz nabídka → zakázka se lámal: přijetí jen poslalo zvonek a zakázka i záloha se zakládaly ručně, cena z nabídky do zakázky netekla.
**Důsledek:** migrace 174 (`projects.offer_proposal_id`, zdroj konceptu `offer_accepted`, dva unikátní indexy, trigger 142 navazuje zakázku na její nabídku), `lib/admin/offers/accept.ts`, `upsertOfferDepositDraft` v `lib/admin/invoice-drafts.ts`, `chooseVariant` v `lib/admin/offers/proposals.ts`, zvonek `offer_accepted_project`. Bezpečnost: DECISIONS #084. Upřesňuje R-155 (výběr dřív zamykala až zakázka).

### R-189 · Efektivita: deník a úkolníček v adminu, přepis fotky v předplatném (2026-12-09)
**Rozhodnutí:** Admin má v menu Osobní sekci **Efektivita**: večer se plánuje zítřek, přes den se úkoly odškrtávají, vše zůstává v archivu. (1) Z deníku se zapisují priority dne (1–3), úkoly, poznámky a postřehy a hodnocení dne (1–5, co se povedlo, co ne). (2) Vstupy: psaní řádkem v adminu, diktování (ZakazIQ Voice vkládá do pole), fotka stránky papírového deníku a večerní připomínka. (3) Fotku přepisuje **cloudová úloha Claude Code v předplatném** (vzor R-149), ne placené API; přepis dorazí za pár minut a zapíše se rovnou do plánu, nejisté řádky jsou označené a Zpět smaže celý přepis. (4) Nesplněné úkoly se **nepřesouvají samy**: večer je Kryštof pošle na zítřek (tlačítko, přetažení, „Všechno na zítra"); původní úkol zůstane v archivu dne jako přesunutý a nový nese počet přesunů. (5) Ranní e-mail deníku v **7:00**, samostatný (ne sloučený s ranním přehledem RP), připomínka ve **20:00**, jen když zítřek není naplánovaný. (6) Měření středně: % splnění, série dní, opakovaně přesouvané úkoly, týdenní souhrn v pondělí. (7) Odkaz na kontakt nebo zakázku jen jako návrh, potvrzuje se klepnutím; páruje server podle jmen, bez AI.
**Proč:** Kryštof 2026-12-09: „každý den večer napánujeme, co chceme zítra dosáhnout… každé ráno mi to udělá souhrn do e-mailu… z deníku vyfotím a on se to sem přepíše… vše se interaktivní formou zapisuje a archivuje". U ceny API (Sonnet ~0,4 Kč za stránku) zvolil předplatné. Nesplněné si chce přetahovat sám při plánování.
**Důsledek:** plán `docs/admin/EFEKTIVITA-PLAN.md` (EF01–EF04), migrace 175 (`diary_days`, `diary_items`, `diary_scans`, `admin_settings.diary_settings`), `lib/admin/diary/`, `app/diary-actions.ts`, `components/admin/diary/`, `/dashboard/efektivita`, karta na Dnes. Změna adminu na výslovné zadání.

### R-190 · Ranní přehled v 7:00 e-mailem a na Dnes (2026-12-10)
**Rozhodnutí:** Každý den včetně víkendu v 7:00 Praha přijde Kryštofovi e-mail „co dnes“ a tentýž přehled je nahoře na Dnes (D-RP1). Prázdný den = žádný e-mail. Sekce: schůzky dne, komu volat, nabídky bez reakce, peníze, požadavky klientů, včerejší cold calling. Horká nabídka = otevřená za posledních 48 h a bez výběru; bez reakce = odeslaná před 3 nebo 7 dny a bez výběru (D-RP2). Komu volat = horké nabídky + Hovory s příští akcí do dneška (zmeškané nejvýš 14 dní zpět) + cold calling Zavolat znovu (D-RP3). Vypínač v Profilu, výchozí zapnuto (D-RP7). Na Dnes se neopakuje, co Dnes má jinde.
**Proč:** Kryštof 2026-12-10 přijal doporučení D-RP1, 2, 3 a 7 z `docs/admin/RANNI-PREHLED-PLAN.md`. Ráno musel projít Dnes, Hovory, Cold calling, Nabídky a Faktury zvlášť; Hobby cron v 7:00 UTC je pozdě.
**Důsledek:** `lib/admin/briefing/`, `/api/cron/ranni-prehled` (Bearer `MORNING_BRIEF_SECRET` nebo `CRON_SECRET`), spouštěč pg_cron `zakaziq-ranni-prehled` (R-137), zábor dne v `cron_runs` (`morning-brief`), migrace 176 (`admin_settings.briefing`). Bezpečnost DECISIONS #085. D-RP4–6 (podklady ke schůzce) potvrdí Kryštof v RP02.

### R-191 · Podklady ke schůzce v panelu, na stránce a e-mailem hodinu předem (2026-12-10)
**Rozhodnutí:** Ke schůzce s kontaktem jsou podklady jako sbalená sekce v panelu schůzky a samostatná stránka `/dashboard/schuzky/[id]/podklady`, čitelná na telefonu a do tisku (D-RP4). E-mail s odkazem jde Kryštofovi 60 minut před schůzkou, jen schůzky s Meetem a kontaktem, s vypínačem v Profilu (D-RP5). „Na co se zeptat" skládají pravidla bez AI nad tím, co chybí nebo visí: faktura po splatnosti, nabídka neotevřená nebo bez výběru, chybí rozbor, rozpočet nebo web; k tomu otevřené body z minulé schůzky a otázky z hotového rozboru (D-RP6).
**Proč:** Kryštof 2026-12-10 přijal doporučení D-RP4–6 z `docs/admin/RANNI-PREHLED-PLAN.md`. Před schůzkou dnes prochází kartu kontaktu, Nabídky, Faktury a Voice zvlášť.
**Důsledek:** `lib/admin/meetings/prep{,-model,-email,-send}.ts`, migrace 177 (`calendar_events.prep_sent_for`, `prep_sent_at`; mimo `meeting_reminders`, ta je od 162 vázaná na hosta), odeslání v minutovém spouštěči připomínek, `admin_settings.briefing.prep`. Bezpečnost DECISIONS #086. Navazuje na R-190.

### R-192 · Cold calling: nejdřív Zvedl / Nezvedl, hovor = zvednutý, údaje oběma směry (2026-12-12)
**Rozhodnutí:** (1) Volací režim se u každé firmy nejdřív ptá **Zvedl / Nezvedl**. Nezvedl je hotový výsledek: firma se vrátí za 2 pracovní dny a do hovorů ani denního cíle se nepočítá. Teprve po Zvedl jsou výsledky Zavolat jindy, Warm call, Schůzka, Nezájem, Nemá cenu volat, Nevolat a Již domluvená schůzka. (2) **Hovor = někdo to zvedl.** Denní cíl, série, rekordy, milníky, graf, měsíce, úspěšnost (schůzky ze zvednutých) a „schůzka zhruba za N hovorů" se počítají jen ze zvednutých; všechna vytočení zůstávají jen pro dovolatelnost (Přehled: Vytočeno, Dovoláno). Nedovoláno = Nezvedl, Špatné číslo a staré Odloženo (`later` z R-187). (3) **Zavolat jindy** se ptá na termín (za hodinu, zítra v 9:00, za týden, vlastní); s termínem se firma vrátí do fronty sama, bez termínu čeká v Zavolat jindy, dokud ji Kryštof nevrátí. Hovor je Zavolat jindy = Rozjednané, nikdy Ne. (4) **Schůzka** má rychlý formulář přímo v kartě (den, čas, délka, e-mail), velký formulář až přes „Víc možností"; e-mail napsaný u schůzky se uloží k firmě, kontaktu i do Hovorů a řádek v Hovorech má Velký zájem. (5) **Údaje oběma směry:** oprava e-mailu nebo telefonu u firmy dorazí do kontaktu a Hovorů, oprava v kontaktu do firmy (pravidlo R-141: nová hodnota nahradí prázdnou nebo starou, jinou ručně zapsanou nechá; Nevolat se nemění, telefon jen když ho nemá jiná firma). Warm u firmy, která už řádek v Hovorech má, do něj dá termín a poznámku. (6) **Oprava výsledku** posledního hovoru srovná i stav firmy (Warm a Schůzka stav nemění); Zpět vrátí obojí. Výsledek nastavený v panelu firmy (Firmy, Historie) se zapisuje jako hovor přes `recordColdCallAction`, takže se počítá do čísel. (7) Nevolat jde v panelu firmy zrušit zpátky na Nová (s potvrzením). (8) Obor jde doplnit celému seznamu najednou v Importech (se Zpět), průvodce importem se na obor zeptá, když seznam nemá sloupec Obor. (9) Délka hovoru se měří od zobrazení firmy (Zavolat ji začne znovu), nad 30 minut se nezapíše. (10) Data: Nevolat z 8. 12. 2026 (první den znamenal „web v pořádku") se přepíše na Nemá cenu volat, pozdější Nevolat zůstává; schůzky z cold callingu dostanou v Hovorech Velký zájem (migrace 181; číslo 179 drží `admin/naklady-ai`, 180 připomínky faktur). Již domluvená schůzka zůstává, jak byla.
**Proč:** Kryštof 2026-12-12 po rozboru sekce („moc nefunguje, nezapisují se některé údaje"): data ukázala 0 poznámek a 1 délku ze 157 hovorů, 47 Nevolat z prvního dne, e-mail ze schůzky neuložený u firmy, schůzky v Hovorech jako Studený kontakt a údaje tekoucí jen jedním směrem. Ke čtyřem otázkám vybral: Nezvedl s termínem, Nevolat z 8. 12. na Nemá cenu volat, rychlou schůzku v kartě, Již domluvenou nechat. Přes druhé sezení doplnil: „když zaškrtnu zavolat jindy nebo nezvedl, tak ty tam dáš automaticky ne. Počítejme hovory pouze ty, které mi to zvednou… ty se mě nezeptáš — zvedl nezvedl".
**Důsledek:** `lib/admin/cold/{model,calls,handoff,manual,lists,portfolio,progress,metrics,insights,analysis-prompt}.ts`, `lib/admin/contact-sync.ts` (`propagateContact` → `cold_leads`), `lib/admin/meetings/entry.ts` (`coldMeeting`), `components/admin/cold/{call-mode,quick-meeting,call-outcome,list-industry,import-wizard,overview,history-views,views,today-card}.tsx`, `components/admin/cold/progress/`, akce v `app/cold-calling-actions.ts` (`callbackAt`, `restore`, obor seznamu). `ProgressDay`/`ColdScore` mají `calls` = zvednuté a `dials` = všechna vytočení. Migrace 181 (jen data). Panel firmy (výsledek hovoru, Zrušit Nevolat) dělá souběžné sezení na větvi `admin/cold-panel-vysledek` nad tímto kódem. Mění R-187 (Nezvedl je zpět, Zavolat jindy = Rozjednané) a R-184 (denní cíl ze zvednutých hovorů).

### R-194 · Připomínka splatnosti faktury den předem, automaticky (2026-12-12)
**Rozhodnutí:** Den před splatností dostane klient sám e-mail z krystof@vizeon.cz s fakturou v PDF. Výchozí zapnuto, vypínač a „Nepřipomínat" u jedné faktury v nové záložce Finance › Připomínky, tam i text připomínky (táž šablona s pěti proměnnými jako R-139). Jen platná nezaplacená faktura s částkou, která klientovi už odešla (nahraný archiv jen s uloženým PDF), na adresu faktury, jinak zakázky. Odchází dopoledne (denní cron 7:00 UTC); když tehdy neodejde, ještě v den splatnosti, po splatnosti nikdy. Nejvýš jednou na fakturu a splatnost, přerušené odeslání se samo neopakuje.
**Proč:** Kryštof 2026-12-12 chtěl ve Financích další složku, kde faktury klientům den před splatností připomínají samy. Detaily (výchozí zapnuto, PDF v příloze, jen odeslané faktury, druhý pokus v den splatnosti, denní cron místo minutového spouštěče) zvolil agent jako výchozí a Kryštof je může změnit.
**Důsledek:** migrace 180 (`invoice_reminders`, `invoices.reminders_off`, `admin_settings.invoice_reminders`), `lib/admin/invoice-reminders/`, `/api/cron/invoice-reminders` v `vercel.json` s Chromiem v `next.config.mjs`, zvonek `invoice_reminder_sent`/`invoice_reminder_failed`, vrácení z webhooku R-146. Poprvé jde klientovi e-mail bez kliknutí (výjimka z B10), DECISIONS #089. Upomínka po splatnosti se zatím nedělá.

### R-195 · Novinky pro klienty píše agent ke každé změně, zveřejní se samy po nasazení (2026-12-12)
**Rozhodnutí:** (1) Ke každé změně, kterou uvidí klient Workspace nebo klientského prostoru, napíše agent, který ji dělá (Claude Code, Codex), ve stejném commitu novinku `novinky/RRRR-MM-DD-nazev.md`: pro koho, štítek, nadpis a pár vět pro klienty podle `novinky/NAVOD.md`. Text vzniká v sezení na předplatném, žádné placené API. (2) Po nasazení na produkci se novinka sama zapíše do admin › Novinky a zveřejní: pro Workspace ve zvonku „Co je nového“, pro klientský prostor v Přehledu › Co je nového. Admin ji může upravit nebo skrýt, smazat ne (další nasazení by ji vrátilo). (3) E-mailem všem dál jen po kliknutí v adminu (R-052) a jen novinka pro Workspace. (4) Změny adminu novinku nedostávají. (5) Git hook `commit-msg` zastaví commit, který mění Workspace nebo prostor bez novinky pro dané publikum; změna, kterou klient nepozná, nese ve zprávě `[bez novinky]`.
**Proč:** Kryštof 2026-12-12 chtěl, aby oznámení o úpravách z Claude Code přibývala v Novinkách sama, a to pro Workspace i klientský prostor. Soubor s novinkou se nasadí spolu s kódem, takže ji klient neuvidí dřív, než změna běží, a bez fronty, klíče a externí služby. Text píše ten, kdo změnu zná, bez dalšího volání modelu (interní AI práce přes Claude Code v předplatném). Hook v gitu platí pro všechny agenty i ve worktree a obejít jde jen přes `--no-verify`, který AGENTS.md zakazuje. Zveřejnění bez ruční kontroly je přijaté: klientů je zatím málo a novinku jde skrýt jedním klikem.
**Důsledek:** migrace 182 (`product_news.audience`, `source_key`) a 183 (`portal.product_news`), `lib/novinky/{format,sync}.ts`, `lib/portal/product-news.ts`, `scripts/novinky-check.mjs`, `.githooks/commit-msg` (`git config core.hooksPath .githooks`, i v `scripts/codex-setup.sh`), `novinky/NAVOD.md`, pravidlo v `AGENTS.md` → Komunikace a protokol sezení, reference B3 „Admin nad Workspace“, DECISIONS #092. Upřesňuje R-052: novinky píše i agent a mají publikum.

### R-196 · Přepis schůzek přes gpt-4o-transcribe s kontextem, nahrávka sama u schůzky, shrnutí klientovi jedním kliknutím (2026-12-12)
**Rozhodnutí:** Promluvy schůzek ve Voice přepisuje OpenAI `gpt-4o-transcribe` s nápovědou: kdo spolu mluví (Kryštof a kontakt nebo hosté schůzky z kalendáře), název schůzky, slovník a posledních ~400 znaků rozhovoru. Záloha Groq `whisper-large-v3` jen se slovníkem; přepnout jde env `VOICE_MEETING_STT_PROVIDER`. Pojistka `context_echo` zahodí věty opsané z nápovědy. Po konci se nahrávka sama přiřadí ke schůzce s Meetem, která se s ní časem kryje nejvíc (±15 min, přednost stejný kontakt), a převezme její kontakt; starší nahrávky přiřadí tlačítko v Schůzkách › Proběhlé se Zpět. V panelu schůzky je Poslat shrnutí klientovi jedním kliknutím (e-mail s PDF hostům schůzky, bez hostů kontaktu), text přesně ze shrnutí. Shrnutí zná jména druhé strany a název schůzky.
**Proč:** Kryštof 2026-12-12: přepis schůzek není přesný, má být u konkrétní schůzky z kalendáře v Schůzkách a shrnutí má jít poslat odtud, ne jen z Macu. Test (plán Voice oddíl 12b): chybná slova 10,4 % (Groq turbo) → 5,2 % (`gpt-4o-transcribe` s kontextem); Whisper se s delší nápovědou zhoršuje. Dřívější doplnění vazby v migraci 162 bralo jen nahrávky se stejným kontaktem a začátkem do 15 min, většina zůstala bez schůzky.
**Důsledek:** `lib/admin/voice/{meeting-context,stt,meeting-turn,meeting-transcript,meetings,meeting-summary}.ts`, `lib/admin/meetings/{recordings,service}.ts`, `components/admin/meetings/{recording-send,meeting-panel,recording-meeting}.tsx`, bez migrace. Cena přepisu schůzek 0,36 USD za hodinu zvuku místo 0,04 (asi 8 Kč za hodinu schůzky). Diktování (D-V3) beze změny. Staré schůzky přepsat znovu nejde, Mac zvuk po odeslání maže. Bezpečnost DECISIONS #095 (při sloučení 2026-12-18 přečíslováno z #091, to drží noční záloha). Navazuje na R-151, R-169, R-170, R-177 (D-S7).

### R-197 · Kalendář rozlišuje osobní schůzku, online schůzku a telefonát; kolize jen mezi schůzkami (2026-12-13)
**Rozhodnutí:** Ruční termín v kalendáři adminu má druh: osobní schůzka, online schůzka, nebo telefonát („jen zavolat").
Okno „Přidat do kalendáře" je nabízí jako hlavní volbu, blokace a volno pro klienty jsou vedlejší. Kolize: schůzka × schůzka
ne (ani s blokací a konzultací z prostoru), schůzka × telefonát ano, telefonát × telefonát ano, bez omezení počtu. Starší
události bez druhu se počítají jako schůzka. Online schůzka je v kalendáři fialová i bez Meetu, telefonát má barvu hovorů
z Hovorů.
**Proč:** Kryštof si plánuje telefonáty i do času, kdy má schůzku, a víc telefonátů na stejnou hodinu (třeba z cold callingu);
hlídač z migrací 008/044/105 odmítal každý překryv. U schůzek je kolize skutečná, u telefonátu ne.
**Důsledek:** sloupec `calendar_events.appointment_type` (migrace 184) a hlídač `check_calendar_overlap` /
`check_consultation_overlap` telefonát nepočítá. Zrcadlený kontakt v Hovorech dostane stejný `next_action_type`. Mřížka týdne
a dne kreslí souběžné termíny vedle sebe. Volné termíny pro klienty (`consultation_free_slots`) se nemění, plánovaný telefonát
je dál zakryje. Popis: `docs/admin/AGENTS-ADMIN.md` → `calendar_events`. Rozšiřuje R-005 a R-140.

### R-198 · ZakazIQ Voice přesněji a bez ořezávání: plný Whisper, hlídání vynechaných slov, dozvuk (2026-12-14)
**Rozhodnutí:** Přepis diktátů i schůzek jede na Groq `whisper-large-v3` místo `-turbo` (mění D-V3 z R-150). Čištění smí
opravit zjevně špatně slyšené slovo podle smyslu věty a nesmí text zkracovat. Nová pojistka G7b vrátí přepis, když z výstupu
zmizí víc slov s významem než max(2, 10 % slov), a G7 bez samoopravy pustí nejvýš ubrání na 0,75× (do 12 slov 0,6×),
měkké výplně („prostě", „no") se do délky nepočítají. Mac nahrává po puštění Fn ještě 0,3 s a ve 48 kb/s místo 32.
**Proč:** Kryštof 2026-12-14: Voice je „hodně nepřesný a strohý". Turbo má osekaný dekodér a v češtině plete koncovky
a diakritiku; G7 dovolila modelu vyhodit polovinu slov (u krátkých tři čtvrtiny), takže prošel zkrácený text; Mac usekl
konec posledního slova a 32 kb/s ořezalo sykavky. Plný model stojí 0,111 USD za hodinu zvuku místo 0,04 (u diktátů haléře denně).
**Důsledek:** `DEFAULT_STT_MODEL.groq` v `lib/admin/voice/stt.ts` (přebije `VOICE_GROQ_STT_MODEL`), `checkCleanup`
v `lib/admin/voice/guards.ts` (kód `cleanup_dropped`), prompt v `lib/admin/voice/cleanup.ts`, `Recorder.tailSeconds`
a `stop(tail:)` v `voice-mac/`. Víc diktátů může skončit jako `raw` (přepis bez čištění), když model zkracuje — to je
záměr, ne chyba. Ověřit na skutečném hlase (plán, oddíl 12a).
### R-199 · Síť kontaktů: každá adresa u kontaktu, jedno hledání všude (2026-12-14)
**Rozhodnutí:** Kontakt si pamatuje každý e-mail a telefon, který u něj admin kdy viděl (`contact_addresses`), hlavní
údaje zůstávají v `contacts` (R-141). Kdekoli se v adminu píše člověk nebo e-mail, nabízí se našeptávač z celé sítě:
kontakty (i podle dřívější adresy, bez ohledu na diakritiku) a za nimi firmy z cold callingu a od AI asistenta, které
kontakt nemají. ⌘K hledá kontakty. Ruční zakázka a faktura bez zakázky se ke kontaktu připojí samy (vybraný, jinak podle
telefonu a e-mailu; jen jméno kontakt nezaloží).
**Proč:** Kryštof chce úplnou síť e-mailů a kontaktů, kterou systém doplňuje při každé změně a termínu, a vyhledávání
všude, kde se dá využít. Analýza (plán oddíl 1) ukázala, že zakázky a faktury se ke kontaktům nepřipojovaly, druhý e-mail
se zahazoval a ⌘K kontakty nehledal.
**Důsledek:** firmy z cold callingu a od AI asistenta se do Kontaktů hromadně nekopírují (R-141, R-179 a retence R-180
platí dál); kontakt z nich vznikne až výběrem a uložením. Neověřený vstup z webu (R-158) adresu nepamatuje. Výmaz na
žádost bere i dřívější adresy, kromě těch, které má i jiný kontakt. Migrace 185, plán `docs/admin/KONTAKTY-SIT-PLAN.md`.

### R-200 · Celá databáze z Neonu do Supabase (2026-12-17)
**Rozhodnutí:** všechna data, schéma (`public`, `ws`, `portal`), role `admin_app`, `ws_app`, `portal_app`, migrace i crony
přecházejí z Neonu do Supabase projektu `zakaziq` (eu-central-1), kde už je přihlášení (R-105, R-154) a pg_cron. Ovladač
`@neondatabase/serverless` nahrazuje `pg` (nová závislost) za jedním modulem `lib/pg/client.ts`; ostatní kód beze změny.
Neon zůstane po přesunu pár týdnů jako záloha, pak se smaže.
**Proč:** 2026-12-17 v 18:08 vyčerpal Neon Free limit 100 CU-hodin měsíčně (401 h aktivity × 0,25 CU) a celý ZakazIQ přestal
fungovat (HTTP 402). Příčina je minutová kontrola připomínek (R-137), která Neon nenechá usnout. Supabase Free hodiny běhu
nepočítá. Kryštof nechce platit Neon, chce mít vše na jednom místě.
**Důsledek:** připojení přes transakční pooler (6543) s ověřeným TLS proti kořenové CA Supabase; dump a obnova skriptem
`scripts/presun-do-supabase.mjs` v jedné transakci a porovnání přesných počtů. V Supabase nesmí na data dosáhnout role API
(`anon`, `authenticated`) ani přes `PUBLIC`; co měl v Neonu `PUBLIC`, dostanou výslovně naše tři role. Supabase Free má
strop 500 MB a nemá zálohy — potřeba vlastní denní export (Otevřené problémy). Nahrazuje R-002 a R-165 v části „Neon".
Postup: `docs/SUPABASE-DB-PLAN.md`.
### R-201 · Noční záloha databáze přes GitHub Actions v soukromém repu (2026-12-17)
**Rozhodnutí:** každou noc (01:23 UTC) workflow v soukromém repu `sobotkakrystof5-png/zakaziq-zalohy` udělá `pg_dump` rolí
`zaloha_ro` (schémata `public`, `ws`, `portal` celá, `auth` jen data), zkusí ji obnovit do dočasného Postgresu 17, zašifruje
ji veřejným klíčem `age` a uloží jako artefakt na 30 dní. Soukromý klíč je jen u Kryštofa (Klíčenka `zakaziq-zaloha-age-klic`
a správce hesel).
**Proč:** Supabase Free zálohy nedělá (R-200). Kryštof vybral GitHub Actions; repo ZakazIQ je veřejné a artefakty veřejného
repa si stáhne kdokoli s účtem na GitHubu, proto samostatné soukromé repo. Zdarma (asi 60 z 2 000 minut měsíčně, 30 × 3 MB).
**Důsledek:** role `zaloha_ro` má BYPASSRLS a `pg_read_all_data`, ale `default_transaction_read_only = on`; zakládá ji
a mění heslo `scripts/zaloha-create-role.mjs`. Záloha neobsahuje Storage, pg_cron, Vault ani nastavení Supabase. Selhání
hlásí GitHub e-mailem. Postup obnovy: README v repu záloh a `docs/SUPABASE-DB-PLAN.md` → Záloha. DECISIONS #091.

### R-202 · Náklady z přijatých dokladů: AI přečte, člověk uloží (2026-12-10)
*Na větvi vzniklo jako R-192; přečíslováno 2026-12-18 při sloučení, R-192 patří cold callingu. Komentář migrace 179 nese staré číslo.*
**Rozhodnutí:** V Nákladech jde nahrát PDF nebo fotku přijatého dokladu. AI přečte dodavatele, IČO, číslo dokladu, data, částku, měnu a variabilní symbol, doklad čeká v seznamu Ke kontrole a náklad vznikne až klepnutím na Uložit náklad (D-NA1). Model `vision`, při prázdném výstupu `smart`, denní strop `COSTS_AI_DAILY_LIMIT` 40 (D-NA2). Kategorie podle posledního nákladu téhož IČO, jinak návrh AI (D-NA3). Duplicita = IČO + číslo dokladu, nebo jméno + částka + datum, uložit jde jen vědomě (D-NA4). Soubory v bucketu `chat-prilohy` pod `naklady/` (D-NA5), drží se do konce 10. roku po vystavení (D-NA6, ověření s účetní `[DOPLNIT]`). Název a sídlo dodavatele z ARES mají přednost před AI (D-NA7). Měna se nepřepočítává (D-NA8).
**Proč:** Kryštof 2026-12-10 přijal návrhy D-NA1–D-NA8 z `docs/admin/NAKLADY-AI-PLAN.md`. Náklady se dnes přepisují ručně.
**Důsledek:** `lib/admin/cost-docs/`, `POST /api/costs/documents`, `app/cost-docs-actions.ts`, migrace 179 (`cost_documents`, `costs.document_id`, `supplier_ico`, `currency`), DECISIONS #087. Odchylky od plánu: jeden soubor na požadavek do 4 MB (Vercel pustí 4,5 MB, fotky se v prohlížeči zmenší), HEIC se uloží, ale AI ho nečte; ledger umí jen CZK a EUR, takže doklad v jiné měně uloží člověk v korunách z výpisu; přibylo „Patří k fixnímu nákladu" (přiloží doklad bez nového výdaje); Zpět 60 s místo 10 s; výdaj má datum vystavení dokladu; součty v Nákladech sčítají jen CZK.

### R-203 · Rezervace 30minutového hovoru z vizeon.cz z Volna pro klienty (2026-12-11)
*Na větvi vzniklo jako R-194; přečíslováno 2026-12-18 při sloučení, R-194 patří připomínkám splatnosti (bezpečnostní záznam #089 → #094).*
**Rozhodnutí:** nový web vizeon.cz má stejný rezervační kalendář jako prvotka.cz (R-183): hovor s Kryštofem přes Google Meet jen z Volna pro klienty, dva serverové endpointy pro zdroj `vizeon` (`GET /api/public/booking/vizeon/slots` a `POST /api/public/booking/vizeon`), klíč `VIZEON_API_KEY`. Hovor z VIZEONu trvá **30 minut**, Prvotka dál 60. Délka je podle zdroje na jednom místě (`BOOKING_MINUTES` v `lib/web-leads.ts`) a platí pro výpis začátků, ověření rezervace, událost v kalendáři i Meet. Původní `POST /api/public/booking` (starý vizeon.cz, termín bez ověření volna, událost 60 min) zůstává beze změny. Kontaktní formulář (`/api/public/<zdroj>-leads`) počítá limit na IP návštěvníka z `x-visitor-ip`, když ji web s platným podpisem pošle; bez ní jako dřív.
**Proč:** zadání Kryštofa 2026-12-11 přes koordinátora sezení nového webu VIZEON: „add VIZEON booking endpoints to ZakazIQ (copy of Prvotka), call length per source (VIZEON 30 min), and rate limit by visitor IP; on its own branch, deploy is up to him“. Formulář volá ZakazIQ ze serveru webu, takže limit na IP spojení by jednomu spammerovi dovolil zablokovat formulář všem.
**Důsledek:** routy `app/api/public/booking/vizeon/{route,slots/route}.ts`, `BOOKING_MINUTES` a `webLeadPostHandler` v `lib/web-leads.ts`, testy `vizeon-booking`, `booking-hours`, `vizeon-leads`. `lib/lead-origins.ts` beze změny (`LEAD_ORIGIN_KEYS.vizeon.booking` už byl `VIZEON_API_KEY`). Bez migrace a bez nové env. Začátky jsou jen na začátcích slotů Volna, pro VIZEON proto volno po 15 nebo 30 min (hodinový slot zabere celý i půlhodinový hovor). Bezpečnost: DECISIONS #094. Upřesňuje R-183 a R-136.

### R-204 · Rozbor schůzek ve Voice pravidly z přepisu, podrobný rozbor v Claude na předplatném (2026-12-12)
*Na větvi vzniklo jako R-195; přečíslováno 2026-12-18 při sloučení, R-195 patří novinkám z Claude Code.*
**Rozhodnutí:** Každá nahraná schůzka má v detailu (Schůzky › Proběhlé) kartu „Rozbor schůzky" a ZakazIQ Voice má záložku „Rozbor schůzek" se součty za 30 dní, 90 dní nebo rok. Čísla počítají pravidla z promluv, bez modelu: délka, čas řeči a ticho, podíl řeči vás a klienta, slova, tempo, úseky řeči a střídání, nejdelší řeč v kuse, otázky, vstupy do řeči, pauza před odpovědí, slovní vata, nejčastější slova, časová osa, otázky klienta a věty s částkou. Věty „Co z čísel plyne" skládají prahy (`INSIGHT`), ne normy zvenku. Podrobný rozbor (námitky, odpovědi, co příště jinak) dává tlačítko „Zkopírovat pro Claude": zadání s čísly a přepisem v rámci, které Kryštof vloží do Claude Code nebo chatu v předplatném.
**Proč:** Kryštof 2026-12-12 chtěl u schůzek ve Voice „ne jen transkript", ale statistiky slov, hlasů a délky a podrobnou analýzu. Rozbor pravidly je zdarma a hned; AI rozbor jde cestou předplatného jako u cold callingu (R-184), ne přes placené API.
**Důsledek:** `lib/admin/voice/meeting-analysis.ts` (výpočet, stejný základ jako přepis: `audibleTurns` bez ozvěny), `meeting-overview{,-load}.ts` (součty, jedna dávka, nejvýš 80 schůzek), `meeting-analysis-prompt.ts`, `components/admin/voice/{meeting-analysis,meetings-overview}.tsx`. Bez migrace: rozbor se počítá při načtení z promluv. `loadMeeting(…, { withAnalysis: true })` jen pro detail v adminu, API pro Mac rozbor nenese. Kdyby záložka zpomalila, uložit rozbor do `voice_meetings.analysis` (verze `ANALYSIS_VERSION`).

### R-205 · Smlouvy v adminu: generování podle Pravidel, AI chat, podpis SVG, archiv a povinnosti (2026-12-20)
**Rozhodnutí:** Admin dostane sekci Smlouvy (D-SM1–D-SM14 v `docs/admin/SMLOUVY-PLAN.md`): smlouva o dílo, správa webu a NDA, plus vlastní smlouva; vznik z nabídky, zakázky, kontaktu nebo samostatně. AI pracuje vždy ze stránky Pravidla, šablony, vzorů a dat zakázky, vyplňuje kolonky a upravuje články, chybějící údaj `[DOPLNIT]`. Úprava kolonkami, články a AI chatem s verzemi; podepsaná verze je neměnná, změna dodatkem; z ručních oprav návrhy pravidel. Kryštof podepisuje zaškrtnutím, server vloží jeho podpis (SVG z papíru) do PDF s otiskem a záznamem; klient v systému nepodepisuje, dostane PDF e-mailem a v prostoru. Archiv se stavy Koncept → Podepsaná → Platná → Skončila / Vypovězená / Nahrazená, import starých smluv (PDF, DOCX, TXT, fotka), export PDF, DOCX, MD, HTML, TXT. Povinnosti ze smluv navrhne AI, potvrdí Kryštof, připomínky v ranním přehledu a zvonku 7 a 1 den předem; klient vidí své smlouvy a povinnosti. AI přes Claude API s denním stropem. Nové závislosti `docx` a `mammoth` schválené pro export a import Wordu.
**Proč:** Kryštof 2026-12-20 v dialogu potvrdil otázky 1–10; chce smlouvy generovat, upravovat, podepisovat a hlídat na jednom místě místo psaní mimo systém. Claude API místo předplatného (R-149) kvůli odezvě chatu.
**Důsledek:** Plán `docs/admin/SMLOUVY-PLAN.md`, sezení SM01–SM07, větev `admin/smlouvy`, migrace od 188, podpis jen v DB (`signature_assets`), nový záznam DECISIONS v SM04. Hodnoty Pravidel nadiktuje Kryštof v SM01, do té doby se nevymýšlejí.

### R-206 · Reklamy: Meta jen ke čtení, měřítko je cena za klienta a tržby (2026-12-20)
**Rozhodnutí:** V adminu vznikne sekce Reklamy (skupina menu Marketing). Čte kampaně, sady reklam, reklamy a denní čísla z Mety přes Marketing API se systémovým uživatelem firmy Vizeon (D-R3) a spojuje je s CRM: lead → schůzka → klient → zaplacená faktura (D-R2). Aplikace v Metě nic nemění, stačí `ads_read`; změny dělá Kryštof v Ads Manageru a synchronizace je sama zapíše do deníku (D-R4). Doporučení AI se schvalují jen jako úkol k provedení (D-R7). Rozbor běží v předplatném: kontext ke zkopírování do Claude Code a týdenní cloudová úloha, která ho zapíše zpátky (D-R6). Model je od začátku pro víc účtů včetně klientských (D-R1). Nejdřív kód a rozhraní nad ukázkovým zdrojem dat, skutečná data v RK05 (D-R5).
**Proč:** Kryštof začíná s reklamami (v účtu jedna kampaň za 55 Kč) a chce je řídit a vyhodnocovat z adminu. Hodnota oproti Ads Manageru je cena za skutečného klienta a smyčka učení (deník, vyhodnocení, poznatky), ne kopie jeho ovládání. Ovládání z aplikace Kryštof v brainstormingu odmítl.
**Důsledek:** Plán a sezení RK01–RK07 v `docs/admin/REKLAMY-PLAN.md`. Kód jen v `app/dashboard/reklamy/`, `components/admin/ads/`, `lib/admin/ads/`; migrace 188 (tabulky `ads_*`, jen `admin_app`). Token Mety jen na serveru, kontext pro AI bez osobních údajů. Ukázková data označená `is_demo`, na produkci se nezapínají.


### R-193 · Ukázka po souhlasu, která nevznikla, jde postavit znovu jedním kliknutím (2026-12-10)
**Rozhodnutí:** U firmy od AI asistenta, která s ukázkou souhlasila, ale ukázka nevznikla (nedala e-mail, nebo stavba v Growth OS spadla), ukáže karta Ukázka hlášku a tlačítko **Postavit a poslat znovu**. Okno chce e-mail klienta (předvyplněný, odkaz na web firmy). Po kliknutí Growth OS projde celý postup znovu: web, nasazení, e-mail klientovi, zápis do D1 a zpátky do ZakazIQ. Bez e-mailu se tlačítko ukáže hned, s e-mailem po 75 minutách bez ukázky (stavba trvá nejdéle 60).
**Proč:** Kryštof 2026-12-10 u Top-System.cz: klient řekl „najděte si e-mail na internetu", stavba skončila na „Neplatný e-mail" a v adminu svítilo jen „Chce ukázku". Ruční oprava přes GitHub Actions trvala půl hodiny hledání.
**Důsledek:** `lib/admin/outreach-demo-rebuild{,-model}.ts`, `app/outreach-demo-rebuild-actions.ts`, `components/admin/ai-asistent/demo-rebuild.tsx`; v Growth OS `POST /api/zakaziq-rebuild` (D-167, `src/zakaziq-rebuild.mjs`), klíč a server stejné jako ukázka k nabídce (`GROWTH_OS_DEMO_URL`, `GROWTH_OS_DEMO_KEY`, R-160). Firma se hned přepne na „Ukázka se staví" (ZakazIQ i D1), e-mail se zapíše k firmě v D1 a ke kontaktu, když ho nemá (R-141). Bez migrace. Bezpečnost DECISIONS #088.

### R-207 · Nabídky a faktury podle Pravidel smluv: záloha 50 %, splatnost 7 dní, správa s hodinou úprav (2026-12-21)
**Rozhodnutí:** Nabídky, koncept zálohy po přijetí nabídky a výchozí faktury se řídí Pravidly smluv (SM01): záloha 50 % předem a 50 % po spuštění webu (dřív 30/70), výchozí splatnost faktur 7 dní (dřív 14, platí pro vystavení, koncepty i pravidelné faktury). Nabídka slibuje 3 kola připomínek a opravy chyb 14 dní po spuštění (dřív „úpravy, dokud nebudete spokojení“); správa za 999 Kč obsahuje hodinu úprav měsíčně a až 4 články (dřív „drobné úpravy průběžně a 2 články“); bez správy je web klienta po dokončení, práva k designu zůstávají VIZEONu.
**Proč:** Kryštof v dialogu o Pravidlech 2026-12-21 nadiktoval nové hodnoty a potvrdil („yes“), že se mají srovnat i nabídky a faktury, aby klient nedostal nabídku s 30 % a pak smlouvu s 50 %.
**Důsledek:** `DEFAULT_PRICING_RULES` v `lib/admin/offers/pricing.ts` (na produkci nejsou cenová pravidla uložená, takže platí hned; kdyby je Kryštof uložil v editoru, nese hodnoty editor), `DEFAULT_DEPOSIT_PERCENT` v `lib/admin/invoice-kinds.ts`, `DEFAULT_DUE_DAYS` v `lib/admin/invoice-issue-schema.ts` (+ `invoice-drafts.ts`, `recurring-manager.tsx`), texty stránky nabídky. Odeslané nabídky si drží svou zálohu (`offer_proposals.deposit_percent`). Výchozí `due_days` 14 v migraci 117 zůstává (kód hodnotu vždy posílá). Upravuje R-147, R-143 a R-188; web vizeon.cz (podmínky čl. 4 a 6, správa 480 Kč) se srovná v jeho repu.

### R-208 · Zprávy o schůzce přes WhatsApp připraví admin, odešle Kryštof ručně (2026-12-21)
**Rozhodnutí:** Pozvánka, připomínka den předem, „Začínáme", přesun a zrušení schůzky (i konzultace z prostoru) jdou klientovi i přes WhatsApp. Admin zprávu připraví a odkaz `wa.me` ji otevře ve WhatsAppu Kryštofa s číslem hosta. Odešle ji Kryštof sám ze svého čísla. Místa: panel schůzky („Napsat přes WhatsApp" u hosta s telefonem, volba zprávy a úprava textu), upozornění po přesunu a zrušení („Napsat klientovi přes WhatsApp"), řádek schůzky na Dnes do 36 h před začátkem („Připomenout"). Automatické e-maily a SMS (R-137) zůstávají beze změny.
**Proč:** Kryštof chtěl zprávy na číslo klienta přes WhatsApp, ale bez placení. Automatické posílání jde jen přes WhatsApp Business API, kde Meta účtuje každou zprávu (CZ utility zhruba 0,02 USD, od 2026-10-01 i v 24h okně). Neoficiální ovládání osobního WhatsAppu porušuje podmínky a hrozí zablokování čísla. Kryštof zvolil „připrav koncept, odešlu já".
**Důsledek:** `lib/admin/meetings/whatsapp.ts` (texty, výběr podle času, odkaz; jen https odkazy), `components/admin/meetings/whatsapp-compose.tsx`, `getMeetingPanel` vrací `attendanceUrls` (odkaz Potvrdit účast hosta), `components/ui/toast.tsx` umí `link`, `lib/admin-today-queries.ts` (`whatsappHref` u schůzky). Bez migrace a env; nic se neukládá, odeslání admin nevidí. SMS přes Odorik zůstávají vedle WhatsAppu (Kryštof 2026-12-21).
**Upřesněno:** R-209 (2026-12-21) — s nastaveným API se zpráva po schválení posílá přes WhatsApp Business API, ruční cesta zůstává jako záloha a pro upravený text.

### R-209 · Zprávy o schůzce přes WhatsApp Business API, odchází až po schválení v adminu (2026-12-21)
**Rozhodnutí:** Pozvánka, připomínka, „Začínáme", přesun a zrušení schůzky (i konzultace) jdou klientovi přes WhatsApp Business Platform (Cloud API) od Mety z čísla firmy. Admin zprávu připraví jako náhled a odejde až po kliknutí „Odeslat přes WhatsApp" (panel schůzky, potvrzení přesunu a zrušení, „Připomenout" na Dnes). Nic neodchází samo. Text je pět šablon schválených v Metě (kategorie Utility, čeština), mění se jen termín a odkazy; upravený text jde dál ručně přes `wa.me` (R-208). Odeslání se zapisuje do `whatsapp_messages` bez telefonu a textu. SMS přes Odorik a e-maily (R-137) zůstávají.
**Proč:** Kryštof chce, aby zpráva přišla klientovi přes WhatsApp na jeho číslo a on jen schválil hotový koncept („chci api, já odsouhlasím hned koncept pro odeslání"). Automaticky na cizí číslo to jinak než přes API nejde; Meta účtuje zprávu ze šablony (CZ Utility zhruba 0,02 USD). Šablony jsou podmínka Mety pro první zprávu mimo 24h okno.
**Důsledek:** `lib/admin/meetings/whatsapp.ts` (`WHATSAPP_TEMPLATES` = jediný zdroj textu; změna = i změna šablony v Metě), `lib/admin/whatsapp-api.ts`, `app/whatsapp-actions.ts`, migrace 191, env `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, DECISIONS #101, návod `docs/admin/WHATSAPP-API.md`. Bez env admin nabízí jen ruční cestu. Stavy doručení (webhook) zatím nejsou.

### R-210 · Správa webů: vlastní záznam webu, tarif hodina úprav a 4 články, platba měsíčně nebo ročně (2026-12-21)
**Rozhodnutí:** Web, o který se Kryštof stará, je vlastní záznam `managed_sites`, ne stav zakázky (D-SW1): patří vždy ke kontaktu, zakázka je volitelná. V menu Práce položka **Správa** mezi Zakázky a Dokončené, na kontaktu i zakázce karta Weby ve správě (D-SW2). Do správy se web dostane tlačítkem Převést do správy u zakázky (předvyplní adresu, klienta a název), ručně, nebo sám z přijaté nabídky se správou jako „Čeká na spuštění“ (D-SW3). Stavy čeká na spuštění, ve správě, pozastavená, ukončená (D-SW4). Pravidelná faktura (R-117) jde s webem: běží jen u webu ve správě, pozastavení a ukončení ji vypne (D-SW5). Deník prací (D-SW10) sčítá minuty úprav proti hodině v ceně a články kusem proti 4 v ceně (R-207); obojí jde u webu změnit. U webu se volí platba **měsíčně, nebo ročně předem**: roční pravidelná faktura (12 × měsíční cena) vzniká jednou za rok v měsíci, kdy správa začala. Retence: deník a zprávy jako zakázka (R-076), výmaz kontaktu smaže weby, deník i pravidelnou fakturu webu (D-SW12). Pro další sezení platí návrhy D-SW6–D-SW9 a D-SW11 z plánu beze změny: hlídání každých 15 min přes pg_cron, upozornění po 2 neúspěších, SMS nejvýš 1 na web a den; SSL přes TLS a doména přes RDAP denně; PageSpeed týdně s `PAGESPEED_API_KEY`; měsíční zpráva jen jako koncept, `/zprava/<token>` noindex a `/klient/sprava`; karta „Web běží“ v klientském prostoru v SW04.
**Proč:** Kryštof 2026-12-21 potvrdil plán SW („Ano, podle plánu“), tarif „Hodinu i články“, platbu „Volba u webu“ a rozsah „SW01–SW04 teď, nasazení zvlášť“.
**Důsledek:** Migrace 192 (`managed_sites`, `site_work_log`, `invoice_recurring.every_months` a `month_of_year`), `lib/admin/sites/{model,queries,service}.ts`, `app/sites-actions.ts`, `app/dashboard/sprava/`, `components/admin/sites/`, `prepareRecurringDrafts` umí roční interval. Adresa webu může chybět jen u webu, který čeká na spuštění. Nasazení, migrace na produkci a pg_cron až se souhlasem (SW05). Upravuje D-SW10 v plánu (dřív 2 články).

### R-211 · Hlídání webů ve správě: každých 15 minut, výpadek po 2 neúspěších, SSL a doména denně (2026-12-21)
**Rozhodnutí:** Dostupnost webů ve správě kontroluje každých 15 minut úloha pg_cron v Supabase přes `/api/cron/sprava-kontrola` (Vercel Hobby pustí cron jen denně). Výpadek se otevře až po 2 neúspěších po sobě; pak upozornění ve zvonku a SMS na `ADMIN_PHONE`, nejvýš 1 na web a pražský den, SMS jde u webu vypnout. Po obnovení se výpadek uzavře a zvonek řekne, jak dlouho trval (D-SW6). Jednou denně se čte konec certifikátu SSL přímo z TLS spojení a konec domény z RDAP (`.cz` z rdap.nic.cz, ostatní podle IANA bootstrap); 30 a 7 dní předem jedno upozornění na úroveň (D-SW7). Běží = 2xx nebo 3xx, přesměrování se nesleduje. Kontrola otevře jen veřejnou https adresu ověřenou strážcem `lib/project-media/url-guard.ts` a spojí se přímo s ověřenou IP. Kontroly se drží 13 měsíců.
**Proč:** Kryštof 2026-12-21 přijal výchozí návrhy D-SW6 a D-SW7 z plánu (R-210). Dvě kontroly po sobě odfiltrují jednorázové zakolísání, SSL a RDAP nic nestojí a nepotřebují novou službu.
**Důsledek:** Migrace 193 (`site_checks`, `site_incidents`, stavové sloupce v `managed_sites`), `lib/admin/sites/{checks,monitor}.ts`, `app/api/cron/sprava-kontrola/`, env `SITE_CHECKS_SECRET`, typy upozornění `site_down`, `site_up`, `site_expiry`, karta Hlídání v detailu webu, štítky ve výpisu, karta na Dnes. Registrace úlohy `zakaziq-sprava-kontrola` až v SW05 se souhlasem. DECISIONS #102.

### R-212 · PageSpeed u webů ve správě jednou týdně, grafy dostupnosti a poptávky z webu v detailu (2026-12-21)
**Rozhodnutí:** Weby ve správě měří Google PageSpeed Insights jednou týdně na telefonu i počítači (skóre výkonu, LCP, CLS, INP z dat návštěvníků) s klíčem `PAGESPEED_API_KEY` (D-SW8, navazuje na D-Z7). Měří hlídací běh z R-211, nejvýš jeden web za běh; nepovedené měření nechá předchozí čísla a zkusí se za den. Bez klíče se měření přeskočí bez chyby. Detail webu ukazuje dostupnost v % z kontrol za 30 a 90 dní (sloupec na pražský den), PageSpeed za 12 týdnů a poptávky z webu přes zakázku webu (KP17) — jen SVG, bez knihovny grafů.
**Proč:** Kryštof 2026-12-21 přijal výchozí návrh D-SW8 z plánu (R-210). Týdenní měření stačí na trend a vejde se do bezplatného limitu API; běh v hlídání nepotřebuje další cron.
**Důsledek:** `checkPageSpeed`, `parsePageSpeed` v `lib/admin/sites/checks.ts`, `measureOnePageSpeed` v `monitor.ts` (zábor přes `FOR UPDATE SKIP LOCKED`, `last_pagespeed` s `at`, `nextAt`, `failedAt`), `lib/admin/sites/charts.ts`, `components/admin/sites/charts.tsx`, `getSite` čte kontroly, historii a poptávky v témže kole. Bez nové migrace (sloupce a `site_checks` z 193). DECISIONS #103.


### R-213 · Měsíční zpráva o webu ve správě jako koncept, klient ji vidí odkazem i v prostoru (2026-12-22)
**Rozhodnutí:** 1. den v měsíci vznikne u každého aktivního webu ve správě koncept zprávy za minulý měsíc se zmrazenými čísly (dostupnost, výpadky, SSL a doména, rychlost, práce z deníku viditelná klientovi, čerpání tarifu, poptávky z webu). Nic neodchází samo: Kryštof doplní úvod a klepne Poslat (Zpět 15 s), nebo Poslat všechny připravené. Klient dostane osobní e-mail s odkazem `/zprava/<token>` (noindex, v databázi jen otisk, po ukončení správy 404); s klientským prostorem vidí stav webu a zprávy v `/klient/sprava` (D-SW9). Karta „Web běží" v prostoru patří ke Správě webů, web push z Z8 zůstává mimo (D-SW11).
**Proč:** Kryštof 2026-12-21 přijal výchozí návrhy D-SW9 a D-SW11 z plánu (R-210). Koncept drží pravidlo R-169, že klientovi nic neodejde bez klepnutí; odkaz funguje i u klienta bez prostoru.
**Důsledek:** migrace 194 (`site_reports`, druh `site_report_send` ve frontě odkladu, `portal.managed_sites_for`, `portal.site_reports_for`), `lib/admin/sites/{reports,report-model,report-token}.ts`, `app/zprava/[token]/`, `app/klient/sprava/`, `components/sites/site-report-view.tsx`. E-mail jde jako osobní dopis `sendPlainEmailWithId`, ne `sendBrandedEmail` z plánu. DECISIONS #104.

### R-214 · Tým: samostatný prostor pro lidi, kteří dělají weby pro VIZEON (2026-12-23)
**Rozhodnutí:** Vznikne prostor **ZakazIQ Tým** na `/tym` pro zaměstnance a spolupracovníky, oddělený od adminu i od `/klient`; v adminu přibude sekce **Tým**. Člověk z týmu vidí jen zakázky a klienty, které má na starost (pozvánka e-mailem od Kryštofa), včetně chatu a kontaktu klienta, ale ne peníze (cena, faktury, platby). Klientovi píše rovnou svým jménem, hotová práce ke schválení jde nejdřív Kryštofovi. Změny na webu popisuje sám (co, jak, kde), každý zápis se ukládá a Kryštof ho vidí ve svém přehledu a v sekci Tým. Úkoly zadává Kryštof s termínem, člověk je naplánuje a odevzdá s podklady, Kryštof schválí nebo vrátí. Hovory = hovory s klienty přidělených zakázek, ne prodej. Schůzky z vlastního Google účtu člověka. Na zakázce je vždy jen jeden člověk z týmu. Odměna bude procentem, teď se neřeší (D-T1–D-T9). Kryštof 2026-12-23 v TM01 potvrdil i D-T10–D-T16: druhý faktor povinně, odebrání zakázky nebo vypnutí platí hned, klient u zprávy vidí jméno, fotku a „VIZEON“ (telefon jen vyplněný člověkem), pro vlastní Meet účet @vizeon.cz, konzultace klienta u přidělené zakázky do volna člověka, úkoly i mimo zakázku, NDA přes Smlouvy před pozvánkou (systém jen připomene).
**Proč:** Kryštof 2026-12-23: chce lidi, kteří za něj dělají weby a mluví s klienty, a přitom hlídat, že všechno běží, jak má, aniž by mu sahali do adminu. Data klientů jsou citlivá, proto stejný model jako klientský prostor (R-073): vlastní role a přístup jen přes funkce s kontrolou přidělení.
**Důsledek:** plán `docs/admin/TYM-PLAN.md` (sezení TM01–TM10), schéma `team`, role `team_app` (jen funkce `team.*`, DECISIONS #105), env `DATABASE_URL_TEAM` a `TEAM_INVITE_PEPPER`, migrace od 195, `projects.team_member_id`, pisatel `team` v `portal.messages`, třetí publikum novinek. Upřesňuje R-001: admin zůstává pro jednoho člověka, tým má vlastní prostor.
**Upřesnění (2026-12-24, Kryštof „vše komplet“):** pozvánky, přesun a zrušení schůzky člověka z týmu posílá jen Google z jeho účtu, připomínky R-137 a potvrzení účasti R-174 se na ně nevztahují. Texty o týmu pro klienty schválené (`/klient/soukromi`, zásady na vizeon.cz). Údaje člověka, který odešel (jméno, e-mail, telefon, fotka), se anonymizují 3 roky po vypnutí jako u klientů (R-076, migrace 205); jména lidí se do textů pro klienty nepíšou.

### R-215 · Odběratelé newsletteru z vizeon.cz v adminu, rozesílka v Ecomailu (2026-12-24)
**Rozhodnutí:** Kdo na vizeon.cz potvrdí odběr newsletteru, zapíše se do ZakazIQ do vlastní tabulky `newsletter_subscribers`, ne do Kontaktů ani Hovorů. V menu Marketing je položka **Newsletter**: kdo odebírá, odkud přišel, komu jsme slíbili 20 minut hovoru (prvních 30 odběratelů) a vývoz pro Ecomail. ZakazIQ newsletter sám neposílá, rozesílá se z Ecomailu, až bude aspoň 50 lidí. Hovor se domlouvá běžným formulářem schůzky a jeho stav se čte z kalendáře. Odhlášení nechá doklad o souhlasu 3 roky, výmaz na žádost smaže všechno.
**Proč:** Kryštof 2026-12-24: „pojďme propojit zakaziq a toto a ten newsletter“; odběratele chce sbírat z webu a mít je v ZakazIQ. Odběratel ještě není kontakt, se kterým jednáme: kdyby se zapisoval do Kontaktů, míchal by se s klienty a obvoláváním a souhlas s newsletterem by vypadal jako souhlas s voláním.
**Důsledek:** migrace 207, `POST /api/public/vizeon-newsletter` s vlastním klíčem `VIZEON_NEWSLETTER_SECRET` (DECISIONS #113), `lib/admin/newsletter/`, `app/dashboard/newsletter/`, délka schůzky 20 minut. Kontakt vznikne až s domluveným hovorem. Popis v `docs/admin/AGENTS-ADMIN.md` › Newsletter.

### R-216 · E-mailové vlny z adminu s měřením až ke klientovi (2026-12-24)
**Rozhodnutí:** Marketing › **E-maily** posílá vlny lidem, se kterými už byl kontakt: firmy, které u AI asistenta chtěly ukázku, a e-maily z Hovorů podle zájmu. Posílá ZakazIQ přes Resend, nejvýš tolik denně, kolik má vlna nastaveno (výchozí 40), v pracovní dny 8–18. Navazující vlna jde jen těm, kdo neklikli, neodpověděli a nemají schůzku. Měří se doručení, kliknutí, odpovědi (označí se ručně), odhlášení, schůzky do 30 dní, noví klienti a tržby do 90 dní, rekordy (nejlepší a nejhorší vlna od 20 odeslaných) a dny v týdnu. Kdo odmítl v hovoru, je Nevolat nebo se odhlásil, nedostane nic. Cold calling a další skupiny přijdou na řadu později. Odběratelům newsletteru z webu píše Ecomail (R-215), ve vlnách skupinu nemají.
**Proč:** Kryštof 2026-12-24: chce analýzu, konverze, odpovědi, počty vln, další fáze a rekordy, začít lidmi od AI asistenta a z Hovorů. Na upozornění, že k obchodním e-mailům je podle zákona 480/2004 Sb. potřeba souhlas, odpověděl, že ho nepotřebuje a chce posílat automaticky.
**Změněno:** R-220 (2026-12-28), bez zapsaného souhlasu se neposílá.
**Důsledek:** migrace 208, `lib/admin/mailing/`, veřejné odkazy `/m/<token>`, DECISIONS #114. Souhlas se nikam nezapisuje jako udělený. Otevření e-mailu se záměrně neměří. Volitelná env `VIZEON_MAILING_FROM` pro zvláštní subdoménu. Popis v `docs/admin/AGENTS-ADMIN.md` › E-maily.

### R-217 · Newsletter se rozesílá z Ecomailu a všechna data se vracejí do ZakazIQ (2026-12-24)
**Rozhodnutí:** ZakazIQ se s Ecomailem propojí přímo přes API. Kdo odebírá, se rozhoduje v ZakazIQ a do Ecomailu se předává sám; v Ecomailu se jen píše a odesílá. Zpátky se vracejí rozesílky se statistikami a po lidech i otevření, kliknutí, odhlášení, spam a nedoručené e-maily. Odhlášení v Ecomailu odhlásí i tady. IP adresu, polohu a zařízení čtenáře nebereme. Záznamy o chování mažeme po 2 letech, u odhlášených po 30 dnech.
**Proč:** Kryštof 2026-12-24: „chci připojit jak ecomail se zakaziq a ecomail bude posílat veškerá data do zakaziq a veškeré analýzy“. Chce vidět, kdo má zájem, na jednom místě vedle hovorů a kontaktů.
**Důsledek:** migrace 209, env `ECOMAIL_API_KEY`, `lib/admin/newsletter/{ecomail,sync,sends,analytics}.ts`, `POST /api/public/ecomail/<token>`, DECISIONS #115. Upřesňuje R-215: ruční soubor pro Ecomail je už jen záloha. Souhlas a zásady na webu nově říkají, že vidíme otevření a kliknutí (verze souhlasu `2026-12-24-2`). E-mailové vlny z adminu (R-216, jiná větev) jsou něco jiného: ty jdou firmám z Hovorů, ne odběratelům newsletteru.

### R-219 · Warm Calls: seznamy ohřátých lidí s vlastním voláním a měřením (2026-12-28)
**Rozhodnutí:** Vedle cold callingu je sekce **Warm Calls** (Marketing) pro lidi, se kterými už Kryštof mluvil a chce jim zavolat znovu. Má libovolný počet vlastních pojmenovaných seznamů, člověk je nejvýš v jednom. Výsledek Warm call v cold callingu zapíše člověka do Hovorů i do Warm Calls (seznam jde vybrat hned). Volá se stejně: Zvedl / Nezvedl, Zavolat jindy, Schůzka, Nezájem, Nemá cenu volat, Nevolat, Již domluvená schůzka, vše se Zpět. Jméno, telefon a termín dalšího hovoru jsou jen v Hovorech, Warm Calls drží zařazení, stav a hovory. Uzavírající výsledek dá v Hovorech Ztracen a propíše se i do cold callingu. Přehled počítá stejnou matematikou jako cold calling a srovnává warm se studenými hovory.
**Proč:** Kryštof 2026-12-28: „chci, abysme vytvořili nějaký konkrétní seznam ohřátých hovorů, kde já přesně uvidím, kdy jsem s ním mluvil“, „uloží se jak do Hovorů, tak do Warm Calls“, stejná logika hovorů a „kompletní tracking a úspěšnost i u těch Warm Callů“. Jeden termín na jednom místě, aby se Hovory, kalendář a Warm Calls nerozešly.
**Důsledek:** migrace 213 (`warm_lists`, `warm_leads`, `warm_calls`, trigger na smazání řádku Hovorů, zdroj schůzky `warm`), `lib/admin/warm/`, `components/admin/warm/`, `app/dashboard/warm-calls/`. Denní cíl cold callingu (R-184) počítá dál jen studené hovory. Schůzka se do srovnání warm a cold počítá té sekci, ve které se domluvila. Bezpečnost: DECISIONS #117.

### R-220 · E-mailové vlny jen lidem se zapsaným souhlasem nebo klientům s výjimkou (2026-12-28)
**Rozhodnutí:** Vlna z Marketing › E-maily odejde jen na adresu, která má v ZakazIQ platný záznam: buď **souhlas** (na co jsme se ptali, co člověk odpověděl, kdy a kde), nebo **výjimku pro klienty** (má potvrzenou zakázku s cenou a při předání e-mailu mohl nabídky odmítnout; zapíše se jak). Zapisuje se tlačítkem „Souhlasí s e-maily" v Hovorech, na kartě kontaktu a v E-maily › Lidé. Kdo chtěl jen ukázku nebo s ním proběhl hovor, bez záznamu nic nedostane. Souhlas se nikomu nedoplňuje zpětně.
**Proč:** Kryštof se 2026-12-28 zeptal, jestli je posílání bez souhlasu legální, a po vysvětlení (zákon 480/2004 Sb., § 7: předchozí souhlas platí i pro firmy, musí jít doložit, výjimka jen pro zákazníky; pokuta až 10 mil. Kč) schválil evidenci souhlasů a omezení vln.
**Důsledek:** mění část R-216 „posílat i bez souhlasu". Migrace 214 `mailing_consents`, podmínka `permitted` v `lib/admin/mailing/people.ts` platí pro náhled, spuštění i kontrolu těsně před odesláním; bez migrace se neposílá nic. DECISIONS #118. Newsletteru (R-215, R-217) se netýká, ten má vlastní dvojí souhlas z webu.

### R-221 · Co klient dostane od VIZEONu, vypadá jako nový vizeon.cz (2026-12-28)
**Rozhodnutí:** nabídka, dotazník `/h`, účast na schůzce `/schuzka`, zpráva o webu `/zprava`, odhlášení `/m`, e-maily klientům z krystof@vizeon.cz a PDF (faktura s obchodním jménem VIZEON, předávací dokument, Co jsme si domluvili, smlouva) mají vzhled VIZEON podle `docs/vizeon/DESIGN.md`. Aplikace ZakazIQ (admin, Workspace, klientský prostor, Tým, portál, landing) zůstává v Dílkách, stejně jako PDF Shrnutí schůzky (R-167) a faktury zákazníků Workspace.
**Proč:** Kryštof spustil novou verzi vizeon.cz s novou značkou a chtěl, aby nabídky a všechno s tímhle vizuálem vypadaly stejně. Klient přichází z webu VIZEONu, ne z aplikace.
**Důsledek:** `[data-brand="vizeon"]` přepisuje tokeny Dílků, takže sdílené komponenty nemají druhou kopii. Logo je vždy soubor z `public/vizeon/`. Po změně podoby PDF se zvyšuje `PDF_LOOK` (ETag faktur). Texty, ceny ani sliby se nezměnily; rozdíly proti webu jsou v `docs/vizeon/KONTEXT.md` a rozhodne je Kryštof. Rozsah nad rámec nabídek určil agent, Kryštof ho potvrdí při převzetí.

### R-222 · Kontakty jde převést do Newsletteru, odebírat začnou se zapsaným souhlasem (2026-12-29)
**Rozhodnutí:** V Kontaktech, v Hovorech a u AI asistenta jde vybrat lidi a přidat je do Newsletteru. Kontakt se nikam nepřesouvá, je v Kontaktech i v Newsletteru. Kdo má zapsaný souhlas nebo výjimku pro klienty (R-220), odebírá hned; ostatní jsou v pohledu „Čekají na souhlas" a newsletter jim nechodí, dokud se souhlas nezapíše. Kdo odmítl, má zákaz nebo se odhlásil, toho převod vynechá.
**Proč:** Kryštof 2026-12-29 chtěl kontakty z Kontaktů a od asistenta převádět do Newsletteru a mít je na obou místech. Čekání na souhlas doplnil agent podle R-220 (den předtím schválené): newsletter je obchodní sdělení a hovor ani zájem o ukázku souhlas nejsou.
**Důsledek:** mění část R-215 „odběratel je jen ten, kdo se přihlásil na webu". Migrace 215 (`newsletter_contacts`, `newsletter_subscribers.mailing_consent_id`, trigger při zániku souhlasu), `lib/admin/newsletter/contacts.ts`, DECISIONS #121. Firma od AI asistenta převodem dostane kontakt v Kontaktech.

### R-223 · Upomínka k faktuře po splatnosti se posílá ručně z detailu (2027-01-01)
**Rozhodnutí:** Nezaplacená faktura má po splatnosti v detailu „Poslat upomínku". Před splatností a po zaplacení se neukazuje. Text je předvyplněný podle stavu faktury a další upomínka navazuje na předchozí; Kryštof ho může před odesláním upravit.
**Proč:** Kryštof 2027-01-01 chtěl k nezaplacené faktuře upomínkový e-mail, který se objeví, až splatnost skončí, a naváže na stav faktury. Ruční odeslání zvolil agent: platba mohla přijít a v adminu ještě nemusí být zapsaná.
**Důsledek:** doplňuje R-194 (připomínka den předem dál odchází sama a po splatnosti nikdy). Migrace 216, `lib/admin/invoice-reminders/overdue{,-store}.ts`, `docs/admin/AGENTS-ADMIN.md` → Upomínka po splatnosti.

### R-224 · Rychlost: Chromium v jedné funkci, jedno vykreslení po uložení, menu přednačítá až při najetí (2027-01-02)
**Rozhodnutí:** (1) Chromium (70 MB) veze jen `app/api/interni/chromium` s vlastním `maxDuration = 90`; ostatní kód ho volá přes `lib/chromium/remote.ts`. (2) Po server action, která volá `revalidatePath`, se nevolá `router.refresh()`. (3) Menu adminu přednačítá stránku až při najetí, dotyku nebo focusu. (4) Těžká okna (asistent, událost v kalendáři, panel a formulář schůzky, e-mail z Hovorů) se stahují až při otevření. (5) Minutový cron udržuje vzhůru i funkci se stránkami. (6) Skill `ponytail` je v repu jen jako textová pravidla (čtyři skilly), bez pluginu a jeho hooků.
**Proč:** Kryštof 2027-01-01: aplikace je strašně pomalá a seká se. Měření na produkci: zahřátý server odpovídal za 0,16 s (p75), uspaný za 1,7 s, a Chromium se přes sdílené importy a slučování funkcí na Vercelu dostalo do každé stránky (77 MB místo 7 MB). Databáze v pořádku, dotazy většinou pod 1 ms.
**Důsledek:** mění R-094: `next/dynamic` v adminu **smí** být u okna, které se při načtení nevykresluje (`ssr: false`), když to změřeně zmenší stránku. Kalendář 338 → 279 kB, Dnes 343 → 283, Hovory 370 → 349 (gzip). Hlídá `lib/chromium/__tests__/`. DECISIONS #122. Plugin ponytail se neinstaloval, protože spouští vlastní hooky v každém sezení.
