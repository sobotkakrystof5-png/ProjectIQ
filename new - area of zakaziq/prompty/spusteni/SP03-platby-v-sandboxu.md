# SP03 — platby v sandboxu, všechny scénáře

> Lokálně proti testovacímu Neonu a sandboxu Stripe „ZakazIQ". Produkce se nemění.

## Cíl jednou větou

Celý život předplatného (zkušební doba, první platba, nepovedená platba, lhůta, zrušení,
obnovení) je jednou prověřený se skutečným Stripe a víme, že aplikace na každý stav reaguje
správně.

## Než začneš

Společná pravidla z `00-README.md`. `docs/workspace/SETUP.md` → Stripe (§ 1–6), `lib/ws/billing.ts`,
`lib/ws/stripe-webhook.ts` (`HANDLED_EVENTS`), `app/api/stripe/webhook/route.ts`, R-038, R-074.
SP02 musí být hotové. Skilly `stripe-best-practices`, `stripe:test-cards`, `zakaziq-workspace-backend`.

## Kroky

1. **Prostředí.** `.env.local` míří na testovací Neon a sandbox (ověř podle názvu, hodnoty
   nevypisuj). Stripe CLI přihlášené do sandboxu ZakazIQ (`stripe whoami`). `npm run dev`
   a `stripe listen` podle SETUP § 5. Přihlášení Workspace jde přes produkční projekt
   Supabase, takže **zkušební uživatele na konci smaž**.
2. **Test clocks.** Zákazník Stripe musí vzniknout s `test_clock`. Vytvoř hodiny a zákazníka
   přes CLI a na testovací DB ho přiřaď zkušebnímu účtu (`ws.accounts.stripe_customer_id`),
   pak teprve Checkout. Postup zapiš do SETUP § 6, ať ho příště nikdo nevymýšlí.
3. **Scénáře** (SETUP § 6, body 1–6) a k nim:
   - zkušební doba 14, 30 a podle pilotu (SP02),
   - posun hodin za konec zkušební doby → `invoice.paid` → „Aktivní",
   - karta `4000 0000 0000 0341` → nepovedená platba → pruh, 7 dní lhůta → jen čtení,
   - zrušení účtu ke konci období (R-074), „Nechat účet", zrušení v Portalu, obnovení
     bez zkušební doby,
   - stejná událost webhooku dvakrát (idempotence `ws.stripe_events`), špatný podpis → 400.
4. Ke každému scénáři zapiš: co jsi udělal, co ukázala aplikace (`/w/ucet`, pruh, akce),
   co je v `ws.subscriptions`. Tabulka do SETUP § 6.
5. Chyby oprav na větvi s testem, který je zachytí. Když oprava mění pravidlo (třeba délku
   lhůty), zeptej se.
6. **Úklid:** zkušební uživatelé v Supabase, účty na testovací DB, test clocks ve Stripe.

## Hotovo, když

- Všech 6 scénářů plus délky zkušební doby a idempotence prošly a jsou zapsané v SETUP § 6.
- Nalezené chyby jsou opravené a pokryté testy, nebo zapsané v Otevřených problémech.

## Konec sezení

Odškrtni `LAUNCH.md` (SP03), changelog. Když byl kód, commit `ws/spusteni: platby v sandboxu`
a sloučení se souhlasem; jinak `docs: platby v sandboxu ověřené`.
