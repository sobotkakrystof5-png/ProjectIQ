# CC03 — Schůzky a Hovory

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

## Cíl jednou větou

Warm a schůzka z cold callingu se propíšou do Hovorů a Kontaktů, schůzka vznikne přes službu schůzek
s Meetem a u firmy se drží, jestli proběhla a jestli z ní je klient.

## Než začneš

1. Skill `zakaziq-memory`, pak `zakaziq-workspace-backend` a `zakaziq-design-dilky`.
2. Přečti plán oddíl 4 (přisouzení schůzky a klienta), R-177 a `docs/admin/SCHUZKY-PLAN.md` oddíly 4–5.
3. Projdi kód: `lib/admin/meetings/{service,entry}.ts`, `components/admin/meetings/{meeting-form,meeting-button}.tsx`,
   `app/meeting-actions.ts`, `lib/admin/web-lead-handoff.ts` (vzor předání), `app/calls-actions.ts`
   (`convertLeadToProject`), `lib/admin/contacts.ts`, testy `admin-schuzky-jednotne`, `admin-schuzky-guard`.

## Rozsah

- Kontext schůzky `{ kind: 'cold'; leadId }` v `entry.ts`: předvyplní jméno, e-mail a telefon z cold leadu,
  `source = 'cold'`; po `createMeeting` zapíše ke cold leadu `meeting_booked_at`, `meeting_at`, `meeting_event_id`,
  `client_lead_id`, `contact_id` a k hovoru `calendar_event_id`. Zpět schůzky vrátí i tohle.
- `noteColdMeeting(leadId, eventId, startsAt)` volané ze služby po každé nové schůzce: když lead v Hovorech pochází
  z cold callingu a firma ještě schůzku nemá, zapíše ji. Přesun aktualizuje `meeting_at`, zrušení zapíše
  `meeting_outcome = 'cancelled'`.
- Warm: `ensureContact` (source `cold`) + `client_leads` (`warm`, příští akce zavolat, poznámka se všemi hovory),
  vazba `client_lead_id`. Zpět ji smaže.
- **Proběhla?**: karta v Cold callingu po termínu schůzky (Proběhla · Nepřišel · Zrušena, Zpět); Voice nahrávka
  u schůzky předvyplní Proběhla.
- Klient: `convertLeadToProject` zapíše `won_project_id` a stav `won` (ověř, jestli `projects` drží vazbu na lead).
- Karta kontaktu a rozbalený řádek v Hovorech: odkaz „Historie z cold callingu".
- Hlídací test schůzek (`admin-schuzky-guard`) musí projít: Meet jen ve službě.

## Testy

- `lib/__tests__/cold-schuzky.test.ts` (PGlite, podstrčený Google a Resend): Schůzka z volacího režimu → událost
  se `source = cold`, lead v Hovorech, kontakt, `meeting_*` u firmy; Zpět vrátí vše; schůzka domluvená později
  v Hovorech se přičte jen jednou; zrušení nechá čísla; Warm → Hovory a Zpět; převod na zakázku → `won`.

## Ověření v prohlížeči

Volací režim → Schůzka → formulář → pozvánka (podstrčená) → panel schůzky; Hovory ukazují firmu; 390 a 1280 px.

## Hotovo, když

- Schůzka i warm jdou z volacího režimu do Hovorů a Kontaktů a zpět přes Zpět.
- Proběhla? a klient se zapisují. Testy schůzek z R-177 dál prochází.
- `tsc`, `npm test`, build prošly; `AGENTS-ADMIN.md` doplněný.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav CC03 v plánu. Commit `feat: cold calling schůzky a Hovory`.
