# Efektivita — deník a úkolníček v adminu (R-189)

> Plán oblasti. Rozhodnutí v plném znění: `memory/rozhodnuti.md` → R-189. Stav sezení: oddíl 5.

## 1. Proč

Kryštof si každý večer do papírového deníku píše, co chce zítra udělat. Chce to mít v adminu: stránku
vyfotí, systém ji přepíše, úkoly během dne odškrtává, ráno dostane souhrn e-mailem a všechno se archivuje.
Večer připomínka, když zítřek není naplánovaný.

## 2. Rozhodnutí (potvrzená 2026-12-09)

| # | Co platí |
|---|---|
| D-E1 | Z deníku: priority dne (1–3), úkoly, poznámky a postřehy, hodnocení dne (1–5, co se povedlo, co ne) |
| D-E2 | Vstupy: psaní řádkem, diktování (ZakazIQ Voice vkládá do pole; asistent `add_task` volitelně v EF04), fotka, večerní připomínka |
| D-E3 | Přepis fotky: cloudová úloha Claude Code v předplatném (vzor R-149), ne placené API; přepis za pár minut |
| D-E4 | Nesplněné se samy nepřesouvají; večer je Kryštof pošle na zítřek. Původní řádek dostane stav `moved`, nový nese `moved_count + 1` |
| D-E5 | Ranní e-mail v 7:00, samostatný (ne s ranním přehledem RP); připomínka ve 20:00, jen když zítřek nemá úkoly ani „naplánováno" |
| D-E6 | Měření středně: % splnění, série, opakovaně přesouvané (≥ 3×), týdenní souhrn v pondělí |
| D-E7 | Odkaz na kontakt nebo zakázku jen jako návrh, potvrzení klepnutím; párování serverem podle kmene jména (`lib/admin/diary/link-match.ts`), bez AI |

## 3. Data (migrace 175)

Jeden admin, bez `account_id`. Aditivní, idempotentní, práva pro `admin_app`.

- `diary_days` — `day` (PK), `notes`, `rating` 1–5, `rating_good`, `rating_bad`, `planned_at`.
- `diary_items` — úkol dne: `text` ≤ 500, `is_priority`, `position`, `status` open/done/dropped/moved, `done_at`,
  `moved_count`, `moved_from`, `source` typed/photo/voice/assistant, `scan_id`, `uncertain`,
  `link_kind`/`link_id`/`link_label`/`link_state` (suggested/confirmed).
- `diary_scans` — fotka stránky: `plan_day`, `storage_path`, `mime`, `sha256` UNIQUE, `status` queued/claimed/done/failed,
  `result` jsonb (EF02).
- `admin_settings.diary_settings` — vypínače a časy e-mailů (EF03).

## 4. Sezení

### EF01 — úkolníček bez fotky (hotovo v kódu 2026-12-09)
`lib/admin/diary/{model,link-match,store,today}.ts`, `app/diary-actions.ts`, `components/admin/diary/*`,
`/dashboard/efektivita` s pohledy **Dnes** (výchozí do 17:00) a **Plánovat zítřek** (od 17:00), menu Osobní,
karta na Dnes. Přidání řádkem (víc řádků = víc úkolů), odškrtnutí jedním klepnutím, hvězdička priority (max. 3),
úprava textu, zahodit a smazat se Zpět, přesun na zítřek tlačítkem, přetažením i „Všechno na zítra" se Zpět,
pořadí přetažením, návrh odkazu, poznámky a hodnocení dne, „Zítřek je naplánovaný" se Zpět. Test `lib/__tests__/diary.test.ts`.

### EF02 — fotka deníku a přepis cloudovou úlohou
- Tlačítko „Vyfotit deník" (`capture="environment"`, zmenšení `lib/client-files/shrink-image.ts`) → route
  `app/api/diary/scans/route.ts` (`getAdminSession`, `sameOrigin`, `readFormDataLimited`, `sniffMime`) → Storage
  `chat-prilohy` `denik/<rok>/<uuid>.jpg` → řádek `queued` → spuštění úlohy (vzor `lib/admin/offers/routine.ts`).
  Stejná fotka podruhé = „Tuhle stránku už máte".
- Vstupy pro úlohu s klíčem (vzor `app/api/public/rozbory/`): `GET /api/public/denik/fronta`, `POST /api/public/denik/vysledek`
  (priority, úkoly s nejistotou a zmíněným jménem, poznámky, hodnocení). Zod, `stripHidden`, délky.
- Výsledek rovnou do plánu (`addDiaryItems` se `source: 'photo'`, `scanId`); úkol shodný s dnešním nesplněným
  (`diaryTextKey`) se nezdvojí, ale přesune. Zpět smaže celý přepis. Zvonek `diary_scan_ready` / `diary_scan_failed`.
- Skill úlohy `.claude/skills/zakaziq-prepis-deniku/` (rozvržení stránky, kalibrace na 3 skutečných fotkách)
  + synchronizace do `.agents/`. Úlohu a env (`DIARY_SCAN_API_KEY`, `DIARY_SCAN_ROUTINE_ID`, `DIARY_SCAN_FIRE_TOKEN`)
  zakládá Kryštof; záložní rozvrh 22:00 a 6:30.
- Bezpečnost: záznam do `.claude/security/DECISIONS.md` a `STATE.md` (veřejný vstup s klíčem, fotky s osobními údaji).

### EF03 — ranní e-mail a večerní připomínka
- `claimToday` z `lib/admin/ops-summary.ts` vyčlenit do sdíleného `lib/admin/daily-claim.ts` s klíčem (použije i RP).
- Kroky v minutovém spouštěči `app/api/cron/meeting-reminders/route.ts`: po 7:00 Praha `diary-morning`
  (`sendBrandedEmail`: priority, úkoly s odkazy, včera X z Y, série, v pondělí minulý týden), po 20:00 `diary-evening`
  (jen když zítřek není naplánovaný; e-mail + zvonek).
- Profil: vypínače a časy (`admin_settings.diary_settings`).

### EF04 — Přehled, archiv, asistent
Archiv dnů (vzor Historie cold callingu), detail dne s fotkou; Přehled: % splnění, série, úkoly přesunuté ≥ 3×,
průměrné hodnocení (`components/admin/stats/`). Volitelně akce asistenta `add_task`.

## 5. Stav

| Sezení | Stav |
|---|---|
| EF01 | v kódu 2026-12-09 (větev `admin/efektivita`), migrace 175 na produkci od 2026-12-10, za přihlášením neověřené |
| EF02 | nezačato |
| EF03 | nezačato |
| EF04 | nezačato |

## 6. Otevřené

- Rozvržení stránky papírového deníku — doladí se v EF02 na 3 skutečných fotkách.
- Až vznikne ranní přehled (RP), přijdou v 7:00 dva e-maily; Kryštof je chce zvlášť.
