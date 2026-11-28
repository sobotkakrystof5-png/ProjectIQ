# SP09 — veřejné spuštění

> Kód (jeden přepínač a texty), produkce. Jen se souhlasem Kryštofa a po úspěšném pilotu.

## Cíl jednou větou

Kdokoli si na www.zakaziq.cz sám založí účet, ověří e-mail kódem, zadá kartu a začne
používat ZakazIQ, a texty na webu říkají přesně to, co dělá Stripe.

## Než začneš

Společná pravidla z `00-README.md`. Vyhodnocení pilotu (SP08 B) v paměti je kladné; když
není, skonči. Přečti `LAUNCH.md` (všechno s **blokuje V**), `lib/ws/paths.ts`,
`components/marketing/content.ts`, `app/w/auth-actions.ts` (registrace), `lib/supabase/signup-hook.ts`,
`docs/landing/PROJECT-BRIEF.md`, `.claude/security/STATE.md`. Skilly `web-security-review`,
`web-security-audit`, `seo`, `zakaziq-ux-texty-cs`, `humanize-text-cs`.

## Kroky

1. **Kontrola blokujících položek V** v `LAUNCH.md`. Co chybí, řekni a skonči.
2. **Registrace na zkoušku před přepnutím:** na lokálním serveru s `WS_SIGNUP_OPEN = true`
   projdi registraci s kódem z e-mailu: limity na IP a e-mail, past na roboty, povolení
   k registraci a hook (cizí e-mail bez povolení neprojde), zdroj účtu `self`, 14 dní.
3. **Texty:** ceník, Dotazy, podmínky a průvodce sedí na Stripe (249 Kč konečná cena,
   14 dní zdarma, karta při registraci, připomínka 7 dní předem, zrušení ke konci období).
   Hlavní akce landing page „Vyzkoušet 14 dní zdarma" vede do registrace (`SIGNUP_OPEN`
   se odvozuje z `WS_SIGNUP_OPEN`). Formulář „Chci to vyzkoušet" zůstává jako kontakt.
4. Testy (`components/marketing/__tests__/trial-cta.test.ts` a další počítají se zavřenou
   registrací, uprav je), build, `web-security-review`.
5. **Se souhlasem:** sloučení do `main`, push, ID nasazení pro návrat, kontrola běhových chyb.
6. **Po nasazení naostro:** jedna registrace na Kryštofův zkušební e-mail až po Checkout
   (bez zadání karty, zavřít), pak účet a uživatele smazat. `/`, `/w/registrace`, `/login`,
   `/klient/prihlaseni` 200.
7. `web-security-audit` produkce (jednou), `AUDIT-LOG.md`.
8. Připomeň Kryštofovi K12 (Search Console, Bing, DMARC za 2–4 týdny).

## Hotovo, když

- Registrace je otevřená a prošla naostro, texty sedí, audit bez nové chyby.
- V paměti je datum spuštění.

## Konec sezení

Odškrtni `LAUNCH.md` Fáze 8, changelog, Aktuální stav „Workspace spuštěný (datum)", nové
`R-xxx` „Veřejná registrace otevřená", `STATE.md`. Commit `ws/spusteni: veřejná registrace otevřená`.
