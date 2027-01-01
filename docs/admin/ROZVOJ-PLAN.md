# Rozvoj adminu 2026-12 — přehled pěti oblastí

> Vzniklo 2026-12-09 z rozboru adminu (kód, paměť, průzkum CRM a malých studií). Kryštof vybral pět oblastí.
> Tenhle soubor jen řadí a propojuje; podrobnosti jsou v plánu každé oblasti. Prompty pro sezení:
> `new - area of zakaziq/prompty/rozvoj/` (začni `00-README.md`).

## 1. Co stavíme

| Oblast | Plán | Sezení | Co bude vidět |
|---|---|---|---|
| **Nabídka → zakázka** | [NABIDKA-ZAKAZKA-PLAN.md](NABIDKA-ZAKAZKA-PLAN.md) | NZ01–NZ02 | Klient vybere variantu na `/nabidka/…`, sama vznikne zakázka s cenou, etapami a koncept zálohové faktury. Kryštof ji jen pošle. |
| **Ranní přehled a podklady ke schůzce** | [RANNI-PREHLED-PLAN.md](RANNI-PREHLED-PLAN.md) | RP01–RP02 | V 7:00 e-mail „co dnes“ (schůzky, komu volat, horké nabídky, peníze). U každé schůzky karta Podklady a e-mail hodinu předem. |
| **Náklady z faktur (AI)** | [NAKLADY-AI-PLAN.md](NAKLADY-AI-PLAN.md) | NA01–NA02 | Nahraju PDF nebo fotku dokladu (nebo přepošlu e-mailem), AI vyplní dodavatele, částku a splatnost. Jedním klepnutím potvrdím. |
| **Správa webů** | [SPRAVA-WEBU-PLAN.md](SPRAVA-WEBU-PLAN.md) | SW01–SW05 | Nová položka Správa v Zakázkách: weby, o které se starám, u každého klient, stav webu, SSL, doména, PageSpeed, deník prací a měsíční zpráva pro klienta. |
| **Provize za doporučení** | [PROVIZE-PLAN.md](PROVIZE-PLAN.md) | PV01–PV05 | Partneři s vlastním kódem. Kód dává novému klientovi slevu, partnerovi provizi po zaplacení zakázky. Přehled k výplatě a stránka pro partnera. |

Celkem **16 sezení**. Jedno sezení = jedna nová konverzace v Claude Code s jedním promptem.

## 2. Pořadí a závislosti

```
NZ01 → NZ02 ──────────────────────────────┐
RP01 → RP02        (souběžně s NA)        │
NA01 → NA02        (souběžně s RP)        │
SW01 → SW02 → SW03 → SW04 → SW05          │  SW01 napojí „správu z nabídky“ až po NZ01
PV01 → PV02 → PV03 → PV04 → PV05  ◄───────┘  PV03 a PV04 potřebují NZ01
```

**Doporučené pořadí:** NZ → RP → NA → SW → PV.

- **NZ první:** nejmenší práce, nejrychlejší peníze a na zakázku z nabídky navazuje Správa i Provize.
- **RP a NA jdou souběžně:** sahají na jiné soubory (RP na Dnes, cron a schůzky; NA na Náklady).
- **SW a PV jsou největší.** Každá má vlastní větev a nasazovací sezení.

**Předpoklad před NZ02:** v profilu dodavatele (`/dashboard/faktury/dodavatel`) musí být IBAN, jinak záloha nemá číslo účtu ani QR kód
(Otevřené problémy v `memory/memory.md`).

## 3. Větve a čísla migrací

| Oblast | Větev | Worktree | Migrace (orientačně) |
|---|---|---|---|
| NZ | `admin/nabidka-zakazka` | `.claude/worktrees/nabidka-zakazka` | 1 (174) |
| RP | `admin/ranni-prehled` | `.claude/worktrees/ranni-prehled` | 0–1 |
| NA | `admin/naklady-ai` | `.claude/worktrees/naklady-ai` | 1 |
| SW | `admin/sprava-webu` | `.claude/worktrees/sprava-webu` | 3 |
| PV | `admin/provize` | `.claude/worktrees/provize` | 2 |

V den plánu je poslední migrace **173**. Oblasti běží na různých větvích, proto **každé sezení číslo ověří
`ls migrations` na `main` i ve své větvi** a před sloučením do `main` případně přečísluje (soubor se ještě nikde nespustil).

## 4. Společná pravidla

Platí pro všech 16 sezení a jsou rozepsaná v `new - area of zakaziq/prompty/rozvoj/00-README.md`. Hlavní body:

- **Výslovné zadání změny adminu** (Kryštof 2026-12-09). Mění se jen to, co sezení jmenuje.
- **Nic neodchází klientovi ani partnerovi samo** (R-147 bod 6, R-169). Zálohy, zprávy a potvrzení vznikají jako koncept, Kryštof je pošle jedním klepnutím.
- **Paid AI jen tam, kde už je** (`lib/ai/models.ts`, `vision` pro doklady jako u `lib/invoice-ai.ts`), s denním stropem. Ranní přehled a podklady jsou bez AI.
- Hobby cron jen jednou denně, častěji jen přes Supabase `pg_cron` (R-006, R-137). Žádný nový npm balíček.
- **Rozhodnutí v plánech jsou návrhy.** První sezení oblasti je s Kryštofem potvrdí a zapíše jako R-xxx (číslo ověř v `memory/rozhodnuti.md`, v den plánu poslední R-187).

## 5. Stav

| Oblast | Stav | Poznámka |
|---|---|---|
| plán | hotovo 2026-12-09 | tento přehled, pět plánů, 16 promptů |
| NZ | na produkci 2026-12-09 | NZ01 a NZ02 v `main` (`da5a388`), migrace 174 na produkci; zbývá ostrý průchod |
| RP | na produkci 2026-12-10 | RP01 a RP02 v `main` (`c93e696`), migrace 176 a 177 na produkci; zbývá pg_cron v Supabase a ostrý průchod |
| NA | NA01 na produkci od 2026-12-18, NA02 v `main` od 2026-12-24 | R-202, migrace 179; zbývá `COSTS_API_KEY`, n8n a ostrý průchod |
| SW | nezačato | |
| PV | nezačato | |

Podrobný stav sezení je v oddílu „Stav sezení“ každého plánu.
