# ZakazIQ — plán spuštění do ostrého provozu

> **Co tu je:** jak se dostat od dnešního stavu („všechno je na produkci, ale Workspace se nedá koupit") k oficiálnímu spuštění, kdy si firma sama založí účet a zaplatí 249 Kč měsíčně.
> **Kde je co:** pořadí a závislosti tady · co odškrtávat [`LAUNCH.md`](LAUNCH.md) · co dělá Kryštof v dashboardech, klik po kliku [`LAUNCH-RUCNI-KROKY.md`](LAUNCH-RUCNI-KROKY.md) · zadání pro agenta, jedno sezení = jedna konverzace, [`new - area of zakaziq/prompty/spusteni/`](<../../new - area of zakaziq/prompty/spusteni/00-README.md>) · technika služeb [`SETUP.md`](SETUP.md).
>
> **Stav k:** 2026-11-28, `main` na `57069a0`. Tenhle dokument nahrazuje plán z 2026-11-03 (Clerk, migrace 097–099 a Vercel Pro z něj už neplatí).
> **Značky:** **[K]** dělá Kryštof (účty, platby, DNS, rozhodnutí, tajné klíče) · **[C]** dělá agent (kód, ověření, zápisy) · **[K+C]** společně.
> Tajné hodnoty se do repa, paměti ani sem nepíší, jen názvy proměnných.

---

## 1. Kde jsme (ověřeno 2026-11-28)

Ověřeno čtením produkční databáze, výpisem proměnných ve Vercelu (jen názvy a data změny), DNS přes veřejný resolver a kódem.

| Oblast | Stav | Blokuje prodej? |
|---|---|---|
| Kód | Admin, landing, klientský prostor i Workspace jsou na produkci. Workspace se přihlašuje přes Supabase (R-154), migrace do 144 na produkci, 097–099 ověřené dnes | ne |
| Registrace | Zavřená záměrně: `WS_SIGNUP_OPEN = false` (`lib/ws/paths.ts:22`). Landing vede na formulář „Chci to vyzkoušet" (R-134) | ano, otevírá se až na konci |
| Stripe | **Ostrý režim neexistuje.** Produkční proměnné `STRIPE_*` jsou z 2026-10-10, tedy z nastavení sandboxu. Na produkci je 1 testovací účet s předplatným ze sandboxu; období mu skončilo 10. 11. a od 10. 10. nedorazila ze Stripe žádná událost | **ano** |
| Zkušební doba | 14 dní pro všechny (`TRIAL_DAYS`, `lib/ws/billing.ts:17`). 30 dní pro klienty webu (R-134) ani pilot zdarma (R-066) v kódu nejsou, účet nemá zdroj | ano |
| Hosting | Vercel Hobby. Platí R-133 (Pro se neplatí) a R-135 (s prvním platícím klientem přesun na Cloudflare) | ne, přijaté riziko |
| Databáze | Neon, organizace na tarifu **Free**: obnova ze zálohy jen **6 hodin zpět** (`history_retention_seconds = 21600`), 1 GB na větev. Tarif zůstává, obnovu nikdo nevyzkoušel | test obnovy ano |
| Přihlášení Workspace | V Supabase chybí adresa pro přesměrování `/w/auth/potvrzeni` a šablona e-mailu s kódem. Bez nich nefunguje přihlášení kódem ani zapomenuté heslo. Heslo a pozvánka fungují | ano |
| DNS `zakaziq.cz` | Apex bez SPF, bez CAA, bez DNSSEC. DMARC `p=none` bez `rua`. Pořád visí CNAME Clerku (`clerk`, `accounts`, `clkmail`) | ano (SPF, DMARC) |
| Vercel env | Zbytky, které kód nečte: `NEXTAUTH_SECRET`, `ADMIN_PASSWORD_HASH` (`CLERK_*` smazané 2026-11-28). A překlep `VIZEON_RESEND_API_KE` (vedle správného `VIZEON_RESEND_API_KEY`) | ne, úklid |
| E-maily Workspace | Doména v Resendu ověřená, `WS_EMAIL_FROM` v Production. Webhook nedoručených zpráv je od 2026-11-01 **vypnutý** a doručení nikdo nezkusil | ano |
| Provoz | Žádné hlídání chyb, CSP bez hlášení porušení, Vercel WAF nenastavený, admin běží rolí vlastníka tabulek | ano (hlídání chyb) |
| Ověření | Celou cestu registrace → platba → poptávka → faktura → e-mail nikdo neprošel naostro | ano |
| VIZEON (faktury z adminu) | Běží, ale v Údajích dodavatele **chybí IBAN**: faktury nemají účet ani QR, faktura 2026001 se nedá zaplatit | ano, pro VIZEON |

## 2. Co znamená „spuštěno"

Dvě etapy, ne jedna:

1. **Měkký start (pilot).** Prvního klienta pozve Kryštof z adminu, projde s ním nastavení (R-134) a 14 dní se denně kontroluje provoz. Registrace z landing page zůstává zavřená.
2. **Veřejné spuštění.** Po úspěšném pilotu se přepne `WS_SIGNUP_OPEN` na `true`. Landing začne vést rovnou do registrace a kdokoli si může založit účet a zaplatit.

## 3. S čím plán počítá

Žádné nové rozhodnutí před spuštěním není potřeba. Platí, co je v paměti:

- **Hosting** zůstává na Vercel Hobby (R-133). Přesun na Cloudflare přijde až s prvním platícím klientem (R-135), dopředu se nepřipravuje. Kryštof 2026-11-28 u SP01–SP06 zvolil „Cloudflare později, pilot až po přesunu" (R-164); jestli to platí i pro bezplatný pilot, potvrdí před SP06.
- **Databáze** zůstává na Neon Free. Obnova ze zálohy jde jen 6 hodin zpět; je to přijaté riziko, SP05 obnovu jednou vyzkouší.
- **Supabase** zůstává na Free (DECISIONS #059 b).

Výchozí volby plánu (Kryštof je může kdykoli změnit, jinak platí tak, jak jsou):

| Co | Výchozí volba | Kde se použije |
|---|---|---|
| Pilot zdarma (R-066) | **rozhodnuto 2026-11-28: 30 dní** (R-163), stejným mechanismem jako klienti webu; v kódu od SP02 | SP02, SP08 |
| Hlídání chyb | vlastní denní souhrn e-mailem, bez nové závislosti (R-164, v kódu od SP04) | SP04 |
| Role `admin_app` | před pilotem (R-165, ověřená na testovacím Neonu, DECISIONS #064) | SP05 |
| Veřejná registrace | až po pilotu: 14 dní bez blokující chyby | SP09 |

## 4. Fáze a závislosti

```
Fáze 0  VIZEON vydělává (IBAN) ───────────────────────────── hned, nezávislé
Fáze 1  Stripe aktivace (dny) ─┬──────────────────────────────┐
        DNS dávka (WEDOS) ─────┘                           │  │
Fáze 2  Úklid a nastavení produkce (SP01) ─────────────────┤  │
Fáze 5  Kód a bezpečnost: SP02 → SP03, SP04, SP05, SP07 ───┤  │
Fáze 4  Stripe live (až po aktivaci) ◄─────────────────────┼──┘
Fáze 6  Ostrý průchod (SP06) ◄─────────────────────────────┘
Fáze 7  Pilot 14 dní (SP08 + denní kontrola SPD)
Fáze 8  Veřejné spuštění (SP09)
Fáze 9  Provoz a další kroky (DMARC, HSTS, KV03–KV09)
```

Nejdelší čekání je aktivace Stripe, takže ji Kryštof spustí první den. Agentská sezení SP01–SP05 a SP07 běží mezitím.

---

## Fáze 0 — VIZEON vydělává hned (dnes, asi 30 minut)

Na Workspace nezávisí. Bez toho vám klienti webu nemají jak zaplatit.

| Krok | Kdo | Co | Hotovo, když |
|---|---|---|---|
| 0.1 | K | Faktury › Údaje dodavatele: doplnit IBAN (a DIČ, máte-li ho) | v náhledu PDF je číslo účtu a QR |
| 0.2 | K | V Resendu (účet s vizeon.cz) zjistit, co se stalo s fakturou 2026001 (detail e-mailu: doručeno, vráceno, spam) | víte proč |
| 0.3 | K | Detail 2026001 → **Opravit fakturu** → vystavit → **Poslat e-mailem** (R-148) | klientka potvrdí, že fakturu má |
| 0.4 | K | Webhook doručení pro vizeon.cz (R-146): endpoint a `VIZEON_RESEND_WEBHOOK_SECRET`. Doporučené, ne nutné | kalendář a faktury ukazují „dorazila" |

Postup klik po kliku: `LAUNCH-RUCNI-KROKY.md` → K0.

## Fáze 1 — věci, které trvají nebo čekají na vás (začít hned, souběžně)

| Krok | Kdo | Co | Hotovo, když |
|---|---|---|---|
| 1.1 | K | **Aktivovat ostrý účet Stripe** (identita, IČO, bankovní účet, popis podnikání). Trvá to i dny | Stripe ukazuje „Payments enabled" / „Live mode" |
| 1.2 | K | **DNS dávka u WEDOS:** DMARC s `rua`, CAA, DNSSEC, smazat CNAME Clerku. **SPF až po potvrzení agenta v SP01** (nejdřív se ověří, odkud se posílá) | agent ověří `dig` (SP01, SP05) |

## Fáze 2 — úklid a nastavení produkce (sezení SP01)

Nezávisí na Stripe live. Všechno, co mění produkční službu, dělá agent jen se souhlasem pro daný krok.

| Krok | Kdo | Co |
|---|---|---|
| 2.1 | K | Supabase (projekt `zakaziq`): Redirect URL `https://www.zakaziq.cz/w/auth/potvrzeni?**`, šablona „Magic Link" z `docs/workspace/supabase-sablona-kod.html` (K3) |
| 2.2 | C | Ověřit Workspace přihlášení kódem a zapomenuté heslo na produkci s vlastním zkušebním účtem |
| 2.3 | C | Vercel env úklid: smazat `NEXTAUTH_SECRET`, `ADMIN_PASSWORD_HASH`, překlep `VIZEON_RESEND_API_KE`. Kód je nečte (ověřeno `grep` 2026-11-28). `NEXTAUTH_URL` **zůstává**, kód ho používá jako záložní adresu aplikace |
| 2.4 | K | Smazat aplikaci v dashboardu Clerku (K4) |
| 2.5 | C | Smazat testovací účet Workspace na produkci (vlastník z Clerku se už nepřihlásí, předplatné ze sandboxu) a jeho předplatné v sandboxu. **Nevratné, jen s výslovným souhlasem** |
| 2.6 | C | Zapnout webhook Resendu pro Workspace (`/api/resend/webhook`, založený 2026-11-01, vypnutý). Navrhnout klíč jen pro odesílání z `zakaziq.cz` místo plného `RESEND_API_KEY` |
| 2.7 | C | Zjistit Return-Path zkušebního e-mailu z `@zakaziq.cz` (Supabase SMTP i Workspace jdou přes Resend). Když je na `send.zakaziq.cz`, potvrdit Kryštofovi SPF apexu `v=spf1 -all` |
| 2.8 | K | GitHub → Settings → Secrets and variables → Actions → **Variables**: `SITE_URL=https://www.zakaziq.cz` (bezpečnostní CI job čte `vars.SITE_URL`, K10) |

**Hotovo, když:** přihlášení kódem i obnova hesla ve Workspace projdou naostro, v produkčních proměnných nezůstaly zbytky, testovací účet je pryč, webhook Resendu vrací 200 a SPF je ověřené.

## Fáze 3 — hosting

Před pilotem se nic nemění: provoz běží na Vercel Hobby (R-133). Až zaplatí první klient, pustí se sezení **SP-CF**, které napíše plán přesunu na Cloudflare (R-135), a podle něj se přesun rozfázuje.

## Fáze 4 — Stripe live (až po 1.1)

| Krok | Kdo | Co |
|---|---|---|
| 4.1 | K | Produkt „ZakazIQ", cena **249 CZK měsíčně**, opakovaná, bez daně (R-018). ID ceny `price_…` není tajné, pošlete ho agentovi |
| 4.2 | K | Omezený klíč `rk_live_…`: Customers Write, Checkout Sessions Write, Customer portal Write, Subscriptions Write, Invoices Read, zbytek None |
| 4.3 | K | Nastavení dashboardu podle `SETUP.md` § 4: Public details (Kryštof Sobotka, Kamenice 64, 294 04 Dobšín, IČO 29977231, info@vizeon.cz), branding, platební metody, Customer Portal (zrušení ke konci období, R-074), **připomínka 7 dní před koncem zkušební doby**, neúspěšná platba, Smart Retries, po vyčerpání pokusů zrušit, šablona faktury s „Nejsem plátce DPH." a předčíslím `ZIQ` |
| 4.4 | K | Webhook `https://www.zakaziq.cz/api/stripe/webhook` (s `www`) a 9 událostí z `HANDLED_EVENTS` |
| 4.5 | K | Do Vercel **Production** sami: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`. Preview zůstává na sandboxu |
| 4.6 | C | `STRIPE_PRICE_MONTHLY` do Production, nové nasazení, „Send test webhook" → 200 a řádek v `ws.stripe_events` |

Klik po kliku: `LAUNCH-RUCNI-KROKY.md` → K7 a K8.

## Fáze 5 — kód a bezpečnost před spuštěním (agent)

| Sezení | Co | Závisí na | Výsledek |
|---|---|---|---|
| **SP02** | Zdroj účtu a délka zkušební doby: běžný 14 dní, klient webu 30 dní (R-134), pilot 30 dní (R-163). Volba při „Pozvat klienta" v adminu. Nová migrace (další volné číslo) | — | testy, nasazeno |
| **SP03** | Platby v sandboxu: všech 6 scénářů ze `SETUP.md` § 6 přes Test clocks, lokálně proti testovacímu Neonu | SP02 | zapsané výsledky, opravené chyby |
| **SP04** | Hlídání provozu: denní souhrn e-mailem (chyby, nezpracované události Stripe, nedoručené e-maily, nové účty), hlášení porušení CSP | — | upozornění chodí |
| **SP05** | Bezpečnost: role `admin_app`, pravidla Vercel WAF (příkazy připraví agent, pouští Kryštof), `web-security-review` od posledního auditu, kontrola DNS, **test obnovy Neonu** do dočasné větve | SP01 | AUDIT-LOG, STATE |
| **SP07** | Vzhled a srozumitelnost (zbytek RD15): tmavý režim, přístupnost, šířky 390–1440 px, test s člověkem, který aplikaci neviděl | — | opravy, výsledek testu |

## Fáze 6 — ostrý průchod (SP06)

Po fázích 2, 4 a SP02–SP05. Agent s Kryštofem na produkci:

1. „Pozvat klienta" z adminu na vlastní e-mail, typ „klient webu" → pozvánka → heslo → průvodce `/w/novy`.
2. Ostrý Checkout **skutečnou kartou**: zkušební doba 30 dní, nic se nestrhne. `/w/ucet` ukáže „Zkušební doba" a datum první platby.
3. Poptávka přes `/r/<slug>` z telefonu → potvrzení → termín → zákazník → zakázka → faktura a PDF s QR → e-mail zákazníkovi → portál `/z`.
4. E-maily do Gmailu, Outlooku a Apple Mailu (doručené, ne ve spamu).
5. 390 px v Chrome a Safari (Safari dělá Kryštof).
6. Export ZIP, Zrušit účet → předplatné „Cancels …" → **Nechat účet** → v Portalu zrušit.
7. **Úklid:** zkušební předplatné zrušit před koncem zkušební doby, aby se nic nestrhlo. Testovací účet smazat.

**Hotovo, když:** všech 7 bodů prošlo, nebo jsou chyby opravené a průchod zopakovaný.

## Fáze 7 — pilot (SP08 a denní kontrola SPD, 14 dní)

| Krok | Kdo | Co |
|---|---|---|
| 7.1 | K | Vybrat pilotního klienta (vhodný obor, bez hodnocení 0–6, R-134) |
| 7.2 | C | Připravit účet: služby, otevírací doba, šablona oboru, napojení webu, je-li |
| 7.3 | K | „Pozvat klienta" typ Pilot, 20 minut nastavení spolu (R-134) |
| 7.4 | C | Každý den sezení **SPD** (denní kontrola, 10 minut), nebo naplánovaná úloha |
| 7.5 | K+C | Po 14 dnech vyhodnotit: chyby, co klienta brzdilo, co dělal sám |

**Pilot je úspěšný, když:** 14 dní bez blokující chyby, klient sám přijal a potvrdil aspoň jednu poptávku a nenašel se problém s daty mezi účty.

## Fáze 8 — veřejné spuštění (SP09)

1. `WS_SIGNUP_OPEN = true`. Landing tím sama vrátí hlavní akci „Vyzkoušet 14 dní zdarma" do registrace (`SIGNUP_OPEN` se z něj odvozuje).
2. Registrace s kódem z e-mailu naostro: limity, past na roboty, povolení k registraci.
3. Texty ceníku, podmínek a Dotazů sedí na Stripe: 249 Kč, 14 dní, karta při registraci, zrušení ke konci období.
4. Závěrečný `web-security-audit` produkce, zápis do `AUDIT-LOG.md`.
5. [K] Sitemapa do Google Search Console a Bing Webmaster Tools.
6. Zápis do paměti: „Workspace spuštěný" s datem.

## Fáze 9 — provoz a co dál

| Co | Kdy | Kdo |
|---|---|---|
| Denní kontrola SPD | prvních 30 dní denně, pak týdně | C |
| DMARC z `p=none` na `quarantine`, pak `reject` | po 2–4 týdnech čistých reportů | K+C |
| HSTS preload: přihlásit, nebo token zahodit | po 3 měsících provozu | K |
| Konverze klientů webu KV03–KV09 (`docs/klientsky-prostor/KONVERZE-PLAN.md`) | po spuštění | C |
| Přesun na Cloudflare (SP-CF, R-135) | s prvním platícím klientem | K+C |

---

## 5. Rizika

| Riziko | Dopad | Opatření |
|---|---|---|
| Aktivace Stripe se protáhne | posun všeho | 1.1 první den; SP01–SP05 a SP07 nečekají |
| Ostré klíče Stripe v Preview | skutečné platby při testech | jen Production; SP06 ověří Preview |
| Zkušební předplatné ze SP06 se nezruší | strhne se vám 249 Kč | krok 6.7, připomínka v SPD |
| Placený provoz na Hobby | porušení podmínek Vercelu | přijaté riziko (R-133, R-135); s prvním platícím klientem SP-CF |
| Obnova ze zálohy jen 6 h zpět | chyba v datech klienta je nevratná | přijaté riziko; test obnovy v SP05 |
| SPF `-all` na apexu, když z apexu něco posílá | e-maily do spamu | 2.7 ověří Return-Path před zadáním |
| Registrace otevřená moc brzy | spam účty, podpora nad síly | otevírá se až po pilotu |
| O chybě se nikdo nedozví | klient odejde potichu | SP04 před pilotem |
| Únik dat mezi účty | nejhorší možná chyba | testy oddělení v `npm test`, kontrola v SP05 a SPD |

## 6. Návrat zpět

- **Aplikace:** Vercel → Deployments → předchozí nasazení → Instant Rollback. ID nasazení si zapsat před každým nasazením.
- **Registrace:** `WS_SIGNUP_OPEN = false` a nasazení. Stávající účty běží dál.
- **Platby:** ve Stripe vypnout webhook endpoint, předplatná nechat; nic se nemaže.
- **Databáze:** obnova Neonu do nové větve a přepnutí připojení (postup zapíše SP05).

## 7. Pravidla pro agenta

- Na začátku každého sezení `AGENTS.md`, paměť, tento plán a `LAUNCH.md`. Na konci odškrtnout `LAUNCH.md`, zapsat changelog, nová rozhodnutí jako `R-xxx`.
- Kód na vlastní větvi z `main` (worktree), commit `ws/spusteni: co a proč`. Sloučení do `main` a push (= produkční nasazení) jen se souhlasem.
- Změna externí služby nebo produkční databáze jen se souhlasem pro konkrétní krok. Tajné klíče zadává Kryštof.
- Bezpečnostní změna = zápis do `.claude/security/` ve stejném commitu, pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- Nic nevydávat za hotové bez ověření. Co ověřit nešlo, napsat.

## 8. Kdy je hotovo

Všechny položky označené **blokuje** v [`LAUNCH.md`](LAUNCH.md) jsou odškrtnuté a doložené, pilot splnil podmínku z Fáze 7 a Kryštof výslovně schválil otevření registrace.
