# Síť kontaktů (R-199)

> Cíl: kdekoli v adminu, kde se píše člověk nebo e-mail, najít ho jedním hledáním ze všeho, co kdy
> v ZakazIQ bylo zapsané, a každou adresu, kterou při práci použijete, si zapamatovat. Stav: K1–K3 v kódu
> 2026-12-14 na větvi `admin/kontakty-sit`, migrace 185 zatím nikde. Rozhodnutí: `memory/rozhodnuti.md` → R-199.

## 1. Jak kontakty do adminu tečou dnes (analýza 2026-12-14)

| Odkud | Vznikne kontakt? | Našeptávač při psaní? | Co se ztrácelo |
|---|---|---|---|
| Poptávka z webu (vizeon, alteno, prvotka) | ano, hned po příjmu (R-176) | — | nic |
| AI asistent (Growth OS) | jen se souhlasem (R-141) | — | firmy bez souhlasu nešly najít jinde než v sekci AI asistent |
| Cold calling | až Warm nebo schůzka (R-179) | — | stovky firem nešly najít mimo cold calling |
| Hovory (nový řádek) | ano (`createLead`) | **ne** | duplicity, opisování telefonu |
| Kalendář, Schůzky, panel schůzky | ano | ano (jen kontakty) | nic |
| **Zakázka (ruční)** | **ne** | **ne** | zakázka se ke kontaktu vůbec nepřipojila, karta kontaktu ji neukázala |
| **Faktura bez zakázky** | **ne** | **ne** | odběratel se nikam neuložil |
| Faktura se zakázkou | údaje do kontaktu zakázky (R-153) | ne | fakturační e-mail (účtárna) se zahodil, když kontakt už měl jiný |
| Odeslání faktury e-mailem | ne | ne | adresa zůstala jen na faktuře |
| Nová nabídka | ano (`ensureContact`) | **ne** | druhý kontakt pro tutéž firmu, když se zadala jen jménem |
| Shrnutí ze Voice, pozvánka do prostoru | e-mail ke kontaktu jen na prázdné místo | ne | druhý e-mail se zahodil |
| ⌘K | — | hledal jen zakázky, Hovory a faktury | **kontakty nenašel vůbec** |

Společná příčina ztrát: kontakt má jeden hlavní e-mail a telefon (R-141, unikátní) a každý další údaj
`ensureContact` i `absorbIntoContact` zahodily. A hledání bylo jen v `contacts`, s diakritikou.

## 2. Co se postavilo

**Paměť adres (`contact_addresses`, migrace 185).** Každý e-mail a telefon, který admin u kontaktu uvidí,
se uloží s tím, odkud přišel a kdy naposledy. Hlavní údaje dál drží `contacts` (R-141 platí). Zapisuje:
- trigger na `contacts` — každý nový hlavní e-mail a telefon, ať ho změnil kdokoli (stará adresa zůstane),
- `ensureContact` a `absorbIntoContact` — i adresa, kterou kontakt jako hlavní nepřevezme,
- odeslání faktury (`invoice-send.ts`), vystavení faktury (`absorbBillingIntoContact`), zakázka.
- Doplnění v migraci: adresy z kontaktů a z řádků, které už na kontakt odkazují (zakázky, Hovory, hosté
  schůzek, konzultace, AI leady, AI asistent, cold calling).

Neověřený vstup z webu (`fillMissing: false`, R-158) si cizí adresu **nepamatuje**, jinak by ji příště
hledání přilepilo ke kontaktu, kterému nepatří.

**Hledání v celé síti (`searchContactNetwork`).** Jméno, firma, e-mail, telefon (zapsaný jakkoli) i dřívější
adresa, s háčky i bez. Pořadí: přesná shoda e-mailu nebo telefonu, začátek jména, poslední kontakt. Za kontakty
firmy z cold callingu a od AI asistenta, které kontakt nemají, s poznámkou „Cold calling · obor · stav" nebo
„AI asistent". Kontakt z nich vznikne až uložením formuláře, kde je vyberete (R-141 a R-179 platí dál).

**Kde se hledá:**

| Místo | Co výběr udělá |
|---|---|
| ⌘K (kdekoli) | skupina Kontakty → karta kontaktu; Firmy bez kontaktu → firma v cold callingu nebo u AI asistenta |
| Zakázka › Klient | vyplní jméno, e-mail, telefon a **připojí kontakt** („Kontakt: … · Odpojit") |
| Hovory › nový řádek (Firma) | vyplní firmu, jméno, telefon, e-mail |
| Faktura › Jméno nebo firma | vyplní IČO, DIČ, adresu, e-mail, telefon; bez zakázky zapíše odběratele do Kontaktů |
| Nabídky › Nová nabídka › Název | vyplní IČO, e-mail, telefon (server pak najde tentýž kontakt) |
| Pole e-mailu: odeslání faktury, pravidelná faktura, shrnutí ze Voice (2×), pozvánka do prostoru | vyplní adresu; když se našla podle dřívější adresy, tu |
| Kalendář, formulář a panel schůzky | jako dřív, teď celá síť |
| Voice › přiřazení nahrávky | jen kontakty (`contactsOnly`) |

**Karta kontaktu › Všechny e-maily a telefony.** Hlavní i další adresy, odkud a kdy naposledy, Zavolat
a Napsat, **Zapomenout** se Zpět (hlavní ne), a když adresu drží jiný kontakt, **Sloučit sem**.

**GDPR.** Výmaz na žádost bere i dřívější adresy (kromě těch, které má i jiný kontakt — výmaz jednoho
člověka nesmí smazat Hovory někoho jiného); export má sekci `vsechny_adresy`. Adresy se mažou s kontaktem
(kaskáda), tedy i retencí.

## 3. Co zbývá (návrhy, nestavět bez souhlasu)

1. **Migrace 185 na produkci** a průchod (Otevřené problémy v paměti).
2. **Zpětné připojení starých zakázek a Hovorů bez kontaktu**: `scripts/admin-contacts-backfill.mjs` (AD09)
   to umí a podle paměti na produkci nikdy neběžel. Po migraci 185 ho pustit (nejdřív bez `--ano`).
   Doplnit do něj faktury bez zakázky (`invoices.client_email`) — dnes je nečte.
3. **Firma z cold callingu nebo od AI asistenta vybraná v našeptávači** dostane kontakt, ale řádek
   v `cold_leads` / `outreach_leads` se na něj zpětně nepřipojí. Připojit podle telefonu a e-mailu.
4. **Kontakt kontaktu (síť vztahů):** lidé jedné firmy pod jednou firmou (dnes jen textové `company`).
   Až bude potřeba posílat jednu nabídku víc lidem z firmy.
5. **Rychlé akce v ⌘K** (Zavolat, Napsat, Naplánovat schůzku přímo z výsledku). Dnes vede na kartu.
6. **Pole e-mailu, která našeptávač nemají:** koncept faktury (`drafts-panel`, ukládá při opuštění pole),
   pozvánka do prostoru z detailu zakázky (`portal-access-card`, adresa je přihlašovací), cold calling
   (portfolio a rychlá schůzka jsou o jedné firmě).

## 4. Soubory

`migrations/185_kontakty_sit.sql`, `lib/admin/contact-network.ts`, `lib/admin/project-contact.ts`,
`lib/admin/contacts.ts` (`ensureContact`, `findContact`, `suggestContacts`), `lib/admin/contact-sync.ts`
(`absorbIntoContact` s parametrem zdroje), `lib/admin/invoice-issue.ts` (`rememberCounterpartyWithoutProject`),
`lib/admin/invoice-send.ts`, `lib/admin/contact-gdpr.ts`, `app/contacts-actions.ts` (`findContacts`,
`forgetAddress`, `restoreAddress`), `app/admin-search-actions.ts`, `components/admin/contact-picker.tsx`,
`components/admin/email-field.tsx`, `components/admin/contacts/contact-addresses.tsx`, `components/ProjectForm.tsx`.
Testy: `lib/__tests__/admin-kontakty-sit.test.ts`, `lib/__tests__/admin-gdpr-kontakt.test.ts`.
