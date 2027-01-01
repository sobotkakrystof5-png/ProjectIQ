# ZakazIQ — podrobná pravidla a technický přehled

> **Pravidla a technická fakta pro všechny agenty v repu** — Claude Code, Cursor, Codex, Copilot i lidi. Co projekt je, z čeho se skládá a jaká pravidla platí.
>
> **Než začneš pracovat:** přečti [`memory/index.md`](../memory/index.md) → [`memory/memory.md`](../memory/memory.md) (aktuální stav, rozhodnutí, otevřené problémy) a dodržuj [`memory/pravidla.md`](../memory/pravidla.md) — včetně povinnosti zapsat každou dokončenou změnu do changelogu v `memory/memory.md`.
>
> Společné chování a proces pro Codex i ostatní agenty jsou níže. [`CLAUDE.md`](../CLAUDE.md) přidává automatické importy pro Claude Code. **Když se pravidla v těchto dvou souborech rozcházejí, platí `AGENTS.md` a rozpor oprav.** Stav práce a historie sem nepatří.

> Závazná referenční část [AGENTS.md](../AGENTS.md); čti podle oblasti úlohy. Obsah původního dokumentu je zachován, číslování A/B1–B13 zůstává. Stručný vstup a pravidla čtení jsou v kořeni repa (R-047).

## Komunikace a protokol sezení

Kryštof píše česky, rychle a často s překlepy. Vyber smysl zadání, nedoptávej se na pravopis. Odpovídej česky, stručně a věcně; česky piš i nové komentáře v kódu, commity a paměť. Na začátku jednou větou řekni, co uděláš. Během delší práce informuj o podstatných zjištěních. Na konci uveď výsledek, ověření a případné kroky pro Kryštofa.

**Začátek:**
1. Přečti celý kořenový `AGENTS.md` a `memory/index.md`, `memory/memory.md`, `memory/pravidla.md`; tuto referenci čti podle dotčené oblasti. Codex nepovažuje `@soubor` v `CLAUDE.md` za automatický import; paměť musí otevřít výslovně.
2. Zkontroluj aktuální větev a `git status --short`. Navazuj na rozpracované; cizí změny nepřepisuj, nestaguj ani nevracej. Workspace patří na větev `workspace`; v samostatném worktree použij pracovní větev odvozenou z `workspace`.
3. Přečti plán dotčené oblasti podle indexu. Rozsah Workspace určuje `docs/workspace/PLAN.md`, rozhodnutí v paměti mají přednost. Nezaměňuj pracovní kopie plánů v `new - area of zakaziq/` za zdroj pravdy.
4. Načti skilly uvedené v zadání a skilly příslušné oblasti. Před bezpečnostní změnou čti `.claude/security/STATE.md` a relevantní rozhodnutí (B13).

**Během práce:**
- Před úpravou čti dotčený kód. Zadání proveď až do ověřeného výsledku; běžné vratné kroky v jeho rozsahu nevyžadují nové schválení.
- Nové produktové rozhodnutí mimo zadání, změnu záměrného rozhodnutí v paměti, destruktivní operaci nebo nasazení nejdřív předlož Kryštofovi. Už udělený souhlas platí dál.
- Migrace jsou nové a idempotentní. Spuštění proti skutečné DB, seed a změny externích služeb vyžadují výslovné zadání nebo předchozí souhlas; příprava SQL a ověření v PGlite jsou běžná součást práce.
- Před commitem větší změny proveď kontroly B12. Když běží `next dev`, použij `npm run build:check` (od Next 16 je to obyčejný build v repu, dev má vlastní `.next/dev`). `npm run lint` není nastavený (Next 16 `next lint` odstranil); pro typy používej `npx tsc --noEmit`.
- Výsledek ověření hlas přesně: spuštěné kontroly, skutečné chyby a co nebylo ověřeno. Chybějící přístup nenahrazuj vymyšlenými výsledky.

**Konec každé dokončené změny:**
1. Zapiš changelog do `memory/memory.md` podle pravidel paměti; aktualizuj stav, rozhodnutí a otevřené problémy jen tam, kde se změnily.
2. Aktualizuj popis změněných technických faktů v `AGENTS.md`; nový dokument přidej do `memory/index.md`.
3. Změny skillů a bezpečnostní paměti synchronizuj příkazem níže a ověř shodu. Paměť patří do stejného commitu jako změna; commituj pouze vlastní soubory podle sekce Git.

## Codex — projektové prostředí

Konfigurace a postup: [`docs/CODEX.md`](../docs/CODEX.md). `.codex/config.toml` ponechává limit instrukcí 96 KiB jako rezervu. Kořenový `AGENTS.md` je stručný; před úpravou čti příslušnou část této závazné reference, včetně B13 při bezpečnostní práci.

| Co | Kde / příkaz |
|---|---|
| Příprava nového worktree | `bash scripts/codex-setup.sh` (Node.js 24+, `npm ci`, žádné migrace ani kopírování klíčů) |
| Akce lokálního prostředí | `.codex/environments/environment.toml` — vývoj na portu 3001, testy, typy, izolovaný build, kontrola kontextu |
| Projektové skilly pro Codex | `.agents/skills/`; Claude Code používá identický obsah v `.claude/skills/` |
| Globální skilly pro Codex | `~/.agents/skills/` — nejsou součást repa ani automaticky přenositelné na jiný počítač |
| Bezpečnostní paměť pro Codex | `.agents/security/` — identická kopie společného zdroje `.claude/security/` |
| Synchronizace kontextu | `node scripts/sync-agent-context.mjs --write`; kontrola `node scripts/sync-agent-context.mjs --check` |

Zdroj pro synchronizaci je `.claude/skills/` a `.claude/security/`; měň je a pak synchronizuj do `.agents/`. Záznamy mají jednu historii pro oba nástroje. Kopie se neupravují nezávisle (R-046). Znění skillů zůstává identické i tam, kde zmiňuje Claude Code; použij jeho postup s dostupnými nástroji Codexu. Nedostupný nástroj nebo konektor neznamená, že akce proběhla.

V novém worktree nejsou ignorované `.env.local` ani `node_modules`. Používej jeho vlastní závislosti a build; klíče a připojení nastav jen pro potřebnou práci podle `.env.example` a `docs/workspace/SETUP.md`. Testy Workspace používají PGlite, nepotřebují produkční DB. Nezastavuj server jiné aplikace kvůli obsazenému portu; vyber jiný volný port a ověř návratové URL přihlášení a plateb.

Projektové skilly:

| Skill | Kdy |
|---|---|
| `zakaziq-design-dilky` | jakákoli UI práce mimo admin konzoli |
| `zakaziq-workspace-backend` | DB, migrace, server actions, API, přihlášení (Supabase), Stripe, příjem poptávek |
| `zakaziq-ux-texty-cs` | každý text aplikace, který uvidí uživatel nebo zákazník |
| `zakaziq-memory` | navázání na stav projektu a zápis dokončené práce |

Bezpečnostní skilly viz B13. Vedle projektových jsou k ruce **řemeslné skilly třetích stran**: `impeccable` (4.8.2) a `ponytail` jsou v repu a synchronizují se do `.agents/`, ostatní jsou uživatelské v `~/.claude/skills/` a `~/.agents/skills/`, **nejsou součástí repa** a na jiný počítač ani do worktree se nepřenesou — dostupnost vždy ověř (R-080).

| Oblast | Skilly | Kdy |
|---|---|---|
| Vzhled a kvalita UI | `impeccable` (v repu), `design-taste-frontend` (tasteskill 2.5.1), `web-design-guidelines`, `frontend-a11y`, `frontend-design` | kompozice, hierarchie, hustota, kontrast, přístupnost; `impeccable detect <cesta\|URL>` a `design-taste-frontend/scripts/gate.mjs` kontrolují postavenou stránku v prohlížeči na 1440/390/320 px |
| Pohyb | `animate`, `review-animations`, `choreograph`, `animation-performance`, `gestures` | nová animace, revize pohybu, sladění více prvků, zadrhávání, tažení a swipe (kalendář, panely, toasty) |
| Telefon a odolnost UI | `mobile-native`, `break-ui`, `ask-sonner` | PWA a chování na telefonu, zátěž nejhoršími daty (dlouhá jména, prázdné stavy), toasty |
| Kód a výkon | `react-best-practices`, `composition-patterns`, `typescript-patterns`, `nextjs-turbopack`, `emil-design-eng` | server components a data, návrh rozhraní komponent, typy, Turbopack, drobnosti dojmu |
| Jednoduchost kódu | `ponytail`, `ponytail-review`, `ponytail-audit`, `ponytail-debt` (v repu, R-224) | nejmenší změna, která úlohu opravdu vyřeší; revize diffu a repa na zbytečnosti. Neruší testy, bezpečnost, přístupnost ani zápis do paměti |
| Data a testy | `database-migrations`, `e2e-testing` | technika bezpečné migrace, vzory Playwrightu |
| Provoz a proces | `vercel-optimize`, `grill-me` (volá `grilling`), `session-handoff` | náklady a výkon nasazeného projektu, výslech plánu po kolech, předání sezení |
| Marketing a SEO | `web-project-brief`, `humanize-text-cs`, `seo` + `seo-quality-principles` | brief webu, polidštění českého textu, SEO landing page (R-022, R-055) |

Žádný z nich nepřebíjí pravidla projektu. Platí nad nimi:

- **Vzhled:** jediný platný systém je Dílky (B8, `DESIGN.md`, R-021, R-067, R-068, R-078). Nepřebírej cizí palety, kit, gradienty, serifovou kurzívu v nadpisech landing page ani štítky verzálkami.
- **Texty:** česky podle `zakaziq-ux-texty-cs`, marketing a e-maily přes `humanize-text-cs`. Anglické kontroly copy (`copy-lint.mjs` v tasteskill, `writing-guidelines`) na české texty neplatí.
- **Hranice repa:** ani návrh z těchto skillů nesmí měnit admin konzoli bez výslovného zadání; převzatý vzor kopíruj do `lib/ws/` nebo `components/ws/`.
- **Migrace:** `database-migrations` je jen technika. Závazné je nové sekvenční idempotentní číslo (B3), žádné ORM, skutečná migrace jen se souhlasem.
- **Testy:** `e2e-testing` předpokládá Playwright, který v projektu není. Nová závislost potřebuje rozhodnutí v paměti; do té doby platí Vitest a PGlite (B12, R-036).
- **Provoz:** `vercel-optimize` smí metriky jen číst. Změna projektu, regionu nebo plánu a jakýkoli deploy jen se souhlasem (B12, R-058 D-6).
- **Rozhodnutí a commity:** výsledek `grill-me` zapiš jako `R-xxx` do `memory/memory.md`, ne do `docs/adr/`. Commity zůstávají `ws/oblast: co a proč`, respektive `feat:`/`fix:` v adminu.
- **Bezpečnost:** B13 a `.claude/security/` mají přednost. CSP neoslabuj kvůli animaci, fontu ani skriptu třetí strany; `design-taste-frontend` má Stop hook odstraněný, gate se pouští ručně.

Soubor má dvě části: **[A — Admin konzole](#část-a--admin-konzole)** (běžící osobní systém, popis kódu) a **[B — ZakazIQ Workspace](#část-b--zakaziq-workspace)** (SaaS ve výstavbě, pravidla pro nový kód). Společné jsou hranice v repu níže a sekce na konci (git, paměť, nikdy).

---

## Hranice v repu

Jedna Next.js aplikace, tři části: **admin konzole** (Supabase Auth + TOTP, jeden admin, R-105), **ZakazIQ Workspace** (Supabase Auth, firmy, R-154) a **landing page** (veřejná).

| Oblast | Složky | Pravidlo |
|---|---|---|
| Admin konzole | `app/dashboard`, `app/(auth)`, `app/p`, `app/h`, `app/api/*` mimo `public/v1`, `ws`, `stripe`, `app/*-actions.ts`, `components/*.tsx` (kořen), `lib/*.ts` (kořen) | **neměnit**. Výjimky jen s výslovným souhlasem v zadání sezení — celý admin se modernizuje v sezeních AD00–AD18 (R-082). Sekce `/alteno` zanikla v AD02, `app/hub` v AD03. |
| Landing page | `app/(marketing)/`, `components/marketing/`, `app/robots.ts`, `app/sitemap.ts` | nová (`app/page.tsx` smazán, R-034). SEO (S05, R-055): `components/marketing/seo.ts` (adresa webu, metadata, JSON-LD), OG obrázek `app/(marketing)/opengraph-image.tsx` + písma `_og/`, ikony `icon.svg`/`apple-icon.png` (Next jim v route group přidá koncovku, pro schéma je `public/zakaziq-logo.png`), noindex hlavičkou `X-Robots-Tag` v `next.config.mjs`. Nová veřejná stránka = canonical + řádek v `app/sitemap.ts` |
| Workspace | `app/w/`, `components/ws/`, `lib/ws/` | nová |
| Veřejné části Workspace | `app/r/` (objednávací stránka `/r/[slug]`), `app/embed/` (widget `/embed/[slug].js`), `app/z/` (klientský portál `/z/[token]`) | nové (R-016) |
| API Workspace | `app/api/ws/`, `app/api/public/v1/`, `app/api/stripe/` | nové |
| UI kit | `components/ui/` (shadcn/ui, tokeny Dílky) | nový, admin ho nepoužívá |
| DB | `migrations/064_*.sql` a dál | jen nové migrace, staré se nemění |
| Bezpečnost (celé repo) | `proxy.ts`, `next.config.mjs` (hlavičky), `lib/security/`, `public/.well-known/`, `.github/workflows/security.yml`, `.claude/security/`, `.agents/security/` | mění se jen spolu se zápisem do `.claude/security/` a synchronizací do `.agents/security/` (B13) |

Co se z adminu přebírá (příjem poptávek, časové helpery, faktury, daně, e-maily, portál), se **zkopíruje** do `lib/ws/` a tam zobecní. Původní soubor zůstává netknutý.

---

# Část A — Admin konzole

> Kryštofův osobní produkční systém (VIZEON, ALTENO, Hub, klientský portál). **Úplný popis kódu adminu je v [`docs/admin/AGENTS-ADMIN.md`](../docs/admin/AGENTS-ADMIN.md)** — tech stack, databázový model a katalog tabulek, struktura aplikace, server actions, routy, API, crony, stránky, stavy zakázky, e-maily, bezpečnost, UX pravidla a poznámky pro AI. Přečti ho před jakoukoli změnou adminu (R-042). Tady zůstávají jen příkazy a env proměnné, které platí pro celé repo.

Admin v kostce: Next.js 16 App Router, Postgres v Supabase (R-200) přes `sql` tag z `lib/db.ts` (ovladač `pg` v `lib/pg/client.ts`, bez ORM), Supabase Auth (e-mail, heslo, TOTP; R-105) s jedním adminem, e-maily přes Resend z vizeon.cz (`sendVizeonMail` z `lib/admin/vizeon-mail.ts`, volá ho `lib/email.ts`; R-116; Gmail SMTP jen záloha), Vercel Hobby (crony max 1× denně). Neon vrací `date`/`timestamptz` jako `Date`, ne string. Částky v CZK a EUR se nikdy nesčítají.

### Příkazy

```bash
npm run dev      # lokální vývoj (http://localhost:3000)
npm run build    # produkční build — musí projít před commitem větší změny
npm run build:check   # build při běžícím `next dev` (Next 16: dev má `.next/dev`, build ho nepřepíše)
npm test         # vitest run
npm run lint     # není nastavený (Next 16 `next lint` odstranil), kontrolu dělá tsc
node scripts/apply-migration.js 063_project_notes_meeting_log.sql   # aplikace migrace na DATABASE_URL_OWNER (jinak DATABASE_URL) z .env.local; s admin_app odmítne běžet
                                 # eviduje se v public.schema_migrations (soubor, čas, hash); už aplikovanou přeskočí
                                 # --dry jen vypíše, --znovu pustí i evidovanou, vždy vypíše host DB
                                 # produkce: DATABASE_URL_OWNER="$(security find-generic-password -a zakaziq -s zakaziq-db-owner-url -w)" před příkazem (Klíčenka, od 2026-12-23)
node scripts/apply-migration.js scripts/admin-base-schema.sql   # čistá DB: projects, client_messages, progress_updates (migrace 001+ je nezakládají)
node scripts/apply-migration.js --env .env.production.local 100_uklid_skola_sport_plany.sql   # proti produkci
                                 # produkční připojení: vercel env pull .env.production.local --environment=production
node scripts/admin-seed.mjs --ano   # admin: ukázková data (--smazat --ano je smaže, bez --ano jen vypíše)
                                 # zastaví se, když v DB leží skutečné řádky (přebití --i-s-daty)
node scripts/bundle-stats.mjs --server http://localhost:3000 --cookie "<session>"   # kolik JS stáhne prohlížeč na trase
node scripts/ws-create-role.js   # Workspace: role ws_app + práva + DATABASE_URL_WS do .env.local (docs/workspace/SETUP.md)
node scripts/ws-seed.mjs <slug> --ano   # Workspace: ukázková data pro obrazovku Dnes (--smazat --ano je smaže)
```

### Env proměnné

Kompletní a komentovaný seznam je v **`.env.example`** — to je zdroj pravdy, udržuj ho v sync. Přehled:

| Skupina | Proměnné |
|---------|----------|
| DB + auth | `DATABASE_URL` (od SP05 role `admin_app` bez DDL a BYPASSRLS, DECISIONS #064; zakládá `scripts/admin-create-role.js`), `DATABASE_URL_OWNER` (vlastník tabulek jen pro migrace a tvorbu rolí, nikdy ve Vercelu), `NEXTAUTH_URL` (už jen záložní adresa pro odkazy), `NEXT_PUBLIC_APP_URL`, `ADMIN_EMAIL`, `ADMIN_USER_ID` (nepovinné, připne admina na id účtu, R-107), `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_AUTH_HOOK_SECRET` (R-105, R-107), `SUPABASE_SERVICE_ROLE_KEY` (jen server, přílohy chatu v bucketu `chat-prilohy`, KP15) |
| Workspace DB | `DATABASE_URL_WS` (role `ws_app`, jen schéma `ws`, pod RLS — čte `lib/ws/db.ts`; zakládá `scripts/ws-create-role.js`) |
| Workspace přihlášení | Stejné jako admin a klientský prostor: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_AUTH_HOOK_SECRET` (hook registrace), `SUPABASE_SERVICE_ROLE_KEY` (jen server: úklid přístupů po zrušení účtu), `PORTAL_INVITE_PEPPER` (HMAC pozvánek a povolení k registraci). Proměnné `CLERK_*` se od R-154 nepoužívají |
| Workspace klíče webů | `WS_KEY_PEPPER` (min. 32 znaků, jen server) — pepř pro HMAC tajných klíčů napojení, hash klíčů rate limitu a (odvozeným klíčem) podpis odkazů v e-mailech. Bez něj tajné klíče nejde vytvořit ani ověřit (API 503) a e-maily s odkazy nevzniknou. Změna zneplatní klíče i odeslané odkazy |
| Workspace e-maily | `WS_EMAIL_FROM` (adresa na doméně ověřené v Resendu, např. `rezervace@zakaziq.cz`; bez ní fronta nic neodešle), `RESEND_API_KEY` (sdílený s adminem), `RESEND_WEBHOOK_SECRET` (`/api/resend/webhook`, bez něj 503), `CRON_SECRET` (`/api/cron/ws-email`, `/api/cron/ws-gdpr`) |
| Workspace platby | `STRIPE_SECRET_KEY` (omezený `rk_…`, jen server), `STRIPE_WEBHOOK_SECRET` (`/api/stripe/webhook`, bez něj 503), `STRIPE_PRICE_MONTHLY` (cena 249 Kč), `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (zatím nepoužitý). Postup `docs/workspace/SETUP.md` → Stripe |
| Emaily | `VIZEON_RESEND_API_KEY` (veškerá pošta adminu přes Resend, R-116; Gmail záloha odešla 2026-12-01, R-171), `VIZEON_ADMIN_EMAIL`; `RESEND_API_KEY` (jen waitlist launch emaily ve Startupu) |
| Konzultace | `ADMIN_PHONE`, `GOOGLE_MEET_LINK`, `TEAMS_MEETING_LINK` |
| Veřejná API | `VIZEON_API_KEY` (i rezervace 30min hovoru z vizeon.cz, R-203), `ALTENO_API_KEY`, `PRVOTKA_API_KEY` (rezervace hovoru z prvotka.cz, R-183), `ALTENO_LEAD_WEBHOOK_SECRET`, `VIZEON_NEWSLETTER_SECRET` (odběratelé newsletteru z vizeon.cz, R-215), `ECOMAIL_API_KEY` (rozesílka newsletteru, R-217), `N8N_API_KEY`, `VIZEON_AGENT_API_KEY`, `GROWTH_OS_API_KEY`, `INVOICES_API_KEY`, `COSTS_API_KEY` (doklady k nákladům z e-mailu přes n8n, R-202); schůzky s Meet (R-112): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY`, `VIZEON_RESEND_API_KEY`, `VIZEON_EMAIL_FROM`, `VIZEON_RESEND_WEBHOOK_SECRET` (`/api/resend/vizeon`, doručení e-mailů z adminu, R-146, bez něj 503); připomínky schůzek (R-137): `ODORIK_API_USER`, `ODORIK_API_PASSWORD`, `ODORIK_SMS_SENDER` (SMS, bez nich jen e-mail), `MEETING_REMINDERS_SECRET` (`/api/cron/meeting-reminders`, volá ho každou minutu pg_cron v Supabase, klíč i ve Vault); ranní přehled (R-190): `MORNING_BRIEF_SECRET` (`/api/cron/ranni-prehled`, volá ho pg_cron v Supabase, klíč i ve Vault); hlídání webů ve správě (R-211): `SITE_CHECKS_SECRET` (`/api/cron/sprava-kontrola`, každých 15 minut pg_cron v Supabase, klíč i ve Vault; SMS o výpadku na `ADMIN_PHONE` přes Odorik); `PAGESPEED_API_KEY` (R-212, PageSpeed Insights jednou týdně u webů ve správě, jen server, bez něj se měření přeskočí); doklady k nákladům (R-202): `COSTS_AI_DAILY_LIMIT` (volitelný strop čtení AI za den, výchozí 40, `0` = vypnuto; model `ADMIN_AI_MODEL_VISION`, úložiště `SUPABASE_SERVICE_ROLE_KEY`); smlouvy (R-205): `CONTRACTS_AI_DAILY_LIMIT` (volitelný strop volání AI u smluv za den, výchozí 40, `0` = vypnuto; model `ADMIN_AI_MODEL_SMART`, podepsané PDF v úložišti `SUPABASE_SERVICE_ROLE_KEY`); Reklamy z Mety (R-206, RK05): `META_SYSTEM_USER_TOKEN` (systémový uživatel Vizeonu, jen `ads_read`), `META_APP_SECRET` (`appsecret_proof` a podpis webhooku leadů), oba jen server, bez nich sekce Meta nečte; leady z formulářů (RK06): `META_WEBHOOK_VERIFY_TOKEN` (ověření odběru webhooku `/api/public/reklamy/meta-leady`, min. 32 znaků; token systémového uživatele pak navíc s `leads_retrieval`); Conversions API (RK07): `META_CAPI_DATASET_ID`, `META_CAPI_TOKEN` (token datové sady jen na posílání událostí, jen server), `META_CAPI_TEST_CODE` (nepovinný, testovací události), bez prvních dvou odesílání v Nastavení Reklam nejde zapnout; týdenní rozbor reklam (RK04): `ADS_REVIEW_API_KEY` (cloudová úloha se skillem `zakaziq-rozbor-reklam` se jím hlásí na `GET /api/public/reklamy/kontext` a `POST /api/public/reklamy/rozbory`, min. 32 znaků, tutéž hodnotu má prostředí úlohy jako network secret; bez něj obě routy vrací 401); zprávy o schůzce přes WhatsApp Business API (R-209, `docs/admin/WHATSAPP-API.md`): `WHATSAPP_TOKEN` (systémový uživatel Vizeonu jen s `whatsapp_business_messaging`), `WHATSAPP_PHONE_NUMBER_ID` (ID čísla odesílatele), volitelně `WHATSAPP_APP_SECRET` (`appsecret_proof`), vše jen server; bez prvních dvou admin nabízí jen ruční zprávu přes `wa.me` (R-208) |
| Crony | `CRON_SECRET` |
| Ochrana proti zahlcení | `FRONT_GATE` (volitelné; `off` vypne bránu na IP v `proxy.ts`, jinak je v produkci zapnutá; nouzový vypínač, R-138) |
| Hub | `LERNSAX_USER`, `LERNSAX_PASS`, `BESTESCHULE_USER`, `BESTESCHULE_PASS`, `BESTESCHULE_URL`, `CHROME_PATH` (dev), `ANTHROPIC_API_KEY` |
| Požadavky klientů (portál `/p`) | `OPENAI_API_KEY` (přepis hlasu; bez něj je mikrofon skrytý), `OPENAI_TRANSCRIBE_MODEL` (volitelně, výchozí `gpt-4o-transcribe`), `CLIENT_REQUEST_AI_MODEL` (volitelně, výchozí `claude-sonnet-5-5`; používá `ANTHROPIC_API_KEY`) |
| ZakazIQ Voice (R-150, `docs/admin/VOICE-PLAN.md`) | `GROQ_API_KEY` (přepis diktátů, jen server; do `.env.local` vkládá Kryštof, do Vercel Production až ve VO12 jako sensitive), `VOICE_STT_PROVIDER` (volitelně `groq` výchozí / `openai`), `VOICE_GROQ_STT_MODEL` (volitelně, výchozí `whisper-large-v3-turbo`), `VOICE_OPENAI_STT_MODEL` (volitelně záloha, jinak `OPENAI_TRANSCRIBE_MODEL`, pak `gpt-4o-transcribe`), `VOICE_MEETING_STT_PROVIDER` (volitelně přepis schůzek `openai` výchozí s `gpt-4o-transcribe` / `groq` s `whisper-large-v3`, R-196), `VOICE_MEETING_STT_MODEL` (volitelně model hlavního přepisu schůzek); dál používá `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` a `AGENT_KEY_PEPPER` (klíče zařízení) |
| Navrhovač nabídek (R-149) | `OFFER_RESEARCH_API_KEY` (cloudová úloha Claude Code se jím hlásí na `/api/public/rozbory`, min. 32 znaků; tutéž hodnotu má prostředí úlohy jako network secret pro `www.zakaziq.cz`; bez něj karta rozboru ukáže chybějící propojení), `OFFER_RESEARCH_ROUTINE_ID` (`trig_…`), `OFFER_RESEARCH_FIRE_TOKEN` (klíč API triggeru úlohy; bez těchto dvou rozbor čeká na ranní průchod v 7:00); ukázka webu k nabídce (R-160): `GROWTH_OS_DEMO_URL` (https vstup autopilota pro stavbu ukázky) a `GROWTH_OS_DEMO_KEY` (min. 32 znaků, v autopilotu `ZAKAZIQ_DEMO_KEY`); bez nich jde poslat jen hotovou ukázku od robota, výsledek stavby se vrací se `GROWTH_OS_API_KEY` |
| Klientský prostor a hlášení (KP03–KP07) | `DATABASE_URL_PORTAL` (role `portal_app`, `scripts/portal-create-role.js` po migracích 093–096), `PORTAL_INVITE_PEPPER` (hash pozvánek, otisk pro hook registrace i otisk odkazů na odběr kalendáře, KP22), `SUPABASE_AUTH_HOOK_SECRET` (podpis hooku Before User Created, R-107), `AGENT_KEY_PEPPER` (hash klíčů projektů pro hlášení z Claude Code); přepis hlasu a shrnutí jako u portálu `/p` |
| Tým (R-214, TM01–TM08) | `DATABASE_URL_TEAM` (role `team_app`, `scripts/team-create-role.js` po migracích 195–197; jen funkce `team.*`), `TEAM_INVITE_PEPPER` (HMAC pozvánek do týmu, min. 32 znaků). Odkaz v pozvánce staví `NEXT_PUBLIC_APP_URL`, e-mail jde přes `VIZEON_RESEND_API_KEY`. `SUPABASE_SERVICE_ROLE_KEY` navíc nastaví značku účtu týmu (`app_metadata.zakaziq_team`) a ukládá fotky do bucketu `chat-prilohy`. Supabase Redirect URL `https://www.zakaziq.cz/tym/auth/potvrzeni?**` (zapomenuté heslo). Propojení Googlu člověka (TM08) jede přes `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY` jako u Kryštofa; přesměrování `https://www.zakaziq.cz/api/tym/google/callback` v Google Cloud. Stránky `/tym/*`, API `/api/tym/*`, fotka člověka pro klienta `/api/klient/tym-foto/[id]` (popis `docs/admin/AGENTS-ADMIN.md` → Tým). Přepis hlasu v chatu týmu používá tutéž konfiguraci jako klient (`isTranscriptionConfigured`) |

Nejdůležitější s popisem:

```env
DATABASE_URL=             # Supabase transaction pooler (port 6543, uživatel admin_app.<ref>, R-200); role admin_app od SP05 (DECISIONS #064)
DATABASE_URL_OWNER=       # jen lokálně: vlastník tabulek pro migrace a tvorbu rolí, nikdy ve Vercelu
NEXTAUTH_SECRET=          # nepoužívá se od R-105 (přihlášení drží Supabase Auth); z Vercelu jde odebrat
NEXTAUTH_URL=             # http://localhost:3000 (dev) / https://... (prod)
ADMIN_EMAIL=              # e-mail pro přihlášení i pro notifikace o nových rezervacích
SUPABASE_URL=             # projekt zakaziq (přihlášení adminu, klientský prostor; R-105, R-107)
SUPABASE_PUBLISHABLE_KEY= # veřejný klíč (sb_publishable_…); service_role se do env nedává

# ADMIN_PASSWORD_HASH (bcrypt) se od R-105 nepoužívá; heslo drží Supabase Auth.

VIZEON_RESEND_API_KEY=    # pošta adminu přes Resend z vizeon.cz (`sendVizeonMail`, R-116)


VIZEON_ADMIN_EMAIL=       # info@vizeon.cz — cíl admin notifikací pro VIZEON (nezávislé na přihlašovacím ADMIN_EMAIL)

ADMIN_PHONE=               # Telefon pro WhatsApp/hovor, bez mezery a bez + (např. 420601234567)
GOOGLE_MEET_LINK=          # Permanentní Google Meet link
TEAMS_MEETING_LINK=        # Teams meeting link

VIZEON_API_KEY=            # Klíč pro /api/public/booking (původní vizeon.cz) a /api/public/booking/vizeon a …/slots (rezervace 30min hovoru z volna, R-203)
ALTENO_API_KEY=            # Klíč pro veřejný booking endpoint /api/public/booking/alteno (alteno.cz)
PRVOTKA_LEAD_WEBHOOK_SECRET= # Podpis pro /api/public/prvotka-leads (prvotka.cz, AD02)
PRVOTKA_API_KEY=            # Klíč pro /api/public/booking/prvotka a …/slots (rezervace hovoru z volna, R-183)
VIZEON_LEAD_WEBHOOK_SECRET= # Podpis pro /api/public/vizeon-leads (kontaktní formulář vizeon.cz, R-136)
VIZEON_MAILING_FROM=  # Volitelný odesílatel e-mailových vln (R-216), adresa na doméně ověřené v Resendu; jinak krystof@vizeon.cz
VIZEON_NEWSLETTER_SECRET=  # Podpis pro /api/public/vizeon-newsletter (potvrzení odběratelé z vizeon.cz, R-215); ve webu ZAKAZIQ_NEWSLETTER_SECRET
ECOMAIL_API_KEY=           # Ecomail, rozesílka newsletteru (R-217); klíč k celému účtu, jen server. Z něj se odvozuje i adresa oznámení
```

Přidáváš novou env proměnnou → zapiš ji do `.env.example` **i** do tabulky výše a připomeň uživateli, že ji musí nastavit ve Vercelu.

---


---

# Část B — ZakazIQ Workspace

> SaaS ve výstavbě (R-014). Sekce níže jsou **pravidla pro nový kód**, ne popis existujícího — až kód vznikne, doplň sem konkrétní tabulky, routy a env stejně jako v části A. Zdroj pravdy pro rozsah: `docs/workspace/PLAN.md` (export z Claude Docs; při rozporu platí Rozhodnutí v `memory/memory.md`).

## B1. Produkt v jednom odstavci

ZakazIQ Workspace je SaaS pro obory péče o tělo, které pracují na objednávku v časových blocích a mají vracející se zákazníky (kadeřnictví, barber, kosmetika, nehty, řasy a obočí, masáže, tetování a piercing, fyzioterapie, chiropraxe; R-168). Řemeslníky od 2026-11-30 necílíme, šablony oborů jsou v `lib/ws/templates/pece.ts`. Poptávka z webu klienta se sama objeví v kalendáři, potvrdí se jedním klikem, zákazník dostane e-mail, po návštěvě razítko na věrnostní kartu. K tomu zákazníci a segmenty, zakázky s vlastními stavy a kolonkami, faktury, příjmy, odhad daní a měsíční přehled. Jeden tarif 249 Kč měsíčně. Kryštof klientům staví weby (v Claude Code) a napojuje je na Workspace.

## B2. Tech stack

Next.js 16 App Router (Turbopack) · React 19 · TypeScript strict · Tailwind CSS + shadcn/ui (`components/ui/`) · Postgres v Supabase (ovladač `pg`, `lib/pg/client.ts`; R-200; Neon ovladač zbyl jen pro waitlist startupů) · Supabase Auth (admin, klientský prostor i Workspace, R-105/R-107/R-154) · Stripe Billing · Resend + React Email · Zod + react-hook-form · Framer Motion · Lucide (`strokeWidth={1.5}`) · Vitest · Vercel (+ Cron).

- Nové závislosti jen s důvodem zapsaným jako rozhodnutí do `memory/rozhodnuti.md` (+ řádek v rejstříku `memory.md`).
- UI kit stojí na Radix UI (`@radix-ui/react-*`), `class-variance-authority`, `cmdk` (⌘K) a `react-day-picker` (kalendář) — R-028.
- E-maily Workspace jdou přes Resend (B7). Admin posílá přes Resend z vizeon.cz (R-116, nahrazuje R-004; Gmail SMTP jen záloha) — `lib/email.ts` Workspace nepoužívá.
- Upgrade Next.js na 15 není součást výstavby, je to samostatný krok po spuštění.
- Env proměnné Workspace jsou předem (prázdné) v `.env.example` v bloku `# --- ZakazIQ Workspace ---` (S00). Do tabulky env v části A se zapisují až s kódem, který je čte; další nové proměnné do obou míst zároveň.

## B3. Data a oddělení klientů

- Všechny tabulky Workspace jsou ve schématu `ws`, každá má `account_id`, tabulky byznysu i `business_id`. Admin tabulky ve `public` se nemění.
- Workspace kód se připojuje přes `DATABASE_URL_WS` (role bez přístupu k `public`). Admin stránka `/dashboard/klienti` čte `ws` jen pro čtení.
- **Každá** server action, route handler a server komponenta Workspace začíná `const ctx = await requireWorkspace()` a každý dotaz filtruje `account_id = ctx.accountId`. `account_id` se nikdy nečte z formuláře ani z URL; `business_id` z URL se vždy ověří proti `ctx.accountId`.
- Row Level Security v Postgresu je druhá pojistka, ne náhrada aplikační kontroly.
- Hodnoty vlastních kolonek jsou v `jsonb` a validují se Zodem sestaveným z `field_definitions`.
- Kolize termínů řeší DB (`EXCLUDE USING gist` na `tstzrange` per pracovník), nikdy „zkontroluj a vlož" (stejný princip jako R-005). Chybu `23P01`/`23505` převeď na srozumitelnou hlášku.
- Čas vždy přes `lib/ws/time.ts` (zkopírováno z `lib/prague-time.ts`), Europe/Prague.
- Peníze v haléřích (`integer`) nebo `numeric(12,2)`, měny se nikdy nesčítají dohromady.
- Migrace jsou idempotentní (`IF NOT EXISTS`, `DO $$ … $$` guardy), číslované sekvenčně od 064.

### Jak je to v kódu (S06, R-035)

| Co | Kde |
|---|---|
| Schéma `ws` — 42 tabulek | migrace `064_ws_zaklad` … `091_ws_skupinove_lekce` (přehled níže; na produkci (do 2026-12-17 Neon, od R-200 Supabase) jsou aplikované 064–083 a 085–091; migrace 084 stále čeká. Migrace 080 a 087–091 byly aplikovány 2026-10-19 v tomto pořadí: 080 → 087 → 088 → 089 → 090 → 091) |
| Role `admin_app` a její práva (admin, crony) | `scripts/admin-create-role.js` (`--env`, `--rotate`), `scripts/admin-grants.sql`: DML `public`/`portal`, v `ws` jen čtení + `product_news` + `INSERT audit_log`, politika `admin_app_vsechny_ucty` na každé tabulce s RLS. **Po migraci s novou tabulkou skript pustit znovu.** Postup na produkci `.claude/security/STATE.md` → Role databáze |
| Role `ws_app` a její práva | `scripts/ws-create-role.js` (zakládá přes SQL, nikdy v konzoli Supabase ani Neonu — role z konzole můžou dostat BYPASSRLS (v Neonu `neon_superuser`)), `scripts/ws-grants.sql`, postup `docs/workspace/SETUP.md` |
| Přístup do DB | `lib/ws/db.ts`: `wsDb(ctx)` (tag + `.batch()`), každé volání = transakce `set_config('app.account_id')` + dotazy přes ovladač `pg` (pooler Supabase, R-200); `wsSystem` jen pro `SECURITY DEFINER` funkce a systémové tabulky; `q` pro sestavení dotazu do dávky; `isOverlapError` (23P01), `isUniqueViolation` (23505). Neon HTTP volá `fetch` s `cache: 'no-store'` — jinak by odpovědi DB skončily v data cache Nextu |
| Kontext | `lib/ws/context.ts`: `requireWorkspace()` (účet a role z `ws.members` přes `ws.member_account`, R-154), `requireBusiness(ctx, slug)` (cizí = 404), `requireRole`/`hasRole`; přihlášení přes Supabase `getClaims()`, testy si identitu podstrčí `setWsAuthProvider` |
| Kontext obrazovky byznysu (RD02) | `lib/ws/scope.ts`: `loadBusinessScope(slug)` volá layout `/w/[business]` jako první a jedním dotazem `ws.business_scope(org, slug)` (migrace 085, SECURITY DEFINER, DECISIONS #016) dostane účet, byznys, předplatné, zapnuté funkce a byznysy pro přepínač. Výsledek uloží do paměti požadavku (`seedRequestScope` v `context.ts`, `React.cache`, klíč `accountId:slug`), takže `requireWorkspace()`, `requireBusiness()` a `getEnabledModules()` na stránce už do DB nesahají. Mimo render (server action, route handler, testy) se nic neukládá a čte se jako dřív. Chybí-li funkce v DB (kód 42883), jede se starým postupem po částech — záložní větev smazat, až bude 085 všude. Zvonek, novinky a služby pro ⌘K (`lib/ws/chrome.ts`, jeden `wsDb.batch`) se neawaitují: layout je pošle kostře jako Promise (`AppFrame` prop `chrome`, `use()` + `Suspense`), takže stránka na ně nečeká; chyba se jen zaloguje a vrátí prázdné hodnoty. Každá hlavní obrazovka má `loading.tsx` (kostry v `components/ws/app/skeletons.tsx`), `DetailSlot` má vlastní `Suspense`. Test: `ws-request-scope.test.ts` (izolace účtů, počet kol) |
| Rychlost (RD03) | Součty plateb po měsících a měnách jdou z SQL (`getMoneyTotals` v `lib/ws/money/data.ts`, výstup ve tvaru `MoneyEntry`, takže `currencyTotals`/`monthSeries` zůstaly; řádky `getFinance` jen za zvolený měsíc, Daně čtou jen součty), shodnost hlídá `ws-money-totals.test.ts`. `getChangeStamp` = `max(updated_at)` ze tří tabulek (aplikace řádky nemaže); route `/api/ws/[byznys]/zmeny` bere kontext z `loadBusinessScope` a e-maily odesílá po odpovědi (`after`). Framer Motion jen jako `m` pod `LazyMotion` ve `WsRoot` (funkce `lib/ws/motion-features.ts`, `domAnimation`: bez `layout` a `drag`), paleta ⌘K je `next/dynamic` a zkratka je v `components/ui/use-command-shortcut.ts`; hlídá `ws-bundle-guard.test.ts` |
| Cesty | `lib/ws/paths.ts` — `/w`, `/w/prihlaseni`, `/w/registrace`, `/w/novy` (bez závislostí, importuje i proxy) |
| Založení účtu | `lib/ws/onboarding.ts`: `createAccountWithBusiness()` — účet, vlastník, byznys a šablona oboru v jedné transakci pod RLS s nově vygenerovaným `account_id`; obsazený slug zkusí s koncovkou, existující organizace vrátí její účet; `accountIdForOrg()`, `slugify()` |
| Výsledek akcí | `lib/ws/result.ts` (`ok`, `fail`, `Result<T>`) |
| Šablony oborů | `lib/ws/templates/` — 8 oborů, `templateSeedQueries()` naplní nový byznys (funkce, služby bez cen, kolonky, stavy, hranice skupin, vypnutá věrnost) |
| Testy | `lib/ws/__tests__/ws-*.test.ts` proti PGlite (R-036) |

Pravidla schématu:
- RLS politika `account_isolation` (`account_id = ws.current_account()`) na každé tabulce s daty účtu, přes `ws.enable_account_rls()`. `ws.current_account()` má `NULLIF` — po transakci je nastavení `''`, ne NULL.
- Vazby jsou **složené cizí klíče** `(account_id, x_id) → x(account_id, id)` (kontrola cizího klíče RLS obchází). Nová tabulka s vazbou na jinou to dodržuje, cílová tabulka má `UNIQUE (account_id, id)`.
- Systémové tabulky bez RLS a bez osobních údajů: `stripe_events`, `webhook_events`, `rate_limits`. Nic dalšího bez důvodu.
- Kolize termínů: `appointments_no_overlap` (`EXCLUDE USING gist` per `staff_id`, mimo `cancelled`). Blokace/dovolená = `appointments.kind = 'block'`.
- `updated_at` hlídá trigger `touch_updated_at` (`ws.add_touch_trigger()`), není potřeba ho nastavovat v akci.
- `ws_app` nemá `UPDATE`/`DELETE` na `audit_log` a žádná práva na `account_admin_notes` (interní tabulka adminu, v testech `WS_ADMIN_TABLES`).
- Nová tabulka = řádek v `seedAccount()` v `lib/ws/__tests__/helpers/ws-pglite.ts`, jinak spadne test oddělení účtů.

| Migrace | Tabulky |
|---|---|
| 064 | `accounts` (`clerk_org_id` z doby Clerku — od 141 nepovinné a nečte se, IČO, `stripe_customer_id`, `trial_ends_at` — nepoužívá se, R-038), `members`, `businesses` (slug unikátní globálně), `business_modules` |
| 065 | `services`, `staff`, `service_staff`, `opening_hours` |
| 066 | `field_definitions`, `stages` |
| 067 | `customers` (účet, ne byznys; telefon E.164 a e-mail malými unikátní v účtu) |
| 068 | `requests` (`field_values`, `contact`, `source`, `external_id`), `jobs` (`public_token` pro `/z`), `appointments` |
| 069 | `loyalty_programs`, `loyalty_cards`, `loyalty_events` (1 návštěva = max. 1 razítko) |
| 070 | `segment_rules`, `customer_segments` (zákazník × byznys), `segment_history` |
| 071 | `invoices` (číslo unikátní v účtu), `transactions`, `tax_settings` |
| 072 | `web_integrations` (`public_key`, `secret_prefix` + `secret_hash`, `allowed_origins`) |
| 073 | `subscriptions`, `stripe_events`, `webhook_events` |
| 074 | `message_settings`, `outbound_messages` (fronta), `notifications` |
| 075 | `audit_log`, `idempotency_keys`, `rate_limits` |
| 076 | `requests.is_test`, `intake_log` (záznam příjmu poptávek, 30 dní), funkce `ws.integration_by_public_key`, `ws.integration_by_secret_prefix`, `ws.business_by_public_slug` (S11) |
| 077 | `outbound_messages.status = draft`, razítko pro zakázku a den návštěvy, `ws.loyalty_add_stamps`, `ws.merge_customers`, `ws.active_businesses` pro denní cron skupin (S12) |
| 078 | `ws.loyalty_add_stamps` odmítne razítko za návštěvu, kde už byla uplatněná odměna (S12, ručně aplikovat na Neon) |
| 079 | `ws.services.buffer_min` (0–240 minut) pro rozestup po službě při nabídce volných termínů (S13, ručně aplikovat na Neon) |
| 080 | Peníze S14: accounts.invoice_sequences, invoices.issuer/supplied_on/pdf_data/pdf_filename, tax_settings.options; unique transakce za fakturu, ws.money_issue/pay a money_adopt_visit (SECURITY INVOKER); aplikovaná na produkci 2026-10-19 a na testovací DB |
| 081 | E-maily S15: `message_settings` typy `booking_declined`, `invoice_overdue`, `vat_limit`; `outbound_messages.dedupe_key` (unikátní za účet); `action_tokens` (jednorázové odkazy majitele); `product_news` (globální, ws_app jen čte); `accounts.news_emails`, `members.news_seen_at`; `ws.accounts_with_due_messages()` (SECURITY DEFINER pro cron); aplikovaná na produkci a testovací DB |
| 082 | Klientský portál S16: `appointments.public_token`, `jobs.result_url`, `job_updates`, `reviews`, typ e-mailu `job_update`; `ws.portal_lookup(uuid)` (SECURITY DEFINER, vrací jen ID); aplikovaná na produkci a testovací DB |
| 083 | Admin S17: `product_news.tag` (`new`/`improvement`/`fix`), obrázek `image_data`/`image_type` (PNG/JPEG/WebP, max. 600 kB), `emailed_at`, `email_recipients`, `updated_at`; `account_admin_notes` (poznámka admina k účtu, RLS, ws_app bez práv); aplikovaná na produkci a testovací DB |
| 084 | GDPR S18 (R-054): `invoices.anonymize_after`, `accounts.closing_requested_at`/`delete_after`; `ws.erase_customer` (výmaz zákazníka v jedné transakci, faktury zůstanou s povinnými údaji, koncepty pryč), `ws.close_account`/`ws.reopen_account` (archivace byznysů, výmaz za 30 dní), pro cron `SECURITY DEFINER` `ws.anonymize_expired_invoices()` a `ws.purge_closed_accounts()` |
| 085 | RD02 (R-058): `ws.business_scope(org_id, business_slug)` — SECURITY DEFINER, vrací jsonb s účtem, byznysem podle slugu, byznysy účtu, zapnutými funkcemi a předplatným jedné Clerk organizace; `EXECUTE` jen `ws_app`. Od 141 ji aplikace nevolá (nahrazuje `ws.business_scope_for_user`) |
| 086 | RD03 (R-058): indexy z `EXPLAIN` — `transactions_customer_idx` (součet plateb zákazníka v seznamu), `transactions_business_day_idx`, `requests_changed_idx`, `appointments_changed_idx`, `jobs_changed_idx` (nahrazují `*_account_business_idx`, jsou jejich začátkem), `appointments_request_idx` (termín poptávky); aplikovaná na produkci i testovací DB |
| 087 | RD07: `requests.requested_staff_id` (předvolba pracovníka při potvrzení), `requests.public_token` (portál čekající poptávky); `ws.portal_lookup` přepne stejný odkaz na vzniklý termín. Aplikovaná na produkci 2026-10-19 a na testovací DB |
| 088 | RD10: `accounts.invoice_profile`, `invoices.payment_origin`; nahrazuje `ws.money_pay` a přidává `ws.money_unpay` jako `SECURITY INVOKER` s `EXECUTE` jen pro `ws_app`. Aplikovaná na produkci 2026-10-19 a na testovací DB |
| 089 | RD16: rozšiřuje `message_settings_type_check` o pět ručních šablon pro zákazníky. Aplikovaná na produkci 2026-10-19 a na testovací DB |
| 090 | RD08: `appointments.group_id`, `requests.request_services` pro pořadí služeb v jedné rezervaci a potřebné unikátní indexy. Aplikovaná na produkci 2026-10-19 a na testovací DB |
| 091 | RD09: `sessions`, `session_attendees` a `requests.session_id` pro skupinové lekce s kapacitou 2–30 míst. Aplikovaná na produkci 2026-10-19 a na testovací DB |
| 099 | R-077: `ws.business_by_public_slug` vrací byznys jen pro účet s aspoň jedním řádkem `ws.subscriptions` (dokončený Checkout); objednávací stránka `/r` a widget podle slugu pro nedokončenou registraci = 404. Aplikovaná: ne |
| 141 | R-154: přihlášení Workspace přes Supabase. `accounts.clerk_org_id` nepovinné, `members_one_owner_per_user` (jeden vlastněný účet na člověka), `ws.member_account(user_id)`, `ws.business_scope_for_user(user_id, slug)` (vrací i `role`), `account_invites` (RLS, kód jen jako HMAC) s `account_invite_preview` a `redeem_account_invite`, systémová `signup_permits` (bez RLS, místo e-mailu HMAC), `purge_closed_accounts_with_members()`. Aplikovaná: ne |
| 164 | RD15 (soubor `164_ws_faktura_za_navstevu.sql`, dřív číslovaný 161): `invoices.appointment_id` (faktura za návštěvu, jedna platná vystavená na návštěvu), `ws.money_issue` zaplacenou návštěvu se stejnou částkou rovnou převezme, `ws.money_pay` a trigger `money_adopt_visit` slučují platbu návštěvy a faktury i bez zakázky. Aplikovaná na testovací DB 2026-12-01 (jako 161) a na produkci 2026-12-03 |
| 182 | R-195: `product_news.audience` (`workspace` / `klient`, CHECK; e-mailem všem jen `workspace`), `product_news.source_key` (název souboru `novinky/RRRR-MM-DD-nazev.md`, unikátní, CHECK tvaru). Aplikovaná: ne |

### GDPR, vzhled a PWA (S18, R-054)

| Co | Kde |
|---|---|
| Výmaz zákazníka na žádost | akce `eraseCustomer` v `app/w/[business]/zakaznici/actions.ts` (jen majitel, i bez předplatného) → `lib/ws/gdpr.ts` → `ws.erase_customer`; v kartě zákazníka `EraseCustomer` s potvrzením jménem |
| Export všech dat účtu | `GET /w/ucet/export` (jen majitel, 5×/h): ZIP (`lib/ws/zip.ts`, bez komprese, bez závislosti) s CSV (`lib/ws/csv.ts`, středník + BOM) a PDF faktur; PDF bez uloženého souboru se vykreslí do 40 s, zbytek vypíše `CTI-MNE.txt` |
| Zrušení účtu (R-074, migrace 097) | `closeAccountAction` v `app/w/ucet/actions.ts`: potvrzení názvem účtu. Běžící předplatné (`active`, `trialing`) dostane ve Stripe `cancel_at_period_end` a účet jen `ws.schedule_close_account` (`accounts.close_scheduled_at`); do konce období funguje normálně, `/w/ucet` ukáže „Účet se zavře“ s „Nechat účet“ (`keepAccountAction`, vrátí předplatné). Nezaplacené předplatné končí hned. Bez živého předplatného rovnou `ws.close_account` (výmaz za 30 dní). Dokončení: `ws.finish_scheduled_close` po každém webhooku Stripe (`lib/ws/stripe-webhook.ts`) a záložně cron `ws-gdpr` (`ws.scheduled_closings()` → znovu načíst předplatná ze Stripe → dokončit); předplatné obnovené v Portalu naplánování zruší. Zavřený účet `/w` i `/w/novy` přesměrují na `/w/ucet` s „Obnovit účet“ |
| Denní úklid | `/api/cron/ws-gdpr` (`0 3 * * *` UTC, `CRON_SECRET`): faktury po lhůtě, smazání účtů po 30 dnech + přístup členů v Supabase, když ho nepotřebují jinde (`ws.purge_closed_accounts_with_members`, `lib/supabase/admin-users.ts`; chyba Supabase výmaz dat nezastaví), prošlá povolení k registraci |
| Záznam o zpracování | `/w/ucet/zpracovani` (čl. 30 odst. 2, subzpracovatelé, historie žádostí z `ws.audit_log`: `customer.erase`, `account.export`, `account.close`, `account.reopen`) |
| Souhlas s nabídkami | pole `marketingConsent` v API v1, políčko na `/r` a ve widgetu (předem nezaškrtnuté); jen přidává `customers.contact_consent_at`, neodvolává |
| Vzhled | cookie `ws_vzhled` (`system`/`light`/`dark`, `Path=/w`) čte `app/w/layout.tsx`, `WsRoot` nastaví `data-theme`; „Podle systému“ řeší inline skript s nonce bez bliknutí. Tmavé tokeny a přemapování světlých tříd (`bg-navy-50`, `border-navy-100`, `text-navy-700/900`…) v `app/ws-tokens.css`; prvek s vlastní třídou `dark:` má přednost, bílé prvky se nemění. `/r`, `/z` a landing zůstávají světlé |
| PWA | `public/zakaziq.webmanifest` (scope `/w`), ikony `public/ikony/` (`node scripts/ws-pwa-icons.mjs`), `public/sw.js` jen offline stránka `public/offline.html`, registrace `components/ws/app/pwa-register.tsx` (jen produkce), „Přidat na plochu“ v Účtu |
| Mobil | kalendář bez `?pohled=` na telefonu (User-Agent) začíná dnem; „táhni pro obnovení“ na Dnes jen v aplikaci na ploše (`components/ws/app/today/pull-to-refresh.tsx`) |

### Admin nad Workspace (S17, R-052)

| Co | Kde |
|---|---|
| Stránky (vzhled adminu, Supabase Auth) | `/dashboard/klienti` (přehled účtů: obor, byznysy, stav předplatného, poslední aktivita, poptávky 30 dní, napojený web), `/dashboard/klienti/[id]` (detail účtu, klíče a prompt, pozvánka znovu, omezená historie auditu), `/dashboard/novinky` (editor s náhledem v aplikaci a e-mailu, seznam). Vykreslení v `clients-view.tsx`, `[id]/detail-view.tsx`, akce `actions.ts` |
| Přístup do DB | `lib/ws/admin/db.ts`: `adminDb` přes `DATABASE_URL` (role `admin_app`: v `ws` jen čtení přes všechny účty politikou `admin_app_vsechny_ucty`, zápis jen `product_news` a `audit_log`; do SP05 na produkci vlastník tabulek), `server-only`, v testech `setAdminDriverForTests`. Jen z `lib/ws/admin/*` |
| Kdo smí | `lib/ws/admin/auth.ts`: `getAdmin()` = admin session ze Supabase Auth (`getAdminSession` z `lib/auth.ts`, R-105); každá server action ho volá první (testy `setAdminAuthForTests`). Audit `actor = 'admin'` |
| Přehled a detail | `lib/ws/admin/clients.ts`: `listClients`, `getClientDetail`, `getClientBusiness`, `auditAdmin`. Poslední aktivita = nejnovější změna poptávek, termínů, zakázek, zákazníků a faktur; jejich osobní/finanční obsah ani poznámky a podrobnosti auditu admin nečte. Zůstávají souhrny účtu, byznysů, předplatného a členů týmu. |
| Pozvat klienta | `lib/ws/admin/invite.ts`: `createAccountWithBusiness({ owner: null })` → `ws.account_invites` (kód `zw_…` jen v e-mailu z krystof@vizeon.cz, v DB HMAC) → `/w/pozvanka/<kód>`. Vlastník se zapíše `ws.redeem_account_invite` (shodný e-mail). Klient pak projde Checkoutem (R-038). Detail klienta ukazuje stav poslední pozvánky (R-154) |
| Klíče a prompt pro web | `lib/ws/admin/web-keys.ts`: `ensureIntegration` + `rotateSecretKey` + `buildClaudePrompt` jako Nastavení › Napojený web (S11), zápis rolí `ws_app` pod RLS účtu |
| Novinky | `lib/ws/admin/news.ts` (koncept → `publishNews` → `sendNewsEmail` s potvrzeným počtem příjemců, jednou), `lib/ws/news-format.ts` (štítky, limity, kontrola obrázku podle bajtů, tipy „Učesat text“ bez AI), `lib/ws/email/news-email.ts` (jeden e-mail pro náhled, odeslání i cron), zvonek `components/ws/app/news-entry.tsx`, obrázek `/z/novinky/[id]/obrazek` (jen zveřejněná, CORP `cross-origin`) |
| Novinky z repozitáře (R-195) | Ke změně viditelné klientům Workspace nebo prostoru patří ve stejném commitu soubor `novinky/RRRR-MM-DD-nazev.md` (hlavička `pro`, `stitek`, `nadpis`, nepovinně `odkaz`, pod ní text; návod `novinky/NAVOD.md`). Formát a cesty, které novinku potřebují: `lib/novinky/format.ts` (čisté, bez aliasů, načítá ho i Node v hooku). Zápis a zveřejnění: `lib/novinky/sync.ts` (`syncRepoNews`, jednou na instanci, při vývoji pokaždé) z minutového spouštěče `/api/cron/meeting-reminders` a při otevření `/dashboard/novinky`; soubory jsou v nasazení přes `outputFileTracingIncludes`. `INSERT … ON CONFLICT (source_key) DO NOTHING`: co admin upravil nebo skryl, se nepřepíše; smazat novinku z repozitáře nejde. Git hook `.githooks/commit-msg` → `scripts/novinky-check.mjs` (zapnutí `git config core.hooksPath .githooks`, dělá i `scripts/codex-setup.sh`): commit měnící `app/w`, `app/{r,embed,z}`, `app/api/{ws,public/v1}`, `components/ws`, `lib/ws` mimo `admin` nebo `app/klient`, `app/api/klient`, `components/portal`, `lib/portal` bez novinky pro dané publikum zastaví; testy a `.md` se nepočítají, `[bez novinky]` ve zprávě ho pustí, vadný soubor novinky zastaví vždy; merge, cherry-pick a revert se nekontrolují. Ruční kontrola `node --no-warnings scripts/novinky-check.mjs` |
| Publikum (R-195) | `ws.product_news.audience` (migrace 182): `workspace` = zvonek `/w` (`lib/ws/email/inbox.ts`) a e-mail všem (`sendNewsEmail` jinak vrátí `not_workspace`, CHECK v DB), `klient` = Přehled › Co je nového v `/klient` (`lib/portal/product-news.ts` → `portal.product_news(limit)` z migrace 183, SECURITY DEFINER, jen nadpis, text, štítek a datum zveřejněných za 120 dní, nejvýš 20; `EXECUTE` jen `portal_app`, `scripts/portal-grants.sql`, DECISIONS #092). Bez migrace 183 Přehled jede bez novinek (42883 se jen zaloguje) |
| Testy | `lib/ws/__tests__/ws-admin.test.ts`, `lib/ws/__tests__/ws-novinky-repo.test.ts`, `lib/__tests__/novinky-format.test.ts` (formát, cesty, hook v dočasném repozitáři) |

- Denní cron posílá e-mailem jen novinky s `emailed_at` (admin je výslovně odeslal) za posledních 14 dní a jen účtům založeným před odesláním (`queueNewsForAccount` v `lib/ws/email/scheduled.ts`).
- Odeslanou novinku nejde skrýt ani smazat (CHECK `emailed_at` → `published_at`), koncept jde smazat.

### Klientský prostor a hlášení práce (KP01–KP09)

Plán a rozhodnutí: `docs/klientsky-prostor/PLAN.md` (R-070 a dál v `memory/memory.md`), napojení projektu klienta `docs/klientsky-prostor/NAPOJENI-CLAUDE-CODE.md`, bezpečnost `.claude/security/DECISIONS.md` #019 a #020.

- **Aktivita zakázky** (migrace 093): `lib/project-activity.ts` (Zod, `redactSensitive`, `buildTimeline`), `app/project-activity-actions.ts` (koncept → schválit/zamítnout, souhrnný e-mail max. 1× za 24 h, selhání e-mailu publikaci nezruší), `components/ProjectActivityPanel.tsx`, portál `/p/[token]` ukazuje jen `published`.
- **Hlášení z Claude Code** (094): `lib/agent-keys.ts`, `POST /api/agent/v1/projects/{id}/reports` (jen koncept), `app/project-agent-key-actions.ts`, `components/AgentKeyPanel.tsx`, skript `scripts/zakaziq-report.mjs`, skill `zakaziq-hlaseni`.
- **Klientský prostor** (095, 096, 113): `/klient` — od R-107 přihlášení **Supabase Auth** e-mailem a heslem (`app/klient/actions.ts`, formuláře `components/portal/auth-forms.tsx`, session v `proxy.ts` přes `checkUserSession`, identita `getPortalIdentity()` v `lib/portal/context.ts`). Účet vzniká jen z pozvánky: hook `POST /api/auth/supabase-hook` (`lib/supabase/signup-hook.ts`, `SUPABASE_AUTH_HOOK_SECRET`) pustí registraci s otiskem platné pozvánky v `user_metadata.zakaziq_invite` a shodným e-mailem. Pozvánka je vždy vázaná na e-mail, `portal.members.clerk_user_id` nese id ze Supabase (migrace 113). Obnova hesla `/klient/zapomenute-heslo` → `/klient/auth/potvrzeni` → `/klient/nove-heslo` (potřebuje vlastní SMTP v Supabase). Plán celého přechodu `docs/AUTH-SUPABASE-PLAN.md`. Dál `lib/portal/{db,invite,projects,paths,admin-queries}.ts`, `app/klient/**`, `components/portal/`, správa z adminu `/dashboard/klientsky-prostor` (`app/portal-admin-actions.ts`). Klientovi se ukazuje jen schválené (triggery), zapisuje funkcemi `portal.submit_*`. Nová tabulka s daty klienta = `client_id`, RLS politika, složené cizí klíče a řádek v testu `lib/__tests__/portal-isolation.test.ts`.
- **Předání do Claude Code, úroveň 2** (KP09): `lib/claude-code-handoff.ts` (příkaz pro terminál s textem klienta v souboru přes heredoc, ne v `$(…)`), tlačítko na kartě požadavku.
- **Pozvání z detailu zakázky** (KP11, R-121): `inviteToClientSpace` / `undoClientSpaceInvite` (`app/portal-admin-actions.ts`), `lib/portal/{project-access,invite-email,invite-delay}.ts`, karta `components/admin/portal-access-card.tsx`, test `lib/__tests__/portal-pozvani-zakazka.test.ts`. Heslo si klient nastaví sám z pozvánky (D-K12); do cizího prostoru jen s potvrzením (DECISIONS #040). Podrobnosti `docs/admin/AGENTS-ADMIN.md` → detail zakázky.
- **Kostra administrace** (KP01/KP02): viz `docs/admin/AGENTS-ADMIN.md` → Kostra administrace.
- **Limit pokusů a víc firem** (Z2, R-173): přihlášení, odkaz na nové heslo a založení přístupu počítá `lib/portal/auth-limits.ts` (IP i e-mail jako HMAC, `api_requests`, fail-open). Člověk ve víc prostorech: `getPortalContext` bere firmu z cookie `zk_klient_prostor` (jen vlastní členství, jinak nejstarší), `ctx.spaceCount`; výběr `/klient/prostor` (`switchClientSpace`), `/klient/start` tam pošle, když si ještě nevybral; zakázka z jiné vlastní firmy přes `GET /klient/prostor/zakazka/[id]` (`otherSpaceOfProject` pod RLS) — nová stránka zakázky v `/klient` volá `notFoundOrOtherSpace`. Admin: `inviteToClientSpace(..., { newSpace: true })` založí nový prostor i pro známý e-mail. DECISIONS #074.

## B4. Přihlášení a role

- **Veškeré přihlašování vede Supabase Auth** (projekt `zakaziq`): admin (R-105), klientský prostor (R-107) i Workspace (R-154). Clerk z repa odešel. Od 2026-12-17 jsou v Supabase i data (R-200): identita v `auth.*`, data v `public`, `ws` a `portal`; čtou je jen naše role, ne API Supabase.
- Účet Workspace (firma, jedno IČO, předplatné) a členství jsou jen v našich tabulkách (`ws`), ne v Supabase Auth: `ws.members.clerk_user_id` nese id uživatele v Supabase (název z doby Clerku, migrace 141). Role `owner`, `staff` z `ws.members.role`. Jeden člověk vlastní nejvýš jeden účet (`members_one_owner_per_user`, R-026).
- Tentýž účet v Supabase platí pro `/w` i `/klient`: klient webu se do Workspace přihlásí stejným e-mailem.
- Přihlášení heslem, nebo jednorázovým kódem z e-mailu (bez hesla). Registrace jen s oprávněním: pozvánka vlastníka od admina, nebo povolení k registraci (když je `WS_SIGNUP_OPEN`) — obojí hlídá hook „Before User Created".
- Jedna doména: landing na `/`, aplikace na `/w/*` (R-017). Cesty veřejných částí viz Hranice v repu (R-016).
- Jeden `proxy.ts` (Next 16, Node runtime): veřejné cesty; `/w`, `/api/ws` a `/klient` obnovují session Supabase (`checkUserSession`) a nepřihlášeného pošlou na přihlášení s `?next=`; admin cesty přes `checkAdminSession` (R-105). Admin přihlášení zůstává na `/login`.


**Chat a rozvržení jako Slack (KP15, migrace 124, R-127).** `/klient` je jedna aplikace
(`components/portal/client-shell.tsx`): vlevo firma, Přehled, zakázky jako kanály s nepřečtenými,
Faktury (`/klient/faktury`), Konzultace (`/klient/konzultace`); chat `/klient/zpravy/[id]` s panelem
O zakázce (od 1280 px). Na telefonu spodní lišta a chat přes celou obrazovku. Zprávy klient posílá
`POST /api/klient/zpravy` (multipart, ≤ 4 MB, typ souboru podle obsahu) → `portal.post_message`;
schválení `answerApproval`; přečteno `touchThread`; obnovení `GET /api/klient/zpravy/stav` (ETag,
304); přílohy `GET /api/klient/prilohy/[id]`. Sekce Požadavky v prostoru zmizela (D-K17), staré
požadavky jsou ve vlákně. Sdílené: `lib/chat/`, `components/chat/`. Env `SUPABASE_SERVICE_ROLE_KEY`
(jen server) a soukromý bucket `chat-prilohy`. Bezpečnost DECISIONS #044.

**Web ve správě (SW04, migrace 194, R-213).** `/klient/sprava` ukazuje web klienta ve správě (karta Web běží / nejde /
pozastavená, dostupnost za měsíc) a odeslané měsíční zprávy; položka Web je v menu prostoru jen u klienta, který web ve správě má.
Čte `portal.managed_sites_for(member)` a `portal.site_reports_for(member)` (`lib/portal/managed-sites.ts`). Táž zpráva je
bez přihlášení na `/zprava/<token>` (v DB jen otisk tokenu, noindex, 404 po ukončení správy). Admin a popis v
`docs/admin/AGENTS-ADMIN.md` › Správa webů. Bezpečnost DECISIONS #104.

**Přehled klienta (KP16, migrace 125, R-128).** `/klient` (Přehled) nahoře ukazuje „Čeká na vás"
v pořadí schválení návrhu, úkol z nehotové etapy („Mám hotovo" rovnou v řádku), nepřečtené zprávy,
faktura po splatnosti, hodnocení; pod tím kartu každé zakázky (etapa s termínem, peníze, nejbližší
konzultace, poslední zpráva o práci). Všechno čte `loadClientOverview` (`lib/portal/overview.ts`) jedním
požadavkem; chybějící část schématu se čte zvlášť a je prázdná. Panel O zakázce
(`components/portal/project-aside.tsx`) u chatu od 1280 px napevno, pod tím `AsideSheet` z tlačítka
v záhlaví. `/klient/faktury` a `/klient/konzultace` jsou souhrn přes všechny zakázky (`?zakazka=` zúží
nebo předvybere). Po přihlášení bez `next` vede `/klient/start` do chatu s nepřečtenou zprávou, jinak na
Přehled. Hodnocení hotové zakázky = dotazník R-119 (`components/portal/survey-card.tsx`, token z
`portal.client_surveys`, `lib/portal/survey.ts`); stará `FeedbackCard` je pryč. E-mail o hotové etapě:
`lib/admin/phase-email.ts` (`setPhaseStatusAction` přes `after()` po 15 s, cron `send-reminders`),
nejvýš 1× za 24 h na zakázku (`portal_phase_email_claim`). `/p/[token]` má odkaz do prostoru, když
zakázka patří klientovi s aspoň jedním členem. Bezpečnost DECISIONS #045.

**Nový Přehled a kontakt (KP18, migrace 149, R-162).** Přehled `/klient` od KP18: nahoře stavový řádek
(`statusLine` v `lib/portal/dashboard.ts`: co čeká na klienta, náš zpožděný termín, vše hotovo, jinak co
běží a další termín) s odpočtem do předání a rychlými akcemi Mám dotaz, Nahrát podklady (zatím chat),
Domluvit konzultaci; pod tím `OverviewBody` (`components/portal/dashboard.tsx`): Na tahu jste vy, Postup
(osa etap), Co je nového, karta kontaktu, Termíny, Peníze, dole hotové zakázky. Na telefonu sloupce
`contents` a pořadí karet `order-*`. Termíny (`buildDeadlines`) jsou počítané z dat přehledu (etapy,
úkoly klienta s termínem etapy, předání `projects.deadline`, splatnost faktur, konzultace), žádný pohled
v DB. `?zakazka=` zúží Přehled na jednu zakázku (přepínač jen při víc rozpracovaných). Menu: Přehled,
Zprávy, Kalendář (adresa `/klient/konzultace`, nahoře Termíny), Faktury. Kontakt pro klienty: Profil
› Kontakt pro klienty (`components/admin/client-contact-card.tsx`, `app/client-contact-actions.ts`,
`lib/admin/client-contact.ts`) do `admin_settings.client_contact`, trigger `portal.sync_studio` do
`portal.studio`; prostor čte `loadStudio` (`lib/portal/studio.ts`, cache požadavku) pro kartu, levý
sloupec a telefon v hlavičce na mobilu. Tvar, dostupnost v pražském čase a popis hodin:
`lib/client-contact/schema.ts`. Bezpečnost DECISIONS #065. Testy, které pouštějí celé
`portal-grants.sql`, volají `preparePortalStudio` (`lib/__tests__/helpers/portal-studio.ts`; od KP19 pouští
migrace 149 i 150).

**Proces a dohody (KP19, migrace 150, R-162, D-K25).** Položka Procesu = jeden požadavek klienta se stavem
`pending → accepted → in_progress → review → done`, vedle `postponed`/`declined` s důvodem. Data rovnou
v `portal.work_items` + časová osa `portal.work_item_events` (pořadí `seq`). Klient: u vlastní zprávy
v chatu „Chci tohle udělat" (`portal.request_work_item`), „Ano, chci" u Kryštofova návrhu
(`portal.confirm_work_item`), „Sedí" / „Ještě upravit" ke kontrole (`portal.review_work_item`); akce
`app/klient/proces/actions.ts`, stránka `/klient/proces` (filtr Co jsme si domluvili, `?zakazka=`), menu
Proces s odznakem, položky v Na tahu jste vy (`waitingItems`). Admin: záložka Proces v detailu zakázky
(`?zalozka=proces`, ruční položka, změna stavu), „Přidat do Procesu" z vybraných zpráv; akce
`app/process-actions.ts` nad `public.portal_admin_work_item_add` a `_set` (vlastní návrh potvrdí jen
klient, Hotovo dává jen klient). Čtení `lib/portal/process.ts`, `lib/admin/process.ts`, dotazy a mapování
`lib/process/map.ts`, stavy a popisky `lib/process/model.ts`, komponenta `components/process/work-items.tsx`.
Dohoda = potvrzená oběma stranami; PDF `lib/invoice-pdf/agreements.ts` přes `/api/klient/proces/[id]/pdf`
a `/api/projects/[id]/dohody` (GET). Zvonek `work_item`. GDPR: `public.portal_export_member_work_items`
(volá `scripts/portal-gdpr.mjs`), retence `public.purge_work_items_retention` z cronu `client-retention`.
Bez migrace 150 se Proces jen neukáže (`isMissingProcess`). Bezpečnost DECISIONS #066.

**Záznam práce a výkaz času (KP20, migrace 151, R-162, D-K23).** `public.work_time_entries`: zdroj
`timer` / `manual` / `claude_code`, `started_at`/`ended_at`, `minutes` (0–1440), pražský `day`, `note`,
`work_item_id` (položka téže zakázky, hlídá trigger), `activity_id`, měkké mazání `deleted_at`. Běží nejvýš
jedny stopky (unikátní index). Klient vidí jen projekci `portal.work_notes` (věta a den u položky, plní ji
trigger `portal.sync_work_note`; `portal_app` do `public` nesmí). Admin: u položky Začít / Hotovo (věta
a opravitelná délka), záznamy se Smazat + Zpět, „Číslo pro Claude Code"; v záložce Proces karta Čas na
zakázce (součet, efektivní hodinová sazba = cena / hodiny, práce bez položky se Smazat, ruční zápis).
Obrazovka **Práce › Proces** `/dashboard/proces` (data `loadWorkBoard` jedním kolem, zobrazení
`components/admin/process/board-view.tsx`): blok „Čeká na vás" (požadavky klientů k přijetí, Přijmout /
Odložit / Nebude přímo na kartě), sloupce Přijato / Pracuji na tom / U klienta (čeká na potvrzení nebo
kontrolu) / Hotovo za 14 dní, na kartě jak dlouho položka čeká (pražské dny) a hlavní krok (Začít, Poslat
ke kontrole), méně časté pod „…" (`board-item.tsx`, akce `setWorkItemStatus`); filtr podle klienta
`?klient=<portal client id>`; v hlavičce **Zapsat práci** (dialog: výběr zakázky a položky, ruční zápis
nebo Spustit stopky, i bez položky přes `startProjectTimer`, délka pak jen do výkazu); výkaz: tento týden,
tento měsíc, průměrná hodinová sazba (součet cen / součet hodin zakázek s cenou), graf 12 týdnů
(`week-chart.tsx`), po měsících a po zakázkách (hodiny a sazba z celé zakázky, nejlíp a nejhůř
vycházející). Čisté výpočty tabule `lib/process/board.ts`. Karta „Rozpracované položky" na Dnes
(`components/admin/process/today-card.tsx`, vlastní dotaz v `Suspense`). Akce `app/work-time-actions.ts`,
čtení `lib/admin/work-time.ts`, výpočty `lib/process/time.ts`, komponenty `components/admin/process/`.
Zapomenuté stopky: po 4 h zvonek `work_timer` jednou (`remindForgottenTimers` v minutovém spouštěči
`/api/cron/meeting-reminders`). Hlášení z Claude Code: `scripts/zakaziq-report.mjs --polozka <id>
[--od ISO --do ISO]` → `workItemId`, `startedAt`, `endedAt`; vstup ověří položku proti projektu
(`400 UNKNOWN_ITEM`), po schválení založí záznam trigger `work_time_from_activity` (délka jen z času od–do).
Bezpečnost DECISIONS #067.

**Shrnutí po schůzce pro klienta (KP21, migrace 152, R-162, D-K26).** `public.meeting_summaries`: koncept → `sending`
(15 s na „Zpět") → `sent`; jen v `public`, `portal_app` k ní nemá právo, poznámky „Jen pro mě" klient nikdy nevidí.
Zdroje: schůzka ve Voice (návrh od AI z přepisu, `lib/admin/client-summary/draft-ai.ts`, každý bod s citací ověřenou
`check.ts`: bod bez opory v přepisu nebo s nezaznělou částkou se vyřadí a spočítá), konzultace bez nahrávky a ruční
(prázdný koncept). Odeslání: `deliverSummary` v `store.ts` zabere řádek atomicky (`UPDATE … WHERE status = 'sending'
AND send_at <= now()`), pak zpráva do chatu zakázky (`portal_admin_post`, strop 2000 znaků), e-mail aktivním členům
z krystof@vizeon.cz (`email.ts`, idempotence) a jen zaškrtnuté „co udělám já" jako položky Procesu
(`portal_admin_work_item_add`, klient je potvrdí). `after()` čeká 15 s, minutový cron `meeting-reminders` dožene to, co
nedoběhlo (`flushDueSummaries`); retence 3 roky v `client-retention`. UI: karta u schůzky ve Voice
(`components/admin/client-summary/meeting-panel.tsx`), „Shrnutí schůzek" v záložce Proces, karta na Dnes. Akce
`app/client-summary-actions.ts`. „Co uděláte vy" jde jen do textu e-mailu a chatu (samostatný úkol klienta v Procesu
zatím není, odchylka od plánu).

**Dokumenty, podklady a komentáře do obrázku (KP24, migrace 155, R-162).** `public.project_documents` (druh `smlouva`,
`dokument` od Kryštofa, `podklad` od klienta; `visible` jen pro dokumenty) → projekce `portal.documents` bez cesty
(`portal.put_document`, trigger). Soubory v bucketu `chat-prilohy` pod `projekty/<zakázka>/dokumenty|podklady/<id>.<přípona>`,
typ podle obsahu (`sniffDocumentMime` v `lib/project-documents/sniff.ts`: PDF, PNG, JPEG, WebP, Word DOCX bez maker, prostý text), 4 MB. Admin: `lib/admin/project-documents.ts`, nahrání
`POST /api/projects/[id]/documents`, stažení `GET /api/projects/[id]/documents/[docId]`, akce `app/project-documents-actions.ts`,
karta `components/admin/documents/documents-panel.tsx` v Přehledu zakázky. Klient: `lib/portal/documents.ts`, sekce
`components/portal/documents.tsx` v detailu zakázky (`#dokumenty`, `#podklady`), nahrání `POST /api/klient/podklady`
(cestu vrací `portal.add_upload`, při chybě nahrání se řádek smaže `portal.delete_upload`), stažení
`GET /api/klient/dokumenty/[id]` (`portal.document_file`), předávací dokument `GET /api/klient/predani/[projectId]`
(`portal.handover_for_member`, jen vystavený), odkaz na nabídku z `portal.project_extras`. Zvonek `client_upload`.
Komentář do obrázku (jakýkoli viditelný obrázek včetně snímku živé verze; okomentovaný snímek obnova nesmaže, `public.media_has_pins`):
`portal.request_pin_work_item` založí položku Procesu od klienta a řádek `portal.work_item_pins` (bod 0–1); akce `commentOnImage` v `app/klient/proces/actions.ts`, lupa v `components/portal/gallery.tsx`, špendlíky
`components/project-media/pinned-image.tsx`, výřez u položky `components/process/pin-crop.tsx` (`pinCrop`, `pinPreviews`
v `lib/project-documents/model.ts`). Výmaz člena maže jeho podklady (trigger), retence `purge_documents_retention`
(cron `client-retention`), export `portal_export_member_documents` (`scripts/portal-gdpr.mjs`). Fotka v kartě Kryštofa:
`admin_settings.client_photo_*`, nahrání v Profilu `POST/DELETE /api/profil/foto` (`components/admin/client-photo-field.tsx`), klient
`GET /api/klient/foto` (`portal.studio_photo()`), `portal.studio.photo_at`, `components/portal/studio-avatar.tsx`. Bezpečnost DECISIONS #071.

**Poptávky z webu klienta (KP17, migrace 126, R-129, R-130).** Server webu, který Kryštof klientovi
postavil, po odeslání formuláře volá `POST /api/public/web-udalost` (`app/api/public/web-udalost/route.ts`)
s `Authorization: Bearer zk_web_…` a tělem `{ "druh": "poptavka" | "objednavka", "test"?: true }`.
Jen ze serveru (hlavička `Origin` = 403), bez CORS, tělo do 1 kB, limity 60/h na klíč a 300/h na IP
(`api_requests`), odpovědi 202/400/401/403/413/429/503. Ukládá se jen `project_web_events` (zakázka,
klíč, druh, čas, `is_test`) — žádné osobní údaje; **nikdy přes `lib/web-leads.ts`** (Kryštofova
schránka). Klíč webu: `lib/client-web/keys.ts` (`project_web_keys`, HMAC s `AGENT_KEY_PEPPER`, jeden
platný na zakázku, akce `app/project-web-key-actions.ts`). Čísla: `lib/client-web/stats.ts` (12 měsíců
v pražském čase), admin `loadProjectWebLeads` v kartě „Poptávky z webu" (Přehled detailu zakázky),
klient `portal.web_lead_months(member)` přes `lib/portal/web-leads.ts` — v Přehledu, panelu O zakázce
a detailu projektu; zakázka bez klíče a bez události za 12 měsíců sekci nemá. Graf
`components/client-web/web-leads-chart.tsx` (jedna řada, bez knihovny). Návod pro web
`docs/klientsky-prostor/NAPOJENI-WEBU-KLIENTA.md`. Bezpečnost DECISIONS #046.

### Jak je to v kódu (R-154, dřív S07/R-037 s Clerkem)

| Co | Kde |
|---|---|
| Identita | `lib/ws/context.ts`: `getWsIdentity()` / `requireIdentity()` přes `getClaims()` (podpis ověřený lokálně, nikdy `getSession()`); testy podstrčí `setWsAuthProvider` |
| Účet a role | `accountForUser()` → `ws.member_account(user_id)` (SECURITY DEFINER, vlastněný účet má přednost); obrazovka byznysu jedním dotazem `ws.business_scope_for_user(user_id, slug)` v `lib/ws/scope.ts` (vrací i `role`). Bez členství → `/w/novy` |
| Přihlašovací akce | `app/w/auth-actions.ts`: heslo, kód z e-mailu (`signInWithOtp` jen pro existující účty, `verifyOtp`), registrace (`startSignup`, jen s `WS_SIGNUP_OPEN`, honeypot, limit na IP), pozvánka (`createAccountFromWsInvite`, `acceptWsInvite`), zapomenuté a nové heslo, odhlášení (i „všude“). Hlášky neprozradí, co existuje; admin e-mail kód ani obnovu hesla tudy nedostane |
| Stránky | `/w/prihlaseni` (Heslem / Kódem z e-mailu, `?next=` jen uvnitř `/w` — `safeWsNext`), `/w/registrace` (zavřená = `WsSignUpClosed`), `/w/pozvanka/[kod]` (+ `/neplatna`), `/w/zapomenute-heslo`, `/w/nove-heslo` (`?prvni=1` pro první heslo), odkaz z e-mailu `/w/auth/potvrzeni` (výměna kódu za session). Formuláře `components/ws/auth/auth-forms.tsx`, rozložení `auth-shell.tsx` |
| Pozvání klienta z adminu | `lib/ws/admin/invite.ts`: `createAccountWithBusiness(owner: null)` + `ws.account_invites` (kód `zw_…`, v DB HMAC s `PORTAL_INVITE_PEPPER`, `lib/ws/invite.ts`), e-mail z krystof@vizeon.cz (`invite-email.ts`). Nová pozvánka zneplatní starou. Uplatnění `ws.redeem_account_invite` (zámek, shodný e-mail, zápis vlastníka) |
| Hook registrace | `lib/supabase/signup-hook.ts`: klíče v `user_metadata` `zakaziq_invite` (portál), `zakaziq_ws_invite`, `zakaziq_ws_signup`; každý druh vlastní hledání, vždy vázané na e-mail zakládaného účtu. Povolení k registraci (`ws.signup_permits`) drží místo e-mailu jen HMAC |
| Průvodce | `/w/novy`: člen účtu bez předplatného → krok 2 (předplatné, i pozvaný klient); bez účtu jen při `WS_SIGNUP_OPEN` krok 1 (`createBusiness`), jinak vysvětlení |
| Odchod účtu | cron `ws-gdpr` → `ws.purge_closed_accounts_with_members()` → `deleteAuthUserIfUnused` (`lib/supabase/admin-users.ts`): přístup v Supabase se smaže, jen když ho člověk nepotřebuje jinde (jiný účet, klientský prostor) a není to admin |
| Testy | `ws-db-context`, `ws-request-scope`, `ws-onboarding`, `ws-admin` (pozvánka a uplatnění), `ws-schema` (funkce a RLS pozvánek), `lib/__tests__/ws-supabase-auth.test.ts` (hook, `safeWsNext`, e-mail, žádný `@clerk/` v repu), `proxy-gate-only` (přesměrování `/w`) |

- Vypínač registrace: `WS_SIGNUP_OPEN` v `lib/ws/paths.ts` (landing page čte totéž jako `SIGNUP_OPEN`).
- Kód z e-mailu posílá Supabase přes vlastní SMTP (Resend); šablona „Magic Link" musí obsahovat `{{ .Token }}`. Bez ní přijde jen odkaz, který vede přes `/w/auth/potvrzeni` a funguje taky.

## B5. Platby

- Jeden produkt, jedna měsíční cena `STRIPE_PRICE_MONTHLY`: **249 Kč konečná cena** (provozovatel je neplátce DPH, R-018).
- Zkušební doba **14 dní zdarma s kartou**: karta se zadává hned v průvodci (Stripe Checkout, trial ve Stripe), první platba po 14 dnech. Zkušební doba jen jednou na účet. Bez předplatného jen čtení (R-038, nahrazuje R-019).
- V ceně **1 byznys a neomezeně pracovníků**. Datový model a URL počítají s více byznysy na účet (`business_id`, `/w/[byznys]`), přidání dalšího byznysu je v UI zatím vypnuté (R-026).
- Checkout se zakládá na serveru, `account_id` v metadatech. Customer Portal pro změny a zrušení.
- Webhook ověřuje podpis, každou událost uloží do `ws.stripe_events` a zpracuje jen jednou.
- Přístup řídí `hasActiveSubscription(accountId)`. Po neúspěšné platbě 7 dní lhůta, pak jen čtení. Data se nikdy nemažou, poptávky z webu se ukládají dál.

### Jak je to v kódu (S08, R-038, R-039)

| Co | Kde |
|---|---|
| SDK | `stripe` **22.6.2**, API `2026-08-26.dahlia` (verze SDK, nemění se samostatně). Klient `getStripe()` v `lib/ws/stripe.ts` (`server-only`), omezený klíč `rk_…` |
| Stav přístupu | `lib/ws/billing.ts`: `getBillingState(accountId)` → `access`: `none` (Checkout nikdy nedokončen → průvodce krok 2), `trialing`, `active`, `grace` (`past_due` do 7 dní od `past_due_since`), `read_only` (zrušeno, nezaplaceno, po lhůtě). `hasActiveSubscription()`, `canWrite()`, čistá `billingStateFrom()` |
| Jen čtení | Mutační server action začíná `const blocked = await assertWritable(ctx); if (blocked) return blocked`. Příjem poptávek z webu (S11) to **nevolá** |
| Checkout | `createCheckoutSession(ctx, { cancelPath })`: zákazník Stripe jednou na účet (`ws.accounts.stripe_customer_id`, idempotentní klíč), `trial_period_days` podle zdroje účtu (`trialDaysFor`: `self` 14, `web_client` 30, `pilot` 30; `ws.accounts.origin`, migrace 147) jen bez předchozího předplatného, `payment_method_collection: 'always'`, `locale: 'cs'`, bez `payment_method_types` (metody řídí dashboard) a bez `automatic_tax` (neplátce). Při `past_due` nový Checkout nezakládá (dvojí platba), pošle do Portalu |
| Zdroj účtu (SP02, R-134, R-163) | `ws.accounts.origin` (`self` výchozí, `web_client`, `pilot`). Zapisuje jen `createAccountWithBusiness({ origin })` z `inviteClient` v adminu (volba Typ účtu v Pozvat klienta); registrace a Workspace ho nikdy nepředávají. Trigger `trg_accounts_origin_guard` zakáže změnu roli `ws_app`. Délka jen v `trialDaysFor` (`lib/ws/billing.ts`); průvodce `/w/novy` ukazuje skutečnou délku a datum první platby. Detail klienta v adminu ukazuje typ účtu |
| Portal, doklady | `createPortalSession(ctx)` (návrat `/w/ucet`), `listInvoices(ctx)` (12 posledních dokladů ze Stripe) |
| Synchronizace | `syncSubscription(id)` vždy znovu načte předplatné ze Stripe a upsertne `ws.subscriptions` (konec období z položky předplatného, `past_due_since` drží první selhání). Účet z `metadata.account_id` předplatného, jinak zákazníka |
| Webhook | `app/api/stripe/webhook/route.ts` (syrové tělo, `constructEvent`, limit 512 kB, bez klíče 503) → `lib/ws/stripe-webhook.ts` (`HANDLED_EVENTS`, idempotence `ws.stripe_events`) |
| Stránky | `/w/novy` krok 2 (`components/ws/onboarding/subscribe-step.tsx`), `/w/predplatne?session_id=…` (návrat z Checkoutu: ověří, že relace patří účtu, synchronizuje, pak `/w?vitejte=1`), `/w/ucet` (jen vlastník: stav, Portal, doklady). Akce `app/w/ucet/actions.ts` (`startCheckout`, `openBillingPortal`), tlačítko `components/ws/billing/billing-action-button.tsx`, pruh `components/ws/billing/billing-banner.tsx` (`grace`, `read_only`) |
| Nastavení Stripe | `docs/workspace/SETUP.md` → Stripe (sandbox ZakazIQ, cena, práva klíče, Portal, e-maily, webhook, ruční test) |
| Testy | `lib/ws/__tests__/ws-billing.test.ts` (stavy, přechody, idempotence, účty se nepřepíšou, Checkout, podpis route) |

- `ws.accounts.trial_ends_at` (migrace 064) se po R-038 nepoužívá — zkušební doba je ve Stripe.

## B6. Příjem poptávek z webů

- `GET /api/public/v1/schema` a `POST /api/public/v1/requests`.
- Dva druhy klíčů na byznys: veřejný (widget, kontrola domény přes CORS) a tajný (server-server, posílá se v `Authorization: Bearer`). Tajný klíč se ukládá jen jako hash.
- Validace podle kolonek byznysu, rate limit, přiřazení zákazníka podle telefonu/e-mailu, notifikace, e-mail. Uložení poptávky nesmí nikdy shodit selhání e-mailu ani notifikace.
- Chyby vrací `{ success: false, code, error }`, `error` česky a srozumitelně.

### Jak je to v kódu (S11, R-045)

Popis API s příklady pro weby klientů: **`docs/workspace/API.md`** (zdroj pro skill `zakaziq-napojeni`).

| Co | Kde |
|---|---|
| Klíče | `lib/ws/keys.ts`: `pk_live_` + 24 znaků (v prohlížeči), `sk_live_<prefix 10>_<32>` (ukáže se jednou; v DB `secret_prefix` + HMAC-SHA256 s `WS_KEY_PEPPER`, porovnání `timingSafeEqual`). `ensureIntegration` (jedno napojení na byznys, zakládá se otevřením Nastavení › Napojený web), `rotateSecretKey`, `rotatePublicKey`, `setAllowedOrigins`, `resolvePublicKey`/`resolveSecretKey` přes `SECURITY DEFINER` funkce |
| Příjem | `lib/ws/intake/intake.ts`: `ingestRequest(source, body)` — jediná cesta pro API, widget, objednávací stránku i „Ověřit napojení“. Konfigurace byznysu → Zod (`requestInputSchema` + `fieldValuesSchema` z `lib/ws/fields.ts`) → služba, pracovník a čas (`SLOT_TAKEN` jen v režimu `slots`) → `Idempotency-Key` (`ws.idempotency_keys`) → zákazník (`findOrCreateCustomer`, ne u `test`) → uložení (`external_id` = bez duplicit) → potom záznam, upozornění, `last_used_at`, každé ve vlastním try/catch. Neaktivní předplatné = 202 + `notice` (R-045) |
| Čas | `lib/ws/intake/slots.ts` (čistá funkce): režim `slots` (otevírací doba / směny, časy konkrétního pracovníka nebo sjednocení všech způsobilých pracovníků, termíny a blokace, krok 30 min, nejdřív za 60 min, 21 dní), `free` (bez otevírací doby — zákazník navrhne, R-045), `none` (bez kalendáře). Konstanty `BOOKING` v `intake.ts` |
| HTTP | `lib/ws/intake/http.ts`: `authenticate` (tajný klíč jen bez `Origin`, veřejný jen z `allowed_origins`; nepovolená doména jde do záznamu), `respond` (CORS jen ověřenému originu), `readJson` (64 kB), `businessBySlug` |
| Rate limit | `lib/ws/intake/rate-limit.ts` nad `ws.rate_limits` (pevné okno, klíč = HMAC hodnoty, ne IP): 20/min na IP, 300/h na byznys, schema 120/min, objednávací stránka 8/10 min, ověření 10/10 min |
| Routy | `app/api/public/v1/requests/route.ts` (POST, OPTIONS), `app/api/public/v1/schema/route.ts` (GET, OPTIONS; tvar `lib/ws/intake/schema.ts`, cache 60 s; `serviceId`/`serviceIds` a `staffId` zúží nabídku, odpověď obsahuje volné skupinové `sessions`) |
| Objednávací stránka (RD07–RD09) | `app/r/layout.tsx` (Dílky, `force-dynamic`), `app/r/[slug]/page.tsx`, akce `app/r/[slug]/actions.ts` (`getOrderSlots`, `submitOrder` — byznys jen ze slugu), UI `components/ws/order/order-flow.tsx` dovolí vybrat až pět navazujících služeb nebo jednu skupinovou lekci s atomickou rezervací místa. Widget používá stejný tok přes `/r/<slug>?embed=1`. Barva byznysu přes `lib/ws/accent.ts` (jen s kontrastem ≥ 4.5 k bílé). Jen pro účet, který dokončil Checkout (migrace 099, R-077). Chyba stránky = `app/r/error.tsx` |
| Widget | `app/embed/[file]/route.ts` (`/embed/<slug>.js`, cache 5 min) + `app/embed/widget.css/route.ts`; zdrojáky `lib/ws/intake/widget-script.ts` a `widget-css.ts` (bez frameworku, shadow DOM, tlačítko nebo inline iframe se sandboxem, CSS jako externí zdroj; v prohlížeči není veřejný API klíč) |
| Rámování `/r` | `proxy.ts` → `lib/ws/intake/embed-origins.ts` (povolené domény ze slugu, cache 60 s v instanci, chyba = jen `'self'`) |
| Nastavení › Napojený web | `/w/[byznys]/nastaveni/web` (jen vlastník): prompt pro Claude Code (`lib/ws/intake/claude-prompt.ts`), tajný klíč, Ověřit napojení, odkaz + QR (PNG/SVG, `qrcode.react`), kód widgetu, povolené weby, Poslat návod webáři (`mailto:`), posledních 20 požadavků (`lib/ws/intake/log.ts`). Akce `app/w/[business]/nastaveni/web/actions.ts`, UI `components/ws/settings/web-integration.tsx`. Rozcestník `/w/[byznys]/nastaveni` |
| Zkušební poptávky | `requests.is_test`: `test: true` v API nebo Ověřit napojení. Nezakládají zákazníka ani upozornění; dotazy v `today.ts`, `calendar.ts`, `search.ts` je vynechávají (nový výpis poptávek = `AND NOT r.is_test`) |
| Testy | `lib/ws/__tests__/ws-intake.test.ts` (klíče, rotace, cizí účet, kolonky, volné časy, SLOT_TAKEN, idempotence, externalId, neaktivní předplatné, honeypot, route: 401/403/CORS/429/413, schema, widget, frame-ancestors, prompt) |

- E-mail zákazníkovi a majiteli po přijetí poptávky: `afterSave` (`intake.ts`) → `notifyNewRequest` (S15).
- Volné časy nezohledňují nepotvrzené poptávky (potvrzuje majitel).

## B7. E-maily

Resend z domény ZakazIQ, jako odesílatel jméno byznysu, Reply-To e-mail klienta. Šablony ve stylu Dílky v `lib/ws/email/` (vlastní HTML, ne React Email — R-050). Fronta `ws.outbound_messages` s opakováním. Každý typ e-mailu jde zapnout/vypnout a upravit v nastavení. Odhlašovací odkaz u všeho, co není transakční.

### Jak je to v kódu (S15, R-050)

| Co | Kde |
|---|---|
| Katalog typů, výchozí texty, proměnné `{jmeno}` `{termin}` `{sluzba}` `{razitka}` `{odmena}` `{cislo}` `{castka}` `{splatnost}` | `lib/ws/email/catalog.ts` (bez importů serveru) |
| Rozložení Dílků (tabulkové HTML, escapování, jen http/https odkazy) a složení zákaznického e-mailu | `lib/ws/email/{layout,compose}.ts` — stejná funkce pro náhled v Nastavení i odeslání |
| Fronta: `enqueueEmail` (klíč události `dedupe_key`, `sendAt`, `validUntil`), `flushAccount` (claim `FOR UPDATE SKIP LOCKED`, 5 pokusů 1/5/30/120/720 min, obsah se po odeslání maže), `flushAll` (cron) | `lib/ws/email/queue.ts` |
| Odeslání přes Resend (klíč idempotence = ID zprávy, tagy `account`/`message`/`type`), bez `WS_EMAIL_FROM` nic | `lib/ws/email/transport.ts` (`setEmailTransportForTests`) |
| Události → e-maily; nikdy nevyhodí, zákazníkům jen s aktivním předplatným, majiteli vždy | `lib/ws/email/notify.ts`: `notifyNewRequest`, `notifyBookingConfirmed`, `notifyAppointmentMoved`, `notifyRequestDeclined`, `notifyAppointmentCancelled`, `cancelPendingNotice`, `notifyVisitPaid`, `notifyRewardForJob`, `notifyPaymentFailed`, `deliver` |
| Odmítnutí, zrušení a přesun čekají 60 s (`UNDO_DELAY_MS`), „Zpět“ e-mail zruší; návrat na původní čas nepošle nic | `notify.ts` |
| Odkazy z e-mailů: podpis HMAC (klíč odvozený z `WS_KEY_PEPPER`), druhy `a` (akce majitele), `u` (odhlášení zákazníka), `n` (odhlášení novinek), `c` (.ics) | `lib/ws/email/links.ts` |
| Potvrdit / Jiný čas bez přihlášení: řádek `ws.action_tokens` (72 h, jednorázově, atomicky; selhání ho vrátí; GET nic nemění) | `lib/ws/email/action-link.ts`, stránka `/z/odkaz/[token]` |
| Odhlášení `/z/odhlasit/[token]` (+ `POST …/jedno-kliknuti`, RFC 8058), termín do kalendáře `/z/kalendar/[token]` | `lib/ws/email/public-links.ts`, `app/z/` |
| Ruční odeslání: „Komu napsat“ (koncept → fronta, souhlas se ověří i těsně před odesláním), faktura s PDF | `lib/ws/email/outbox.ts` |
| Zpráva zákazníkovi (RD16) | `sendCustomerMessage` přijímá pět šablon z `catalog.ts`; osobní zprávy se zařadí s minutou na „Zpět“ a dovolují obsluhu i po odhlášení z nabídek. Typ `customer_offer` vyžaduje souhlas, neukončený kontakt a neodhlášeného zákazníka; fronta podmínky ověří znovu před odesláním. Bez připraveného Resend transportu se otevře bezpečně sestavené `mailto:` a zpráva se netváří jako odeslaná. Zrušení čekající zprávy: `cancelQueuedCustomerMessage`, `lib/ws/email/queue.ts`; adresa: `lib/ws/email/mailto.ts` |
| Denní cron `0 5 * * *` UTC: připomínky na zítřek, faktura po splatnosti, limit DPH (80 % a 100 %), přehled dne (Po–Pá), týden (Po), měsíc (1.), novinky, odeslání fronty | `lib/ws/email/scheduled.ts`, `app/api/cron/ws-email` |
| Odeslání během dne: po akci (`deliver`, limit 2,5 s) a při živém obnovení (`/api/ws/[byznys]/zmeny`) | R-050 (Hobby = cron 1× denně) |
| Nastavení › Komunikace (RD13) | `/w/[business]/nastaveni/komunikace` shrnuje e-maily a upozornění, šablony zákaznických zpráv a test; původní `/nastaveni/emaily` přesměrovává. UI `components/ws/settings/email-settings.tsx`, nastavení `lib/ws/email/settings.ts`, ruční šablony `lib/ws/email/catalog.ts` |
| Zvonek: po otevření přečteno, „Co je nového“ z `ws.product_news` | `lib/ws/email/inbox.ts`, `components/ws/app/notifications-bell.tsx` |
| Nedoručené e-maily: webhook Resendu (podpis Svix, idempotence `webhook_events`), stížnost = odhlášení z nabídek | `lib/ws/email/resend-webhook.ts`, `app/api/resend/webhook` |

- Nový e-mail = typ v `catalog.ts` (+ CHECK `message_settings` novou migrací), složení v `compose.ts` nebo `ownerEmail`, událost v `notify.ts` s `dedupeKey`.
- Se zapnutým Klientským portálem obsahuje potvrzení, změna a připomínka termínu tlačítko „Přesunout nebo zrušit“; pravidla čte `portalRules`. Web Push je S18.

## B8. Design

Jediný platný vzhled je design systém **Dílky** (podle loga, mockup LP-D). Pravidla, tokeny a pohyb jsou ve skillu `zakaziq-design-dilky`. Žádné barvy natvrdo, žádné výchozí shadcn šedé motivy, žádné gradientové pozadí navíc, žádné emoji v UI.

Jak je systém v kódu (S01, R-027):

| Co | Kde |
|---|---|
| Tokeny (CSS proměnné, světlý + tmavý) | `app/ws-tokens.css` — platí jen uvnitř `[data-app="ws"]`, importují ho layouty Workspace, marketingu, `/r` a `/z` |
| Tailwind (`navy-*`, `ground`, `surface`, `ink`, `quiet`, `signal*`, `reward`, `danger`, `font-accent`, `font-num`, `rounded-tiny…hero`, `ease-zq`, `animate-zq-*`) | `lib/ws/tailwind-dilky.ts`, sloučeno do `tailwind.config.ts` (adminové klíče beze změny) |
| Písma Instrument Sans/Serif, JetBrains Mono (`next/font`) | `lib/ws/fonts.ts` → `wsFontVariables` |
| Kořen každé stránky Dílků | `components/ws/ws-root.tsx` (`WsRoot`): `data-app="ws"`, `data-theme`, písma, kontejner pro portály, `MotionConfig reducedMotion="user"`; téma přes `useWsTheme()` |
| UI kit (shadcn/ui upravený na Dílky) | `components/ui/` — button, input, label, select, checkbox, switch, dialog, sheet, popover, dropdown-menu, tabs, tooltip, toast, command (⌘K), calendar, badge, separator, skeleton |
| Komponenty Dílků | `components/ws/brand/` — Logo, TileField, TileGlyph, SectionLabel, AccentHeading, Money, TimeRange, NewRequestBlock, ConfirmedBlock, LoyaltyCard, EmptyState, LiveDot |
| Pohyb (Framer Motion presety) | `lib/ws/motion.ts` (`zqIn`, `zqStamp`, `zqSwap`) |
| Formát částek a času | `lib/ws/money.ts` (`formatMoney`), `lib/ws/time.ts` (`formatClock`, `formatTimeRange`, Europe/Prague) |
| Přehled celého systému | `/w/_design` (složka `app/w/%5Fdesign`), jen ve vývoji — v produkci 404 |

- Tmavý režim: `data-theme="dark"` na kořeni, Tailwind `dark:` funguje i pro něj (`darkMode` = `.dark` **nebo** `[data-theme="dark"]`).
- Portály (dialog, panel, menu, select, tooltip) se vykreslují do `WsRoot` přes `usePortalContainer()` z `components/ui/portal.tsx` — nový překryv v `components/ui/` musí předat `container`, jinak skončí v `<body>` bez tokenů.
- Toasty: `toast` z `components/ui/toast.tsx` (ne přímo `sonner`). Jdou přes jediný `<Toaster>` v `app/layout.tsx` a nesou si vlastní `data-app="ws"`. Místo potvrzovacích dialogů `toast.success('…', { undo })`.
- Plugin `tailwindcss-animate` se nepoužívá (mění `duration-*`/`ease-*` i v adminu). Animace překryvů jsou `animate-zq-fade|pop|slide-*`.

## B9. Jednoduchost (tvrdé pravidlo)

- Začátek do 3 minut: registrace, obor, název a aplikace je použitelná díky šabloně oboru.
- Jedna hlavní akce na obrazovce. Detail se otevírá v pravém panelu, ne na nové stránce.
- Žádná akce dál než dva kliky od obrazovky Dnes. ⌘K umí najít cokoli.
- Místo potvrzovacích dialogů tlačítko „Zpět" na pár sekund.
- Prázdný stav vždy říká, co udělat dál.
- Ovladatelné na telefonu jednou rukou, klikací plochy min. 44 px.

### Jak je to v kódu (S09, R-040)

| Co | Kde |
|---|---|
| `/w` | `app/w/page.tsx` — jen přesměruje na naposledy otevřený byznys (cookie `ws_byznys`, slug, HttpOnly, path `/w`), jinak první; `?vitejte=1` jde s sebou. Bez předplatného (`access: 'none'`) → `/w/novy` |
| Kostra `/w/[byznys]` | `app/w/[business]/layout.tsx` (byznys přes `requireBusiness`, stav předplatného + `BillingBanner`, funkce, upozornění) → `components/ws/app/app-frame.tsx`: postranní panel `navy-950` jen se zapnutými funkcemi (92 px na tabletu, 208 px s popisky od 1280 px), hlavička (přepínač byznysů, hledání, zvonek, „+ Nová“); při zadokovaném detailu se hledání zkrátí na ikonu. Na telefonu spodní lišta (Dnes, Kalendář, +, Zákazníci, Peníze) a menu v panelu |
| Navigace | `lib/ws/nav.ts` podle `ws.business_modules`; Poptávky a Zákazníci vždy. Hlavní menu (`navItems`) má nejvýš šest položek: Dnes, Poptávky, Kalendář, Zákazníci, Zakázky, Peníze (RD01, R-058). Peníze (`moneyItem`) vedou na první zapnutou peněžní funkci (Přehled měsíce → Faktury → Daně) a svítí na všech záložkách (`isNavActive`); `/faktury`, `/prijmy`, `/dane` a `/penize` zůstávají jako adresy. `NAV_ITEMS` je katalog všech obrazovek (`navItemForSegment`, ⌘K `paletteItems`). Nastavení v hlavním menu není: menu **Účet** (`components/ws/app/account-menu.tsx`, dole v panelu a ve výsuvném menu na telefonu) nabízí `accountLinks` — Nastavení firmy, Předplatné a doklady (`/w/ucet`), Vzhled, Zpracování údajů, Odhlásit; pracovník (nevlastník) jen Vzhled a Odhlásit. Účet svítí na `/w/ucet*` i `/nastaveni*` (`isAccountActive`). ⌘K nabízí Nastavení a Účet a předplatné jen majiteli |
| Dnes | `app/w/[business]/page.tsx` + `components/ws/app/today/`: `TodayBoard` od 1024 px staví kalendář vlevo a „Teď na řadě“ (`TodayFocus`) se zbylými poptávkami vpravo; na telefonu následují hlavní věc, poptávky a časově řazená agenda. Při zadokovaném detailu pravý sloupec ustoupí; karta zákazníka je v pravém panelu; prázdný byznys má uvítání. Data `lib/ws/today.ts` (`getTodayData` s `focus`, `pickFocus`, `getCustomerCard`, `getRequestDetail`, `getNotifications`) v jedné dávce na volání; rozložení kalendáře `lib/ws/calendar-layout.ts` (čistá funkce, bez JS v prohlížeči); skeleton `loading.tsx` |
| Stav v URL | `?detail=zakaznik:<id>` / `poptavka:<id>` / `termin:<id>` / `zakazka:<id>` / `nova-rezervace` / `nova-blokace` / `najit-cas` / `nova-faktura` = pravý panel (`lib/ws/detail-param.ts`, `components/ws/app/detail-slot.tsx` na serveru, `detail-sheet.tsx` v prohlížeči; zavření odebere parametr). Od 1280 px je panel zadokovaný (R-057): nemodální, bez ztmavení, klik vedle ho nezavře (jen přepne detail), zavírá křížek/Esc; `[data-ws-frame]` dostane `padding-right: 480px` a `[data-detail-hide]` (pravý pruh) se schová, `[data-detail-grid]` přejde na jeden sloupec — pravidlo v `app/ws-tokens.css`. Nová obrazovka s pravým pruhem tyhle značky potřebuje. Otevřený blok v mřížce má `aria-current` a rámeček (`TimeGrid` z URL, `WeekCalendar` přes `selectedId`). `?tyden=` týden (pondělí) na Dnes; starý odkaz `?zakaznik=<id>` Dnes přesměruje na `?detail=zakaznik:<id>` (RD04) |
| ⌘K | `components/ws/app/command-palette.tsx`: hledání `searchAction` → `lib/ws/search.ts` (zákazníci v účtu, poptávky a faktury v byznysu, ILIKE s escapováním), akce, přechod na obrazovky; příkaz „rezervace Tereza pátek 9:00“ rozpozná `lib/ws/command-parser.ts` (pravidla, ne AI) a otevře panel Nová rezervace s předvyplněním (jen se zapnutou akcí, viz níže) |
| Nehotové akce | `lib/ws/features.ts` (`WS_FEATURES`, `newActions`, R-043): Nová faktura zapnutá od S14; Nová rezervace a blokace zapnuté od S10, odkaz na objednání od S11. Vypnutá akce není v „+ Nová“, ⌘K, uvítání ani v panelu (ani ze sdíleného odkazu). Bez hotové akce chybí „+ Nová“ i „+“ ve spodní liště |
| Zatím nepostavené obrazovky | `app/w/[business]/[section]/page.tsx` — zástupná stránka pro zapnuté funkce; skutečná `app/w/[business]/<část>/page.tsx` má přednost (od S10 Poptávky, Kalendář, Zakázky; od S11 Nastavení) |
| Rezervované slugy | `RESERVED_BUSINESS_SLUGS` v `lib/ws/paths.ts` — pevné cesty pod `/w` (`novy`, `ucet`…). Nová pevná cesta pod `/w` = přidat sem, jinak by zakryla byznys se stejným slugem |
| Čas | `lib/ws/time.ts`: `pragueToday`, `pragueParts`, `pragueToUtc` (přes letní/zimní čas), `weekStartOf`, `formatDayShort` („pá 9. 10.“), `formatRelativeDay` |
| Ukázková data | `node scripts/ws-seed.mjs <slug> --ano` (smazání `--smazat --ano`), data v `lib/ws/demo-seed.ts` (bez runtime importů, Node 24 ho spustí bez překladu). Označená, jiných dat se nedotkne. Pozor: ověřte, kam míří `.env.local` (hlavní kopie na testovací Neon, produkce je Supabase, R-200) |
| Testy | `lib/ws/__tests__/ws-app-shell.test.ts` (čas, parser, kalendář, navigace, `?detail=`), `ws-today.test.ts` (Dnes nad ukázkovými daty v PGlite, oddělení účtů, hledání, smazání ukázky) |

- `requireWorkspace` a `requireBusiness` jsou obalené `React.cache` — layout a stránka téhož požadavku se ptají jen jednou.
- Detail se otevírá v pravém panelu přes `?detail=`, ne na nové stránce. Nový druh detailu = `DetailRef` v `detail-param.ts` + větev v `detail-slot.tsx`.
- Akce, která ještě nefunguje, se neukazuje: přepínač ve `WS_FEATURES` zapne až sezení, které ji postaví (R-043).

### Jak je to v kódu (RD04, R-058)

| Co | Kde |
|---|---|
| Hlavní věc a začátek na Dnes | `pickFocus` v `lib/ws/today.ts` (čistá funkce): nejdéle čekající nová poptávka → nejbližší dnešní termín, který neskončil → nejstarší vystavená faktura po splatnosti (jen se zapnutou funkcí Faktury, `getTodayData(…, { invoices })`) → nic. Podklady jdou v téže dávce jako zbytek Dnes (3 dotazy navíc, bez nového kola do DB), nezávisí na zobrazeném týdnu. Termín je omezený na poslední dva dny, aby index `(byznys, začátek)` neprocházel historii. `TodayFocus` nabízí hlavní akci, `TodayBoard` kalendář/poptávky a úvodní kontrolní seznam pro nastavení služeb, otevírací doby, odkazu na objednání a první poptávky; splnění se posuzuje podle konkrétního byznysu, zavření seznamu se pamatuje lokálně pro tento byznys. |
| Karta zákazníka | už není třetí sloupec. Klik na termín nebo poptávku v kalendáři otevře panel (`termin:` / `poptavka:`), ten má kartu zákazníka v sobě; `?zakaznik=<id>` přesměruje na `?detail=zakaznik:<id>` |
| Věrnostní karta (RD12) | `lib/ws/loyalty-card-view.ts` sjednocuje průběh a hlášku pro kartu v detailu zákazníka, Dnes, portálu a e-mailu. `lib/ws/loyalty.ts` používá zámek na zákazníka a program; ruční razítko i uplatnění odměny lze vrátit po dobu jedné minuty, pokud karta mezitím nedostala další událost. Akce v `app/w/[business]/zakaznici/actions.ts` ověřují Zod, účet a byznys. Nastavení ukazuje zapnutí, počet a odměnu; ostatní pravidla jsou v „Pokročilé“. Bez migrace. Testy `ws-loyalty.test.ts`, `ws-loyalty-card-view.test.ts`, `ws-email.test.ts` |
| Kontakt a zprávy zákazníkům (RD16) | `components/ws/customers/customer-contact-actions.tsx`: telefon/e-mail s voláním a e-mailovým odkazem, doplnění chybějícího údaje, návrh bezpečného sloučení duplicity, pět ručních šablon a 60 s na zrušení fronty. `lib/ws/customers.ts` hlídá účet a vazbu na byznys; kontakt normalizuje server. Vstup poptávky vyžaduje alespoň telefon nebo e-mail. Migrace 089 rozšiřuje CHECK šablon, je připravená a na Neonu nenasazená. Testy `ws-customers.test.ts`, `ws-email.test.ts`, `ws-gdpr.test.ts` |
| Nastavení (RD13) | `/w/[byznys]/nastaveni` nabízí pět částí: Firma, Nabídka, Objednávky, Zákazníci a Komunikace. Detailní cesty jsou `/nastaveni/{firma,nabidka,objednavky,zakaznici,komunikace}`; původní cesty pod `/nastaveni/{emaily,formular,funkce,oteviraci-doba,skupiny,sluzby,stavy,vernost,vzhled,web}` zůstávají jako přesměrování. Obsah formulářů používá původní komponenty nastavení, které zůstávají v samostatných souborech. Firma mění profil dodavatele a vzhled; nabídka služby, otevírací dobu a pracovníky včetně barev; ostatní části sdružují původní funkce. Přepínače a autosave nabízejí „Zpět“; závislé funkce se při vypnutí obnoví bezpečně. Psaní mění jen vlastník; pracovník uvidí informaci o oprávnění. Barvy pracovníků jsou editovatelné jen při více aktivních pracovnících, jinak se dál používají výchozí Dílků. Testy `ws-settings.test.ts` |
| Společné komponenty obrazovek | `components/ws/app/page-header.tsx`: `PageShell` (šířka `narrow` 960 / `default` 1280 / `wide` 1440, rytmus 20 px) a `PageHeader` (nadpis s akcentem, oddělovací linka, podnadpis, jedna hlavní akce vpravo, slot `help` pro „?“ z RD14). `components/ws/app/toolbar.tsx`: `Toolbar` (řádek filtrů) a `PillNav` (aktivní filtr v pilulce, ostatní textové; `segmented` pro pohled). `EmptyState` má třetí velikost `compact` do úzkého sloupce a karty |
| Kde se používají | Dnes, Poptávky, Zákazníci (`PageShell` + `PageHeader` + `PillNav`) a pohled Kalendáře (`PillNav` segmented). Kalendář a Zakázky (RD05, RD06) mají `PageShell` + `PageHeader` + `Toolbar`/`PillNav`; Peníze a Daně se upravují v RD11, Nastavení v RD13. Ukázky všech variant v `/w/_design` (oddíl 09) |
| Testy | `ws-today.test.ts`: pořadí `pickFocus`, nejstarší poptávka mimo omezený seznam a nezávislost na týdnu, dnešní termín (skončený, zrušený, zítřejší se přeskočí), faktura po splatnosti (jen s funkcí, koncept a zaplacená ne, termín má přednost), oddělení účtů |

### Jak je to v kódu (RD05 + RD06, R-059)

| Co | Kde |
|---|---|
| Rady k času | `lib/ws/slot-advice.ts` (`server-only`, `getSlotAdvice`): kolize/volno (`checkSlot` s volitelným `staffId`), „mimo otevírací dobu“ (`isWithinHours` v `lib/ws/intake/slots.ts`) a tři nejbližší volné časy z `computeSlots` (jedna logika s objednávkou, bez předstihu, kolem zadaného času). `lib/ws/slot-suggest.ts` (bez DB): `pickNearestSlots`, `AdviceDto`/`toAdviceDto`. Action `slotAdvice` (čtení, funguje i při pozastaveném předplatném); v prohlížeči `useSlotAdvice` (pauza 250 ms, starší odpověď nepřepíše novější) a `AdviceTip` + `SuggestionChips` (`components/ws/app/booking/{use-slot-advice,slot-advice-view}`) |
| Rychlé zadání | klik nebo tažení v prázdné mřížce (`TimeGrid`, pointer události) otevře `Popover` s `QuickBooking` (`next/dynamic`, načte se při prvním kliknutí): zákazník přes `CustomerPicker` (action `searchCustomers`), služba, den a čas, pracovník, rady k času. Na zařízení s hrubým ukazatelem je „Vybrat dobu“; po zapnutí svislé tažení prstem vybere vlastní délku a režim se po výběru vypne. Běžný dotyk ponechává posouvání stránky, krátký dotyk vybere začátek a délku určí služba. `createManualBooking` má volitelné `durationMin` (tažení). „Další údaje“ otevře úplný formulář a přenese `kdo`, `zakaznik` (id stálého zákazníka, `getCustomerOption`), `den`, `cas`, `sluzba`, `pracovnik` |
| Najít volný čas | `?detail=najit-cas` (`lib/ws/detail-param.ts`, panel `FindSlotForm`): služba + kdo → 8 nejbližších časů, klik otevře rezervaci s předvyplněním. Odkazy: menu „⋯“ v hlavičce Kalendáře (`calendar-actions.tsx`), akce v ⌘K a „Najít volný čas“ v prázdném dni na telefonu. Zapnuté s `WS_FEATURES.newBooking` a funkcí Kalendář |
| Potvrzení poptávky | panel poptávky: `AdviceTip` (volno / kolize / mimo otevírací dobu) a pod tlačítky `SuggestionChips` „Nebo potvrdit na jiný volný čas“ (klik potvrdí na ten čas, stav `rescheduled`); ve formuláři Jiný čas rady podle toho, co píšete. Chyba rady se jen zaloguje, poptávku jde potvrdit i bez ní |
| Aktuální čas | `components/ws/app/calendar/now-indicator.tsx` vykreslí v dnešních sloupcích pražský čas v rozsahu mřížky; sdílený `NowClock` aktualizuje indikátor po minutách a při návratu na kartu, bez požadavku na server |
| Délka termínu | `resizeAppointment` v `lib/ws/bookings.ts` + action (`15–720 min`, kolize `23P01` → „Tenhle čas už je obsazený“, `bad_length`); tažení za spodní okraj bloku v mřížce (optimisticky, se „Zpět“) a výběr „Délka“ v detailu termínu, dostupný dotykem i klávesnicí. E-mail zákazníkovi se neposílá |
| Optimistické akce | přesun a změna délky v mřížce volají `run(…, …, { refresh: false })`: `revalidatePath` v akci už vrací čerstvou stránku, druhé `router.refresh()` by jen zdržovalo. Selhání vrátí blok a toast řekne proč |
| Přehlednost | `getCalendarData` vrací `openingRows` (minuty dne, i směny pracovníků) a `staff.color`; `lib/ws/calendar-layout.ts`: `openRangesFor`, `closedSegments` (stínování mimo otevírací dobu), `freeGaps` + `gapSegments` (mezery ≥ 60 min v Den, jen v sloupci s termínem). Barva pracovníka: `lib/ws/staff-colors.ts` (`staffAccent`: uložená `#rrggbb`, jinak tokeny `--staff-1…5` v `app/ws-tokens.css`), jen při víc pracovnících; filtr `?kdo=<id>` (`StaffFilter`). Skok na datum `DateJump` (mini-měsíc z `react-day-picker` se načítá líně) |
| Telefon | `CalendarAgenda`: u každého dne „+ Rezervace“ (≥ 44 px), prázdný den nabízí Najít volný čas, termíny mají barvu pracovníka; `SwipeDays` přepne přejetím na další/předchozí období (jen vodorovné přejetí) |
| Zakázky | `/w/[byznys]/zakazky`: `?pohled=tabule\|seznam` (bez volby telefon seznam, počítač tabule), `?filtr=ceka\|po-terminu\|bez-terminu`. Pravidla filtrů v `lib/ws/job-filters.ts` (čistá funkce, `jobFlags`, `matchesJobFilter`, `countJobFilters`, `jobFactsFrom`, `parseJobFilter`, `parseJobView`); `getJobBoard` vrací i `last_end` a `closed_at`. Komponenty `components/ws/app/jobs/`: `job-card.tsx` (kompaktní karta a sdílená logika), `job-board.tsx` (tabule, přetahování myší), `job-list.tsx` (seznam po stavech bez vodorovného posunu), `use-move-job.ts` (přesun se „Zpět“ pro tabuli, seznam i panel), `job-stage-control.tsx` (stav a „Vystavit fakturu“ v panelu), `job-summary.tsx` (shrnutí nahoře a historie stavů) |
| Historie stavů | `setJobStage` zapisuje do `ws.audit_log` (`job.stage_changed`, `entity = 'job'`, `details` s názvy stavů „z“ a „na“) v téže SQL větě jako změnu; stejný stav nic nezapisuje. `getJobDetail` čte posledních 15 záznamů. Bez migrace; platí od 2026-10-18 |
| Testy | `lib/ws/__tests__/ws-calendar.test.ts` (návrhy, rady k času, mezery a stínování, barvy, délka a kolize, kontrola konkrétního pracovníka, hledání zákazníka, oddělení účtů) a `ws-jobs-board.test.ts` (filtry, pohled, data tabule, přesun, historie, cizí účet) |

### Rezervace více služeb a skupinové lekce (RD08/RD09, R-063)

- Více služeb: `components/ws/order/order-flow.tsx` a `lib/ws/intake/` přijímají nejvýše pět různých služeb; server znovu ověřuje jejich příslušnost k byznysu, pracovníka a celkovou délku. Termíny jsou sousedící řádky `ws.appointments` se stejným `group_id`; potvrzení, přesun, zrušení i obnovení zachovají skupinu jako jeden blok. Pořadí služeb poptávky drží `ws.request_services`.
- Skupinové lekce: majitel vytvoří budoucí samostatnou lekci z Kalendáře s jednou službou, pracovníkem a kapacitou 2–30. `ws.sessions` odkazuje na jeden termín pracovníka; `ws.session_attendees` a `requests.session_id` propojují jednotlivé poptávky. Server atomicky rezervuje místo i při souběžných odesláních; potvrzení účastníka nevytváří nový termín. Majitel může jednotlivé přihlášky potvrdit/odmítnout a zastavit/obnovit registraci. Odmítnutí uvolní místo; čekací listina ani souběžná obsluha více zákazníků jedním pracovníkem není.
- Migrace 090 a 091 jsou aplikované na produkci i testovací DB. Nové tabulky jsou v `seedAccount()` a mají account RLS. Testy: `ws-bookings.test.ts`, `ws-intake.test.ts`, `ws-portal.test.ts`, `ws-gdpr.test.ts`, `ws-schema.test.ts`.

### Návody (RD14)

`app/w/[business]/navody/` má rozcestník a témata; obsah je typovaný v `lib/ws/guides/index.ts`, hledání ignoruje diakritiku a návody se filtrují podle zapnutých funkcí. `HelpLink` se zobrazuje v záhlaví obrazovek. Jde o statický obsah bez nové tabulky; test `ws-guides.test.ts` hlídá existenci odkazovaných cest, filtrování a hledání.

### Jak je to v kódu (S10, R-044)

| Co | Kde |
|---|---|
| Zápisy | `lib/ws/bookings.ts` (`server-only`): `confirmRequest` (chtěný čas, nebo jiný → stav `rescheduled`; s kalendářem termín, se zakázkami zakázka v prvním rozpracovaném/novém stavu), `declineRequest`/`reopenRequest`, `createBooking` (zákazník přes `findOrCreateCustomer` podle telefonu, pak e-mailu), `moveAppointment` (vrací předchozí místo), `cancelAppointment`/`restoreAppointment`, `createBlock`, `setJobStage`, `checkSlot` (tip volno/koliduje), `ensureStaff`, `normalizePhone`. Každý zápis = jeden příkaz v transakci; pracovník, služba a stav z formuláře se dohledají v účtu i byznysu |
| Server actions | `app/w/[business]/poptavky/actions.ts`: `confirmRequest`, `declineRequest`, `reopenRequest`, `createManualBooking`, `moveAppointment`, `cancelAppointment`, `restoreAppointment`, `createBlock`, `moveJobStage`. Vstup `{ slug, … }`, čas jako `{ day: 'YYYY-MM-DD', minutes }` (Praha); `assertWritable`; `revalidatePath('/w/<slug>', 'layout')`; chyby jako české věty |
| Čtení | `lib/ws/calendar.ts`: `getCalendarData`, `getBookingOptions`, `getRequestsList` (Nové / Potvrzené = termín ještě nebyl nebo otevřená zakázka / Vyřízené), `getAppointmentDetail`, `getJobBoard`, `getChangeStamp` |
| Obrazovky | `/w/[byznys]/poptavky` (`?stav=potvrzene` nebo `vyrizene`), `/kalendar` (`?pohled=den` nebo `mesic`, `?datum=`; Den = sloupce podle pracovníků + sloupec nových poptávek, na telefonu seznam; vedle mřížky pruh Příchozí se všemi čekajícími poptávkami z `getIncoming` — od 1280 px vpravo, užší obrazovky ho mají pod kalendářem jen při nějaké poptávce, R-057), `/zakazky` (tabule podle `ws.stages`, přesun přetažením nebo výběrem) |
| Pravý panel | `?detail=termin:<id>` (Přesunout, Zrušit), `nova-rezervace` (formulář, předvyplnění `kdo`, `den`, `cas`, `sluzba`, `pracovnik`), `nova-blokace`; poptávka má Potvrdit / Jiný čas / Odmítnout a tip „Termín je volný / Koliduje s…“ |
| Komponenty | `components/ws/app/booking/` (tlačítka poptávky, formuláře, `useWsAction`, `undoToast` 8 s, `LiveRefresh`), `components/ws/app/calendar/` (`TimeGrid` s přetahováním, `MonthGrid`, `CalendarAgenda`), `components/ws/app/jobs/job-board.tsx`; karta nové poptávky `IncomingCard` v `today/incoming-list.tsx` |
| Živé obnovení | `LiveRefresh` v `AppFrame` se každých 10 s ptá `GET /api/ws/[byznys]/zmeny` s `If-None-Match` (304 bez změny, jinak nový ETag → `router.refresh()`); skrytá karta se neptá |
| Testy | `lib/ws/__tests__/ws-bookings.test.ts` (potvrzení, jiný čas, zakázka, kolize i souběžně, Zpět, cizí účet, zákazník a pracovník) |

- Odmítnutí, zrušení, přesun termínu i zakázky se provede hned a toast nabídne „Zpět“ na 8 s (`undoToast`). Potvrzení „Zpět“ nemá — termín jde zrušit.
- Návštěva musí mít pracovníka: byznys bez pracovníků dostane při prvním termínu jednoho se jménem byznysu (`ensureStaff`, R-044). Sloupce a výběr „Kdo“ se ukazují až od dvou pracovníků.
- Blokace bez pracovníka (celý byznys) DB omezení nehlídá — ukáže se v kalendáři a v tipu u poptávky, ruční rezervace přes ni projde.

### Jak je to v kódu (S16, R-051)

| Co | Kde |
|---|---|
| Veřejný portál | `/z/[token]` bez přihlášení, Dílky + akcent byznysu; čekající poptávka ukazuje jen službu, požadovaný čas a stav bez kontaktu. Po potvrzení se stejný token otevře jako termín; portál pak ukáže termín a případné další funkce. `app/z/layout.tsx` drží vynucenou CSP a `noindex` |
| Oprávnění | náhodné UUID z DB; `ws.portal_lookup` vrátí jen účet/byznys/druh/ID, pak `lib/ws/portal.ts` použije `wsDb` s RLS a filtry. Token poptávky platí jen pro nezkouškovou poptávku s připojeným zákazníkem; po výmazu zákazníka se skryje. Neplatný, cizí, archivovaný i vypnutý odkaz = stejná 404 |
| Termín | přesun a zrušení podle `businesses.settings.portal_change_hours`; volné časy z `lib/ws/intake`, současný termín se při výpočtu vynechá, konečná kolize zůstává atomicky v DB |
| Zakázka | `ws.job_updates` jsou jediné zprávy viditelné zákazníkovi; interní poznámky, kontakty a `field_values` se nenačítají. Detail v pravém panelu: `?detail=zakazka:<uuid>`, zpráva, výsledek a odkaz |
| Hodnocení a faktura | `ws.reviews`, jednou po dokončení; PDF `/z/[token]/faktura/[id]` jen pro vystavenou/zaplacenou fakturu dané zakázky, `private, no-store` |
| Veřejné akce | `app/z/[token]/actions.ts`: Zod, honeypot hodnocení, limit IP i záznamu; účet ani byznys nepřijímá z klienta |
| Testy | `lib/ws/__tests__/ws-portal.test.ts`: neplatný/cizí token, RLS, žádné interní poznámky, pravidla změny, kolize, zrušení, hodnocení a e-mail k zakázce |

### Jak je to v kódu (S14, R-049)

- Peníze: `app/w/[business]/{penize,faktury,prijmy,dane}`; obrazovka `components/ws/money/page.tsx`, formuláře a seznam odděleně v `invoice-form.tsx`, `invoice-list.tsx` a `forms.tsx`. Filtr vystavených faktur je v URL (`stav=open|overdue|paid`), součty se drží po měně; `rozsah=ucet` zahrne byznysy účtu.
- `lib/ws/money/{schema,calculations,data,ai,pdf,deadlines,reminders}`: validace, haléře a oddělené měny, čtení pod RLS, vystavení/platba přes SECURITY INVOKER funkce. Řadu a `money_issue` hlídá 080 (R-049); 088 přidává `invoice_profile` na účet a bezpečné `money_unpay`.
- Nový profil dodavatele (`app/w/[business]/nastaveni/firma`, `components/ws/money/issuer-profile-form.tsx`) smí měnit jen vlastník. `ws.accounts.invoice_profile` je výchozí pro nové doklady; uložené údaje starších faktur se nemění. Profil má `registry` (údaj o zápisu, § 435 OZ): bez něj `issueSchema` vystavení odmítne s hláškou `REGISTRY_MISSING`; plátce v EUR odmítne schéma i `issueInvoiceAction` podle uloženého profilu (`EUR_VAT_PAYER`, R-172). Snímek `invoices.issuer.registry` čte sdílený renderer PDF. Nová faktura předvyplní zákazníka z karty, poptávky nebo zakázky, hotovou zakázku a službu s cenou z ceníku. Filtry mají jedno kliknutí „Zaplaceno“ a krátké „Zpět“; 088 rozlišuje platbu vytvořenou fakturou a převzatou ze zakázky, aby se existující příjem nesmazal.
- PDF API `/api/ws/[business]/faktury/[id]/pdf` kontroluje účet/byznys/modul, vrací attachment a `private, no-store`. Přijatý soubor max. 4 MB s magic bytes `%PDF-`; uložení i přepis přijaté faktury s PDF jdou přes `POST /api/ws/[business]/faktury/prijata?akce=ulozit|prepsat` (shodný `Origin`, byznys z adresy = byznys z formuláře), protože server actions mají od Z4 strop těla 1 MB. Puppeteer/Chromium je externalizované v `next.config.mjs`, binárky přibalené k routě; písma s OFL v `lib/ws/money/assets/`. PDF dostane SPAYD QR pouze na nezaplacené vystavené faktuře v CZK s platným IBANem.
- AI přepis: existující serverový `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN`, max. 10/h/účet; při chybě ruční zadání. Odeslání faktury využívá frontu S15; tlačítko se nabízí jen při `WS_EMAIL_FROM`, `RESEND_API_KEY` a zapnuté šabloně. Nastavení odesílatele a ověření domény: `docs/workspace/SETUP.md`.
- Odhad jen ověřené sazby 2026, neplátce a CZK; paušální/skutečný/paušální-daň režim, měsíce činnosti, vedlejší činnost, minima, sleva a zálohy. DPH za kalendářní rok, příjmy jen vodítko obratu. /api/ws/[business]/dane/kalendar nabízí ICS s připomínkou 7 dní předem. Zdroje a omezení: [MONEY.md](workspace/MONEY.md).

### Jak je to v kódu (RD11, R-063)

- Přehled Peněz a průvodce Daněmi jsou v `components/ws/money/page.tsx`; odloženou částku na daně a počet faktur po splatnosti skládá stávající datová vrstva a nemění daňový výpočet.
- Režim soukromí je lokální volba zařízení (`lib/ws/privacy.ts`, `components/ws/app/privacy-toggle.tsx`); `WsRoot` přidá na označených jménech a částkách rozostření přes tokeny Dílky. Data ani oprávnění v DB nemění.
- Admin přehled Workspace v `lib/ws/admin/clients.ts` už nečte poznámky, volný obsah auditu ani obsah tabulek zákazníků, poptávek, termínů a peněz; zůstávají jen souhrny účtů, předplatného, byznysů a členů týmu. Připojení vlastníka tabulek má dál technickou možnost číst schéma `ws`; omezení se týká kódu admin konzole. Bez nové migrace; `ws-admin-privacy.test.ts`.

### Jak je to v kódu (S13, R-054)

| Co | Kde |
|---|---|
| Rozcestník a podstránky | `app/w/[business]/nastaveni/{firma,funkce,sluzby,oteviraci-doba,formular,stavy,vernost,skupiny,web,emaily,vzhled}`; profil dodavatele v `firma` mění jen vlastník, ostatní Nastavení vyžaduje `requireRole(ctx,'owner')`. Akce `app/w/[business]/nastaveni/actions.ts` (`prepare`: Zod slugu, vlastník, `assertWritable`), data `lib/ws/settings.ts` → `getSettingsData` |
| Otevírací doba a směny | `ws.opening_hours`: `staff_id NULL` = firma, jinak směny pracovníka; uložení nahradí celý týden (`saveWeekHours`). Pracovník bez řádků pracuje podle firmy. Týden ↔ řádky a kontrola překryvu `lib/ws/hours.ts` (bez DB, sdílí ho formulář), editor `components/ws/settings/week-hours-editor.tsx`. Prázdná doba firmy = zákazník si čas navrhne sám (R-045) |
| Pracovníci | `saveStaff`, `setStaffActive` (posledního aktivního skrýt nejde — `ensureStaff` by založil nového); UI `components/ws/settings/team-settings.tsx` |
| Dovolené a zavřeno | celé dny jako blokace `ws.appointments kind='block'` (`addTimeOff` → `bookings.createBlock`), s pracovníkem hlídá DB překryv, bez pracovníka = celá firma. Zrušení přes `cancelAppointment` + „Zpět“ |
| Kdo dělá službu | `ws.service_staff` ukládá `saveService` se `staffIds` v jedné dávce; prázdné = kdokoli; pracovník z jiného byznysu se vynechá. Volba se ukazuje od dvou aktivních pracovníků |
| Pořadí přetažením | `components/ws/settings/sortable-list.tsx` (`@dnd-kit`, myš, prst za úchyt, klávesnice, české hlášky pro čtečku), uloží `reorderSettings` → `reorder` (`unnest … WITH ORDINALITY`) pro služby, pracovníky, kolonky a stavy; při chybě se pořadí vrátí |
| Testy | `lib/ws/__tests__/ws-settings.test.ts` (týden, směny a volné časy, cizí účet, poslední pracovník, přiřazení služeb, pořadí) |

## B10. Texty

Česky, obyčejnými slovy, oslovení „vy". Žádná technická slova v UI („Potvrdit termín", ne „Změnit stav na confirmed"). Texty podle skillu `zakaziq-ux-texty-cs`; marketingové texty a e-maily projdou skillem `humanize-text-cs`. Nikdy si nevymýšlej čísla, reference ani citace; chybějící údaj = zástupný text `[DOPLNIT]`.

## B11. Konvence kódu

- App Router, server components jako výchozí, `'use client'` jen kde je stav nebo interakce.
- Mutace jako Server Actions v `app/w/**/actions.ts`, vstup vždy přes Zod.
- Výsledek akce `{ ok: true, data } | { ok: false, error }`, žádné throw do UI.
- Komponenty Workspace v `components/ws/`, sdílené UI v `components/ui/`.
- Pojmenování: soubory kebab-case, komponenty PascalCase, DB snake_case.
- Žádné `any`, žádné tiché `catch {}`; chyby logovat se `account_id` a bez osobních údajů.

## B12. Testy a kontrola před commitem

1. `npm run build` a `npm test` prochází. Když běží `next dev`, build přes `npm run build:check` (Next 16 má výstup dev serveru zvlášť v `.next/dev`).
2. Nové pravidlo (oddělení účtů, razítka, segmenty, webhooky) má test ve Vitestu.
3. Admin stránky `/login`, `/dashboard`, `/dashboard/finance`, `/p/[token]` fungují jako předtím.
4. UI změna: porovnat s mockupem a s pravidly Dílky, zkontrolovat šířku telefonu.
5. CI (`.github/workflows/ci.yml`) pouští na `main`, `workspace`, `ws/**` a v PR `npx tsc --noEmit` a `npm test` (Node 24, bez secrets a DB); build dělá Vercel u každého pushe. `security.yml` běží na stejných větvích.
6. Testy nemíchají pevná data s `now()`: termín „teď + pár dní“ narazí na pevný termín, až ten den přijde (2026-11-03 tak spadl `ws-email.test.ts`). Pevná data, nebo `now()` daleko od nich; úklid nastavení v `finally`.
7. Chyba obrazovky mimo admin = `error.tsx` se společným `ErrorScreen` (`components/ws/error-screen.tsx`): „Zkusit znovu“ (`retry`) a odkaz na bezpečné místo, bez kódu chyby. Jsou v `app/w`, `app/w/[business]`, `app/r`, `app/z`, `app/klient`, `app/(marketing)`; kořen `app/global-error.tsx` (i pro admin, vlastní `<html>` a tokeny Dílků).

## B13. Bezpečnost

> Platí pro **celé repo** (admin, Workspace, landing page), nejen pro Workspace. Zavedeno v S02 podle skillu `web-security-setup`.

### Bezpečnostní paměť — čti první

Stav zabezpečení je v `.claude/security/`:

| Soubor | Obsah | Kdy číst |
|---|---|---|
| `STATE.md` | současný stav, threat model, otevřené položky, „neměnit bez zeptání" | na začátku každého sezení, které sahá na hlavičky, CSP, proxy, API nebo vstupy |
| `DECISIONS.md` | přijaté kompromisy a proč, s datem revize | před změnou čehokoli bezpečnostního |
| `CSP-LOG.md` | každá změna CSP a funkce, která ji vyžádala | před sáhnutím na politiku |
| `AUDIT-LOG.md` | audity, review, incidenty, rotace klíčů | při vyšetřování nebo hlášení |

**Bezpečnostní změna = zápis do odpovídajícího souboru ve stejném commitu.** Do `memory/memory.md` jen odkaz.

| Změna | Zapsat do |
|---|---|
| hlavička přidaná/odebraná/změněná | `STATE.md` |
| direktiva CSP | `CSP-LOG.md` + řádek CSP ve `STATE.md` |
| přijatý kompromis | `DECISIONS.md` s datem revize |
| audit nebo code review | `AUDIT-LOG.md` |
| incident, uniklý klíč, rotace | `AUDIT-LOG.md` |

### Kde je konfigurace

| Co | Kde |
|---|---|
| Statické hlavičky (HSTS, nosniff, X-Frame-Options, CORP, COOP, Permissions-Policy…) pro všechny odpovědi | `next.config.mjs` |
| CSP s nonce per request (`strict-dynamic`), výběr profilu podle cesty | `proxy.ts` + `lib/security/csp.ts` |
| Přihlášení (Supabase Auth všude, R-105/R-107/R-154) | `proxy.ts` — `/klient`, `/w` a `/api/ws` obnovují session (`checkUserSession`) → admin (`checkAdminSession`) → CSP |
| `frame-ancestors` pro `/r/[slug]`, CORS pro `/api/public/v1/*` | `lib/security/embed.ts` (`frameAncestorsFor`, `corsHeaders`, `preflightResponse`); domény z `web_integrations.allowed_origins` — `/r` přes `lib/ws/intake/embed-origins.ts` v proxy, API přes `lib/ws/intake/http.ts` |
| Hlášení porušení CSP (SP04, CSP-LOG v12) | `report-uri` + `report-to` v `lib/security/csp.ts`, hlavička `Reporting-Endpoints` v `proxy.ts`, příjem `app/api/public/csp-report/route.ts` → `lib/security/csp-report.ts` (rozbor, bez IP a dotazu) → `lib/admin/csp-reports.ts` (tabulka `csp_reports`, migrace 148, denní agregát, nejvýš 500 nových řádků za den, mazání po 90 dnech) |
| Denní souhrn provozu (SP04, D-S5) | `lib/admin/ops-summary.ts` z cronu `send-reminders` na `ADMIN_EMAIL` přes `sendOpsSummaryEmail` (`lib/email.ts`); běhy cronů `lib/admin/cron-runs.ts` (`withCronRun`, tabulka `cron_runs`). Nový cron obalit `withCronRun` a doplnit do `CRON_MAX_AGE_HOURS` |
| Hlášení zranitelností | `public/.well-known/security.txt` (`Expires` obnovit) |
| CI: audit závislostí, gitleaks, kontrola hlaviček živého webu | `.github/workflows/security.yml`, skript `.claude/security/security-check.sh` |

- CSP: admin a vše mimo Workspace **Report-Only**, `/w`, `/r`, `/z` **vynucená**. Stránka s vynucenou CSP musí být dynamicky renderovaná (nonce dostanou jen dynamické stránky) — `app/w/layout.tsx` má `dynamic = 'force-dynamic'`. Nová veřejná část → přidat do `ENFORCED_PREFIXES` v `lib/security/csp.ts` a ověřit konzoli.
- Nonce v komponentě (vlastní `<Script>`): `headers().get('x-nonce')`. Skripty Nextu ho dostanou samy.

### Nepřekročitelná pravidla

Nejsou to stylové preference — porušení = skutečná zranitelnost v aplikaci, na které závisí cizí firmy.

**Nikdy neoslabuj CSP, aby něco fungovalo.** Žádné `unsafe-inline` ani `unsafe-eval` do `script-src` (mimo dev větev v `csp.ts`), žádný wildcard, žádné mazání direktivy kvůli chybě v konzoli. Když funkce do politiky nepasuje: vyměnit funkci, načíst skript přes nonce, nebo se zeptat. Nový zdroj = konkrétní host v `lib/security/csp.ts` + řádek v `CSP-LOG.md`.

**Nikdy secret v kódu, kam dosáhne prohlížeč.** Nic citlivého za `NEXT_PUBLIC_`, žádný Stripe secret, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL*`, Resend/Anthropic klíč ani SMTP heslo mimo serverový kód. Publikovatelné klíče (Supabase publishable, Stripe publishable, veřejný klíč widgetu) jsou v pořádku. Commitnutý secret se musí **rotovat**, ne jen smazat — a zapsat do `AUDIT-LOG.md`.

**Nikdy vstup bez validace na serveru.** Každá server action, route handler a veřejné API validuje Zodem a omezuje délku každého pole. Klientská validace je jen UX.

**Cizí text do HTML jen přes `lib/security/html.ts`** (`escapeHtml`, `safeHttpUrl`, `linkifyHtml`, `jsonForScript`) — nikdy vlastní kopie `escapeHtml`, `href` z databáze nebo cizího zdroje bez `safeHttpUrl`; hlídá to `lib/security/__tests__/xss-guard.test.ts` (#050). **Ochrana proti zahlcení má vrstvy** (Vercel WAF → brána v `proxy.ts` → předbrána limiterů → limity vstupů; Chromium jen přes semafor v `renderPdf`; tělo nahrávek a formulářů přes `readFormDataLimited`) — popis a návrh pravidel WAF v `STATE.md` → „Ochrana proti XSS a DDoS". **SQL jen parametrizovaně** (#062): hodnota jde do databáze jako parametr (tagovaná šablona nebo `$n` + `params`), do textu dotazu jen kód — konstanty, sloupce z whitelistu (`parseTableParams`, `pickAllowed`), `$n`; vzor pro `LIKE` jen přes `likeContains()` z `lib/security/sql.ts`. Nové `${…}` ve spouštěném dotazu hlídá `lib/security/__tests__/sql-guard.test.ts` (projde konstanta, jinak řádek v `REVIEWED` s důvodem). **Cizí text pro jazykový model jen přes `lib/ai/untrusted.ts`** (#062): hodnotu před vložením do rámce vyčistit `stripMarkers`/`cleanForPrompt` (neviditelné znaky pryč, každá značka `<x>` → `‹x›`), nový rámec přes `frame()`, systémový prompt jen ze serveru; když text může napsat někdo cizí a výstup se provádí, vyhodnoť `injectionSignals` a nic nespouštěj samo. Zadání pro Claude Code z textu klienta skládá jen `buildClaudeCodePrompt` (pevná pravidla, varování, bez skrytých znaků). Hlídá `lib/security/__tests__/prompt-guard.test.ts`. **Nikdy nevykresluj nedůvěryhodný vstup jako HTML.** Žádné `innerHTML` ani `dangerouslySetInnerHTML` na čemkoli od uživatele, z URL nebo z API (poptávky, poznámky, jména zákazníků, vlastní kolonky). Když HTML být musí, nejdřív DOMPurify.

**Nikdy nečti ani nezapisuj data jiného účtu.** Každý dotaz do `ws` přes `requireWorkspace()` a `account_id = ctx.accountId` (B3); `account_id` nikdy z formuláře ani URL. RLS je druhá pojistka, nikdy se nevypíná a nikdy `USING (true)` — jediná výjimka je politika jen `TO admin_app` (DECISIONS #064).

**Nikdy nepřidávej skript třetí strany bez zeptání.** Běží s plnými právy na stránce a vidí formulář, do kterého zákazník píše. Když zůstane, potřebuje záznam v `CSP-LOG.md` (a SRI hash, pokud se načítá staticky).

**Nikdy veřejný vstup bez ochrany.** Veřejné API a formuláře: rate limit, validace, honeypot nebo captcha, odeslání jen ze serveru. Webhooky a hooky (Stripe, Resend, hook registrace Supabase) vždy s ověřeným podpisem a idempotentní.

**CORS a rámování jen pro přesné domény.** CORS jen na `/api/public/v1/*` přes `corsHeaders()` — přesný origin, nikdy `*`, nikdy `Allow-Credentials`. Rámování jen `/r/*` přes `frameAncestorsFor()`. Neplatný origin se přeskočí, nikdy nerozšíří povolení.

### Pracovní výchozí stav

- `target="_blank"` vždy s `rel="noopener noreferrer"`.
- Žádný inline `<script>` ani `onclick=` atribut — CSP je zakazuje.
- Cookies: `Secure; HttpOnly; SameSite=Lax`, pokud není zapsaný důvod jinak.
- Chyby pro návštěvníky obecné a česky (B6), detaily do logu — se `account_id`, bez osobních údajů.
- Zdrojové mapy a `console.log` interních dat nepatří do produkce (`productionBrowserSourceMaps: false`).
- OAuth (případné přihlášení přes Google) přesměrováním, ne popupem — `Cross-Origin-Opener-Policy: same-origin` popup rozbije.
- Lockfile v repu; `npm audit --omit=dev --audit-level=high` čistý před spuštěním (dnes výjimka, `DECISIONS.md` #006).

### Skilly

| Situace | Skill |
|---|---|
| nový projekt nebo chybí hlavičky | `web-security-setup` |
| psaní/změna formulářů, API rout, DB dotazů, uploadů, env; před commitem a deployem | `web-security-review` |
| po deployi a pravidelná kontrola živého webu | `web-security-audit` |
| začátek sezení, zápis bezpečnostní změny | `web-security-memory` |

### Checklist před produkčním deployem

- [ ] `npm audit --omit=dev --audit-level=high` čistý (nebo výjimka v `DECISIONS.md`)
- [ ] v diffu žádný nový secret (`git diff` + gitleaks v CI)
- [ ] nové vstupy validované na serveru, nové dotazy do `ws` filtrují `account_id`
- [ ] CSP pokrývá všechno nové — konzole čistá na dotčených stránkách
- [ ] `.claude/security/` aktualizované pro všechno bezpečnostní v téhle změně
- [ ] po deployi: `bash .claude/security/security-check.sh <adresa>` a výsledek do `AUDIT-LOG.md`

### Když si nejsi jistý

Zeptej se. Zbytečná otázka stojí minutu; potichu oslabená politika nebo uniklý klíč stojí důvěru firem, které Workspace používají — a objeví je někdo jiný.

---

# Společné

## Git

| Oblast | Větev | Commit | Formát zprávy |
|---|---|---|---|
| Workspace + landing page | `workspace` | po každém uceleném kroku | `oblast: co se změnilo`, např. `ws/poptavky: potvrzení jedním klikem` |
| Admin konzole | `main` | jen na požádání | `feat: …`, `fix: …`, `refactor: …`, `chore: …`, `docs: …` |

Zprávy česky, *co a proč*. Nic nepushovat na `main` bez souhlasu (push = produkční deploy). Secrets nikdy do repa, `.env.local` nikdy necommitovat ani nevypisovat.

## Nikdy

- Neměnit admin konzoli bez výslovného zadání.
- Nečíst ani nezapisovat data jiného účtu.
- Nemazat data klientů (kromě GDPR výmazu na žádost).
- Nevymýšlet obsah, čísla, recenze ani reference.
- Nepoužít `force`/`--no-verify`, nepřepisovat historii gitu.

## Paměť projektu (pro všechny AI nástroje)

Kontinuita mezi sezeními žije ve složce `memory/` (R-013) — sdílená paměť mezi sezeními a agenty. **Rozhodnutí, které není zapsané v `memory/rozhodnuti.md` (s řádkem v rejstříku `memory/memory.md`), neexistuje.**

| Soubor | Co v něm je |
|--------|-------------|
| [`memory/index.md`](../memory/index.md) | Mapa — kde co najít (dokumenty i kód podle úlohy) |
| [`memory/pravidla.md`](../memory/pravidla.md) | Pravidla paměti — co se kam zapisuje, kdy a v jakém formátu |
| [`memory/memory.md`](../memory/memory.md) | Živý stav: aktuální stav, rozhodnutí s důvody, otevřené problémy, changelog |

**Povinné:** po každé dokončené změně zapiš záznam do changelogu v `memory/memory.md` podle `memory/pravidla.md`. Změníš-li technický fakt popsaný v tomto souboru (tabulka, routa, env, pravidlo), oprav ho tady ve stejném commitu.
