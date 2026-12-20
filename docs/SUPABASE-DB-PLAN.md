# Přesun databáze z Neonu do Supabase (R-200)

Stav a historie: `memory/memory.md` (Otevřené problémy, changelog 2026-12-17). Rozhodnutí: `memory/rozhodnuti.md` → R-200.

## Výsledek (2026-12-17)

Hotovo, produkce běží v Supabase od 23:01 (Praha). Pořadí, které se osvědčilo:

1. Nasadit kód s ovladačem `pg` ještě proti Neonu a ověřit zápis (spouštěč `reminders_tick_at`).
2. `obnova --zkouska` (celý dump v transakci s `ROLLBACK`) — odhalila 986 značek `ALTER COLUMN … SET (pg_attver=…)` z Neonu, které Postgres 17 nezná; `dump` je teď vynechává.
3. Neon zamknout: `ALTER DATABASE neondb SET default_transaction_read_only = on` + ukončit spojení aplikace (`pg_terminate_backend`).
4. `dump` → `obnova --ano` (3 min) → `zabezpeceni --ano` → `porovnani` (NOT NULL se v Postgres 18 počítá jako omezení, v 17 ne; porovnání ho vynechává).
5. `*-create-role.js --rotate` s `DATABASE_URL_OWNER` na Supabase (jméno `role.<ref>`, port 6543), `vercel env update … --sensitive`, `vercel redeploy`.

**Návrat na Neon už není.** Původně šel Vercel Instant Rollback na `1beb8d1` (proměnné Neonu) a `ALTER DATABASE neondb RESET default_transaction_read_only`, ale od 2026-12-18 je Neon zpátky na Free s vyčerpaným limitem výpočtu: do 2027-01-01 vrací na každý dotaz 402, takže rollback na `1beb8d1` by způsobil úplný výpadek. Navíc v Supabase od přepnutí přibývají data, která Neon nemá. Při potížích se Supabase se obnovuje jen z noční zálohy (R-201, oddíl Záloha níž). Na `1beb8d1` nevracet.

## Záloha (R-201, od 2026-12-17)

Supabase Free zálohy nedělá. Noční záloha běží v **soukromém** repu `sobotkakrystof5-png/zakaziq-zalohy` (repo ZakazIQ je veřejné):

- workflow `Záloha databáze` 01:23 UTC (i ručně: `gh workflow run "Záloha databáze" -R sobotkakrystof5-png/zakaziq-zalohy`),
- `pg_dump` 17 rolí `zaloha_ro` přes session pooler 5432: `public`, `ws`, `portal` celá, `auth` jen data (přihlašovací účty),
- zkušební obnova do čistého Postgresu 17 v témže běhu; když neprojde, záloha se neuloží a GitHub pošle e-mail,
- šifrování `age` veřejným klíčem z repa záloh; soukromý klíč jen v Klíčence `zakaziq-zaloha-age-klic` a ve správci hesel,
- artefakt na 30 dní, vidí ho jen majitel repa.

Role: `node scripts/zaloha-create-role.mjs` (založení a kontrola), `--rotate` nové heslo; připojení se zapíše do ignorovaného
`.migrace/zaloha.env` a odtud jde do secretu `ZALOHA_DATABASE_URL` (postup v README repa záloh). Obnova krok za krokem: README repa záloh.

Co záloha nemá: soubory ve Storage (`chat-prilohy`), úlohy pg_cron, tajemství ve Vault, nastavení Supabase (hooky, SMTP, šablony,
Redirect URL). Úlohy pg_cron a Vault popisuje `docs/admin/RANNI-PREHLED-PLAN.md` oddíl 12 a `.claude/security/STATE.md`.

## Proč

2026-12-17 v 18:08 vyčerpal Neon Free měsíční limit 100 CU-hodin a celý ZakazIQ přestal odpovídat (HTTP 402 na každý
dotaz). Příčina: minutová kontrola připomínek schůzek (pg_cron v Supabase → `/api/cron/meeting-reminders`) budí Neon každou
minutu, takže neusne (401 h aktivity za 17 dní). Supabase Free hodiny běhu nepočítá.

## Co se přesouvá

| Co | Kde teď | Kam |
|---|---|---|
| Schémata `public` (admin), `ws` (Workspace), `portal` (klientský prostor), všechna data, funkce, triggery, RLS, sekvence | Neon `raspy-flower-49492931` | Supabase `zakaziq` (`awcgvgkeuwgspybwvvpn`, eu-central-1) |
| Role `admin_app`, `ws_app`, `portal_app` (bez BYPASSRLS) | Neon | Supabase, hesla nově (`scripts/*-create-role.js`) |
| Evidence migrací `public.schema_migrations` | Neon | jde s daty; další migrace `scripts/apply-migration.js` proti Supabase |
| Crony | Vercel (`vercel.json`) volá routy, pg_cron v Supabase volá minutový spouštěč | beze změny — routy jen čtou jinou databázi; Neon pg_cron nemá (ověří krok `kontrola`) |
| Přihlášení, úložiště souborů, Vault | Supabase | beze změny |
| Waitlist startupů (`lib/admin/waitlist.ts`) | cizí databáze z nastavení projektu | beze změny, není součást ZakazIQ |

## Kód (hotovo na větvi `infra/supabase-db`)

- `lib/pg/client.ts` — jediné připojení: pool (max 3) na adresu, transakce `BEGIN … COMMIT`, chyba = `ROLLBACK`, spadlé
  spojení se do poolu nevrací. TLS vždy ověřené: Supabase kořenovou CA z `lib/pg/ca.ts` (ověřeno proti
  `*.pooler.supabase.com`), jiné hosty systémovými CA. Funguje i proti Neonu, takže kód jde nasadit dřív než data.
- `lib/db.ts` má stejné rozhraní jako dřív (`sql\`…\``, `sql.query`, `sql.transaction`), 59 souborů beze změny.
- `lib/{admin,ws,portal,ws/admin}/db.ts` přes `pgDriver`. Oddělení účtů Workspace (`set_config('app.account_id', …, true)`
  v transakci) ověřené naostro přes transakční pooler: platí v transakci a do další neprosákne.
- Skripty přes `scripts/lib/pg-neon.mjs` (stejné `neon(url)` rozhraní nad `pg`).

## Postup přesunu

Předpoklady (Kryštof):
1. **Neon dočasně na Launch** (Billing) — bez běžícího Neonu nejde nic vyexportovat. Po přesunu zpět na Free.
2. **Heslo role `postgres` v Supabase** (Project Settings → Database). Do ignorovaného `.env.presun.local` ve worktree:
   ```
   NEON_OWNER_URL=postgresql://neondb_owner:…@ep-….eu-central-1.aws.neon.tech/neondb
   SUPABASE_POSTGRES_URL=postgresql://postgres.awcgvgkeuwgspybwvvpn:…@aws-1-eu-central-1.pooler.supabase.com:5432/postgres
   ```
   (session pooler 5432 — `psql` s celým dumpem v transakčním režimu nejde).

Kroky (`node scripts/presun-do-supabase.mjs <krok>`; zápis jen s `--ano`):

| # | Krok | Co dělá | Zápis |
|---|---|---|---|
| 1 | `kontrola` | verze, velikost (strop Supabase Free 500 MB), počty, rozšíření, pg_cron v Neonu | ne |
| 2 | `priprava` | v Supabase smaže staré **ověřeně prázdné** kopie (56 tabulek v `public`, staré funkce, schémata `ws` a `portal`), založí `pg_trgm` a `btree_gist` v `extensions` a role bez přihlášení; nechá `before_user_created_jen_admin`, `auth`, `storage`, `vault`, `cron` | Supabase |
| 3 | `dump` | `pg_dump` z Neonu do `.migrace/zakaziq.sql` (0600, gitignored) a vypíše každou úpravu pro Supabase (opclass `extensions.`, `FOR ROLE postgres`, bez práv pro role Neonu) | ne |
| 4 | — | **začátek odstávky**: ve Vercelu nic, jen se nesmí nic zapisovat; nový dump (krok 3), ať je aktuální | — |
| 5 | `obnova` | `psql --single-transaction`: chyba kdekoli = v Supabase nic | Supabase |
| 6 | `zabezpeceni` | co mělo v Neonu `PUBLIC`, dostanou výslovně `admin_app`, `ws_app`, `portal_app`; `PUBLIC`, `anon` a `authenticated` nic; `ANALYZE`; na konci kontrola, že API k datům nedosáhne (musí vyjít 0 a 0) | Supabase |
| 7 | `porovnani` | přesné počty řádků všech tabulek, hodnoty sekvencí, počty funkcí, triggerů, politik, indexů, omezení — **musí vyjít 0 rozdílů** | ne |
| 8 | role | `node scripts/admin-create-role.js`, `ws-create-role.js`, `portal-create-role.js` s vlastníkem = Supabase: hesla, práva, kontrola bez BYPASSRLS | Supabase |
| 9 | Vercel | `DATABASE_URL`, `DATABASE_URL_WS`, `DATABASE_URL_PORTAL` (Production i Preview) na transakční pooler 6543 s rolemi z kroku 8; nasazení větve | Vercel |
| 10 | ověření | `/`, `/login`, `/w/prihlaseni`, `/klient/prihlaseni`, přihlášený `/dashboard`, Faktury, Kalendář; runtime logy bez chyb; cron `meeting-reminders` 200 | — |

Návrat zpět: do kroku 9 je produkce pořád na Neonu (nic se tam nemění). Po kroku 9 zpět = vrátit tři proměnné ve Vercelu
na Neon a nasadit znovu; data zapsaná mezitím do Supabase by se musela dohrát ručně.

## Po přesunu

- **Zálohy:** Supabase Free zálohy nemá. Denní `pg_dump` mimo Supabase (cron, šifrované úložiště) — samostatný krok.
- **Strop 500 MB:** hlídat velikost (největší jsou PDF faktur v `invoices.pdf_data`).
- Testovací databáze (`.env.local`, Neon `ZakazIQ RD test`) — přesunout nebo nahradit lokálním Postgresem.
- Neon nechat pár týdnů jako zálohu na Free, pak smazat projekt.
- Aktualizovat `docs/AGENTS-REFERENCE.md` (A, B3, B12), `docs/workspace/SETUP.md`, `.claude/security/STATE.md`
  (databáze, TLS, role API) a DECISIONS.
