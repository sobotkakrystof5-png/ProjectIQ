# ZakazIQ — kontrolní seznam spuštění

Pořadí, důvody a rizika: [LAUNCH-PLAN.md](LAUNCH-PLAN.md). Postupy pro Kryštofa: [LAUNCH-RUCNI-KROKY.md](LAUNCH-RUCNI-KROKY.md). Zadání pro agenta: `new - area of zakaziq/prompty/spusteni/`.

**Stav k 2026-11-28.** Položky s **blokuje** musí být hotové a doložené před pilotem (P) nebo před veřejnou registrací (V). Kdo odškrtne, připíše datum a čím to ověřil. Seznam z 2026-11-03 je v gitu (`git show fe931f4:docs/workspace/LAUNCH.md`).

## Už hotové (pro přehled)

- [x] Právní texty na webu, provozovatel z ARES (R-079); zpracovatel Clerk nahrazen Supabase (R-154)
- [x] Přihlášení všude přes Supabase, Clerk z kódu pryč (R-105, R-107, R-154); TOTP u adminu zapnuté (2026-11-21)
- [x] Migrace do 144 na produkci, 097–099 ověřené čtením 2026-11-28
- [x] CSP vynucená, ochrana proti XSS a DDoS v aplikaci (R-138), `npm audit` 0
- [x] Klientský prostor: Supabase hook, SMTP přes Resend, bucket příloh (2026-11-21)
- [x] Doména `zakaziq.cz` v Resendu ověřená, `WS_EMAIL_FROM` v Production
- [x] Landing do spuštění vede na formulář „Chci to vyzkoušet" (R-134)

## Fáze 0 — VIZEON

- [ ] **blokuje (VIZEON)** [K] IBAN v Faktury › Údaje dodavatele; PDF má účet a QR
- [ ] [K] Faktura 2026001 opravená a znovu poslaná, klientka ji má
- [ ] [K] Webhook doručení pro vizeon.cz (R-146): endpoint v Resendu + `VIZEON_RESEND_WEBHOOK_SECRET`

## Fáze 1 — rozhodnutí a dlouhé věci

- [ ] **blokuje P** [K] Ostrý účet Stripe aktivovaný
- [x] **blokuje P** [K] DMARC `rua` + autorizační záznam u vizeon.cz (2026-11-28, ověřeno na všech 4 NS WEDOS)
- [x] **blokuje P** [K] SPF apexu `v=spf1 -all` (2026-11-28, ověřeno na všech 4 NS). SP01 2026-11-28 z hlaviček e-mailu z `rezervace@zakaziq.cz`: Return-Path `@rsend.zakaziq.cz` (SPF pass), DKIM `d=zakaziq.cz` pass, DMARC pass, takže `-all` na apexu nic nerozbije
- [x] [K] CAA `0 issue "letsencrypt.org"` (2026-11-28; SP01: oba certifikáty www i apex vydal Let's Encrypt YR1); obnovu certifikátu ověřit při další (platí do 2027-01-16)
- [x] [K] DNSSEC zapnutý u WEDOS, DS záznam je vidět (2026-11-28 19:51, DS v registru .cz, Cloudflare validuje AD)
- [x] [K] Smazané CNAME Clerku (`clerk`, `accounts`, `clkmail`, `clk._domainkey`, `clk2._domainkey`) (2026-11-28)

## Fáze 2 — úklid a nastavení produkce (SP01)

- [ ] **blokuje P** [K] Supabase: Redirect URL `https://www.zakaziq.cz/w/auth/potvrzeni?**` a šablona Magic Link s kódem — podle Kryštofa nastaveno 2026-11-28, odškrtne SP01 po zkoušce přihlášení kódem
- [ ] **blokuje P** [C] Ve Workspace naostro prošlo přihlášení kódem a zapomenuté heslo
- [x] [C] Vercel env bez `CLERK_*`, `NEXTAUTH_SECRET`, `ADMIN_PASSWORD_HASH`, `VIZEON_RESEND_API_KE` (2026-11-28, `vercel env ls`); navíc smazané `BESTESCHULE_*`, `LERNSAX_*`, `FATSECRET_*` po zrušené Škole a Sportu (R-089), kód je nečetl. Proměnné integrace Supabase (`SUPABASE_*`, `NEXT_PUBLIC_SUPABASE_*`, `POSTGRES_*`) zůstávají
- [ ] [K] Aplikace v Clerku smazaná
- [ ] **blokuje P** [C] Testovací účet Workspace z 2026-10-10 smazaný (se souhlasem), jeho předplatné v sandboxu zrušené — účet „ahoj" smazaný 2026-11-28 funkcí `ws.purge_closed_accounts_with_members()`, ve `ws` zůstaly jen systémové tabulky. **Předplatné `sub_1UOv…` v sandboxu běží dál:** klíč aplikace nemá právo Subscriptions Write (403), zrušit v dashboardu sandboxu nebo klíči právo přidat (viz SP03)
- [x] **blokuje P** [C] Webhook Resendu pro Workspace zapnutý, vrací 200 (2026-11-28: `2a38645c` je `enabled` se 4 událostmi, podepsaná zkušební událost 200 `ignored`, bez podpisu 400, takže `RESEND_WEBHOOK_SECRET` v Production sedí)
- [ ] [C] Klíč Resendu jen pro odesílání z `zakaziq.cz` (místo plného `RESEND_API_KEY`)
- [ ] [K] GitHub proměnná repa `SITE_URL` (Variables, ne Secrets), bezpečnostní CI job proběhl

## Fáze 3 — hosting

Před pilotem nic: Vercel Hobby (R-133) a Neon Free zůstávají. Přesun na Cloudflare až s prvním platícím klientem (R-135, Po spuštění).

## Fáze 4 — Stripe live

- [ ] **blokuje P** [K] Produkt a cena 249 CZK měsíčně, bez daně
- [ ] **blokuje P** [K] Omezený klíč `rk_live_…` s právy ze `SETUP.md` § 3
- [ ] **blokuje P** [K] Public details s IČO, Customer Portal (zrušení ke konci období), připomínka 7 dní před koncem zkušební doby, šablona faktury „Nejsem plátce DPH."
- [ ] **blokuje P** [K] Webhook `https://www.zakaziq.cz/api/stripe/webhook`, 9 událostí
- [ ] **blokuje P** [K] Ostré klíče jen ve Vercel Production; Preview na sandboxu
- [ ] **blokuje P** [C] `STRIPE_PRICE_MONTHLY` v Production, „Send test webhook" 200, řádek v `ws.stripe_events`

## Fáze 5 — kód a bezpečnost

- [x] **blokuje P** [C] SP02: zdroj účtu, 30 dní pro klienty webu, pilot 30 dní (R-163), volba v „Pozvat klienta"; nová migrace (zdroj účtu) na produkci — na produkci 2026-11-28 (`b9d3c75`, migrace 147); vzhled za přihlášením neověřen
- [ ] **blokuje P** [C] SP03: 6 scénářů plateb ze `SETUP.md` § 6 prošlo v sandboxu — 2026-11-28 odloženo: chybí přihlášené Stripe CLI do sandboxu (omezený klíč nesmí Test clocks)
- [ ] **blokuje P** [C] SP04: denní souhrn provozu chodí e-mailem; hlášení porušení CSP — na produkci 2026-11-28 (migrace 148, CSP hlášení ověřené); první souhrn dorazí 29. 11. v 8:00
- [x] **blokuje P** [C] SP05: role `admin_app`, `web-security-review` bez otevřeného vážného nálezu — admin na produkci běží rolí `admin_app` od 2026-11-28 (DECISIONS #064; čtení a zápisy ověřené dotazy a logy, za přihlášením zatím ne); review SP02 bez nálezu
- [ ] [K] SP05: pravidla Vercel WAF nastavená (nejdřív `log`) — 3 pravidla pro Hobby připravená v `.claude/security/STATE.md`
- [x] **blokuje P** [K+C] SP05: test obnovy Neonu do dočasné větve, postup a výsledek v `AUDIT-LOG.md` (2026-11-28: větev k 17:20 UTC, počty sedí, vrátila smazaný účet, smazaná; `SETUP.md` → Obnova ze zálohy)
- [x] [C] SP07: tmavý režim, přístupnost, šířky 390–1440 px — Z10 (vizuál, tmavý režim, šířky) a SP07 2026-12-03 (klávesnice, ⌘K, reduced motion, `/z`, drobnosti z toku RD15); na produkci od 2026-12-03 (`9ec67db`, migrace 164)
- [ ] **blokuje V** [K+C] SP07: test s člověkem, který aplikaci neviděl (do 3 minut k první poptávce)

## Fáze 6 — ostrý průchod (SP06)

- [ ] **blokuje P** Pozvánka → heslo → průvodce → ostrý Checkout se zkušební dobou
- [ ] **blokuje P** Poptávka `/r` → potvrzení → termín → zákazník → zakázka → faktura PDF s QR → e-mail → portál `/z`
- [ ] **blokuje P** E-maily v Gmailu, Outlooku a Apple Mailu doručené mimo spam
- [ ] **blokuje P** 390 px v Chrome i Safari
- [ ] **blokuje P** Export, zrušení účtu, „Nechat účet", zrušení v Portalu
- [ ] **blokuje P** Zkušební předplatné zrušené, testovací účet smazaný

## Fáze 7 — pilot (SP08)

- [ ] **blokuje P** [K] Pilotní klient vybraný a pozvaný, nastavení spolu proběhlo
- [ ] **blokuje V** 14 dní denní kontroly (SPD) bez blokující chyby
- [ ] **blokuje V** Pilot sám přijal a potvrdil aspoň jednu poptávku
- [ ] **blokuje V** Vyhodnocení pilotu v paměti

## Fáze 8 — veřejné spuštění (SP09)

- [ ] **blokuje V** `WS_SIGNUP_OPEN = true`, registrace s kódem z e-mailu naostro
- [ ] **blokuje V** Ceník, podmínky a Dotazy sedí na Stripe
- [ ] **blokuje V** Závěrečný `web-security-audit` zapsaný
- [ ] [K] Sitemapa v Google Search Console a Bing Webmaster Tools
- [ ] Datum spuštění v `memory/memory.md`

## Po spuštění

- [ ] DMARC `p=quarantine`, pak `p=reject` (po 2–4 týdnech reportů)
- [ ] HSTS preload: rozhodnout (po 3 měsících)
- [ ] `ws.accounts.trial_ends_at` odstranit migrací (nepoužívá se od R-038)
- [ ] S prvním platícím klientem plán a přesun na Cloudflare (SP-CF, R-135)
- [ ] Konverze klientů webu KV03–KV09
