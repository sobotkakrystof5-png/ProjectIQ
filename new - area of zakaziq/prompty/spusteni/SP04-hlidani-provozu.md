# SP04 — hlídání provozu

> Kód. Mění admin v jednom místě (denní cron a e-mail Kryštofovi). Bez nové závislosti.

## Cíl jednou větou

Když se v provozu něco pokazí (platba, webhook, e-mail, chyba stránky, CSP), Kryštof se to
dozví do druhého rána, ne od naštvaného klienta.

## Než začneš

Společná pravidla z `00-README.md`. Přečti
`app/api/cron/send-reminders/route.ts`, `lib/email.ts` (`deliver`, R-116), `lib/notifications.ts`,
`.claude/security/STATE.md` (řádky Monitoring a Hlášení porušení CSP), `CSP-LOG.md`,
`lib/security/csp.ts`, `vercel.json`. Skilly `zakaziq-workspace-backend`, `web-security-memory`.

## Kroky

1. **Denní souhrn e-mailem** (bez nové závislosti, z existujícího cronu, R-006): co se
   za 24 h stalo ve Workspace. Návrh obsahu, ukaž ho Kryštofovi před psaním:
   - nové účty a předplatná podle stavu (`trialing`, `active`, `past_due`, zrušená),
   - nepovedené platby (`invoice.payment_failed`) a účty v lhůtě,
   - události Stripe přijaté, ale nezpracované (`ws.stripe_events.processed_at IS NULL`,
     starší 10 minut),
   - nedoručené a čekající e-maily (`ws.outbound_messages`), vrácené z webhooku Resendu,
   - chyby příjmu poptávek (`ws.intake_log`), crony, které neběžely,
   - zkušební doby, které skončí do 3 dnů (aby mohl Kryštof napsat osobně).
   Když je všechno v pořádku, jedna věta. Bez osobních údajů zákazníků firem, jen počty
   a název firmy (účtu). Posílá se z adresy adminu na `ADMIN_EMAIL`.
2. **Hlášení porušení CSP:** routa s limitem a stropem těla (`readJsonLimited`), přijímá
   `report-to` i `report-uri`, ukládá jen agregát (direktiva, zdroj, cesta, počet za den),
   bez IP. Do politiky `report-to` (nic jiného neměnit), zápis do `CSP-LOG.md`. Počty do
   denního souhrnu.
3. **Testy:** obsah souhrnu nad PGlite (prázdný den, den s chybami), routa CSP (limit,
   velké tělo, neplatný JSON).
4. Build, `web-security-review`, nasazení se souhlasem. Po nasazení první souhrn opravdu
   dorazí (spusť cron ručně s `CRON_SECRET` jen se souhlasem).

## Hotovo, když

- Kryštofovi dorazil první denní souhrn a rozumí mu bez vysvětlování.
- Porušení CSP se zapisuje a je vidět v souhrnu.
- `STATE.md` řádky Monitoring a Hlášení CSP jsou uzavřené nebo s jasným zbytkem.

## Konec sezení

Odškrtni `LAUNCH.md` (SP04), changelog, `STATE.md`, `CSP-LOG.md`, sync do `.agents/`.
Commit `ws/spusteni: denní souhrn provozu a hlášení CSP`.
