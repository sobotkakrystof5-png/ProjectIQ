# SW04 — měsíční zpráva pro klienta

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/sprava-webu`, větev `admin/sprava-webu`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/SPRAVA-WEBU-PLAN.md`.

## Cíl jednou větou

1. den v měsíci mám připravený koncept zprávy pro klienta; zkontroluji ho, doplním a pošlu jedním klepnutím, a klient ji vidí v prostoru nebo přes odkaz.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-workspace-backend`, `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `humanize-text-cs`, `web-security-review`.
2. Přečti `docs/admin/SPRAVA-WEBU-PLAN.md` oddíly 1, 2, 3, 4, 5, 6, 7 (SW04), 8, 9 a stav SW03 v oddílu 9.
3. Projdi: `lib/admin/sites/checks.ts` a `lib/admin/sites/queries.ts`, `lib/portal/web-leads.ts` (`web_lead_months`), `lib/email.ts`
   (`sendBrandedEmail`), `app/klient/faktury/page.tsx` (vzor klientského prostoru), `app/api/cron/send-reminders/route.ts`,
   `lib/admin/contact-gdpr.ts`, `components/admin/sites/` (editor zprávy).
4. Zkontroluj, že SW03 je v oddílu 9 hotové; když ne, řekni to a skonči.
5. Projdi s Kryštofem rozhodnutí D-SW9 a D-SW11 (u každého doporučení jedna věta proč), zapiš R-xxx a uprav plán oddíl 2.

## Rozsah

- Migrace SW04 (oddíl 4): `site_reports` (UNIQUE `site_id`, `period` ve tvaru `YYYY-MM`, `status` draft|sent, `data jsonb` se zmrazenými čísly,
  `intro`, `token_hash`, `sent_at`, `sent_to`). Funkce `portal.site_reports_for(member)` podle vzoru `portal.web_lead_months`, práva `portal_app`.
- `lib/admin/sites/reports.ts`: koncept 1. den v měsíci z `send-reminders`, čísla se zmrazí.
- Editor a náhled v detailu webu (záložka Zprávy). Poslat: e-mail přes `sendBrandedEmail` s odkazem, Zpět 15 s.
  Hromadně „Poslat všechny připravené“.
- Veřejná stránka `app/zprava/[token]/page.tsx`: hash tokenu, noindex, CSP beze změny.
- Klientský prostor `app/klient/sprava/page.tsx`: karta „Web běží“, dostupnost za měsíc, zprávy (přes `portal.site_reports_for`).
- E-mailový text projde `humanize-text-cs`.

## Mimo rozsah

Nasazení a registrace (SW05). Web push a správa obsahu webů (plán oddíl 11).

## Testy

- Koncept vznikne jednou za měsíc.
- Čísla se po odeslání nemění.
- Token je neuhodnutelný a po ukončení správy vrátí 404.
- Klient vidí jen své weby (test oddělení klientů nad PGlite).
- Nic neodejde bez klepnutí.

## Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty na 390 a 1280 px, plochy ≥ 44 px, konzole bez chyb; klientský prostor a veřejný odkaz za přihlášením
co nešlo, napiš. Dočasnou stránku smaž.

## Hotovo, když

- Testy z oddílu Testy prošly, build prošel.
- R-xxx zapsané (D-SW9, D-SW11).
- Zápis do `.claude/security/` (nová veřejná stránka s tokenem, nová funkce `portal`), pak `node scripts/sync-agent-context.mjs --write` a `--check`.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav SW04 v plánu oddíl 9. Commit `feat: správa měsíční zpráva pro klienta`.
