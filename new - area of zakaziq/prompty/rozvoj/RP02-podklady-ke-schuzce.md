# RP02 — podklady ke schůzce a nasazení

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/ranni-prehled`, větev `admin/ranni-prehled`.
> Platí společná pravidla z `00-README.md`. Plán: `docs/admin/RANNI-PREHLED-PLAN.md`.

## Cíl jednou větou

Hodinu před schůzkou dostanu e-mail s odkazem na podklady, které otevřu na telefonu, a v panelu schůzky mám všechno na jednom místě.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`, `web-security-review`, `web-security-audit`.
2. Přečti `docs/admin/RANNI-PREHLED-PLAN.md` oddíly 1, 2, 3, 4, 5, 6, 7 (RP02), 8, 9, 10 a stav RP01 v oddílu 9.
3. Projdi: `components/admin/meetings/meeting-panel.tsx` (`MeetingPanelBody`, sekce Hosté a Nahrávka), `lib/admin/meetings/service.ts`
   (`listMeetings`, `MeetingListItem`), `lib/admin/meeting-reminders.ts` (`REMINDER_STEPS`), `app/api/cron/meeting-reminders/route.ts`,
   `lib/admin/offers/research.ts` (`listResearchForContact`), `lib/admin/offers/result.ts` (`readStoredResult`), migrace 128 (`meeting_reminders`).
4. Zkontroluj, že RP01 je v oddílu 9 hotové; když ne, řekni to a skonči.
5. Projdi s Kryštofem rozhodnutí D-RP4, D-RP5 a D-RP6 (u každého doporučení jedna věta proč), zapiš R-xxx a uprav plán oddíl 2.

## Rozsah

- `lib/admin/meetings/prep.ts`: `loadMeetingPrep(eventId)` dávkou. Kontakt (+ firma, IČO, zdroj), historie (poznámky, cold hovory,
  odeslané e-maily z `email_deliveries`), rozbor, nabídky (varianty, stav, otevření), zakázky a faktury, požadavky, minulé schůzky se shrnutím.
  `prepQuestions()` podle D-RP6.
- Sekce Podklady v `MeetingPanel` (sbalená, otevře se jedním klepnutím), odkaz „Otevřít celé podklady“.
- Stránka `app/dashboard/schuzky/[id]/podklady/page.tsx`, čitelná na telefonu, styl `print`.
- E-mail s podklady 60 min před schůzkou (D-RP5), jen schůzky s kontaktem, vypínač v nastavení: nový krok `prep_h1` pro admina
  v `meeting_reminders`. Tvar tabulky ověř; když je vázaná na hosta, migrace přidá řádek „admin“ nebo sloupec `admin_prep_sent_at`
  u `calendar_events`. O variantě rozhodne RP02 podle kódu.

## Mimo rozsah

Ranní přehled (hotový v RP01). AI shrnutí, web push a hlasové čtení (plán oddíl 11).

## Testy

- `prep.ts` nad PGlite: kontakt bez historie, s cold hovory, s nabídkou a fakturou.
- Otázky podle D-RP6.
- E-mail jen jednou na schůzku.
- Posunutá schůzka pošle podklady k novému času; zrušená nepošle nic.
- Hlídací test `admin-schuzky-guard` dál prochází.

## Ověření v prohlížeči

Dočasná stránka s vymyšlenými daty na 390 a 1280 px, plochy ≥ 44 px, konzole bez chyb; za přihlášením co nešlo, napiš. Dočasnou stránku smaž.

## Hotovo, když

- Testy z oddílu Testy prošly.
- Oddíl 10 splněný a zapsaný v oddílu 9.
- R-xxx zapsané (D-RP4, D-RP5, D-RP6).
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.

## Se souhlasem Kryštofa

- Případná migrace na produkci (jen pokud RP02 nějakou vytvořilo).
- Env do Vercelu (u ranního přehledu `MORNING_BRIEF_SECRET` z RP01).
- Registrace `pg_cron` pro ranní přehled podle kroků v plánu.
- Push.
- Ostrý průchod: zítřejší ranní e-mail; zkušební schůzka za 70 min s vlastním kontaktem → e-mail s podklady za 10 min.

Každý krok jen po výslovném ano v konverzaci.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav RP02 v plánu oddíl 9. Commit `feat: ranní přehled podklady ke schůzce`.
