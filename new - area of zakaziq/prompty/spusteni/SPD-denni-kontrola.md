# SPD — denní kontrola provozu

> Opakované krátké sezení (10 minut), od SP06 denně po dobu pilotu a 30 dní po spuštění,
> pak týdně. **Jen čte.** Nic neopravuje ani nemění bez souhlasu. Jde pustit i jako
> `/loop` nebo naplánovanou úlohu.

## Cíl jednou větou

Kryštof dostane krátkou zprávu, jestli je v provozu všechno v pořádku, a když ne, co přesně
a co navrhuješ.

## Než začneš

`AGENTS.md`, Aktuální stav v `memory/memory.md` (od kdy běží pilot, co se řešilo včera).
Denní souhrn ze SP04 (pokud už chodí) neopakuj, doplň, co v něm není.

## Kontrola

1. **Běhové chyby** produkce za 24 h (Vercel MCP `get_runtime_errors`, pak `get_runtime_logs`
   u nových). Seskup podle cesty, odliš nové od známých.
2. **Platby** (čtením produkční DB): nová předplatná a jejich stavy, `past_due`, zrušená,
   nezpracované události Stripe. Zkušební předplatná po SP06 opravdu zrušená.
3. **E-maily:** čekající a nedoručené ve `ws.outbound_messages`, vrácené z webhooku.
4. **Poptávky:** příjem bez chyb (`ws.intake_log`), pilot přijímá a potvrzuje (jen počty).
5. **Crony** proběhly (podle zápisů, které crony dělají).
6. **WAF** v režimu `log`: co by zastavil. Po týdnu bez falešných zásahů navrhni přepnutí.
7. **Oddělení účtů:** žádná chyba v logu, která by naznačovala dotaz bez `account_id`.

## Zpráva

Tři části, česky a krátce: **V pořádku** (jedna věta) · **Pozor** (co a proč) · **Navrhuji**
(konkrétní krok). Bez osobních údajů zákazníků firem.

## Konec

Nové problémy do Otevřených problémů v `memory/memory.md`, jedna řádka do changelogu
(„SPD: v pořádku" nebo co se našlo). Commit `docs: denní kontrola <datum>` na `main`, bez pushe.
