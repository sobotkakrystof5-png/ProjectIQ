# Bezpečnostní stav

> Současný stav. Přepisuje se — historie je v ostatních souborech.
> Čti na začátku každého sezení, které sahá na hlavičky, CSP, proxy, API nebo vstupy.

**Poslední aktualizace:** 2026-11-28, **ochrana proti SQL injection a prompt injection** (DECISIONS #062): hlídací testy nad AST (`sql-guard`, `prompt-guard`), escapování LIKE na jednom místě, cizí text pro model přes `lib/ai/untrusted.ts` (neviditelné znaky pryč, každá značka zneškodněná, rozpoznání pokynů pro AI), pevná pravidla v zadání pro Claude Code. Předchozí: 2026-11-27, **Workspace přes Supabase Auth, Clerk odstraněný** (DECISIONS #059, CSP-LOG v11, R-154): `/w` obnovuje session jako `/klient`, účet a roli dává jen `ws.members`, pozvánky vlastníka a povolení k registraci hlídá hook. V kódu na větvi `ws/supabase-auth`, migrace 141 neaplikovaná, nenasazeno.

Předchozí: 2026-11-23, **ochrana proti XSS a DDoS** (DECISIONS #050; audit z 2026-11-20, do `main` sloučený 2026-11-23): jeden modul pro cizí text v HTML (`lib/security/html.ts`) + test, který hlídá nebezpečné vzory ve zdrojáku, brána na IP v `proxy.ts`, paměťová předbrána před databázovými limity, strop souběhu Chromia a strop těla u nahrávek. Firewall platformy (Vercel WAF) z kódu nenastavíš — pravidla jsou navržená níž a čekají na Kryštofa. Předchozí: 2026-11-15, **klientský prostor `/klient` přešel z vývojové instance Clerku na Supabase Auth** (e-mail a heslo, registrace jen přes hook s otiskem pozvánky, pozvánka vždy vázaná na e-mail; DECISIONS #031, AUDIT-LOG 2026-11-15) a portál `/p` dostal výměnu odkazu a omezení rezervace. Předchozí téhož dne: **přihlášení do adminu přešlo na Supabase Auth** (e-mail, heslo, TOTP; DECISIONS #029). NextAuth, `ADMIN_PASSWORD_HASH` a `bcryptjs` z repa odešly, cookie se session je zpevněná proti výchozímu stavu `@supabase/ssr` (`httpOnly`, 12 h místo 400 dní) a **CSP se nemění** — prohlížeč na Supabase nesahá. Zbývá vytvořit admin účet, doplnit env do Vercelu, vypnout veřejnou registraci a omezit délku session (Otevřené položky); naživo to nikdo nezkusil. Předchozí: 2026-11-14, **úplný audit od A do Z** (AUDIT-LOG 2026-11-14): živý sken produkce 30 prošlo / 3 varování / **0 chyb**, code review celého stromu (37 routů, 47 souborů server actions, CSP, CORS, nahrávání, SQL, rate limity, CI, 311 commitů historie). Opraveno: fail-open kontrola DNS v auditním skriptu (DECISIONS #028), 500 místo 404 na čtyřech veřejných odkazech adminu, chybějící strop těla na pěti veřejných JSON routech, pět tvarů tajemství, které pouštěl `redactSensitive()`, `Vary: Origin` a localhost v CORS leadů, `Secure` u cookie motivu, očištění názvu nahraného PDF, širší `Permissions-Policy`. **Skutečný stav DNS je horší, než tu dřív stálo** — viz sekce DNS. Předchozí: 2026-11-13 nasazení modernizace (celá AD00–AD18 je na produkci od 2026-11-14, `8210f04`)

## Projekt

- Weby: jedna aplikace na `https://www.zakaziq.cz` (apex přesměrovává 308 na www), Vercel, deploy z `main`. Od 2026-11-13 je na produkci všechno najednou: admin konzole, landing page, Workspace `/w` i klientský prostor `/klient` (do té doby jen admin)
- Hosting: Vercel (Hobby, crony ve `vercel.json`); přihlášení do adminu Supabase Auth (projekt `zakaziq`, eu-central-1, jen `auth.*` — data jsou v Neonu)
- Framework: Next.js 16.4 App Router (Turbopack, React 19); `proxy.ts` běží na Node runtime (dřív edge middleware)
- Repo: github.com/sobotkakrystof5-png/ProjectIQ, soukromé: ověřit
- Kde jsou hlavičky:
  - `next.config.mjs` → statické hlavičky pro všechny odpovědi (HSTS, nosniff, X-Frame-Options, CORP, COOP…)
  - `proxy.ts` + `lib/security/csp.ts` → CSP s nonce per request, přihlášení přes Supabase Auth všude (admin DECISIONS #029, `/klient` #031, `/w` #059)
  - `lib/security/embed.ts` → `frame-ancestors` pro `/r/[slug]` a CORS pro `/api/public/v1/*`; domény z `web_integrations.allowed_origins` (`/r` přes `lib/ws/intake/embed-origins.ts` v proxy, API přes `lib/ws/intake/http.ts`)

- Workspace PDF S14: /api/ws/[business]/faktury/[id]/pdf kontroluje účet/byznys/modul a vrací přílohu; generátor bez sítě/JavaScriptu, logo se stahuje s připnutou veřejnou IPv4 a limitem. Puppeteer/Chromium externalizované, binárky trasované pro PDF. CSP/hlavičky beze změny. Review v AUDIT-LOG.

## Threat model

Co aplikace drží, a proto na čem záleží:

- [x] **Osobní údaje zákazníků firem** (jména, telefony, e-maily, historie návštěv) → GDPR, únik mezi účty je nejhorší možná chyba (izolace `account_id`, AGENTS.md B3)
- [x] **Přihlášení** — admin (Supabase Auth od 2026-11-15: e-mail, heslo a TOTP; jeden účet podle `ADMIN_EMAIL`; zámek na IP zrušen 2026-11-15, DECISIONS #030), klienti `/klient` (Supabase Auth od 2026-11-15, DECISIONS #031), firmy `/w` (Supabase Auth od 2026-11-27, Clerk odstraněný, DECISIONS #059) → krádež session
- [x] **Platby** — Stripe Checkout (přesměrování, karty nikdy u nás) → ověření podpisu webhooku, idempotence (`ws.stripe_events`)
- [x] **Faktury** (IČO, DIČ, adresy, PDF v DB) → jen za přihlášením, PDF route kontroluje session sama
- [x] **Veřejné vstupy** — poptávky z webů klientů (`/api/public/v1/*`, widget, objednávací stránka), booking API vizeon/alteno, portálové formuláře a kontaktní formulář landing (`app/(marketing)/actions.ts`) → spam, zahlcení, XSS přes uložená data; kontaktní formulář má Zod limity, honeypot, časovou kontrolu a rate limit
- [x] **Vkládání na cizí weby** — `/r/[slug]` v iframe, `/embed/[slug].js` → clickjacking, únik přes špatné CORS
- [x] **E-maily** z domény ZakazIQ přes Resend → podvržení odesílatele bez SPF/DKIM/DMARC
- [x] **Secrets** — DB, Stripe, Resend, Anthropic, Gmail app password → jen v env Vercelu (Clerk z repa odešel 2026-11-27). Klíč Supabase je `sb_publishable_…`, tedy veřejný; `service_role` v repu ani v env **není a nemá být**

Realistický útočník: automatické skenery a boti na formuláře; u SaaS zvědavý zákazník, který zkouší cizí `account_id`/slug. Nejhorší případ: data jedné firmy vidí jiná firma; doména zneužitá k phishingu jménem byznysů klientů.

## Hlavičky

| Hlavička | Stav | Poznámka |
|---|---|---|
| Strict-Transport-Security | ✅ `max-age=63072000; includeSubDomains; preload` | `preload` zděděný (DECISIONS #005), ale **doména na seznamu není** — `hstspreload.org` vrací pro apex i www `status: unknown` (ověřeno 2026-11-14), takže token je bez účinku |
| Content-Security-Policy | ✅ vynucená pro všechny cesty; profily `admin` a `workspace` | DECISIONS #003, #007, #015; živé ověření čeká na Preview |
| X-Content-Type-Options | ✅ nosniff | |
| X-Frame-Options | ✅ DENY | mimo `/r/*`, `/embed/*`, `/api/public/v1/*`; PDF faktury `SAMEORIGIN` (DECISIONS #004) |
| Referrer-Policy | ✅ strict-origin-when-cross-origin | |
| Permissions-Policy | ✅ vše zakázané (kamera, mikrofon, poloha, platby, USB, Bluetooth, serial, HID, idle-detection, screen-wake-lock, local-fonts, browsing-topics…); výjimka `microphone=(self)` jen na `/p/*`, `/klient/*` a `/dashboard/*` (diktování asistentovi) | #018, #032; `publickey-credentials-get` schválně **není** zakázané — zavřelo by WebAuthn pro budoucí 2FA adminu (audit 2026-11-14) |
| Cross-Origin-Opener-Policy | ✅ same-origin | OAuth (Google, pokud se zavede) jen přesměrováním, popup by se rozbil |
| Cross-Origin-Resource-Policy | ✅ same-origin | `cross-origin` pro `/embed/*`, `/api/public/v1/*` a obrázek novinky `/z/novinky/[id]/obrazek` (DECISIONS #013) |
| X-XSS-Protection | ✅ 0 | |
| X-DNS-Prefetch-Control | ✅ off | |
| X-Powered-By | ✅ odstraněno (`poweredByHeader: false`) | |
| X-Robots-Tag | ✅ `noindex, nofollow` | jen `/w`, `/r`, `/z`, `/embed`, `/api`, admin (`/dashboard`, `/alteno`, `/hub`, `/login`, `/p`, `/h`); landing indexovaná (S05). Nejde o ochranu — odkazy s tokenem se tím jen nedostanou do vyhledávačů |

## CSP

Verze: **v8** (CSP-LOG.md)
Režim: **vynucená pro všechny cesty**. Admin používá profil `admin`, Workspace a přesné cesty landing page profil `workspace`.
Výběr profilu: `cspProfileFor()` v `lib/security/csp.ts`

Společný základ: `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'nonce-…' 'strict-dynamic' https:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; frame-src 'none'; worker-src 'self' blob:; manifest-src 'self'` (+ `upgrade-insecure-requests` jen vynucená). Dev navíc `'unsafe-eval'` a `ws:`/`wss:`.

Třetí strany:
- admin: žádný cizí zdroj (TradingView odebrán 2026-11-15, CSP-LOG v10), na `/dashboard/faktury/*` `object-src 'self'` + `frame-src 'self'` (náhled PDF). **Google Fonts odebrané 2026-11-11** (CSP-LOG v8) — celé repo je na Instrument Sans přes `next/font`, písma jdou z vlastní domény
- Workspace `/w/*`: od CSP-LOG v11 (2026-11-27) bez cizích hostů — přihlášení přes Supabase běží na serveru. Případně Stripe (`form-action`)
- `/r/<slug>`: `frame-ancestors 'self'` + povolené domény byznysu z DB (S11, v4; chyba = jen `'self'`)

Známé výjimky: `style-src 'unsafe-inline'` (DECISIONS #002).

`/login` je nově dynamický (`app/(auth)/login/layout.tsx`) a dostává nonce. Výchozí 404 zůstává statická; její skripty se nemohou hydratovat, ale stránka neobsahuje citlivá ani uživatelská data (DECISIONS #015). Ruční průchod adminu, Chrome/Safari a produkční build čekají na Preview.

## DNS a pošta (`zakaziq.cz`)

Doménu spravuje Kryštof, nameservery WEDOS (`ns.wedos.{net,cz,eu,com}`). **Ověřeno
2026-11-14** přes 1.1.1.1, 8.8.8.8, autoritativní `ns.wedos.net` a parent `a.ns.nic.cz`.

Dřívější záznamy tady byly nepřesné: audit se pouštěl na `www.zakaziq.cz`, což je CNAME na
`bfa873afb15bb4ef.vercel-dns-017.com`. Dotaz na CAA alias následuje, takže se jako naše CAA
vykazovala Vercelovská, a SPF s DMARC vycházely jako chybějící, protože leží na apexu.
Skript to od DECISIONS #028 dělá správně a pouští se s `AUDIT_RESOLVER=1.1.1.1`, když
systémový resolver nejede.

| Položka | Stav 2026-11-14 | Cíl |
|---|---|---|
| DNSSEC | ❌ parent `.cz` nemá DS | zapnout u WEDOS |
| CAA | ❌ apex bez záznamu — certifikát smí vydat kdokoli | `0 issue "letsencrypt.org"` (+ CA Vercelu) |
| SPF apex | ❌ **chybí**, přitom doména odesílá i přijímá | `v=spf1 include:amazonses.com -all`, nebo hodnotu z Resend dashboardu podle jejich dnešní MTA |
| SPF `send` | ✅ `v=spf1 ip4:52.3.252.119 ip4:44.222.39.36 ip4:199.249.231.0/24 ~all` | ponechat podle Resendu |
| DKIM | ✅ `resend._domainkey` existuje (1024b RSA) | ponechat |
| DMARC | ⚠️ `v=DMARC1; p=none;` **bez `rua=`** — nic neblokuje a reporty nikam nechodí | doplnit `rua=mailto:info@vizeon.cz`, po 2–4 týdnech čistých reportů `p=quarantine` → `p=reject` |
| MX | ✅ apex `receive-euw1.forge.rmta.net`, `send` `feedback.forge.rmta.net` (Resend) | doména přijímá poštu, takže apex SPF je povinný |

**Proč to je nejvážnější otevřená věc:** Workspace odesílá z adresy na **apexu**
(`WS_EMAIL_FROM`, např. `rezervace@zakaziq.cz`). Legitimní pošta projde díky DKIM
`d=zakaziq.cz` a relaxed alignmentu, ale apex bez SPF a DMARC na `p=none` bez reportů
znamená, že **podvrhnout e-mail jménem `@zakaziq.cz` jde a nikdo se o tom nedozví**.
Threat model výše to má jako nejhorší případ: phishing jménem byznysů klientů.

Hodnoty SPF/DKIM vždy z Resend dashboardu, ne odsud — tady je jen tvar a zjištěný stav.

## Aplikace

- Validace na serveru: Zod ve veřejných admin API a portálových akcích ✅; Workspace povinně (AGENTS.md B11, B13)
- Izolace účtů: `requireWorkspace()` + `account_id` v každém dotazu (`lib/ws/context.ts`, `lib/ws/db.ts`) + RLS na všech tabulkách `ws` s daty účtu, role `ws_app` bez BYPASSRLS, složené cizí klíče (S06, DECISIONS #008). Testy `lib/ws/__tests__/ws-schema.test.ts` ✅. Clerk napojený do `requireWorkspace` (S07); účet zakládá jen průvodce `/w/novy` (server action, `account_id` generuje server), webhook `/api/clerk/webhook` se Svix podpisem a idempotencí (`ws.webhook_events`), bez `CLERK_WEBHOOK_SECRET` vrací 503
- Platby (S08): Stripe jen na serveru (`lib/ws/stripe.ts` se `server-only`, omezený klíč `rk_…`), Checkout a Customer Portal jako přesměrování, takže CSP se nemění. Webhook `/api/stripe/webhook`: podpis přes `constructEvent` ze syrového těla (tolerance 5 min), bez `STRIPE_WEBHOOK_SECRET` 503, limit těla 512 kB, idempotence `ws.stripe_events`, payload se neukládá a předplatné se vždy znovu načte ze Stripe. Účet z metadat podepsané události, návrat z Checkoutu ověří `client_reference_id` proti přihlášenému účtu. Spravovat předplatné smí jen vlastník
- Rate limit: admin API a portál DB-backed (`lib/api-rate-limit.ts`, `isRateLimited`) ✅; Workspace veřejné vstupy `lib/ws/intake/rate-limit.ts` nad `ws.rate_limits` (IP jen jako HMAC) ✅ S11
- Veřejné API `/api/public/v1/*` (S11): tajný klíč `sk_live_…` jen ze serveru (s `Origin` = 401), v DB prefix + HMAC-SHA256 s `WS_KEY_PEPPER`, `timingSafeEqual`; veřejný klíč `pk_live_…` jen z `allowed_origins`; Zod + délky, tělo 64 kB, `Idempotency-Key`, záznam `ws.intake_log` bez IP. Widget jen `textContent`. DECISIONS #010
- E-maily (S15): jen přes frontu `ws.outbound_messages` a Resend na serveru (`lib/ws/email/transport.ts`, `server-only`). Veškerý text v HTML escapovaný, odkazy jen http/https, předmět bez konců řádků, jméno odesílatele očištěné. Odkazy z e-mailů podepsané HMAC (klíč odvozený z `WS_KEY_PEPPER`), akce majitele jednorázové 72 h (`ws.action_tokens`), GET nic nemění, `Referrer-Policy: no-referrer`. Hromadné zprávy jen se souhlasem (ověří se i těsně před odesláním), odkaz na odhlášení + `List-Unsubscribe` jedním klikem. Webhook `/api/resend/webhook`: podpis Svix, tolerance 5 min, idempotence `ws.webhook_events`, bez `RESEND_WEBHOOK_SECRET` 503. Novinky `ws.product_news` ws_app jen čte. DECISIONS #011
- Doručení e-mailů z adminu (R-146): webhook `/api/resend/vizeon`, podpis Svix (`verifySvix`, tolerance 5 min), bez `VIZEON_RESEND_WEBHOOK_SECRET` 503, tělo do 64 kB, ukládá jen e-maily se štítkem `zakaziq=admin` a jen id, stav, čas a druh vrácení (`email_deliveries`, migrace 135). DECISIONS #054
- Klientský portál (S16): `/z/[token]` bez přihlášení, token je DB UUID. `ws.portal_lookup` (SECURITY DEFINER) vrací jen účet/byznys/druh/ID; další čtení a zápisy jdou přes RLS s oběma filtry. Neplatný, cizí, archivovaný i vypnutý odkaz = stejná 404. Akce mají Zod, honeypot hodnocení, limity na IP i záznam; PDF kontroluje vazbu faktury na zakázku a vrací `private, no-store`. Interní poznámky, kontakty a vlastní kolonky se nenačítají. DECISIONS #012
- Kontext obrazovky (RD02, od R-154): `ws.business_scope_for_user(user, slug)` (SECURITY DEFINER, migrace 141) vrací účet, roli, byznys, předplatné, funkce a byznysy jen pro účet, kde je člověk členem (`ws.members`); výsledek žije jen v paměti jednoho požadavku (klíč `accountId:slug`). Chybí-li funkce (42883), běží starý postup. DECISIONS #016
- Admin nad Workspace (S17, zpřesněno RD11): `/dashboard/klienti`, `/dashboard/novinky` čtou `ws` vlastníkem tabulek (`lib/ws/admin/db.ts`, `server-only`), každá akce `getAdmin()` (Supabase Auth). Admin zapisuje novinky a audit; poznámky `ws.account_admin_notes` už konzole nečte ani neupravuje. Klientský přehled nečte osobní/finanční obsah zákazníků, poptávek, termínů a faktur ani volné podrobnosti auditu; zůstávají agregované počty a údaje účtu, byznysů a členů týmu. Vlastník tabulek má technicky širší DB přístup (DECISIONS #017). Obrázek novinky z DB, jen PNG/JPEG/WebP podle bajtů, veřejný jen po zveřejnění. DECISIONS #013, #017
- Aktivita zakázky a hlášení z Claude Code (KP03/KP04): `project_activity` (migrace 093) drží koncepty a schválené zprávy; klient vidí jen `published` (`/p/[token]` i `/klient`), nikdy koncepty, zdroj ani příznak citlivosti. Schválení jen z adminu (`requireAuth`), citlivý koncept nejde schválit (CHECK v DB + server). Klíč projektu zapisuje jen koncepty, DECISIONS #019
- Klientský prostor (KP05–KP07, přihlášení od 2026-11-15 přes **Supabase Auth**, DECISIONS #031): `/klient` e-mail a heslo v server actions (`app/klient/actions.ts`), session v `proxy.ts` (`checkUserSession`), identita `getClaims()` v `lib/portal/context.ts`; účet vzniká jen přes hook `POST /api/auth/supabase-hook` s otiskem platné pozvánky (fail-closed, `SUPABASE_AUTH_HOOK_SECRET`), pozvánka vždy vázaná na e-mail (migrace 113), ne na `ADMIN_EMAIL`; od R-161 člen projde jen s e-mailem z tokenu shodným s e-mailem z pozvánky (`portal.member_lookup(text, text)`, migrace 146) a pozvánku posílá i potvrzení poptávky, DECISIONS #063; `next` po přihlášení jen uvnitř `/klient`. Schéma `portal` + role `portal_app` bez práv do `public`, RLS, pozvánky s HMAC hashem, zápisy jen funkcemi `portal.submit_*`, DECISIONS #020. Test oddělení `lib/__tests__/portal-isolation.test.ts` ✅ (PGlite). Požadavek, zpráva a hodnocení mají limity v DB funkcích. Přepis hlasu `POST /api/klient/transcribe` jen pro přihlášeného člena, limity po IP a členovi. **Účetní data (KP13, migrace 122):** souhrn peněz a faktury zakázky jdou do `portal.project_money` a `portal.invoices` triggerem (jen vytištěné údaje dokladu, bez ledgeru, linií, konceptů a AI přepisu), nahrané PDF archivní faktury vydá jen `portal.invoice_pdf` po kontrole členství, `GET /api/klient/faktury/[id]/pdf` ověří přihlášení sám a má limit na člena, DECISIONS #042. **Konzultace z volna (KP14, migrace 123):** klient vidí jen volné časy (`portal.free_consultation_slots`) a své konzultace (`portal.consultations`), rezervuje, přesouvá a ruší jen funkcemi `portal.book_/move_/cancel_consultation` (členství, lhůta 24 h, limity, kolize pod zámkem v DB); Meet a potvrzení dokončuje kód adminu jen podle id z DB; limit pokusů 30/10 min na člena a 15/10 min na zakázku u `/p`, DECISIONS #043. **Chat s klientem (KP15, migrace 124):** zprávy a schválení jen funkcemi `portal.post_message`/`answer_approval`, přečteno `touch_thread`; `portal_app` nevidí aktivitu admina ani cestu souboru (práva na sloupce); přílohy v soukromém bucketu `chat-prilohy` (Supabase Storage, `SUPABASE_SERVICE_ROLE_KEY` jen server), ven jen přes `/api/klient/prilohy/[id]` a `/api/zpravy/prilohy/[id]` s `nosniff` a sandbox CSP, typ podle obsahu, 4 MB na odeslání; e-mail druhé straně nejvýš 1×/h, DECISIONS #044. **Přehled klienta (KP16, migrace 125):** přehled, faktury a konzultace čtou všechny zakázky klienta jedním požadavkem přes `portalDb(clientId)`; hodnocení přes dotazník R-119 — token vydá jen `portal.client_surveys` (člen proti `app.client_id`); e-mail o hotové etapě zabírá jen vlastník funkcí `portal_phase_email_claim`, nejvýš 1× za 24 h na zakázku, DECISIONS #045. **Poptávky z webu klienta (KP17, migrace 126):** veřejný vstup `POST /api/public/web-udalost` jen ze serveru (s `Origin` 403, bez CORS), klíč webu zakázky `zk_web_…` (HMAC s `AGENT_KEY_PEPPER`, jen hlavička), limity 60/h na klíč a 300/h na IP, tělo do 1 kB; ukládá se jen druh a čas, žádné osobní údaje; klient čte jen měsíční součty přes `portal.web_lead_months`, DECISIONS #046. **GDPR prostoru (KP10, migrace 127):** export a výmaz člena jen skriptem `scripts/portal-gdpr.mjs` (funkce jen pro vlastníka, účet v Supabase přes Admin API), retence R-076 i pro témata konzultací, dotazník a stav čtení; stránka `/klient/soukromi`; inventura `docs/klientsky-prostor/GDPR.md`, DECISIONS #047. **Limit pokusů a víc firem (Z2):** přihlášení, odkaz na nové heslo a založení přístupu počítá `lib/portal/auth-limits.ts` na IP i na e-mail (HMAC) v `api_requests`, fail-open; vybraná firma v cookie `zk_klient_prostor` platí jen pro vlastní členství, DECISIONS #074
- Předání zadání do Claude Code (KP09, úroveň 2): příkaz pro terminál s textem klienta v dočasném souboru přes heredoc s náhodným oddělovačem, bez `$(…)`; test ve skutečném shellu (bash 3.2) potvrdil, že text nic nespustí. Claude Code se spouští s `--permission-mode plan` (od 2026-11-03), takže pokyny vložené do zadání nic nezmění bez schválení plánu člověkem. Plně automatické spuštění z textu klienta se nedělá
- Poptávky z webů do adminu (AD02, R-088): jedna cesta `lib/web-leads.ts` pro tři zdroje (vizeon.cz, alteno.cz, prvotka.cz). **Každý zdroj má vlastní klíč a vlastní okno rate limitu** (`<zdroj>_booking`, `<zdroj>_lead`) — uniklý klíč z jednoho repa nepustí poptávky za ostatní weby a weby si limit neberou navzájem. Klíče: `VIZEON_API_KEY`, `ALTENO_API_KEY` (objednávka s termínem, `x-api-key`, CORS allowlist podle domény), `ALTENO_LEAD_WEBHOOK_SECRET`, `PRVOTKA_LEAD_WEBHOOK_SECRET`, `VIZEON_LEAD_WEBHOOK_SECRET` (kontaktní formulář, od 2026-11-22 i vizeon.cz přes `/api/public/vizeon-leads`, R-136; `x-<zdroj>-lead-signature`, bez CORS hlaviček). Porovnání klíče `timingSafeEqual`, klíč se nikdy neloguje. Zod včetně horních délek u všech polí (doplněno v AD02), tělo jen JSON, SQL vázanými parametry. Staré adresy `/alteno/*` a `/dashboard/vizeon` přesměrovává `next.config.mjs` ze seznamu `lib/legacy-redirects.mjs` — jen na vlastní cesty pod `/dashboard`, ověřeno proti pokusu o odkaz mimo doménu
- AI asistent adminu (AD14, DECISIONS #025): `/api/ai-assistant` i server actions v `app/ai-actions.ts` jen za přihlášením, tělo přes Zod, **systémový prompt a kontext výhradně ze serveru** (`lib/ai/prompts.ts`, `lib/ai/context.ts`) — dřív šly z prohlížeče bez kontroly. Kontext nečte `pdf_data`, přihlašovací tabulky, `project_agent_keys`, env ani schéma `ws`; je zarámovaný `<kontext>` a prošlý `redactSensitive()`, stejně jako věta uživatele. Model **koná vratné akce sám** (R-111, DECISIONS #032): kontakt, termín, poznámka, stav zakázky, záloha, náklad a „faktura zaplacena" běží hned, se Zpět. Odeslání zprávy klientovi, vystavení faktury a mazání čekají na klik člověka; faktury asistent jen připraví jako koncept (R-117). Plán od modelu prochází bránou `lib/ai/plan-format.ts` a whitelistem executorů, které volají tytéž server actions jako lidský formulář. Asistent sám nic neodesílá a není na žádné veřejné routě. Rate limit 12/min, `max_tokens` a `maxDuration=60`. Názvy modelů jen v `lib/ai/models.ts` (haiku/sonnet místo opusu). Přijaté riziko: vložená instrukce v textech psaných klientem — mitigace je klik člověka, whitelist a viditelný příjemce zprávy v panelu
- Přihlášení do adminu (2026-11-15, DECISIONS #029): **Supabase Auth** (projekt `zakaziq`, eu-central-1) — e-mail, heslo a TOTP. NextAuth, `ADMIN_PASSWORD_HASH` a `bcryptjs` z repa odešly; rozsah je jen admin (`/w` a `/klient` dál Clerk), **data zůstávají v Neonu**. Dovnitř projde jen session s e-mailem `ADMIN_EMAIL` (R-001); prázdná hodnota nepustí nikoho. Zapsaný TOTP faktor **nelze přeskočit** (`aal1` session se do adminu nedostane). Ověřuje se `getClaims()` (podpis ES256 lokálně), nikdy `getSession()`; kontrola je v `proxy.ts` (od 2026-11-24 i druhý faktor) a v `requireAdminPage()` na každé stránce `app/dashboard/**` (hlídací test `admin-page-guard`; dřív jen layout a 5 z 36 stránek, audit 2026-11-24 #2). Když se na faktory nejde zeptat, nepouští se. Cookie je zpevněná proti výchozímu stavu `@supabase/ssr`: `httpOnly: true` (výchozí `false`), `secure` mimo vývoj, `sameSite: 'lax'`, platnost nejvýš 12 h (výchozích 400 dní). Přihlášení i nastavení TOTP běží **jen v server actions** — prohlížeč na Supabase nesahá, browser klient v repu není a **CSP se nemění**. Zámek na IP v aplikaci **zrušen** 2026-11-15 (DECISIONS #030) — pokusy se jen zapisují do `login_attempts`, hádání brzdí limit Supabase; hláška nerozlišuje neznámý e-mail, špatné heslo a cizí účet. Veřejnou registraci zavírá hook `before_user_created_jen_admin` (cizí účet nevznikne, `403`; ověřeno proti živé DB, **ale musí se zapnout v dashboardu**) a délku session drží strop 12 h od přihlášení z `amr` v podepsaných claims (`lib/supabase/session-age.ts`) — obojí proto, že v Supabase jsou to placené funkce a projekt je Free (R-106). Testy `lib/__tests__/admin-supabase-auth.test.ts`; **naživo neověřeno** — projekt má nula uživatelů
- Ukázka webu k nabídce a nová nabídka pro firmu (R-160, migrace 145, DECISIONS #061): ZakazIQ žádá Growth OS ze serveru (`GROWTH_OS_DEMO_URL`, Bearer `GROWTH_OS_DEMO_KEY`, jen https, bez přesměrování, 8 s), výsledek vrací `POST /api/public/nabidky/ukazka` (Bearer `GROWTH_OS_API_KEY`, 30/min, `Origin` 403, 2 kB, Zod `strict`, odkaz jen navrhy.vizeon.cz, jen k vyžádané nabídce). E-mail s ukázkou jen z karty nabídky po kliknutí. CSP beze změny
- Nabídka pro klienta (R-155, migrace 142): `/nabidka/<token>` bez přihlášení, token `uuid` přes `publicToken()`, koncept 404, jen `clientOffer` (bez odhadu hodnoty a rešerše), akce výběru varianty a otevření se Zod a limitem na IP, `noindex` hlavičkou i meta, `referrer: no-referrer`, CSP beze změny. DECISIONS #060
- Potvrzení účasti na schůzce (Z7, R-174, migrace 157): `/schuzka/<token>` bez přihlášení, token `uuid` přes `publicToken()`, po přesunu schůzky nový (trigger), starý 404; akce Zod (zpráva do 500 znaků) a limit na IP i token, `noindex` hlavičkou i meta, `referrer: no-referrer`, CSP beze změny. DECISIONS #075
- Hosté schůzky (R-177, SC01, migrace 162 — aplikovaná: testovací Neon, produkce ne): `meeting_guests` s e-mailem a telefonem hosta (kopie z kontaktu, CASCADE s událostí, právo jen `admin_app`), vlastní `attendance_token` na hosta (při kopii přenesený, po přesunu nový), stránka `/schuzka/<token>` hledá nejdřív u hostů, pak na události. Pozvánka hostovi frontou `admin_deferred` (`meeting_invite`, payload jen id), zrušení na hosta jen `sealed`. CSP beze změny. DECISIONS #078
- Konzultace z prostoru jako schůzka (R-177, SC04, migrace 163 — aplikovaná: nikde): admin ji přesune a zruší funkcemi `admin_consultation_move`/`_cancel`/`_restore` (jen vlastník a `admin_app`, `portal_app` ne) mimo lhůtu 24 h klienta; „Zpět" ze snímku rezervace v `consultation_cancellations.slot` (v DB, ne z prohlížeče; po hodině ho vynuluje spouštěč). Host u odkazu `/p` jen e-mail zakázky, ne adresa z formuláře. CSP beze změny. DECISIONS #079
- Veřejné odkazy adminu (audit 2026-11-14): token z `/p/[token]` a `/h/[token]` projde `publicToken()` (`lib/public-token.ts`), než se dostane do dotazu — `public_token` i `survey_token` jsou `uuid` a nesmyslná hodnota dřív skončila na Postgres `22P02` se stavem 500. Platí i pro `getProjectByToken()` a `submitSurvey()` v `app/portal-actions.ts`; `/api/public/portal/[token]/transcribe` to dělala správně už dřív
- Strop těla veřejných vstupů: Workspace `readJson()` 64 kB (`lib/ws/intake/http.ts`), admin od auditu 2026-11-14 `readJsonLimited()` (`lib/security/request-body.ts`) — 64 kB pro `/api/public/{agent-leads,leads}` a oba handlery v `lib/web-leads.ts`, u `/api/public/invoices` strop odvozený z `MAX_PDF_BYTES` (base64 nese PDF). Limit platí i pro `chunked` tělo bez `content-length`; ověření klíče je vždy **před** čtením těla
- Strop těla server actions (Z4, F5, audit #28): `bodySizeLimit` **1 MB** (`next.config.mjs`), platí pro všechny akce včetně veřejných. PDF faktur do 4 MB chodí přes route handlery s `readFormDataLimited`, přihlášením a shodným `Origin`: `/api/invoices/archiv` a `/api/projects/nova` (admin), `/api/ws/[business]/faktury/prijata` (Workspace, `requireWorkspace` + `requireBusiness` v akcích). Test `lib/__tests__/pdf-upload-routes.test.ts`
- Zakrývání tajemství (`redactSensitive()` v `lib/project-activity.ts`) zná JWT, `Bearer`, `sk-`, `sk|pk|rk_live|test_`, `zk_agent_`, `gh[pousr]_`, `xox[abprs]-`, `AKIA`, connection stringy, řádky `.env`, cesty v domovské složce a od auditu 2026-11-14 i `whsec_`, `re_`, `AIza`, `npg_` a celý blok `-----BEGIN … PRIVATE KEY-----`. Jde jím kontext asistenta, paměť projektu, hlášení z Claude Code i předávací dokument
- Připomínky schůzek e-mailem a SMS (R-137, DECISIONS #049): fronta `meeting_reminders` (zámek `pending` → `sending`, SMS se naslepo neopakuje), spouštěč každou minutu = pg_cron `zakaziq-meeting-reminders` v Supabase (pg_net, klíč z Vault) na `/api/cron/meeting-reminders` s vlastním `MEETING_REMINDERS_SECRET`, SMS přes Odorik (`ODORIK_API_*`, jen server, text jen GSM bez diakritiky). Smazaná schůzka zmizí i z Google Kalendáře. CSP beze změny
- Schůzky s Google Meet a e-mail z vizeon.cz (R-114, DECISIONS #035): OAuth s PKCE a `state`, scope jen `calendar.events` + `email`, obnovovací token AES-256-GCM (`GOOGLE_TOKEN_KEY`), událost bez hostů (`sendUpdates=none`), Resend vlastním klíčem `VIZEON_RESEND_API_KEY` s `Idempotency-Key`. CSP beze změny
- Hovory od asistenta z Growth OS (R-112, DECISIONS #033): `POST /api/public/outreach`, Bearer `GROWTH_OS_API_KEY`, tělo 256 kB, 60/min, Zod (telefon `+…`, ukázka jen `https://`), jeden parametrizovaný upsert z JSON. Shrnutí hovoru od modelu jen jako text. Retence `outreach_leads` zatím chybí
- AI asistent jako CRM (R-120, DECISIONS #039): snímek v2 s hovory a e-maily (tělo 1 MB), zpětný kanál `GET /api/public/outreach/handled` (týž klíč, bez jmen a kontaktů) a náhled ukázky přes `/api/outreach/leads/[id]/nahled` (session, jen https `navrhy.vizeon.cz`, jen obrázky do 2 MB — ochrana proti SSRF). Nahrávky hovorů admin nečte (stačí přepis). E-maily od robota 12 měsíců (`purge_outreach_emails`). CSP beze změny
- Navrhovač nabídek, rozbor firmy (R-147, R-149, DECISIONS #056 nahrazuje #055): rozbor běží jako cloudová úloha Claude Code v předplatném (ne Managed Agents). Admin ji spouští API triggerem (`OFFER_RESEARCH_FIRE_TOKEN`, umí jen spustit tu jednu úlohu, posílá jen id rozboru). Úloha volá `POST /api/public/rozbory` (vyzvednutí) a `POST /api/public/rozbory/[id]` (výsledek) s Bearer `OFFER_RESEARCH_API_KEY`, který má prostředí úlohy jako network secret pro `www.zakaziq.cz` — do běhu úlohy klíč nevstoupí. Limit 30/min, tělo 2 kB / 256 kB, Zod `strict`, id jen uuid. Úloze jdou jen veřejné údaje o firmě (název, web, IČO, město, obor, starší rešerše z Growth OS), ne telefon, e-maily ani přepisy. Výsledek server ořeže a tvrzení bez zdroje zahodí (`lib/admin/offers/result.ts`), odkazy jen `safeHttpUrl` s `rel="noopener noreferrer nofollow"`, text důvodu neúspěchu se neukládá. 15 rozborů denně, jen za přihlášením a na kliknutí. Retence: bez zakázky 12 měsíců, smazání kontaktu maže rozbor. CSP beze změny (Anthropic volá server)
- Schůzky z Wispr Flow (R-144, DECISIONS #052) jsou od 2026-11-25 zrušené (R-145): vstup `/api/public/schuzky` neexistuje, `MEETING_NOTES_API_KEY` je smazaný z Vercelu i Klíčenky, Google propojení zase bez `gmail.compose`. Uložené přepisy zůstaly v `meeting_notes`; retence 3 roky po schůzce, skryté po roce (`purgeMeetingNotes`, cron `client-retention`). CSP beze změny
- Denní reporty hovorů z Growth OS (R-118, DECISIONS #036): `POST /api/public/outreach/reports`, týž klíč, tělo 2 MB, 30/min, Zod; bez telefonů a e-mailů. Přepisy spojených hovorů 90 dní, hovory 12 měsíců (`purge_outreach_retention`, cron `client-retention`). Prompt pro Claude Code je šablona s přepisy ve značce `<prepis>` bez `<>`
- Captcha: žádná, honeypot `website` + rate limit (DECISIONS #010). Turnstile při prvním spamu
- Secrets: jen env Vercelu, `.env*` v `.gitignore` (kromě vzorů), gitleaks v CI. Historie gitu 2026-10-08 čistá (90 commitů)
- Objednávací stránka `/r/[slug]` a widget podle slugu jen pro účet, který dokončil Checkout (aspoň jeden řádek `ws.subscriptions`, migrace 099, R-077); po skončeném předplatném poptávky přijímá dál (B5)
- Session: Supabase Auth (admin) od 2026-11-15: e-mail, heslo a TOTP jako druhý faktor (DECISIONS #029), strop 12 h od přihlášení (R-106, `lib/supabase/session-age.ts`), zámek na IP zrušen (DECISIONS #030). Clerk v produkci přijímá jen session tokeny pro `NEXT_PUBLIC_APP_URL` (`authorizedParties`, `lib/security/clerk.ts`, DECISIONS #021), Clerk (Workspace pod `/w` a `/api/ws` — proxy Clerk jinde nespouští; `/klient` od 2026-11-15 Supabase Auth se stejně zpevněnou cookií jako admin, DECISIONS #031). Cookie `__session` Clerku není HttpOnly (DECISIONS #009)
- Co je po nasazení 2026-11-13 veřejně dosažitelné (ověřeno zvenku, bez přihlášení): landing `/`, `/login`, `/podminky`, `/robots.txt` a `/.well-known/security.txt` vracejí 200; `/h/<token>` a `/p/<token>` 404 (ne 500); `POST /api/public/prvotka-leads` 401 (fail-closed, klíč ve Vercelu zatím není); `/w/prihlaseni`, `/w/registrace` a `/klient/prihlaseni` 200 s `X-Robots-Tag: noindex, nofollow`; `/r/test` 404. Hlavičky na `/` i `/login`: vynucená CSP s nonce, HSTS 2 roky s `preload`, COOP a CORP `same-origin`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, bez `x-powered-by`. **Registrace do Workspace přitom mluví s dev instancí Clerku** (`connect-src https://ultimate-chimp-4657.clerk.accounts.dev`) a se sandboxem Stripe — viz Otevřené položky
- Závislosti: `npm audit` **0 zranitelností** i s dev závislostmi (2026-11-14). Historie gitu čistá přes všech **311 commitů** — každý nález tvaru klíče je zástupná hodnota z dokumentace; `.env` nikdy nebyl ve verzích
- Zálohy: Neon point-in-time restore (podle plánu Neonu) — test obnovy nikdy neproběhl

- **Vercel Preview (od 2026-11-21):** `DATABASE_URL` a `DATABASE_URL_WS` míří na testovací Neon „ZakazIQ RD test“ (`ep-shiny-union-b922fwm5`), ne na produkci — do té doby `DATABASE_URL` pro Preview mířil na produkci (AUDIT-LOG 2026-11-21). Přihlášení admina v Preview přes Supabase `zakaziq` (jen identita), klientský prostor v Preview přihlásit nejde. Kontrolní větev `preview/test`.
- ZakazIQ Voice (R-150, VO01, migrace 138 — aplikovaná: produkce 2026-11-26, `b319355`): zařízení (Mac) s klíčem `zk_voice_…` (HMAC s `AGENT_KEY_PEPPER`, doména `voice:`, prefix + otisk v `voice_devices`, ukázaný jednou v `/dashboard/voice`, zneplatnění okamžité, Zpět do 2 min, nejvýš 10 platných). Veřejné cesty (VO02): `POST /api/public/voice/dictate` (multipart do 4 MB + 64 kB, zvuk ověřený podle prvních bajtů, `Origin` = 403, limity po IP a zařízení, idempotentní `id`) a `GET /api/public/voice/config`, od VO10 i `GET /api/public/voice/stats` (jen součty, bez textu), od VO08 `POST /api/public/voice/feedback` (oprava po vložení jen pro diktát téhož zařízení do 24 h, rozsah `feedback` 400/h) a zápis slovníku a nastavení z Macu `/api/public/voice/{terms,settings}` (Zod `.strict()`, 16 kB, rozsah `write` 120/h); rozbor AI z oprav jen navrhuje (vstup přes `redactSensitive`, nejvýš 40 diktátů po 1 000 znacích); přepis Groq, záloha OpenAI; čištění Claude (VO07) s kontrolou výstupu G6–G9 (diktát je pro model data, ne pokyn) a denním stropem nákladů; text do logu nejde. Text diktátů natrvalo do ručního smazání (Historie v adminu: jeden, období, nalezené, vše), zvuk se neukládá, DECISIONS #057. **Schůzky (R-151, migrace 139 — aplikovaná: produkce 2026-11-27, `c10be81`):** `/api/public/voice/meetings` (+ `[id]`, `[id]/turns`, `[id]/finish`, `[id]/summary`) se stejným ověřením, rozsahy `meeting` 1 500/h a `summary` 30/h, promluva do 768 kB, schůzky jen zařízení, které je založilo; od 2026-11-28 i `PATCH …/[id]` (přiřazení ke kontaktu, `write`) a `GET …/[id]/contacts` (návrh z kalendáře a hledání, jen jméno a firma, `stats`); zvuk počítače na Macu přes Core Audio tap jen během schůzky spuštěné Kryštofem; přepis natrvalo do smazání, shrnutí modelem jen na kliknutí, DECISIONS #058

- Společný kalendář klienta (KP22, R-162, DECISIONS #069, migrace 153): události z adminu vidí klient jen s „Vidí klient" a zakázkou v prostoru (projekce `portal.events` bez interního názvu a popisu). Odběr přes tajný odkaz `GET /api/public/klient-kalendar/<token>.ics` (256 bitů, v databázi HMAC otisk s `PORTAL_INVITE_PEPPER`, jeden na člena, jde zneplatnit; neplatný odkaz vždy 404, `no-store`, limit 120/h na IP). Jeden soubor ke stažení `GET /api/klient/kalendar/<konzultace|udalost>/<id>` jen pro přihlášeného člena. Nová env není (pepř z pozvánek).
- Obrázky projektu (KP23, R-162, DECISIONS #070, migrace 154): snímek živé verze dělá Chromium za semaforem PDF s ochranou SSRF (`lib/project-media/url-guard.ts`: jen https, veřejné IP po DNS, připnutý hostitel, kontrola každého požadavku i IP spojení, anonymní kontext, 15 s, 1× za minutu na zakázku). Soubory v bucketu `chat-prilohy` pod `projekty/<zakázka>/…`, klient je dostane jen přes `GET /api/klient/media/<id>` a `portal.media_file` (projekce `portal.media` bez cesty a adresy webu). Galerie: nahrání jen admin, typ podle obsahu. Nová env není.
- Dokumenty a podklady (KP24, R-162, DECISIONS #071, migrace 155): smlouvy a dokumenty od Kryštofa, podklady od klienta (PDF, PNG, JPEG, WebP podle bajtů, 4 MB, limity na člena a zakázku) v bucketu `chat-prilohy` pod `projekty/<zakázka>/dokumenty|podklady/…`; cestu skládá databáze (`portal.add_upload`), klient soubor dostane jen přes `GET /api/klient/dokumenty/<id>` a `portal.document_file`, předávací dokument jen vystavený (`/api/klient/predani/<zakázka>`). Komentář do obrázku = položka Procesu se špendlíkem (`portal.request_pin_work_item`). Nová env není.
- Cold calling (R-179, CC01, DECISIONS #080, migrace 165 — aplikovaná: nikde): import seznamů firem `POST /api/cold-calling/import` jen pro přihlášeného admina a z naší stránky, strop 2 MB, 5 000 řádků a 50 sloupců, jen `.csv/.txt/.tsv`, Zod, parser bez závislosti, nic jako HTML; telefon E.164 a unikátní, při importu se přeskočí čísla z „Nevolat“, Hovorů, Kontaktů a AI asistenta. Tabulky `cold_*` jen pro `admin_app`. Export CSV (až bude) uvodit buňky `=+-@`. **GDPR a retence (CC06, R-180, DECISIONS #081, migrace 167 — aplikovaná: nikde):** výmaz kontaktu na žádost smaže i firmu z cold callingu (i Nevolat), export ji obsahuje; cron `client-retention` maže Nezájem, Vzdáno a Špatné číslo po 12 měsících, z Nevolat nechá telefon; čísla do souhrnu `cold_stats_monthly` bez osobních údajů. Telemarketing (§ 96 ZEK, souhlas od 2022) přijaté riziko

## Ochrana proti XSS a DDoS (2026-11-20, DECISIONS #050)

### XSS — kde se cizí text mění v HTML

Obrana má čtyři vrstvy, od nejsilnější: **(1)** CSP s nonce a `strict-dynamic` (žádný inline skript, cizí `<script>` se nespustí ani po vložení), **(2)** React escapuje vše v JSX, **(3)** jediný modul pro ruční HTML — `lib/security/html.ts`: `escapeHtml` (`& < > " '`), `safeHttpUrl`/`isSafeHttpUrl` (jen `http(s)`, bez `user:heslo@`, bez řídicích znaků), `linkifyHtml`, `jsonForScript`, `stripControlChars`, **(4)** test `lib/security/__tests__/xss-guard.test.ts`, který selže, když se ve zdrojáku objeví:

| Vzor | Povoleno |
|---|---|
| `dangerouslySetInnerHTML` | jen JSON-LD přes `jsonLdString()` a konstanta s motivem v `ws-root.tsx` |
| `.innerHTML =`, `.outerHTML =`, `insertAdjacentHTML`, `document.write` | jen `components/TradingViewChart.tsx` (konfigurační JSON vlastního kódu) |
| `eval(`, `new Function(` | nikde |
| `<iframe srcDoc=…>` | jen se `sandbox=""` (náhled e-mailu v Novinkách a v Nastavení › E-maily) |
| vlastní `function escapeHtml` nebo ruční `.replace(/&/g, '&amp;')` | nikde mimo `lib/security/html.ts` |
| `href="${…}"` v e-mailových šablonách | jen s `escapeHtml(`, `safeUrl(` nebo `safeHttpUrl(` |

Co se opravilo 2026-11-20 (nález = konkrétní díra, ne teoretická): `lib/email.ts` escapoval jen `& < >` a vkládal `href` bez kontroly — uvozovka v textu odstavce vložila do odkazu další atribut (`linkifyHtml` escapuje díly zvlášť); `lib/ws/email/layout.ts` dosazoval do `href` text s `&quot;` (stejná oprava); hromadný e-mail ze Startupu vkládal `live_url` z databáze; odkazy z cizího RSS daňových novinek šly do `href` bez kontroly schématu (zahazují se už při načtení i při vykreslení); ICS ponechal osamělé `\r` (vložení řádku); `/p/[token]` a `/klient/projekt` vykreslovaly adresu ukázky bez kontroly schématu. Zbylá místa s cizím obsahem jsou v pořádku a zůstávají beze změny: widget `/embed/*.js` (JSON s escapem `<`, `textContent`), PDF (Chromium bez JavaScriptu a sítě, vstup přes `escapeHtml`), CSV (buňky začínající `= + - @` dostanou apostrof), obrázek novinky (typ podle bajtů).

### DDoS — vrstvy a co která dělá

| Vrstva | Kde | Co zastaví | Stav |
|---|---|---|---|
| 0. Síť (L3/L4) | Vercel, automaticky | objemové útoky na síť | platforma, bez zásahu |
| 1. Firewall (L7) | **Vercel WAF** (Firewall v dashboardu) | záplavu požadavků **dřív, než se spustí funkce** — jediná vrstva, která šetří i počet spuštění a tím limity Hobby | ❌ **nenastaveno** — viz návrh pravidel níž, čeká na Kryštofa |
| 2. Brána aplikace | `proxy.ts` → `lib/security/front-gate.ts` | 240 stránek / 120 API požadavků za 10 s z jedné IP (IPv6 po /64), 429 + `Retry-After`; dřív než Clerk, Supabase a databáze. Od 2026-11-24 i `/api/public/*`, `/api/klient/*` a `/embed/*` (dřív je matcher vynechával; webhooky a crony dál mimo, #053). Vypnutí při potížích: `FRONT_GATE=off` | ✅ v kódu, jen v produkci |
| 3. Předbrána limiterů | `lib/api-rate-limit.ts`, `lib/ws/intake/rate-limit.ts` | klient, který pošle 4× (`hitLimit` 2×) povolený počet za okno, se zahodí **bez dotazu do Neonu** — dřív stál každý zahozený požadavek 3 dotazy | ✅ |
| 4. Limity vstupů | databáze (`api_requests`, `ws.rate_limits`) | přesné počty na endpoint, IP (IPv6 po /64 i v `api_requests` od 2026-11-24, #053), účet, odkaz | ✅ úklid `api_requests` už ne při každém požadavku (2 %) |
| 5. Drahé operace | `lib/invoice-pdf/render.ts` → `lib/security/semaphore.ts` | nejvýš 2 Chromia najednou na instanci, čekající po 25 s vzdají; dřív stačilo pár souběžných stažení PDF na vyčerpání paměti | ✅ |
| 6. Velikost těla | `lib/security/request-body.ts` | `readJsonLimited`, `readFormDataLimited`: strop platí i pro `chunked` tělo bez `content-length`; nově u přepisu hlasu (3 routy) a nahrání PDF faktury | ✅ |

**Co aplikace nezvládne sama (a nesmí se tvrdit opak):** brána i předbrána žijí v paměti jedné instance, takže při škálování se útok rozdělí mezi instance a každá povolí celý strop. Zastaví klienta, který zatěžuje databázi, a drží paměť instance — nezastaví útok, který stojí funkce (a Hobby limity) už tím, že se spouštějí. Landing page je navíc `force-dynamic` kvůli nonce (R-033), takže každý požadavek na `/` spustí funkci a nejde ho obsloužit z CDN cache. Proto je vrstva 1 nutná.

**IP klienta** (`lib/security/client-ip.ts`): `x-vercel-forwarded-for` → `x-forwarded-for` → `x-real-ip`, hodnota se ověří jako IP (`unknown`, když není); na Vercelu hlavičky nastavuje platforma a klientovy zahazuje. Brána a předbrány bez IP nikoho nezamykají (jinak by první robot zamkl všechny).

**Pravidla pro Vercel WAF na Hobby** (připravená 2026-11-28 v SP05, **nic není zapnuté**; pouští Kryštof, krok K9). Ověřené limity Hobby (docs Vercelu, 2026-11-28): **3 vlastní pravidla na projekt, z toho 1 s limitem**, limit jen `fixed_window`, okno 10 s–10 min, klíč IP nebo JA4, 1 milion započítaných požadavků v ceně, akce `log`/`deny`/`challenge`/`bypass`/`redirect` jsou na všech tarifech, IP blokace 10, **IP bypass 0** a **trvalé akce (`--duration`) jen Pro/Enterprise**. `vercel firewall overview` na Hobby padá (402 kvůli IP bypass), stav ukáže `vercel firewall rules list` a `vercel firewall diff`. Celý web strop mít nemůže (jediné pravidlo s limitem jde na API a přihlášení), zbytek drží systémová ochrana Vercelu a brána aplikace (vrstva 2).

Pořadí je důležité: pravidla se vyhodnocují v pořadí přidání a `bypass` přeskočí ostatní vlastní pravidla. Všechno nejdřív `log`, po týdnu bez falešných zásahů (SPD) přepnout pravidlo 2 na `--rate-limit-action deny` a 3 na `--action deny` (`vercel firewall rules edit … `).

```bash
# 1) Volání serverů (Stripe, Resend, cron z pg_cron, hook Supabase) — nikdy nezastavit.
vercel firewall rules add "Servery – bez omezení" \
  --condition '{"type":"path","op":"pre","value":"/api/stripe/webhook"}' --or \
  --condition '{"type":"path","op":"pre","value":"/api/resend/"}' --or \
  --condition '{"type":"path","op":"pre","value":"/api/cron/"}' --or \
  --condition '{"type":"path","op":"pre","value":"/api/auth/supabase-hook"}' \
  --action bypass --description "Webhooky a crony z jiných serverů, bez limitu" --yes
# 2) Jediné pravidlo s limitem: API pro jiné servery, Workspace, klientský prostor a přihlášení.
#    300 za 60 s na IP (brána aplikace pustí 120 API za 10 s; Growth OS, Voice a n8n volají z pár IP).
vercel firewall rules add "API a přihlášení – strop" \
  --condition '{"type":"path","op":"pre","value":"/api/public"}' --or \
  --condition '{"type":"path","op":"pre","value":"/api/ws"}' --or \
  --condition '{"type":"path","op":"pre","value":"/api/klient"}' --or \
  --condition '{"type":"path","op":"pre","value":"/login"}' --or \
  --condition '{"type":"path","op":"pre","value":"/w/prihlaseni"}' --or \
  --condition '{"type":"path","op":"pre","value":"/w/registrace"}' --or \
  --condition '{"type":"path","op":"pre","value":"/klient/prihlaseni"}' \
  --action rate_limit --rate-limit-window 60 --rate-limit-requests 300 --rate-limit-keys ip \
  --rate-limit-algo fixed_window --rate-limit-action log --description "Strop na IP, zatím jen záznam" --yes
# 3) Skenery zranitelností (aplikace nemá PHP ani WordPress) — zatím jen záznam.
vercel firewall rules add "Skenery" \
  --condition '{"type":"path","op":"pre","value":"/wp-"}' --or \
  --condition '{"type":"path","op":"suf","value":".php"}' --or \
  --condition '{"type":"path","op":"pre","value":"/.env"}' --or \
  --condition '{"type":"path","op":"pre","value":"/.git"}' \
  --action log --description "WordPress, PHP, .env, .git" --yes
vercel firewall diff      # zkontrolovat koncept
vercel firewall publish   # zapnout
```

Po zapnutí ověřit (agent v SPD nebo SP05): Stripe → webhook → Send test webhook vrací 200, podepsaná zkušební událost na `/api/resend/webhook` 200, spouštěč připomínek v Supabase dál 200 každou minutu, `POST /api/public/vizeon-leads` bez klíče dál **401** (ne 403 od firewallu), přihlášení do adminu projde. Návrat: `vercel firewall rules disable "<název>"` + `publish`, nebo `vercel firewall discard` před zveřejněním.

**Při probíhajícím útoku** (`vercel firewall overview` ukáže provoz a zásahy): (1) zapnout `vercel firewall attack-mode enable --duration 1h` — **pozor, výzva zastaví i volání bez prohlížeče** (webhooky Stripe/Clerk/Resend, poptávky z webů klientů a z vizeon.cz, Growth OS, cron); jestli je Vercel propustí, jsem **neověřil**, takže po zapnutí hned zkontrolovat doručení webhooků a případně přidat `bypass` pravidlo pro `/api/stripe/webhook`, `/api/clerk/webhook`, `/api/resend/webhook`, `/api/resend/vizeon`, `/api/cron`; (2) jednotlivou IP zablokovat `vercel firewall ip-blocks block <ip>`; (3) když brána aplikace škodí legitimním lidem, vypnout `FRONT_GATE=off` ve Vercelu (účinné po dalším nasazení); (4) nepouštět `web-security-audit` v cyklu (po patnácti dotazech Vercel vrací challenge); (5) po útoku zapsat do `AUDIT-LOG.md`.

## Role databáze (2026-11-28, SP05, DECISIONS #064)

| Role | Kdo ji používá | Proměnná | Smí | Nesmí |
|---|---|---|---|---|
| `neondb_owner` (vlastník) | jen migrace a tvorba rolí, lokálně nebo Neon MCP | `DATABASE_URL_OWNER` (nikdy ve Vercelu, jakmile aplikace přejde na `admin_app`) | vše, BYPASSRLS | — |
| `admin_app` | admin konzole, crony, hook registrace | `DATABASE_URL` | DML `public` a `portal`, v `ws` jen čtení + `product_news` + `INSERT audit_log`, sekvence, `EXECUTE` funkcí; přes všechny účty díky politice `admin_app_vsechny_ucty` (jen pro tuhle roli) | DDL, `TRUNCATE`, vypnout RLS, BYPASSRLS, měnit data klientů `ws` |
| `ws_app` | Workspace | `DATABASE_URL_WS` | `ws` pod RLS účtu | `public` |
| `portal_app` | klientský prostor | `DATABASE_URL_PORTAL` | `portal` pod RLS klienta | `public` |

**Stav:** `admin_app` existuje na **testovacím Neonu** (2026-11-28, skript prošel dvakrát, kontrola: bez BYPASSRLS, nic nevlastní, bez CREATE, vidí 2/2 účty a 5/5 klientů). Admin lokálně proti testu s `admin_app`: 38 adres (28 obrazovek a 10 detailů zakázky, faktury, kontaktu a klienta), PDF faktury, vystavení a storno faktury, 7 cronů, zápisy do `public`/`portal`/`product_news` — žádné `42501` (padá jen to, kde testovací Neon nemá migrace 141, 142 a 145). **Na produkci zatím ne.**

**Postup na produkci (se souhlasem Kryštofa):**
1. Lokálně do `.env.production.local` (mimo git): `DATABASE_URL_OWNER=` připojení `neondb_owner` produkčního projektu Projectiq (konzole Neonu → Connect, pooled).
2. `node scripts/admin-create-role.js --env .env.production.local` — založí roli, pustí práva, zapíše `DATABASE_URL_ADMIN` do toho souboru a ověří roli (hodnota se nevypisuje).
3. Zapsat ID aktuálního nasazení (návrat). Ve Vercelu Production přepsat `DATABASE_URL` hodnotou `DATABASE_URL_ADMIN` (Kryštof, `vercel env rm DATABASE_URL production` + `vercel env add DATABASE_URL production`, nebo dashboard). Preview zůstává na testovacím Neonu (tam stejným postupem s `--env` na testovací připojení, až bude chtít).
4. Nové nasazení (Redeploy) a regresní kontrola: `/login`, `/dashboard`, `/dashboard/finance`, `/dashboard/klienti`, `/p/<token>`, ruční spuštění cronu `send-reminders` a `client-retention`, runtime logy bez `permission denied` / `42501`.
5. Od té chvíle migrace na produkci jen s `DATABASE_URL_OWNER` (běhoun s `admin_app` odmítne běžet) nebo Neon MCP a **po každé migraci s novou tabulkou** znovu `node scripts/admin-create-role.js --env .env.production.local` (doplní politiku a práva; bez toho je tabulka pro admin prázdná nebo hlásí `42501`).

**Návrat:** ve Vercelu vrátit `DATABASE_URL` na připojení `neondb_owner` a nasadit (nebo Instant Rollback na zapsané nasazení). Roli lze nechat; úplné odstranění `DROP OWNED BY admin_app; DROP ROLE admin_app;` (vlastníkem).

## Ochrana proti SQL injection a prompt injection (2026-11-28, DECISIONS #062)

### SQL injection

Hodnota od uživatele jde do databáze **jen jako parametr**: tagovaná šablona (`sql`…, `q`…, `adminDb`…, `wsDb(…)`…) nebo `$n` s polem `params`. Do textu dotazu se skládá jen kód. Pod tím jsou role s RLS pro Workspace (`ws_app`) a klientský prostor (`portal_app`), funkce `SECURITY DEFINER` s pevným `search_path` (všech 65, ověřeno 2026-11-28) a dynamické SQL v migracích jen přes `format('%I')`, `regclass` a `USING`.

| Vzor | Povoleno |
|---|---|
| `.unsafe(` | nikde |
| `sql("…")`, `q("…")` jako obyčejná funkce | nikde, jen tagovaná šablona |
| `${…}` v textu spouštěného dotazu (`.query(`, `{ text, params }`) | konstanta, `$n`, podmínka mezi dvěma doslovnými řetězci, fragment s doslovnými argumenty, jinak jen řádek v `REVIEWED` v `sql-guard.test.ts` s důvodem |
| řazení podle adresy | jen whitelist v `parseTableParams` (`Object.hasOwn`) nebo `pickAllowed()` |
| vzor pro `LIKE`/`ILIKE` | jen `likeContains()`/`likePrefix()` z `lib/security/sql.ts`; ruční `%${…}%` test odmítne |
| heslo nebo identifikátor do DDL ve skriptu | jen ověřený tvar (`[A-Za-z0-9_-]{43}`, `assertSqlIdentifier`) |

Slabé místo: **admin běží rolí vlastníka tabulek** (BYPASSRLS, DDL) — injekce by tam nebyla omezená rolí (Otevřené položky).

### Prompt injection

Každý cizí text, který jde k modelu (formuláře z webů, portál a chat klienta, PDF faktur, přepisy hovorů a schůzek, weby firem), projde `lib/ai/untrusted.ts`:

| Vrstva | Co dělá | Kde |
|---|---|---|
| `stripHidden` | maže neviditelné znaky: Unicode „tag" znaky, variační selektory, nulové šířky, směr textu, řídicí znaky | všude, i v zadání pro Claude Code a v příkazu pro terminál |
| `neutralizeTags` (= `stripMarkers`) | **každá** značka `<x>`, `<\|…\|>`, `[INST]`, `<<SYS>>` → `‹x›`, takže rámec dat nejde zavřít zevnitř | hodnoty před vložením do rámce |
| `frame` / `cleanForPrompt` | rámec dává náš kód, obsah je vyčištěný a oříznutý | nové rámce |
| `injectionSignals`, `agentRiskSignals` | hrubě pozná pokyn pro AI, falešnou roli, značku, skryté znaky, příkaz, hesla, odeslání dat | asistent (vypne samostatné provádění), požadavky klientů (varování), návrhy paměti (vynechání), rozbor hovorů (upozornění) |

Model nemá nástroje: asistent vrací plán a ten prochází whitelistem executorů (#025, #032); co odchází ven (zpráva, faktura, storno, mazání), čeká na klepnutí. Zadání pro Claude Code z požadavku klienta má na začátku pevná pravidla od nás a Claude Code se spouští v režimu plánu. Hlídá to `lib/security/__tests__/prompt-guard.test.ts`: soubor, který volá model, musí čistit přes `lib/ai/untrusted` nebo `lib/ai/markers`, přímo nebo přes `escapeTranscript`/`escapeClientText` (výjimky: diktát a učení z oprav ve Voice), čtení PDF má v systémovém promptu pravidlo o nedůvěryhodném dokumentu, do rámce `<značka>\n${…}` jde jen vyčištěná hodnota, systémový prompt nikdy z těla požadavku.

## Otevřené položky

| Položka | Proč | Kdo | Kdy |
|---|---|---|---|
| **Role `admin_app` na produkci** (D-S6, DECISIONS #064) | skript, práva a test ověřené na testovacím Neonu 2026-11-28; **na produkci založená 2026-11-28** (`admin-create-role.js`, kontrola prošla: bez BYPASSRLS a DDL, 4/4 klienti prostoru, `ws` nepřepíše). **Aplikace na ni přepnutá 2026-11-28:** `DATABASE_URL` ve Vercelu Production = `admin_app` (sensitive, přes `vercel env update` ze souboru), nové nasazení, po migraci 149 skript puštěný znovu. Ověřeno: hlavní tabulky adminu čte se stejnými počty jako vlastník, spouštěč připomínek zapisuje, žádné `permission denied` ani běhové chyby. Připojení vlastníka (`DATABASE_URL_OWNER`) jen lokálně v ignorovaném `.env.production.local`. Za přihlášením okem nikdo neprošel. | hotovo 2026-11-28 |
| ~~Vstup do Workspace je veřejně dosažitelný na dev Clerku~~ **v kódu vyřešeno 2026-11-27 (R-154, DECISIONS #059): registrace zavřená, Clerk pryč; platí až po nasazení** | **potvrzeno zvenku 2026-11-14:** `/w/registrace` vrací 200 a načítá `ultimate-chimp-4657.clerk.accounts.dev`; landing na ni vede tlačítkem (`components/marketing/content.ts` → `signUp`). Cizí člověk si založí účet, který přepnutí na produkční Clerk nepřežije, a projde „platbou" v sandboxu. Buď vstup schovat, dokud nebude Clerk i Stripe v produkčním režimu, nebo to vědomě nechat | Kryštof (rozhodnutí) | hned |
| **SPF na apexu a `rua` v DMARC** | nejvážnější otevřená věc z auditu 2026-11-14: apex nemá SPF a DMARC je `p=none` bez reportů, přitom Workspace odesílá z adresy na apexu a doména má MX. Podvrhnout e-mail jménem `@zakaziq.cz` jde a nikdo se o tom nedozví. Hodnoty a cíle v sekci DNS | Kryštof (WEDOS) | hned |
| **CAA a DNSSEC na apexu** | ověřeno autoritativně 2026-11-14: ani jedno. Bez CAA smí certifikát pro doménu vydat kdokoli | Kryštof (WEDOS) | před spuštěním |
| **Vercel WAF pravidla** (3 pravidla pro Hobby: bypass pro webhooky a crony, strop na IP pro API a přihlášení, skenery; Attack Challenge pohotovostně) | jediná vrstva, která zastaví záplavu dřív, než se spustí funkce; aplikace to nenahradí. Přesné příkazy pro Hobby připravené 2026-11-28 (sekce Ochrana proti XSS a DDoS), zatím nic nezapnuté. Začít v režimu `log`, po týdnu `deny` | Kryštof (K9) | před pilotem |
| Hlášení porušení CSP | **Hotovo v kódu 2026-11-28 (SP04, CSP-LOG v12), na produkci až po sloučení a migraci 148:** `report-uri` + `report-to` v obou profilech, routa `/api/public/csp-report` (16 kB, limit na IP v paměti, brána), do `csp_reports` jen denní agregát bez IP; počty v denním souhrnu provozu. Zbývá: ověřit první skutečné hlášení z prohlížeče na produkci | Claude | po nasazení |
| `DATABASE_URL_WS` do Vercelu (Production + Preview) | migrace `ws` i role `ws_app` jsou na Neonu od 2026-10-09 (ověřeno: bez BYPASSRLS, do `public` nevidí); bez proměnné ve Vercelu Workspace v produkci nemá DB. Roli jen přes `scripts/ws-create-role.js`, nikdy v konzoli | Kryštof | před nasazením `/w` |
| ~~Clerk produkční instance~~ — nepotřeba, Workspace na Supabase (R-154). Po nasazení smazat aplikaci v Clerku, `CLERK_*` z Vercelu a 5 CNAME Clerku u WEDOS | — | Kryštof | po nasazení R-154 |
| Supabase pro Workspace: Redirect URL `https://www.zakaziq.cz/w/auth/potvrzeni?**`, česká šablona „Magic Link" s `{{ .Token }}` (kód z e-mailu) | bez Redirect URL nefunguje odkaz na nové heslo z `/w`, bez šablony přijde jen odkaz místo kódu | Kryštof | před nasazením R-154 |
| Google přihlášení (zatím nezavedené) jen přesměrováním, ne popup | COOP `same-origin` by popup rozbil | Kryštof | pokud se zavede |
| Stripe: sandbox ZakazIQ, omezený klíč `rk_…`, `STRIPE_WEBHOOK_SECRET` (lokálně `stripe listen`, produkce endpoint v dashboardu) | bez klíčů Checkout nejde otevřít a webhook vrací 503; `sk_…` nepoužívat (SETUP.md → Stripe) | Kryštof | před ručním testem S08 / nasazením `/w` |
| Stripe live mód (produkt, cena, Portal, e-maily, šablona faktury s IČO, webhook) | sandbox nesmí do produkce | Kryštof + Claude | S19 |
| `WS_KEY_PEPPER` do Vercelu (Production + Preview, jiná hodnota než lokálně) | bez něj tajné klíče webů nejde vytvořit ani ověřit (API 503). Po nastavení už neměnit — změna zneplatní všechny tajné klíče | Kryštof | před nasazením `/w` |
| Zod 4 sonda `new Function` | hlásí `unsafe-eval` na portálu; Workspace zatím Zod jen na serveru (S07) — `z.config({ jitless: true })` až s prvním formulářem validovaným v prohlížeči | — | S10+ |
| `security.txt` ✅ | od nasazení 2026-11-13 vrací `https://www.zakaziq.cz/.well-known/security.txt` 200 (canonical na www, R-075). Zbývá hlídat `Expires` (2027-10-01) | Claude | hotovo |
| ~~DNS: doména v Resendu, DKIM~~ ✅ | 2026-11-14 ověřeno: doména v Resendu je, `resend._domainkey` existuje, `send.zakaziq.cz` má vlastní SPF a MX. Zbývá apex SPF, CAA, DNSSEC a `rua` — vlastní řádky výše | Claude | hotovo |
| Webhook Resendu pro e-maily z adminu (R-146): migrace 135, endpoint `https://www.zakaziq.cz/api/resend/vizeon` v účtu Resendu s doménou vizeon.cz, `VIZEON_RESEND_WEBHOOK_SECRET` do Vercel Production | bez tajemství kalendář ukazuje jen „Pozvánka odešla", ne doručení (route vrací 503); bez migrace by webhook vracel 500 | Kryštof | po nasazení R-146 |
| `WS_EMAIL_FROM` a `RESEND_WEBHOOK_SECRET` do Vercelu (+ endpoint webhooku v Resendu) | 2026-11-01: doména Verified, obě proměnné jen ve Vercel Production (Preview záměrně bez odesílání), webhook v Resendu založený a **vypnutý do nasazení** (platí pro celý účet, dnešní produkce cestu nemá). Zbývá: zapnout webhook při nasazení, DMARC `_dmarc`, klíč s právem jen Sending access pro `zakaziq.cz` | Kryštof + Claude | při nasazení |
| CI proměnná `SITE_URL` | job `headers` se jinak neprovede | Kryštof | po prvním nasazení Workspace |
| **Supabase pro klientský prostor — nastavení** (2026-11-15, DECISIONS #031) | **Hotovo 2026-11-21:** migrace 113, hook Before User Created na **HTTPS** s tajemstvím ve Vercelu (`SUPABASE_AUTH_HOOK_SECRET`; nepodepsaný požadavek vrací 401), vlastní SMTP přes Resend (`info@zakaziq.cz`), česká šablona „Reset Password“ (`docs/klientsky-prostor/supabase-sablona-reset-hesla.html`), soukromý bucket `chat-prilohy`. Naostro ověřeno 2026-11-21: pozvánka → heslo a e-mail s obnovou hesla z Resendu došel. **Zbývá:** `ADMIN_USER_ID` ve Vercelu Production je (ověřeno 2026-11-21, hodnota je šifrovaná; shodu s účtem admina nepřímo potvrzuje úspěšné přihlášení admina), zapnout TOTP u admina (0 ověřených faktorů). Postup `docs/AUTH-SUPABASE-PLAN.md` → F1 | Kryštof | před pilotem |
| Dvoufázové ověření adminu — **v kódu, nezapnuté** | 2026-11-15 přišlo s Supabase Auth (DECISIONS #029): zapnutí je v `/dashboard/profil` → Přihlášení. Dokud si ho nikdo nezapne, platí jen heslo a limit Supabase (zámek na IP zrušen, #030) | Kryštof | hned po vytvoření účtu |
| **Admin účet v Supabase** | projekt `zakaziq` má nula uživatelů, takže se do adminu nepřihlásí nikdo. Účet zakládá Kryštof v dashboardu (Authentication → Users → Add user, e-mail = `ADMIN_EMAIL`, heslo zná jen on). **Env ve Vercelu hotové 2026-11-15** (Production z integrace Supabase — ověřeno, že míří na `awcgvgkeuwgspybwvvpn`; Preview doplněno ručně). `ADMIN_EMAIL` v Production je `sensitive`, hodnotu **nelze přečíst** — shodu s účtem prokáže až první přihlášení. `ADMIN_PASSWORD_HASH` a `NEXTAUTH_SECRET` odebrat **až po nasazení**, dnešní produkce na nich běží. Devět `SUPABASE_*` spravuje integrace (`SERVICE_ROLE_KEY` mezi nimi), ruční mazání nemá smysl | Kryštof | před nasazením |
| **Zapnout hook `before_user_created_jen_admin` v dashboardu** | obojí (vypnutí registrace i `timebox` session) je v Supabase **placená funkce** a náš projekt je Free, takže se to řeší jinak (R-106): registraci zavírá Postgres hook, délku session drží kód (`lib/supabase/session-age.ts`, strop z `amr`). Funkce **v databázi je a je ověřená**, ale dokud se nezapne v Authentication → Hooks → Before User Created, je to nepoužitý kus SQL a registrace zůstává otevřená | Kryštof | před nasazením |
| Prázdná kopie schématu adminu v Supabase | projekt `zakaziq` nese 56 tabulek staršího schématu s 0 řádky (ověřeno počítáním). Svádí k domněnce, že se někde čte odsud; pokus o odstranění byl 2026-11-15 zamítnut | Kryštof (rozhodnutí) | kdykoli |
| `NEXT_PUBLIC_APP_URL` v Production = `https://www.zakaziq.cz` při nasazení Workspace | odkazy v e-mailech (pozvánka, kód, nové heslo) se skládají odtud | Kryštof | při nasazení `/w` |
| Monitoring chyb | **D-S5 = vlastní denní souhrn e-mailem** (Vercel zůstává Hobby, bez Observability a bez Sentry, žádná nová závislost). Hotovo v kódu 2026-11-28 (SP04): `lib/admin/ops-summary.ts` z cronu `send-reminders` na `ADMIN_EMAIL` — nepovedené platby a lhůty, nezpracované události Stripe a Resendu, nedoručené a zaseklé e-maily, chyby příjmu poptávek, crony (`cron_runs`, migrace 148), spouštěč připomínek, nedoručené e-maily adminu, CSP. Bez osobních údajů zákazníků firem. **Zbývá:** chyby běhu stránek (500) souhrn nevidí — Vercel runtime logy čte jen člověk nebo SPD; po nasazení ověřit, že souhrn dorazil | Claude | po nasazení |
| ~~Živý audit produkce~~ ✅ | 2026-11-14 proběhl celý `web-security-audit` i `web-security-review`: 30 prošlo / 3 varování / 0 chyb, nálezy a opravy v AUDIT-LOG. **Audit nepouštět v cyklu** — po patnácti dotazech na citlivé cesty začne Vercel vracet challenge 403 a druhý běh vypadá falešně mnohem hůř | Claude | hotovo |
| Chrome/Safari průchod vynucené CSP | Preview build READY; Chrome načetl landing page, ale konzole hlásí chybu konfigurace NextAuth; přihlášení Workspace i Safari čekají na ruční ověření | po doplnění Preview env |
| Migrace 092–096 na produkci a role `portal_app` (`scripts/portal-create-role.js`), `DATABASE_URL_PORTAL`, `PORTAL_INVITE_PEPPER`, `AGENT_KEY_PEPPER` do Vercelu | bez nich nejde vytvořit klíč projektu ani pozvánku a `/klient` nemá DB; roli jen skriptem, nikdy v konzoli (konzolové role obcházejí RLS) | Kryštof | před nasazením klientského prostoru |
| Přihlášení klienta na `/klient` (Supabase Auth, DECISIONS #031) | Pozvánka → heslo → obnova hesla prošla naostro 2026-11-21 (e-mail z Resendu); přihlášení, odhlášení a zámek na telefonu zatím nikdo neověřil | Kryštof + Claude | před prvním klientem |
| HSTS preload — rozhodnout | **zjištěno 2026-11-14:** doména na seznamu **není** (`hstspreload.org` → `status: unknown` pro apex i www), takže zděděný token je bez účinku a první HTTP požadavek z čerstvého prohlížeče jde v plainu. Přihlásit se, nebo token zahodit? Zápis je s `includeSubDomains` a 2 roky prakticky nevratný a vztáhne se i na budoucí subdomény | Kryštof (rozhodnutí) | před spuštěním |
| Test obnovy zálohy Neonu | zálohu, kterou nikdo neobnovil, nelze brát jako zálohu | Kryštof | před spuštěním |

## Neměnit bez zeptání

- `X-Frame-Options: SAMEORIGIN` na `/api/invoices/:id/pdf` — jinak přestane fungovat náhled PDF faktury.
- `Cache-Control: private, …` na `/api/invoices/:id/pdf` — `private` nikdy nerušit (sdílená cache by držela faktury klientů), DECISIONS #022.
- Výjimky `/r/*`, `/embed/*`, `/api/public/v1/*` z `X-Frame-Options`/CORP — jinak nepůjde vložit objednávka ani widget na weby klientů.
- `object-src`/`frame-src 'self'` jen na `/dashboard/faktury/*` — nerozšiřovat na celý admin.
- Pořadí v `proxy.ts`: brána → `/klient` a `/w` (obnova session Supabase) → admin auth → CSP. Admin přihlášení se nesmí změnit.
- Workspace nikdy přes `DATABASE_URL` (admin role obchází RLS) — jen `DATABASE_URL_WS` / `lib/ws/db.ts`. RLS na `ws` se nevypíná a politika nikdy `USING (true)` — jediná výjimka je `admin_app_vsechny_ucty` jen `TO admin_app` (DECISIONS #064).
- Kontrola klíče **před** čtením těla ve veřejných API — jinak neověřený požadavek načte tělo do paměti funkce.
- `publicToken()` před každým dotazem na `public_token`/`survey_token` — bez něj je nesmyslný token 500, ne 404.
- `lib/security/html.ts` je jediné místo pro escapování HTML a ověření odkazů. Nová kopie `escapeHtml`, `dangerouslySetInnerHTML`, `innerHTML` ani `srcDoc` bez `sandbox=""` neprojde testem `xss-guard.test.ts` — výjimka je nové rozhodnutí v DECISIONS, ne úprava seznamu v testu (#050).
- Brána v `proxy.ts` (`frontGate`) musí zůstat **před** Supabase a CSP; nezužovat `FRONT_GATE_LIMITS` pod hodnoty, které zamknou kancelář za jednou IP, a nepřidávat do ní webhooky (Stripe, Resend posílají shluky z pár adres).
- `renderPdf` vždy přes semafor; nikdy nové volání `puppeteer.launch` mimo `lib/invoice-pdf/render.ts`.
- Nahrávky a formuláře přes `readFormDataLimited`, ne holé `req.formData()` — kontrola `content-length` nestačí.
- DNS sekce auditního skriptu selhává **zavřeně** (DECISIONS #028) — nedostupný resolver nesmí znovu vycházet jako „záznam existuje".
