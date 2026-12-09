# SW02 — hlídání dostupnosti, SSL a domény

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/sprava-webu`, větev `admin/sprava-webu`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/SPRAVA-WEBU-PLAN.md`.

## Cíl jednou větou

Když web přestane odpovídat, dostanu upozornění a SMS, a včas vidím blížící se konec SSL a domény.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-workspace-backend`, `web-security-review`.
2. Přečti `docs/admin/SPRAVA-WEBU-PLAN.md` oddíly 1, 2, 3, 4, 5, 6, 7 (SW02), 8, 9 a stav SW01 v oddílu 9.
3. Projdi: `lib/admin/sites/checks.ts` (nový, oddíl 5), `lib/admin/sites/service.ts`, `lib/project-media/url-guard.ts` (`assertPublicHttpsUrl`),
   `lib/admin/sms.ts` (Odorik), `lib/notifications.ts` (`createNotification`), `app/api/cron/meeting-reminders/route.ts` (vzor minutového spouštěče),
   `components/admin/sites/` (karta a štítky webu).
4. Zkontroluj, že SW01 je v oddílu 9 hotové; když ne, řekni to a skonči.
5. Projdi s Kryštofem rozhodnutí D-SW6 a D-SW7 (u každého doporučení jedna věta proč), zapiš R-xxx a uprav plán oddíl 2.

## Rozsah

- Migrace SW02 (oddíl 4): `site_checks` (`kind` uptime|ssl|domain|pagespeed, index `site_id, kind, checked_at desc`),
  `site_incidents`, na `managed_sites` sloupce `last_ok_at`, `last_fail_at`, `consecutive_fails`, `ssl_valid_to`, `domain_valid_to`, `last_pagespeed`.
- `lib/admin/sites/checks.ts`:
  - dostupnost: `fetch` s `redirect: 'manual'`, limit 10 s, přes `assertPublicHttpsUrl`; HEAD, při 405 GET; za „běží“ se bere 2xx a 3xx;
  - SSL přes `node:tls` (`getPeerCertificate().valid_to`), denně;
  - doména přes RDAP (`.cz` z rdap.nic.cz, ostatní přes IANA bootstrap), denně; varování 30 a 7 dní předem.
- Route `app/api/cron/sprava-kontrola/route.ts`: `verifyBearerApiKey(req,'SITE_CHECKS_SECRET')`, každých 15 min. Souběh max 5, `maxDuration` 60 s;
  při víc webech dávky podle `last_checked`. Registrace `pg_cron` až v SW05 (popsat postup už tady).
- Incidenty, upozornění a SMS podle D-SW6: 2 neúspěchy po sobě, SMS max 1 na web za den, zpráva o obnovení.
- Štítky ve výpisu a v detailu: výpadek `danger`, SSL pod 7 dní `signal` (tón podle R-091 a R-103).
- Řádek na Dnes jen při problému („Web X nedostupný 40 min“, „SSL u Y končí za 5 dní“).

## Mimo rozsah

PageSpeed a poptávky z webu (SW03), grafy (SW03), měsíční zpráva (SW04), nasazení a registrace `pg_cron` (SW05). Web push zůstává mimo (D-SW11).

## Testy

- Podvržený `fetch`, TLS a RDAP: 2 neúspěchy → 1 incident, 1 upozornění, 1 SMS; třetí neúspěch nic dalšího.
- Obnovení uzavře incident.
- SSRF odmítnuto: localhost, privátní IP, přesměrování na privátní adresu.
- Časový limit.
- Route vrátí 401 bez klíče.
- Dávky se vejdou do limitu.

## Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty na 390 a 1280 px, plochy ≥ 44 px, konzole bez chyb; za přihlášením co nešlo, napiš. Dočasnou stránku smaž.

## Hotovo, když

- Testy z oddílu Testy prošly.
- R-xxx zapsané (D-SW6, D-SW7).
- Zápis do `.claude/security/` (nové odchozí požadavky na cizí adresy), pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav SW02 v plánu oddíl 9. Commit `feat: správa hlídání dostupnosti SSL a domény`.
