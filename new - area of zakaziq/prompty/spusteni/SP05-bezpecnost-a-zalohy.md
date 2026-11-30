# SP05 — bezpečnost a zálohy před pilotem

> Kód (role databáze), produkční služby (WAF, Neon), audit. Velké sezení: když se nevejde,
> rozděl ho na části A–D a pokračuj stejným promptem.

## Cíl jednou větou

Před prvním platícím klientem platí: admin nemůže omylem smazat tabulky ani obejít oddělení
účtů, záplavu požadavků zastaví firewall, kód prošel kontrolou a víme, že zálohu umíme obnovit.

## Než začneš

Společná pravidla z `00-README.md`. `.claude/security/STATE.md`
celý, `DECISIONS.md` (#029, #050, #059, #062), `AUDIT-LOG.md` (poslední audity),
`docs/workspace/SETUP.md` (role `ws_app`), `scripts/ws-create-role.js`, `lib/db.ts`,
`lib/admin/db.ts`, `lib/ws/admin/db.ts`. Skilly `web-security-review`, `web-security-audit`,
`web-security-memory`, `database-migrations`.

## A — role `admin_app` (před pilotem)

1. Zmapuj, kde se používá `DATABASE_URL` (admin, cron, skripty) a co z toho potřebuje DDL nebo
   obejít RLS. **Pozor:** admin čte schéma `ws` vlastníkem (R-052) a mnoho funkcí je
   `SECURITY DEFINER`; nová role nesmí rozbít čtení Klientů ani crony.
2. Návrh v konverzaci: role bez BYPASSRLS a bez DDL, jen potřebná práva; vlastník jen pro
   migrace. Skript `scripts/admin-create-role.js` po vzoru `ws-create-role.js` (role jen
   skriptem, nikdy v konzoli) a `scripts/admin-grants.sql`.
3. Ověř na testovacím Neonu: admin lokálně projde Dnes, Zakázky, Faktury (vystavení a PDF),
   Klienti, Kontakty, crony. Teprve pak produkce: role skriptem (souhlas), Kryštof vymění
   `DATABASE_URL` ve Vercelu, nové nasazení, regresní kontrola `/login`, `/dashboard`,
   `/dashboard/finance`, `/p/[token]`. Rollback = vrátit starou proměnnou.

## B — Vercel WAF

4. Podle návrhu v `STATE.md` → Ochrana proti XSS a DDoS připrav přesné příkazy `vercel firewall`
   pro Vercel Hobby (zjisti `vercel pricing firewall`, co tarif dovolí). Pravidla nejdřív `log`.
   Výjimky pro webhooky (`/api/stripe/webhook`, `/api/resend/webhook`, `/api/resend/vizeon`,
   `/api/cron`) a veřejná API, která volají jiné servery.
5. Kryštof je pustí (K9). Ověř, že webhooky a poptávky z webů dál procházejí. Za týden (SPD)
   přepnout na blokování.

## C — kontrola kódu a DNS

6. `web-security-review` nad tím, co přibylo od posledního úplného auditu (AUDIT-LOG): hlavně
   přihlášení Workspace (R-154), platby a zdroj účtu (SP02), nové veřejné vstupy (poptávky
   z vizeon.cz, rozbory, Voice, web-události, `/nabidka`), denní souhrn a CSP hlášení (SP04).
   Oddělení účtů: každý dotaz do `ws` přes `requireWorkspace()` a `account_id`.
7. DNS po K2: SPF, DMARC s `rua`, CAA, DNSSEC (DS u `.cz`). Skript `.claude/security/security-check.sh`
   s `AUDIT_RESOLVER=1.1.1.1`, **jednou**, ne v cyklu (Vercel po patnácti dotazech vrací 403).

## D — test obnovy Neonu (tarif Free, okno 6 hodin)

8. Se souhlasem: z produkční větve udělej dočasnou větev k času před hodinou (Neon, bez zásahu
   do produkce). Porovnej počty řádků hlavních tabulek (`projects`, `invoices`, `ws.accounts`,
   `ws.customers`…), vyzkoušej připojení aplikace lokálně proti větvi (jen čtení), pak větev
   se souhlasem smaž.
9. Postup a výsledek (bez dat klientů) do `docs/workspace/SETUP.md` → nový oddíl „Obnova ze
   zálohy" a do `AUDIT-LOG.md`. Napiš i délku okna obnovy, která teď platí.

## Hotovo, když

- `admin_app` běží na produkci, nebo je vědomě odložená s důvodem v paměti.
- WAF pravidla jsou zapnutá v režimu `log` a webhooky procházejí.
- Review nemá otevřený vážný nález, DNS je v `STATE.md` zelené.
- Obnova ze zálohy je vyzkoušená a popsaná.

## Konec sezení

Odškrtni `LAUNCH.md` (SP05), changelog, `STATE.md`, `DECISIONS.md` (role), `AUDIT-LOG.md`,
sync do `.agents/`. Commit `ws/spusteni: bezpečnost a zálohy před pilotem`.
