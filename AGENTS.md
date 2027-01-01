# ZakazIQ — pravidla pro agenty

Platí pro Codex, Claude Code, Cursor, Copilot i lidi. Závaznou součástí je [podrobná reference](docs/AGENTS-REFERENCE.md) s původními sekcemi A/B1–B13; před úpravou čti příslušné části podle tabulky níže. Pravidla mají přednost před `CLAUDE.md`; rozhodnutí v paměti před produktovým plánem. Rozpor neopravuj potichu.

## Komunikace a protokol sezení

- Česky, stručně, věcně (i komentáře, commity, paměť); rozuměj překlepům. Na začátku řekni záměr, průběžně důležitá zjištění, na konci výsledek, skutečné ověření a zbývající kroky.
- Před prací čti [index](memory/index.md), [živý stav a rejstřík rozhodnutí](memory/memory.md) (plné znění v [rozhodnuti.md](memory/rozhodnuti.md) podle úlohy), [pravidla paměti](memory/pravidla.md), plán oblasti a její skilly; zkontroluj větev a `git status`. Codex musí paměť otevřít výslovně, `@soubor` z CLAUDE.md ji neimportuje.
- Navazuj na rozpracované, čti dotčený kód, dokonči a ověř zadání. Cizí změny nepřepisuj, nevracej ani nestaguj. Běžné vratné kroky v zadání nevyžadují další souhlas; mimo zadání schval nové produktové rozhodnutí, změnu rozhodnutí v paměti, destruktivní operaci či deploy. Dřívější souhlas platí dál.
- Skutečné migrace, seed a změny externích služeb jen s výslovným zadáním/souhlasem; příprava SQL a PGlite bez dalšího schválení. Produkce je v Supabase (R-200), `.env.local` hlavní kopie míří na testovací Neon; před zápisem vždy ověř, kam.
- Každou dokončenou změnu zapiš do changelogu; podle potřeby aktualizuj stav, rozhodnutí a problémy. Technická fakta oprav v referenci, nové dokumenty v indexu; paměť patří do stejného commitu. Historie a stav žijí pouze v `memory/`.
- Změna, kterou uvidí klient Workspace nebo klientského prostoru, nese ve stejném commitu novinku `novinky/RRRR-MM-DD-nazev.md` podle `novinky/NAVOD.md` (pro klienty, oslovení vy, bez žargonu); po nasazení se zveřejní sama (R-195). Bez ní commit zastaví hook `commit-msg` (`git config core.hooksPath .githooks`); změna, kterou klient nepozná, má ve zprávě `[bez novinky]`.

## Kontext a povinné čtení

Jedna Next.js 16 App Router aplikace (React 19, Turbopack, TypeScript strict, Postgres v Supabase přes `pg` bez ORM (R-200), Vercel Hobby): osobní admin (Supabase Auth + TOTP, R-105), veřejná landing page a SaaS Workspace (Supabase Auth, Stripe, Resend; R-154). Workspace: poptávky → kalendář → zákazníci/věrnost, zakázky, faktury, příjmy a daně. 249 Kč konečná cena/měsíc, 14 dní s kartou, 1 byznys a neomezeně pracovníků; další byznys v UI vypnutý.

| Úloha | Před prací čti |
|---|---|
| Workspace | `docs/workspace/PLAN.md` (zdroj rozsahu, ne kopie v `new - area of zakaziq/`); reference B1–B2 + dotčená oblast |
| Admin (jen s výslovným zadáním) | `docs/admin/AGENTS-ADMIN.md`, reference A |
| DB, auth, billing, intake, e-maily | reference B3–B7, `docs/workspace/SETUP.md`; veřejné API i `docs/workspace/API.md` |
| Nabídka, e-mail nebo PDF pro klienta VIZEONu | `docs/vizeon/KONTEXT.md` (kdo je VIZEON, ceny, sliby, tón) a `docs/vizeon/DESIGN.md` |
| UI, navigace, texty | reference B8–B11; landing i `docs/landing/PROJECT-BRIEF.md` |
| Testy / bezpečnost / deploy | reference B12–B13; `.claude/security/STATE.md`, před bezpečnostní změnou `DECISIONS.md`, před CSP `CSP-LOG.md` |
| Codex, worktree, setup a akce | `docs/CODEX.md`; Node.js 24+, `bash scripts/codex-setup.sh` |

## Hranice v repu

- **Admin neměnit bez výslovného zadání:** `app/{dashboard,alteno,hub,(auth),p,h,nabidka}`, kořenové `app/*-actions.ts`, `components/*.tsx`, `lib/*.ts` a `app/api/*` mimo níže uvedené Workspace API. Převzatý kód kopíruj do `lib/ws/` nebo `components/ws/`, originál zůstává.
- Workspace: `app/w/`, `components/ws/`, `lib/ws/`, `components/ui/`; veřejné `app/{r,embed,z}/`; klientský prostor `app/klient/`, `lib/portal/`, `components/portal/`; API `app/api/{ws,public/v1,stripe,klient,agent}/`. Landing: `app/(marketing)/`, `components/marketing/`. Admin tabulky `public` se nemění.
- DB: pouze nové sekvenční idempotentní migrace od 064; staré neupravuj. Bezpečnostní konfigurace celého repa pouze se zápisem do `.claude/security/` a synchronizací do `.agents/security/`.

## Workspace — nepřekročitelné základy

- Data jen přes `DATABASE_URL_WS`/`ws_app`, schéma `ws`, `requireWorkspace()` a filtr `account_id = ctx.accountId`; účet nikdy z URL/formuláře, byznys ověř proti účtu. RLS je další pojistka, nevypíná se. Vazby jsou složené `(account_id, id)`; novou tabulku doplň do `seedAccount()`.
- Mutace ověřují `assertWritable`; příjem poptávek pokračuje i bez předplatného a selhání notifikace/e-mailu nesmí zrušit uložení. Účty ani data se kvůli neplacení nemažou.
- Server components výchozí, mutace Server Actions + Zod včetně délek, výsledek `Result` bez throw do UI; žádné `any` ani tiché catch. Kolize atomicky v DB (`EXCLUDE`/UNIQUE), `23P01`/`23505` převeď na českou hlášku. Čas `lib/ws/time.ts`, Europe/Prague; peníze v haléřích či `numeric(12,2)`, měny nesčítej.
- Nové závislosti zdůvodni rozhodnutím v paměti; hlavní verze Next/React je samostatný krok s ověřením celého repa (R-053). Novou env zapiš do `.env.example` i referenční tabulky a připomeň Vercel. Novou pevnou cestu `/w` přidej do rezervovaných slugů; zkušební poptávky ve výpisech vynechávej (`NOT r.is_test`).
- Mimo admin pouze **Dílky** (výjimka: co klient dostane od VIZEONu, tedy nabídka, `/h`, `/schuzka`, `/zprava`, odhlášení, e-maily a PDF, má vzhled VIZEON podle `docs/vizeon/DESIGN.md`, R-221): tokeny v `[data-app="ws"]`, překryvy do `WsRoot`, toast přes `components/ui/toast.tsx`; žádné barvy natvrdo, shadcn šedé, gradienty navíc, emoji ani `tailwindcss-animate`. Jedna hlavní akce, detail v pravém panelu, max. 2 kliky z Dnes, ⌘K, Zpět místo potvrzování, užitečný prázdný stav, plochy ≥44 px; začátek do 3 minut, nehotové akce skryté.
- UI texty obyčejně česky, oslovení vy, bez technického žargonu; marketing/e-maily přes `humanize-text-cs`. Nevymýšlej data, čísla, reference ani citace; chybějící údaj `[DOPLNIT]`. Klientská data nemaž mimo výslovnou GDPR žádost.

## B13. Bezpečnost

Neoslabuj CSP (žádné nové `unsafe-inline`/`unsafe-eval` ve skriptech, wildcard ani mazání direktiv). SQL jen parametry, `LIKE` přes `likeContains()`; cizí text pro model jen přes `lib/ai/untrusted.ts` (hlídají `sql-guard` a `prompt-guard`, #062). Secrets jen server, žádné citlivé `NEXT_PUBLIC_`, `.env.local` necommituj ani nevypisuj; uniklý klíč rotuj a zaznamenej. Nedůvěryhodné HTML nikdy bez DOMPurify. Veřejné vstupy: serverová validace, limity, honeypot/captcha; webhooky: podpis a idempotence. CORS jen přesné originy, bez `*`/credentials; rámování jen `/r` pro povolené domény. Skript třetí strany nejdřív schval, zapiš CSP a při statickém načtení SRI. Ostatní bezpečnostní pravidla a checklist jsou závazné v referenci B13; bezpečnostní změnu zaznamenej do příslušného souboru `.claude/security/` ve stejném commitu.

## B12. Ověření a Git

Větší změna: `npm test`, `npm run build` (při běžícím dev výhradně `npm run build:check`), regresní kontrola `/login`, `/dashboard`, `/dashboard/finance`, `/p/[token]`. Nová byznysová pravidla testuj Vitestem; UI porovnej s Dílky/mockupem i na telefonu. Typy: `npx tsc --noEmit`; `npm run lint` není nastavený (Next 16 `next lint` odstranil). Nevydávej neprovedené kontroly za hotové.

Workspace/landing: větev `workspace` nebo worktree z ní, commit po uceleném kroku, česky `ws/oblast: co a proč`. Admin: `main`, commit jen na požádání, `feat:`/`fix:`/`chore:`/`docs:`. Push na `main` pouze se souhlasem (produkční deploy); žádný force, `--no-verify` ani přepis historie.

## Skills a společný kontext

Povinné podle úlohy: `zakaziq-design-dilky` (UI), `zakaziq-workspace-backend` (data/API), `zakaziq-ux-texty-cs` (texty), `zakaziq-memory` (paměť); pojmenované skilly načti před prací. Bezpečnost: `web-security-memory`, `web-security-review` před commitem/deployem, `web-security-audit` po deployi, `web-security-setup` pro nový základ. Marketing/SEO podle úlohy: `web-project-brief`, `frontend-design`, `humanize-text-cs`, `seo` + `seo-quality-principles`. Řemeslné skilly třetích stran (`impeccable` a `ponytail` v repu; uživatelsky `design-taste-frontend`, `animate`, `review-animations`, `choreograph`, `animation-performance`, `gestures`, `mobile-native`, `break-ui`, `ask-sonner`, `emil-design-eng`, `react-best-practices`, `composition-patterns`, `typescript-patterns`, `nextjs-turbopack`, `web-design-guidelines`, `frontend-a11y`, `database-migrations`, `e2e-testing`, `vercel-optimize`, `grill-me`) dávají techniku, ne pravidla: vzhled určují Dílky, texty čeština, migrace B3, nová závislost i deploy jen se souhlasem; nejsou v repu, ověř dostupnost. Rozdělení a meze: reference → Skills (R-080).

Společný zdroj `.claude/{skills,security}/`, identické kopie pro Codex `.agents/{skills,security}/`: po změně `node scripts/sync-agent-context.mjs --write`, pak `--check`; neupravuj kopie nezávisle. Globální skilly `~/.agents/skills/` ani konektory se na jiné prostředí nepřenášejí automaticky; ověř dostupnost. Worktree má vlastní závislosti/build, `.env.local` se nekopíruje automaticky. Nezastavuj cizí server kvůli portu; změň port a ověř auth/platební URL.
