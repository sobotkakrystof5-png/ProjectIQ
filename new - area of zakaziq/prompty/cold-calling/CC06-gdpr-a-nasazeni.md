# CC06 — GDPR, retence a nasazení

> Sezení pro Claude Code v kořeni repa ZakazIQ. Platí společná pravidla z `00-README.md` v této složce.

## Cíl jednou větou

Výmaz, export a retence pokrývají cold calling, a celá sekce je na produkci a prošlá naostro.

## Než začneš

1. Skill `zakaziq-memory`, pak `web-security-review`.
2. Přečti plán oddíly 10, 11, 14 a stav CC01–CC05; `.claude/security/STATE.md`.
3. Projdi `lib/admin/contact-gdpr.ts`, migraci 156, denní cron s retencí, `scripts/admin-create-role.js`.

## Rozsah

- `eraseContact` a `exportContactData` zahrnou `cold_leads` a `cold_calls` (podle kontaktu, telefonu a e-mailu).
- Retence v denním cronu (R-006): nezájem a vzdané po 12 měsících pryč, z Nevolat jen telefon. Rozhodni
  s Kryštofem, jestli se staré měsíce přičtou do souhrnu, nebo z přehledu zmizí (plán oddíl 10).
- Zeptej se Kryštofa na právní rámec telemarketingu (plán oddíl 11); nic nevymýšlej, chybějící údaj `[DOPLNIT]`.
- Sloučení `origin/main` do větve, celé testy a build, `web-security-review`.
- **Se souhlasem:** migrace na produkci (připojení vlastníka nebo Neon MCP), práva `admin_app`, merge do `main`,
  push, kontrola nasazení a runtime chyb. Pak `web-security-audit`.

## Ověření naostro

Import 20 řádků (CSV i ze Sheets) → volací režim → Nezvedl, Warm, Schůzka na vlastní e-mail → Hovory a Kontakty →
Proběhla → Přehled ukazuje čísla; Zpět u každého kroku; 390 a 1280 px.

## Hotovo, když

- Plán oddíl 14 splněný, Otevřené problémy obsahují jen to, co naostro neprošlo.
- Bezpečnostní záznam a `STATE.md` aktuální, sync `--write` a `--check`.

## Konec sezení

Skill `zakaziq-memory`. Stav CC06 v plánu. Commit `feat: cold calling GDPR a nasazení`.
