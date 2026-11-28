# SP06 — Stripe live a ostrý průchod

> Produkce, společně s Kryštofem (karta, telefon, Safari). Každý zápis jen se souhlasem.

## Cíl jednou větou

Na www.zakaziq.cz projde celá cesta od pozvánky přes skutečnou platbu kartou až po fakturu
zákazníkovi a zrušení účtu, a nic z ní nezůstane viset.

## Než začneš

Společná pravidla z `00-README.md`. Musí být hotové: K1 (Stripe aktivovaný), K7, K8, SP01–SP05. Ověř to v `LAUNCH.md`; když něco chybí, řekni co a skonči.
Přečti `LAUNCH-PLAN.md` Fáze 4 a 6, `docs/workspace/SETUP.md` § 4–7. Skilly
`stripe-best-practices`, `zakaziq-workspace-backend`, `web-security-audit`.

## Kroky

1. **Kontrola Stripe live (jen čtením):** produkt a cena 249 CZK měsíčně bez daně, Customer
   Portal (zrušení ke konci období, bez změny tarifu), připomínka před koncem zkušební doby,
   šablona faktury, webhook s 9 událostmi na `https://www.zakaziq.cz/api/stripe/webhook`.
   Rozdíly oproti K7 napiš Kryštofovi.
2. **Vercel:** se souhlasem nastav `STRIPE_PRICE_MONTHLY` (ID od Kryštofa) v Production.
   Ověř jen podle data změny a typu, že `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
   a `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` v Production jsou nové a v **Preview staré** (sandbox).
   Zapiš ID aktuálního nasazení (pro návrat), nové nasazení, kontrola běhových chyb.
3. **Zkušební událost:** Kryštof ve Stripe → webhook → Send test webhook. Odpověď 200,
   řádek v `ws.stripe_events` (čtením).
4. **Ostrý průchod** (Kryštof na telefonu i počítači, ty kontroluješ databázi a logy):
   1. Admin → Pozvat klienta → typ Klient webu → Kryštofův zkušební e-mail.
   2. Pozvánka → heslo → průvodce `/w/novy` → Pokračovat k platbě → **skutečná karta**.
      Zkušební doba 30 dní, nic se nestrhne. `/w/ucet`: „Zkušební doba" a datum první platby.
      Ve Stripe zákazník s `account_id` v metadatech.
   3. Nastavení: služba s cenou, otevírací doba. Odkaz `/r/<slug>` z jiného telefonu →
      poptávka → upozornění → Potvrdit → termín v kalendáři → zákazník → zakázka →
      faktura → PDF s QR → Poslat e-mailem → portál `/z` z e-mailu.
   4. E-maily (pozvánka, kód, potvrzení zákazníkovi, faktura) v Gmailu, Outlooku a Apple
      Mailu: doručené, ne ve spamu, česky, odkazy na www.
   5. 390 px v Chrome a **Safari** (Kryštof), 1280 px na počítači.
   6. Export ZIP, Zrušit účet → ve Stripe „Cancels …" → Nechat účet → v Portalu zrušit
      předplatné.
5. **Úklid (povinný):** předplatné ve Stripe opravdu zrušené (stav `canceled`, ne jen
   naplánované, aby se po 30 dnech nic nestrhlo), zkušební účet Workspace a uživatel
   v Supabase smazaní (se souhlasem), poptávka a zákazník z testu pryč.
6. Co neprošlo: oprav na větvi a průchod od toho kroku zopakuj, nebo zapiš.
7. `web-security-audit` na www.zakaziq.cz (jednou), výsledek do `AUDIT-LOG.md`.

## Hotovo, když

- Všechny body 4.1–4.6 prošly a úklid je ověřený čtením (Stripe i databáze).
- Preview dál běží na sandboxu.
- Audit bez nové chyby.

## Konec sezení

Odškrtni `LAUNCH.md` Fáze 4 a 6, changelog, Aktuální stav „Workspace připravený na pilot",
`AUDIT-LOG.md`, sync do `.agents/`. Commit `docs: ostrý průchod Workspace`
(a `ws/spusteni: …` pro opravy).
