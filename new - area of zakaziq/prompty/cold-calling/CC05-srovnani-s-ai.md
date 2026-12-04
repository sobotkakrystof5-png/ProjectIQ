# CC05 — Srovnání s AI asistentem a jednotné obory

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

## Cíl jednou větou

Vedle sebe vidět lidské hovory a hovory robota z Growth OS po stejných číslech a oborech, a mít na Dnes,
co v cold callingu čeká.

## Než začneš

1. Skill `zakaziq-memory`, pak `zakaziq-design-dilky` a `dataviz`.
2. Přečti plán oddíly 2 (D-C8), 6 (srovnání) a stav CC04.
3. Projdi kód: `lib/admin/outreach-crm.ts` (`loadOverview`), `lib/admin/outreach-analysis.ts` (výsledky robota,
   co je „dovoláno"), migrace 114, 116, 119, `lib/contacts/normalize.ts` (`nameKey`), karty Dnes v `app/dashboard/page.tsx`.

## Rozsah

- `lib/admin/cold/industry.ts`: `industryKey(raw)` (nameKey + tabulka shodných názvů), použité i pro `industry_key`
  při importu; úprava tabulky shodných názvů v Importech (jednoduchý seznam „tenhle obor = tamten").
- Čtení `outreach_calls` a `outreach_leads` za stejné období (jen SELECT) a stejné metriky; popisek, že robotův
  „souhlas" není schůzka.
- Blok **Člověk vs. AI asistent** v Přehledu: dlaždice vedle sebe a tabulka oborů se dvěma sloupci book rate.
- Karta na Dnes: dnešní Zavolat znovu a „Proběhla schůzka?" (odkaz do sekce).

## Testy

- `lib/__tests__/cold-industry.test.ts`: různé zápisy téhož oboru → stejný klíč; srovnání nad podstrčenými řádky robota.

## Hotovo, když

- Srovnání ukazuje stejné obory pod jedním názvem, data robota se nemění.
- `tsc`, `npm test`, build prošly; `AGENTS-ADMIN.md` doplněný.

## Konec sezení

Skill `zakaziq-memory`. Stav CC05 v plánu. Commit `feat: cold calling srovnání s AI asistentem`.
