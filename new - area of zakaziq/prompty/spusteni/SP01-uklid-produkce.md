# SP01 — úklid a nastavení produkce

> Skoro bez kódu, hlavně produkční služby. Každý zápisový krok jen se souhlasem v konverzaci.

## Cíl jednou větou

Produkce nemá zbytky po Clerku ani testovací data, přihlášení do Workspace funguje všemi
cestami, e-maily Workspace hlásí doručení a je ověřené, jaké SPF dát na apex.

## Než začneš

Společná pravidla z `00-README.md`. `LAUNCH-PLAN.md` Fáze 2, `LAUNCH-RUCNI-KROKY.md` K2–K4,
`.claude/security/STATE.md` (Otevřené položky, DNS), `docs/AGENTS-REFERENCE.md` B4 a B7,
`docs/AUTH-SUPABASE-PLAN.md` F2 a F3. Skilly `zakaziq-workspace-backend`, `web-security-memory`.

## Kroky

1. **Supabase (K3).** Zeptej se, jestli je hotové. Když ne, provedi Kryštofa K3 krok po kroku.
2. **Přihlášení naostro.** Zkušební e-mail Kryštofa (alias `+spusteni`): pozvání z adminu
   (`/dashboard/klienti` → Pozvat klienta) → `/w/pozvanka/…` → heslo → odhlásit → přihlášení
   **kódem z e-mailu** → odhlásit → **zapomenuté heslo** → nové heslo → přihlášení. Na každém
   kroku zkontroluj, že e-mail přišel česky a odkaz vede na `www.zakaziq.cz`. Chyby oprav
   (kód na větvi), nebo zapiš.
3. **Return-Path.** U e-mailu s kódem z bodu 2 (posílá ho Supabase přes Resend
   z `@zakaziq.cz`) zjisti hlavičky: `Return-Path`, výsledek SPF, DKIM a DMARC (Gmail →
   Zobrazit originál, nebo Gmail MCP). Když je Return-Path na `send.zakaziq.cz` a DKIM
   `d=zakaziq.cz` prochází, potvrď Kryštofovi SPF apexu `v=spf1 -all` (K2). Když ne, navrhni
   správnou hodnotu a zapiš proč do `STATE.md` → DNS.
4. **Vercel env.** Jen názvy: vypiš Production a Preview a porovnej s `.env.example`. Navrhni
   smazání `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `NEXTAUTH_SECRET`,
   `ADMIN_PASSWORD_HASH`, `VIZEON_RESEND_API_KE`. Před tím `git grep` (kód je číst nesmí;
   `NEXTAUTH_URL` zůstává). Smaž až po souhlasu, pak nové nasazení a kontrola `/login`,
   `/dashboard`, `/w/prihlaseni`, `/klient/prihlaseni`.
5. **Testovací účet Workspace z 2026-10-10.** Čtením zjisti, co k němu patří (byznysy,
   předplatné, členové). Navrhni smazání stejnou cestou, jakou maže cron `ws-gdpr`
   (`lib/ws/gdpr.ts`), a zrušení jeho předplatného v **sandboxu** Stripe. Proveď až po
   výslovném souhlasu. Ověř počty po smazání.
6. **Webhook Resendu pro Workspace.** Endpoint `/api/resend/webhook` (id začíná `2a38645c`)
   je vypnutý od 2026-11-01. Se souhlasem zapnout (API Resendu nebo Kryštof v dashboardu),
   ověřit, že vrací 200 a že `RESEND_WEBHOOK_SECRET` v Production sedí. Navrhni klíč jen
   pro odesílání z `zakaziq.cz` místo plného `RESEND_API_KEY` (ten sdílí waitlist Startupu).
7. **DNS (K2).** Až Kryštof napíše „DNS hotové", ověř přes `dig` nebo DNS přes HTTPS
   (sandbox někdy blokuje port 53): DMARC s `rua`, autorizace u vizeon.cz, CAA, DS, smazané
   CNAME Clerku, SPF. Výsledek do `STATE.md` → DNS.
8. **Zkušební účty** z bodu 2 na konci smaž (Supabase uživatel i ws účet), ať na produkci
   nic nezůstane.

## Hotovo, když

- Přihlášení heslem, kódem i obnova hesla ve Workspace prošly naostro.
- Ve Vercelu nejsou zbytky, testovací účet je pryč, webhook Resendu vrací 200.
- SPF je potvrzené nebo zadané, `STATE.md` → DNS má nový stav s datem.

## Konec sezení

Odškrtni `LAUNCH.md` Fáze 2 (a ověřené DNS z Fáze 1), changelog, `STATE.md` a
`AUDIT-LOG.md` (co se změnilo na produkci), sync do `.agents/`. Commit `ws/spusteni: úklid produkce`.
