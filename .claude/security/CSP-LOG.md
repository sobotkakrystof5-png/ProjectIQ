# CSP changelog

> Každá změna Content-Security-Policy a funkce, která ji vyžádala.
> Smysl: umět s jistotou odebrat zastaralý zdroj.
> Kód politiky: `lib/security/csp.ts` (profily `admin` a `workspace`).

Formát:

```
## vN — YYYY-MM-DD
Změna: direktiva + hodnota přidaná/odebraná
Kvůli: konkrétní funkce
Ověřeno: stránky, prohlížeče, konzole čistá ano/ne
```

---

## Stav před v1 (zděděno)
Do 2026-10-08 žádná CSP. Ostatní hlavičky (X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, HSTS) v `next.config.mjs` od 2026-06-16.

## v1 — 2026-10-08
Změna: první politika, nonce + `strict-dynamic`. Admin profil Report-Only, Workspace (`/w`, `/r`, `/z`) vynucená.

Základ (oba profily):
```
default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none';
form-action 'self'; script-src 'self' 'nonce-…' 'strict-dynamic' https:;
style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:;
connect-src 'self'; frame-src 'none'; worker-src 'self' blob:; manifest-src 'self'
```
+ `upgrade-insecure-requests` jen vynucená; dev `'unsafe-eval'` a `connect-src ws: wss:` (HMR).

Zdroje navíc a proč:

| Zdroj | Profil | Kvůli |
|---|---|---|
| `style-src https://fonts.googleapis.com`, `font-src https://fonts.gstatic.com` | admin | Inter přes `@import` v `app/globals.css` |
| `frame-src https://www.tradingview-widget.com` | admin | graf TradingView v `/hub/finance` (`components/TradingViewChart.tsx`). Skript z `s3.tradingview.com` pouští `strict-dynamic` (vkládá ho náš skript) |
| `object-src 'self'`, `frame-src 'self'` | admin, jen `/dashboard/faktury/*` | náhled PDF faktury v `<object>` — Chrome ho hlásí pod `frame-src` |
| `frame-ancestors 'self'` (+ domény klienta od S11) | workspace, `/r/*` | objednávací stránka vkládaná do iframe |
| `style-src 'unsafe-inline'` | oba | DECISIONS #002 |

Ověřeno (produkční build lokálně, headless Chrome 2026-10-08, přihlášený admin):
- Bez hlášení: `/dashboard`, `/dashboard/{calendar,calls,dokoncene,hodnoceni,naklady,faktury,sablony,vizeon,notifications,profil}`, detail zakázky + šablona, detail faktury (PDF se načte, 200), `/alteno`, `/alteno/rezervace`, `/hub`, `/hub/{byznys,plany,projekty,school,sport,finance}` (TradingView iframe běží).
- `/login`: 14 hlášení `script-src` — stránka je statická, skripty bez nonce (DECISIONS #001). Brání vynucení admin CSP.
- `/p/[token]`: 1 hlášení `unsafe-eval` — sonda `new Function("")` v Zod 4 (`allowsEval`), chycená v try/catch, Zod pak jede bez JIT. Funkčně nic. Ve Workspace řešit `z.config({ jitless: true })`.
- `/w/_design` (dev, vynucená): stránka funguje včetně hydratace (přepnutí tmavého režimu); zablokovaný jen adminův `@import` Inter z `globals.css` (DECISIONS #003).
- Odebráno při ladění: `frame-src https://s.tradingview.com` — iframe z něj nechodí.
- Safari zatím neověřeno (není tu) — udělat při přepnutí adminu na vynucenou.

## v2 — 2026-10-08
Landing page do vynucené CSP (DECISIONS #007, R-033): `/`, `/podminky`, `/ochrana-udaju`, `/zpracovatelska-smlouva` jako přesné cesty v `ENFORCED_PATHS` (`lib/security/csp.ts`, test). Profil `workspace`, žádný nový zdroj. Layout `app/(marketing)` je `force-dynamic`. Ověřeno 2026-10-08 v headless Chromu (produkční build, 390–1440 px, `/`, `/podminky`, `/w/registrace`): stránky i hydratace fungují, jediné hlášení je zablokovaný adminův `@import` Inter z `globals.css` (jako na `/w`, otevřený problém v `memory/memory.md`). Safari neověřeno.

## v3 — 2026-10-09
Změna: jen na `/w/*` (profil `workspace`): `connect-src https://<Frontend API Clerku>`, `img-src https://img.clerk.com`, `frame-src https://challenges.cloudflare.com`. `script-src` beze změny.
Kvůli: přihlášení a registrace přes Clerk (S07). Host Frontend API se bere z `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (`clerkFrontendApiHost()`, base64 `<host>$`, kontrola tvaru hostu, neplatný klíč = nic) — dev `ultimate-chimp-4657.clerk.accounts.dev`, produkce bude `clerk.zakaziq.cz`. Skript clerk-js jde z toho hostu s naším nonce (`ClerkProvider dynamic` čte `x-nonce`), Turnstile a chunky clerk-js pouští `strict-dynamic`. Turnstile (bot ochrana registrace) běží v rámečku z `challenges.cloudflare.com`. Telemetrie Clerku vypnutá (`telemetry={false}`), `clerk-telemetry.com` proto v politice není. Landing, `/r`, `/z` a admin Clerk nedostávají (test v `lib/security/__tests__/csp.test.ts`).
Ověřeno: produkční build lokálně, headless Chrome i Chrome 2026-10-09, `/w/prihlaseni` a `/w/registrace` na 390 a 1280 px — formuláře Clerku se vykreslí a hydratují, žádné hlášení CSP od Clerku. Jediné porušení zůstává adminův `@import` Inter (známé). Turnstile se v dev instanci nezobrazil (neověřeno v rámečku), přihlášení přes Google a ověření kódem neprošly ručně (zakládání účtu dělá Kryštof). Safari neověřeno.

## v4 — 2026-10-10
Změna: `frame-ancestors` na `/r/<slug>` = `'self'` + povolené domény byznysu (`web_integrations.allowed_origins`) místo jen `'self'`. Nový zdroj žádný, `script-src` beze změny.
Kvůli: vložení objednávací stránky do iframe na webu klienta (S11). Domény bere middleware přes `lib/ws/intake/embed-origins.ts` (SECURITY DEFINER `ws.business_by_public_slug`, cache 60 s v instanci, chyba DB nebo neznámý slug = jen `'self'`), každá prochází `normalizeOrigin` (jen `https://host[:port]`, bez wildcardu). Widget `/embed/*.js` a API `/api/public/v1/*` CSP nemají (běží na cizím webu / JSON).
Ověřeno: lokálně dev 2026-10-10 — `/r/ahoj` bez povolené domény `frame-ancestors 'self'`, s `https://example.com` `frame-ancestors 'self' https://example.com`; stránka v Chromu na 390 px funguje s vynucenou CSP. Produkční build a Safari neověřeno.

## v5 — 2026-10-17
Změna: CSP přepnuta do vynuceného režimu pro všechny cesty (`cspProfileFor()` vrací `mode: 'enforce'` i pro profil `admin`). Nový externí zdroj nepřibyl. `/login` dostal dynamický layout (`app/(auth)/login/layout.tsx`), aby Next.js připojil nonce ke skriptům.
Kvůli: S19 vyžaduje vynucenou CSP před spuštěním; předchozí blokace statického `/login` je odstraněna. Zásah do adminu je součástí výslovného zadání S19.
Ověřeno: CSP hlavičky Preview S19 obsahují `default-src`, `frame-ancestors`, `base-uri`, `form-action`, `object-src 'none'`; bez holého `unsafe-inline`, `unsafe-eval` a wildcard ve `script-src`. Chrome landing page se vykreslila a v zaznamenaných warn/error zprávách nebylo CSP porušení. Vercel Preview build READY. Safari, admin login a přihlášení Workspace neověřeny; Chrome konzole hlásila chybu konfigurace NextAuth. Produkce stále běží ze staršího `main` bez CSP.
Poznámka: výchozí statická 404 může být bez hydratace; viz DECISIONS #015. Do produkce nenasazovat, dokud se CSP neověří po deployi.

## v6 — 2026-11-01
Změna: cesty `/klient` (klientský prostor, KP05) dostaly profil `workspace` (vynucený) a stejné zdroje Clerku jako `/w`: `connect-src` Frontend API Clerku, `img-src img.clerk.com`, `frame-src challenges.cloudflare.com`. Nový externí host nepřibyl. `script-src` beze změny (nonce + strict-dynamic), žádné `unsafe-inline`/`unsafe-eval`, žádný wildcard. `Permissions-Policy` má `microphone=(self)` i na `/klient/*` (hlasový požadavek, DECISIONS #018).
Kvůli: přihlášení klientů přes Clerk, přehled zakázek a hlasový požadavek.
Ověřeno: testy `lib/security/__tests__/csp.test.ts` (profil, Clerk zdroje jen na `/w` a `/klient`, `/klientela` nechytá). Skutečné přihlášení přes Clerk na `/klient` v prohlížeči neověřeno.

## v7 — 2026-11-11
Změna: žádná. Politika i zdroje zůstávají, jen se přesunula stránka, která TradingView potřebuje: graf je po zrušení Hubu (AD03, R-087) na `/dashboard/finance` místo `/hub/finance`. `frame-src https://www.tradingview-widget.com` platí pro celý profil `admin`, takže se nic nepřidávalo ani neubíralo; přepsaný je jen komentář v `lib/security/csp.ts` a řádek v tomhle záznamu. Adresy `/hub/*` teď trvale přesměrovávají (`lib/legacy-redirects.mjs`) a dál spadají do profilu `admin` i do `X-Robots-Tag: noindex` (vzor `notIndexed` v `next.config.mjs` je nechává v seznamu).
Kvůli: přesun obrazovek Hubu do `/dashboard`.
Ověřeno: testy `lib/security/__tests__/csp.test.ts` (profil `admin` pro `/dashboard/finance`, Clerk zdroje jen na `/w` a `/klient`). Graf TradingView na `/dashboard/finance` v prohlížeči neověřen — admin agent lokálně neotevře (chybí heslo).

## v8 — 2026-11-11
Změna: **zúžení**. Z profilu `admin` odebrané `style-src https://fonts.googleapis.com` a `font-src https://fonts.gstatic.com`. Nic nepřibylo. Profil `admin` platí i pro `/login`, `/p/[token]` a `/h/[token]`, takže výjimka padá i tam.
Kvůli: AD04 (R-081) smazal `@import url(fonts.googleapis.com … Inter)` z `app/globals.css`. Celé repo je na Instrument Sans přes `next/font/google`, který písmo servíruje z vlastní domény (`/_next/static/media/*`), takže na Google Fonts už nic nesahá.
Ověřeno: produkční build + `next start` lokálně 2026-11-11. Hlavičky `/login`, `/p/[token]`, 404: `style-src 'self' 'unsafe-inline'`, `font-src 'self' data:` — bez `fonts.*`. HTML `/login` ani žádný ze tří servírovaných CSS souborů `fonts.googleapis` neobsahuje (0 výskytů), `<html>` nese třídy písem a paleta je v CSS na `:root`. Testy `lib/security/__tests__/csp.test.ts` (profil `admin` i `/login` bez `fonts.*`) a `lib/__tests__/fonts-dilky.test.ts`. V prohlížeči s přihlášeným adminem neověřeno (agent nemá heslo); blokovat ale nemá co — zdroj, který výjimku potřeboval, v kódu není.

## v9 — 2026-11-15
Změna: z profilu `workspace` na `/klient/*` odebrány zdroje Clerku — `connect-src https://<frontend api Clerku>`, `img-src https://img.clerk.com`, `frame-src https://challenges.cloudflare.com`. `/w` je má dál.
Kvůli: klientský prostor se od R-107 přihlašuje přes Supabase Auth **na serveru** (server actions), prohlížeč na Supabase ani na Clerk nesahá. Politika se zpřísnila, nic se nepřidalo.
Ověřeno: produkční build + `next start` lokálně — hlavička `/klient/prihlaseni` bez slova `clerk`; testy `lib/security/__tests__/csp.test.ts` a `lib/__tests__/portal-supabase-auth.test.ts`. V prohlížeči neověřeno (stránky jsou serverové formuláře bez skriptů třetích stran).

## v10 — 2026-11-15
Změna: z profilu `admin` odebráno `frame-src https://www.tradingview-widget.com`. Admin má zase `frame-src 'none'`, jen `/dashboard/faktury/*` dál `'self'` (náhled PDF).
Kvůli: graf ETF z Finance › Osobní zmizel na přání Kryštofa (`components/TradingViewChart.tsx` smazaný), skript ani iframe TradingView se už nenačítají. Politika se zpřísnila, nic se nepřidalo.
Ověřeno: testy `lib/security/__tests__/csp.test.ts`. V prohlížeči neověřeno.

## v11 — 2026-11-27
Změna: z profilu `workspace` na `/w/*` odebrány zdroje Clerku — `connect-src https://<frontend api Clerku>`, `img-src https://img.clerk.com`, `frame-src https://challenges.cloudflare.com`. Funkce `clerkFrontendApiHost` a volba `clerkHost` v `buildCsp` zmizely. Všechny cesty mají zase `connect-src 'self'` a `frame-src 'none'` (kromě náhledu PDF v adminu).
Kvůli: Workspace se od R-154 přihlašuje přes Supabase Auth **na serveru** (server actions), Clerk z repa odešel (DECISIONS #059). Politika se zpřísnila, nic se nepřidalo.
Ověřeno: `npm run build` + `next start` lokálně — `/w/prihlaseni`, `/w/registrace`, `/w/zapomenute-heslo` vracejí 200 s `connect-src 'self'`, konzole prohlížeče bez chyb (Playwright, 390 a 1280 px); testy `lib/security/__tests__/csp.test.ts` a `proxy-gate-only.test.ts`.

## v12 — 2026-11-28
Změna: do obou profilů (admin i workspace) přidané `report-uri /api/public/csp-report` a `report-to csp-endpoint`, k tomu hlavička `Reporting-Endpoints: csp-endpoint="<origin>/api/public/csp-report"` (nastavuje `proxy.ts`). Žádný zdroj se nepřidal ani neubral, v devu se hlášení nezapíná.
Kvůli: SP04 hlídání provozu — porušení CSP v produkci dosud nikdo neviděl. Routa `app/api/public/csp-report/route.ts` (tělo do 16 kB, 30 hlášení za minutu na IP v paměti, brána v `proxy.ts`) ukládá jen denní agregát do `csp_reports` (migrace 148, bez IP, cesta bez dotazu, id → `:id`, zdroj jen origin nebo klíčové slovo, rozšíření prohlížeče se zahazují). Počty jdou do denního souhrnu provozu.
Ověřeno: `npm run build` + `next start` lokálně — `/` vrací obě direktivy a `Reporting-Endpoints`, POST hlášení 204, neplatný JSON 400; testy `lib/security/__tests__/csp.test.ts`, `app/api/public/csp-report/__tests__/route.test.ts`. Skutečné hlášení z prohlížeče na produkci zatím neověřené.

## v13 — 2026-12-23
Změna: `/tym` přidané do `WORKSPACE_PREFIXES` v `lib/security/csp.ts`, tedy do vynuceného profilu `workspace` s nonce (stejně jako `/klient`). Žádná direktiva se nemění.
Kvůli: prostor Tým (R-214, TM02, DECISIONS #106). Přihlášení běží v server actions, prohlížeč mluví jen se `'self'`; QR kód ověřovací aplikace je `data:` obrázek, který `img-src` už povoluje; obrázky a dokumenty zakázky jdou z vlastních rout `/api/tym/*`.
Ověřeno: `npm run build:check`; dev server s dočasnou stránkou s vymyšlenými daty (390 a 1280 px) bez chyb v konzoli. Přihlášená cesta naostro neověřená.

## Čeká (zapsat jako vN při přidání)
- Přihlášení přes Google (pokud se zavede): přesměrování na Supabase a Google je navigace, ne `connect-src`; kdyby redirect po odeslání formuláře narazil na `form-action`, přidat jen to, co ukáže konzole.
- S08 Stripe Checkout: přesměrování, pravděpodobně nic; kdyby redirect po odeslání formuláře narazil na `form-action`, přidat `https://checkout.stripe.com`.

## Odebrané
- Zdroje Clerku na `/w/*` (`connect-src` Frontend API, `img-src img.clerk.com`, `frame-src challenges.cloudflare.com`) — odebráno 2026-11-27 ve v11, Workspace přešel na Supabase Auth (R-154, DECISIONS #059).
- `frame-src https://www.tradingview-widget.com` (profil `admin`) — odebráno 2026-11-15 ve v10, graf ETF z Financí zrušen.
- Zdroje Clerku na `/klient/*` (`connect-src` Frontend API, `img-src img.clerk.com`, `frame-src challenges.cloudflare.com`) — odebráno 2026-11-15 ve v9, klientský prostor přešel na Supabase Auth (R-107, DECISIONS #031).
- `style-src https://fonts.googleapis.com`, `font-src https://fonts.gstatic.com` (profil `admin`) — odebráno 2026-11-11 ve v8, protože Inter se přes `@import` už nenačítá (AD04, R-081).
