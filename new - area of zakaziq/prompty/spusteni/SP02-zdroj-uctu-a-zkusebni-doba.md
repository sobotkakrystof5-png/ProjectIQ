# SP02 — zdroj účtu a délka zkušební doby

> **Stav 2026-11-28:** v kódu na větvi `ws/spusteni`, migrace 147 na produkci, čeká na nasazení.

> Kód a jedna nová migrace (další volné číslo; k 2026-11-28 je poslední `145_navrhovac_ukazka.sql`). Mění admin jen v jednom místě: „Pozvat klienta" (výjimka podle R-134, KV02).

## Cíl jednou větou

Účet Workspace ví, odkud přišel, a podle toho dostane zkušební dobu: běžný 14 dní, klient
webu 30 dní (R-134), pilot 30 dní (R-163).

## Než začneš

Společná pravidla z `00-README.md`. Přečti `lib/ws/billing.ts` (hlavně `TRIAL_DAYS`, `createCheckoutSession`,
`getBillingState`), `app/w/novy/page.tsx`, `lib/ws/admin/invite.ts`, stránku Klienti v adminu
(`app/dashboard/klienti/`), `docs/AGENTS-REFERENCE.md` B3 (admin nad Workspace) a B5,
`docs/klientsky-prostor/KONVERZE-PLAN.md` oddíl 3.6 a 8 (KV02). Skilly `zakaziq-workspace-backend`,
`zakaziq-ux-texty-cs`, `stripe-best-practices`.

## Kroky

1. **Návrh** v konverzaci, než začneš psát: kde bude zdroj účtu (sloupec v `ws.accounts`,
   hodnoty např. `self`, `web_client`, `pilot`) a jak se z něj spočítá počet dní zkušební
   doby. Jedno místo v kódu, žádné natvrdo rozeseté `14`.
2. **Nová migrace** (další volné číslo, idempotentní): sloupec se zdrojem, výchozí `self`, CHECK na povolené
   hodnoty. Nic dalšího. Test dvojího běhu nad PGlite jako u ostatních migrací.
3. **Zdroj nastavuje jen server** při pozvání z adminu (`lib/ws/admin/invite.ts`). Nikdy
   z URL, formuláře Workspace ani metadat Stripe. Registrace z landing page je vždy `self`.
4. **Checkout:** `trial_period_days` podle zdroje. Kdo už předplatné měl (`hadSubscription`),
   zkušební dobu nedostane, ani když je pilot. Stripe dovolí nejvýš 730 dní.
5. **Průvodce `/w/novy`:** datum první platby a text podle skutečné délky (ne `TRIAL_DAYS`).
6. **Admin → Pozvat klienta:** volba „Běžný účet (14 dní)", „Klient webu (30 dní)",
   „Pilot (30 dní zdarma)". Výchozí podle toho, jestli má kontakt u zakázky web (R-134: klienti
   webu). Texty podle `zakaziq-ux-texty-cs`. U pozvaného klienta v detailu ukázat zdroj.
7. **Texty:** zkontroluj `/podminky`, ceník a Dotazy (`components/marketing/`). Když tvrdí
   jen „14 dní", doplň, že delší zkušební doba může být domluvená. Změna podmínek = nový
   `LEGAL_VERSION` (`components/marketing/legal.ts`); zeptej se Kryštofa, jestli je změna
   podstatná pro oznámení.
8. **Testy (Vitest):** délka podle zdroje, `hadSubscription` bez zkušební doby, parametry
   Checkoutu s podvrženým Stripe, zdroj se nedá podstrčit z formuláře, migrace dvakrát.
9. Build, `web-security-review`, vzhled pozvánky a průvodce na 390 a 1280 px.
10. **Nasazení se souhlasem:** nová migrace na produkci (Neon MCP v transakci, zápis do
    `public.schema_migrations`), sloučení do `main`, push, kontrola nasazení a běhových chyb.

## Hotovo, když

- Pozvaný klient webu má v Checkoutu 30 dní, pilot 30, ostatní 14; testy to drží.
- Zdroj nejde změnit z prohlížeče.
- Nová migrace je na produkci a v evidenci.

## Konec sezení

Odškrtni `LAUNCH.md` (SP02), changelog s migrací, technika do `docs/AGENTS-REFERENCE.md` B5,
stav KV02 v `KONVERZE-PLAN.md`. Commit `ws/spusteni: zdroj účtu a délka zkušební doby (R-134)`.
