# SP-CF — plán přesunu na Cloudflare (s prvním platícím klientem, R-135)

> Sezení bez kódu. Výstup je plán, ne přesun. Přesun samotný se rozfázuje podle něj.

## Cíl jednou větou

Víme přesně, co se musí přestavět, aby ZakazIQ běžel na Cloudflare, kolik sezení to zabere,
co to bude stát měsíčně a jak se vrátit na Vercel, když se něco pokazí.

## Než začneš

Společná pravidla z `00-README.md`. R-133 a R-135 v paměti, `KONVERZE-PLAN.md`
oddíl 10 (riziko hostingu), `next.config.mjs`, `proxy.ts`, `vercel.json`, `lib/invoice-pdf/`
(Puppeteer a Chromium), všechna místa s `after()`, `docs/AGENTS-REFERENCE.md` A (env)
a B13, `.claude/security/STATE.md`. Skilly `nextjs-turbopack`, `vercel-optimize`.
Ověř aktuální dokumentaci Cloudflare a adaptéru Next.js na webu (verze, omezení, ceny)
a uváděj zdroje; nic z hlavy.

## Kroky

1. **Inventura** toho, co dnes stojí na Vercelu: region `fra1`, 6 cronů z `vercel.json`,
   `after()`, `proxy.ts` (Node runtime), PDF přes Chromium (faktury, předávací dokument),
   velikost funkcí, `next/font`, obrázky, proměnné, logy, DNS (`www` CNAME na Vercel).
2. **Ke každé položce:** jak to jde na Cloudflare (adaptér, Cron Triggers, `waitUntil`,
   Browser Rendering nebo jiná cesta k PDF), co je potřeba přepsat, riziko, ověření.
3. **Bezpečnost:** CSP a hlavičky, brána v `proxy.ts`, WAF Cloudflare místo Vercel WAF, tajné
   klíče, DPA Cloudflare a změna seznamu zpracovatelů v právních textech (`LEGAL_VERSION`).
4. **Náklady** měsíčně proti dnešnímu Vercel Hobby (ceny s datem a zdrojem).
5. **Rozfázování** do sezení CF01–CFnn (jedno sezení = jedna konverzace), co jde souběžně,
   kdy se přepíná DNS, jak dlouho běží obě prostředí, návrat zpět.
6. Napiš `docs/workspace/CLOUDFLARE-PLAN.md`, řádek do `memory/index.md`, prompty do
   `new - area of zakaziq/prompty/cloudflare/`.

## Hotovo, když

- Plán má odhad sezení a měsíční cenu se zdroji a Kryštof podle něj schválí přesun.

## Konec sezení

Changelog, odkaz v `LAUNCH-PLAN.md` Fáze 3. Commit `docs: plán přesunu na Cloudflare`.
