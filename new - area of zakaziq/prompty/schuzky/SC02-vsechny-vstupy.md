# SC02 — Všechny vstupy na jednu službu

> Sezení pro Claude Code v kořeni repa ZakazIQ, worktree `.claude/worktrees/schuzky-jednotne`,
> větev `admin/schuzky-jednotne`. Platí společná pravidla z `00-README.md`.

## Cíl jednou větou

Ať schůzku založím v Kalendáři, Hovorech, Kontaktu, Poptávkách, AI asistentovi nebo oknem Poslat e-mail, otevře se
tentýž formulář a vznikne totéž přes službu ze SC01.

## Než začneš

1. Skill `zakaziq-memory` (začátek), `zakaziq-design-dilky`, `zakaziq-ux-texty-cs`.
2. Přečti `docs/admin/SCHUZKY-PLAN.md` oddíly 3, 5, 6 a stav SC01 v oddílu 11.
3. Projdi: `components/AdminEventModal.tsx`, `components/admin/contact-picker.tsx`,
   `components/admin/schedule-meeting-dialog.tsx`, `components/admin/arranged-meeting.tsx`,
   `components/admin/outreach-lead-actions.tsx`, `components/LeadEmailDialog.tsx`, `app/lead-mail-actions.ts`,
   `lib/admin/lead-meeting.ts`, `lib/admin/lead-mail-templates.ts`, `components/LeadsTable.tsx`,
   `app/calls-actions.ts` (`updateLead`, `deleteLead`), `app/dashboard/kontakty/[id]/page.tsx`,
   `components/admin/send-email-button.tsx`, `app/outreach-actions.ts`.

## Rozsah

- **`MeetingForm`** (`components/admin/meetings/meeting-form.tsx`) podle plánu oddíl 6.1: víc kontaktů přes
  našeptávač (i nový kontakt), den a čas, délka (15 min – 12 h), poznámka, zakázka, Poslat pozvánku, připomínky.
  Jedna hlavní akce „Domluvit schůzku“, toast s Zpět 15 s. Server action v `app/meeting-actions.ts`.
- **Kalendář:** větev „Schůzka přes Google Meet? Ano“ v `AdminEventModal` vykreslí `MeetingForm`.
- **Hovory:** „Domluvit schůzku“ u kontaktu (předvyplněný kontakt); `updateLead` a `deleteLead` u leadu se
  schůzkou volají `moveMeeting` / `cancelMeeting` (zpráva volitelná se Zpět, ne natvrdo; smazání leadu
  s budoucí schůzkou se zeptá „Zrušit i schůzku a dát klientovi vědět?“).
- **Kontakt:** tlačítko „Domluvit schůzku“ v `app/dashboard/kontakty/[id]/page.tsx`.
- **AI asistent:** `schedule-meeting-dialog.tsx` → `MeetingForm` (kontakt z `outreach_leads` přes `ensureContact`,
  `outreach_lead_id` a `source = asistent` zůstávají). „Schůzka domluvena“ bez Meetu beze změny.
- **Okno Poslat e-mail:** šablona „Schůzka s Google Meet“ místo okamžitého odeslání otevře `MeetingForm`
  předvyplněný kontaktem a textem (D-S4, mění R-132). `sendLeadMeetingEmail` se už nevolá (smaže SC05).
- **Poptávky** (R-176): „Naplánovat schůzku“ v `components/LeadCard.tsx` otevře `MeetingForm` předvyplněný z poptávky,
  `finishWebLeadMeeting` (`lib/admin/web-lead-handoff.ts`) zůstane pro přesun poptávky do Hovorů, `source = poptavka`.
- Všechny cesty zapisují `source`.

## Mimo rozsah

Sekce Schůzky a `MeetingPanel` (SC03), konzultace (SC04), mazání starého kódu (SC05).

## Testy

- Rozšiř `admin-schuzky-jednotne.test.ts`: každá server action (kalendář, Hovory, kontakt, asistent, e-mail)
  vytvoří stejné řádky (událost, host, lead, pozvánka ve frontě) a liší se jen `source`.
- Hovory: přesun leadu se schůzkou posune Google i hosty, smazání se schůzkou bez souhlasu klientovi nic nepošle.
- Okno e-mailu: šablona Schůzka už nic neodešle hned (nula volání Resendu před 15 s).
- Test komponent (pokud existuje vzor v `components/__tests__`): formulář odmítne prázdný čas a host bez e-mailu
  vypne „Poslat pozvánku“.

## Ověření v prohlížeči

Formulář na dočasné stránce s vymyšlenými kontakty na 390 a 1280 px: našeptávač, dva kontakty, nový kontakt,
Escape zavře jen našeptávač, plochy ≥ 44 px, konzole bez chyb. Za přihlášením Kalendář, Hovory, Kontakt,
AI asistent, okno e-mailu; co nešlo, napiš. Dočasnou stránku smaž (a `.next/dev`).

## Hotovo, když

- Šest vstupů otevírá `MeetingForm` a volá jen službu.
- Okno e-mailu už neposílá schůzku hned; Hovory neposílají zprávu natvrdo.
- `npx tsc --noEmit`, `npm test`, `npm run build:check` prošly.
- R-132 v `memory/rozhodnuti.md` má poznámku „Schůzka v okně e-mailu nahrazena R-177 (2026-12-xx)“.

## Konec sezení

`web-security-review`. Skill `zakaziq-memory`. Stav SC02 v plánu oddíl 11. Commit `feat: schůzky jeden formulář všude`.
