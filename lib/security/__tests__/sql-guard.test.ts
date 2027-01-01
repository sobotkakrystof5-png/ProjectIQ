import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { escapeLike, likeContains, likePrefix, pickAllowed, assertSqlIdentifier } from '@/lib/security/sql'

// Strážce proti SQL injection (DECISIONS #062). Stejný nápad jako `xss-guard`:
// nehledá chybu v chování, ale konstrukce ve zdrojáku, kterými by se hodnota
// od uživatele dostala do textu dotazu místo do parametru.
//
// Co se smí do textu dotazu vložit přes `${…}` (mimo tagovanou šablonu):
// - konstanta (VELKÁ_PÍSMENA), číslo nebo počet parametrů (`params.length + 1`),
// - podmínka, která vybírá mezi dvěma doslovnými řetězci,
// - volání pomocné funkce jen s doslovnými argumenty (`family('p.contact_id')`),
// - nic jiného, pokud to není v REVIEWED níž. Každý řádek REVIEWED někdo četl:
//   hodnota je složená jen z kódu (konstanty, whitelist, `$n`), ne ze vstupu.
// Nový řádek = přečíst, odkud hodnota jde, a zapsat ho sem i s tím, proč je bezpečný.

const ROOT = process.cwd()
const SCAN = ['app', 'components', 'lib', 'proxy.ts']

function walk(entry: string, out: string[] = []): string[] {
  const full = path.join(ROOT, entry)
  let children: import('node:fs').Dirent[]
  try {
    children = readdirSync(full, { withFileTypes: true })
  } catch {
    if (/\.(ts|tsx)$/.test(entry)) out.push(entry)
    return out
  }
  for (const child of children) {
    if (child.name === 'node_modules' || child.name === '.next' || child.name === '__tests__') continue
    const rel = path.join(entry, child.name)
    if (child.isDirectory()) walk(rel, out)
    else if (/\.(ts|tsx)$/.test(child.name) && !/\.test\.tsx?$/.test(child.name)) out.push(rel)
  }
  return out
}

const FILES = SCAN.flatMap((entry) => walk(entry)).map((file) => {
  const rel = file.split(path.sep).join('/')
  const source = readFileSync(path.join(ROOT, file), 'utf8')
  return { file: rel, sf: ts.createSourceFile(rel, source, ts.ScriptTarget.Latest, true, rel.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS) }
})

const SCRIPT_FILES = readdirSync(path.join(ROOT, 'scripts'))
  .filter((f) => /\.(m?js|ts)$/.test(f))
  .map((f) => ({ file: `scripts/${f}`, source: readFileSync(path.join(ROOT, 'scripts', f), 'utf8') }))

/** Text dotazu poznáme podle klíčových slov — `text:` se používá i v neSQL objektech. */
const SQL_WORDS = /\b(SELECT|INSERT\s+INTO|UPDATE\s+\S+\s+SET|DELETE\s+FROM|WHERE|ORDER\s+BY|RETURNING|JOIN|GROUP\s+BY)\b|\b(LIMIT|OFFSET)\s+\$\d/i

const isLiteral = (n: ts.Node): boolean =>
  ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isNumericLiteral(n)

const SAFE_TEXT = [
  /^[A-Z][A-Z0-9_]*(\.[A-Za-z0-9_]+)*$/, // konstanta
  /^[A-Za-z_][\w.]*\.length( *[+-] *\d+)*$/, // počet parametrů → číslo $n
  /^(first|from) *[+-] *[\w.]+( *[+-] *\d+)*$/, // $n od daného místa
  /^\d+$/,
  // Fragmenty účetní knihy a faktur: objekty z `ledgerSql()` / `invoiceSql`, bez vstupu.
  /^(L|invoiceSql)\.\w+\(\)$/,
]

function isSafeExpression(e: ts.Expression, sf: ts.SourceFile): boolean {
  const text = e.getText(sf).replace(/\s+/g, ' ')
  if (SAFE_TEXT.some((r) => r.test(text))) return true
  if (ts.isParenthesizedExpression(e)) return isSafeExpression(e.expression, sf)
  if (ts.isConditionalExpression(e)) {
    return [e.whenTrue, e.whenFalse].every(
      (b) => isLiteral(b) || (ts.isTemplateExpression(b) && b.templateSpans.every((s) => isSafeExpression(s.expression, sf))),
    )
  }
  // Pomocná funkce s doslovnými argumenty skládá fragment z kódu, ne ze vstupu.
  if (ts.isCallExpression(e) && e.arguments.length > 0 && e.arguments.every(isLiteral)) return true
  return false
}

type Finding = { file: string; line: number; expr: string }

/** Šablony, které se opravdu spouštějí: argument `.query(…)` a `text:` vedle `params`. */
function executedSqlInterpolations(): Finding[] {
  const out: Finding[] = []
  for (const { file, sf } of FILES) {
    const report = (node: ts.Node) => {
      if (!ts.isTemplateExpression(node) || !SQL_WORDS.test(node.getText(sf))) return
      for (const span of node.templateSpans) {
        if (isSafeExpression(span.expression, sf)) continue
        out.push({
          file,
          line: sf.getLineAndCharacterOfPosition(span.expression.getStart(sf)).line + 1,
          expr: span.expression.getText(sf).replace(/\s+/g, ' '),
        })
      }
    }
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'query' && node.arguments[0]) {
        report(node.arguments[0])
      }
      if (
        ts.isPropertyAssignment(node) &&
        node.name.getText(sf) === 'text' &&
        ts.isObjectLiteralExpression(node.parent) &&
        node.parent.properties.some((p) => p.name?.getText(sf) === 'params')
      ) {
        report(node.initializer)
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return out
}

/**
 * Přečtené fragmenty: soubor → výrazy. Odkud hodnota je, stojí u každého souboru.
 * Výraz se porovnává doslova (bez bílých znaků navíc).
 */
const REVIEWED: Record<string, string[]> = {
  // Cold calling (R-179, CC02): `where` je konstantní podmínka s `$n` (filtry a hledání jdou v `params`,
  // LIKE přes `likeContains`), `params.orderBy` z `parseTableParams` (jen sloupce z COLD_FIRM_SORT),
  // `callsJson(n)` skládá jen kód a číslo, `Number(limit)` je číslo z konstanty v souboru.
  // Reklamy (R-206): poddotaz výběru účtu je konstantní text s vlastním $1, hodnota jde v params.
  'lib/admin/ads/crm.ts': ['pick.text'],
  'lib/admin/ads/load.ts': ['pick.text'],
  // Poddotaz vybraného účtu: pevný text s $1, účet jde parametrem (`chosen()` z load.ts).
  'lib/admin/ads/context.ts': ['pick.text'],
  'lib/admin/ads/analyses.ts': ['pick.text'],
  // RK03: vybraný účet jako poddotaz (`chosen()` / `SELECT $1::uuid`), text je kód, id jde parametrem.
  'lib/admin/ads/alerts-store.ts': ['pick.text'],
  'lib/admin/ads/journal-load.ts': ['pick.text'],
  'lib/admin/ads/journal-store.ts': ['pick.text'],
  // Název tabulky z pevného výběru podle úrovně (campaign/adset/ad po ověření Zodem).
  'lib/admin/ads/manage.ts': ['table'],
  'lib/admin/cold/firms.ts': ['where', 'params.orderBy', 'callsJson(DETAIL_CALLS)'],
  'lib/admin/cold/queue.ts': ['callsJson(CALLS_IN_QUEUE)', 'Number(limit)'],
  // Warm Calls (R-219): konstantní podmínky a sloupce s `$n` (seznam, hledání přes `likeContains` a čas jdou
  // v `params`), `params.orderBy` z `parseTableParams` (jen WARM_SORT), čísla z konstant v souboru.
  'lib/admin/warm/people.ts': ['callsJson(CALLS_IN_QUEUE)', 'Number(WARM_QUEUE_BATCH)', 'where', 'params.orderBy', 'base', 'callsJson(DETAIL_CALLS)'],
  // `gone` je konstantní poddotaz s `$1` (hovor už je smazaný).
  'lib/admin/warm/calls.ts': ['gone'],
  'lib/admin/cold/later.ts': ['callsJson(LATER_CALLS)'],
  // Schůzky s hosty (R-177, SC01): `conflict`, cílová podmínka a `recipient` jsou konstanty
  // vybrané podle `guestsAvailable()` (je migrace 162) a toho, jestli řádek má hosta; id jde v `params`.
  'lib/admin/meeting-reminders.ts': [
    'conflict',
    "target.guestId ? 'AND guest_id = $4' : migrated ? 'AND guest_id IS NULL' : ''",
    'recipient',
  ],
  // `notSent` a `scoped` (podmínka `where` s `$n`) jsou konstantní kód; hodnoty (id, okno, kontakt, zakázka,
  // událost) v `params`. `order` je jen 'ASC' / 'DESC', limit v `scoped` je číslo omezené na 1–500 (SC03).
  'lib/admin/meetings/service.ts': ['notSent', 'scoped', 'order'],
  // `pickSql()` je konstantní kód; jediná proměnná část je podmínka `AND v.id = ANY($1::uuid[])`
  // podle toho, jestli se přiřazují vybrané nahrávky (id v `params`) nebo všechny (R-196).
  'lib/admin/meetings/recordings.ts': ['pickSql(Boolean(ids))', 'pickSql(false)'],
  // Sloupec a měna z `ledgerSql()` (has = existuje sloupec), jinak konstanty.
  'app/costs-actions.ts': ['lifecycle', 'lifecycleValues', 'maHistorii'],
  // `updateProject` (Z4, G3): sloupec `income_origin` jen podle `ledgerSql().has` (konstanty),
  // `remaining` je výraz složený z `extraDepositsSql('p')` a `invoicePaymentsSql('p')` (kód).
  'app/actions.ts': ['origin', 'originValue', 'remaining'],
  'app/dashboard/finance/business-income-actions.ts': ['originCol', 'originVal'],
  // Výpisy adminu: `params.orderBy` je z whitelistu v `parseTableParams` (Object.hasOwn),
  // `where`/`filter.sql` skládají konstanty a `$n`, hodnoty jdou do `params`.
  'lib/admin/contacts.ts': ['where', 'filter.sql', 'params.orderBy', 'countFilter.sql', 'family'],
  // Síť kontaktů (R-199): `root` je pevný podvýraz kořene kontaktu, `addrMatch` pevný
  // poddotaz na contact_addresses (nebo NULL bez migrace 185); hodnoty jdou parametry.
  'lib/admin/contact-network.ts': ['root', 'addrMatch'],
  // Doklady k nákladům (R-202): `costDocColumns`/`costCzkAmount` vrací pevný kód podle příznaku migrace 179 (boolean z kódu).
  'lib/admin/costs.ts': ['where(L, kind)', 'params.orderBy', 'costDocColumns(docs)', 'costCzkAmount(docs)'],
  // `invoiceDeliveryColumns(deliveryReady)` = pevné sloupce doručení podle příznaku migrace 170 (boolean z kódu).
  'lib/admin/invoices.ts': ['invoiceColumns(L)', 'base', 'filter.sql', 'params.orderBy', 'invoiceDeliveryColumns(deliveryReady)'],
  // Přehled podle DPH (migrace 168): `cond` = `where()` z evidence faktur (konstanty a `$n`)
  // + pevná podmínka na storno; hodnoty filtru jdou do `params`. Od migrace 169
  // přibude pevná CTE `CONTACTS_FROM_INVOICES` (konstanta, hodnota jde jako `$2`).
  'lib/admin/invoice-vat.ts': ['cond', "contacts ? CONTACTS_FROM_INVOICES : ''"],
  'lib/admin/leads.ts': ['params.orderBy'],
  'lib/admin/projects.ts': ['filter.sql', 'params.orderBy', 'originOnly.sql', 'scopeOnly.sql'],
  'lib/admin/waitlist.ts': ['filter', 'params.orderBy'],
  // Newsletter (R-215): `where` = pevná podmínka pohledu z `VIEW_SQL` + pevné hledání přes `$1`.
  'lib/admin/newsletter/store.ts': ['where', 'params.orderBy'],
  // E-mailové vlny (R-216): konstantní CTE a podmínky s `$n`, řazení z whitelistu `parseTableParams`.
  'lib/admin/mailing/store.ts': ['where', 'params.orderBy'],
  'lib/ws/admin/clients.ts': ['params.orderBy'],
  // `invoiceColumns(L)` = sloupce podle `ledgerSql()`; L je objekt z kódu, ne vstup.
  'lib/admin/invoice-queries.ts': ['invoiceColumns(L)', 'invoiceDeliveryColumns(deliveryReady)'],
  // Tabulka a podmínka z konstanty BILLING_TARGETS, klíč a sloupec z pevného seznamu polí.
  'lib/admin/contact-sync.ts': ['table', 'key', 'where', 'col', "same(col, '$3::text')", "same(`coalesce(${col}, '')`, '$2::text')", 'meetingPhone'],
  'lib/admin/agent-leads.ts': ['open'],
  'lib/admin/memory/facts.ts': ['projectIds', 'recent'],
  // `where` je vždy doslovný řetězec ve volání (`selectRows('WHERE id = $1', …)`).
  'lib/admin/offers/research.ts': ['where'],
  'lib/admin/offers/proposals.ts': ['where', 'reopen'],
  // `BUCKET(now)` je tagovaná šablona (text s $n, hodnoty v params); shift jen přečísluje $n.
  'lib/ws/calendar.ts': ['shift(bucket.text, 3)', 'shift(bucket.text, 2)'],
  'lib/admin/voice/manage.ts': ['w.sql'],
  'lib/admin/voice/meetings.ts': ['where'],
  'lib/admin/voice/queries.ts': ['aggregates', 'where.sql'],
  // Filtr z FILTER_WHERE přes `parseContactFilter` (jen známé klíče), hledání jako `$n`.
  'lib/admin/outreach-crm.ts': ['FILTER_WHERE[filter]', 'searchSql', 'countSql'],
  'lib/admin/outreach.ts': ['v2 ? RECORD_COLUMNS_V2 : RECORD_COLUMNS'],
  'lib/invoices.ts': ['currencyMatch'],
  'lib/web-leads.ts': ['filter'],
}

describe('sql-guard', () => {
  it('prohledává smysluplný počet souborů', () => {
    expect(FILES.length).toBeGreaterThan(300)
  })

  it('žádné .unsafe() — syrové SQL z řetězce nikde', () => {
    const found = [...FILES.map(({ file, sf }) => ({ file, source: sf.text })), ...SCRIPT_FILES]
      .flatMap(({ file, source }) =>
        source.split('\n').flatMap((line, i) => (/\.unsafe\s*\(/.test(line) && !/^\s*(\/\/|\*)/.test(line) ? [`${file}:${i + 1}  ${line.trim()}`] : [])),
      )
    expect(found, found.join('\n')).toEqual([])
  })

  it('sql() se nevolá jako obyčejná funkce s textem (jen jako tagovaná šablona)', () => {
    const found: string[] = []
    for (const { file, sf } of FILES) {
      const visit = (node: ts.Node) => {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          /^(sql|wsql|q)$/.test(node.expression.text) &&
          node.arguments[0] &&
          (ts.isStringLiteral(node.arguments[0]) || ts.isTemplateExpression(node.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(node.arguments[0]))
        ) {
          found.push(`${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`)
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
    expect(found, found.join('\n')).toEqual([])
  })

  it('do textu spouštěného dotazu jde jen kód, ne hodnota (nové místo = přečíst a zapsat do REVIEWED)', () => {
    const findings = executedSqlInterpolations()
    const unreviewed = findings.filter((f) => !(REVIEWED[f.file] ?? []).includes(f.expr))
    expect(
      unreviewed.map((f) => `${f.file}:${f.line}  \${${f.expr}}`),
      'Hodnotu předejte parametrem ($1 + params), nebo ověřte, že je složená jen z kódu, a zapište ji do REVIEWED s důvodem.',
    ).toEqual([])
  })

  it('REVIEWED neobsahuje mrtvé řádky (seznam se drží krátký a pravdivý)', () => {
    const findings = executedSqlInterpolations()
    const stale = Object.entries(REVIEWED).flatMap(([file, exprs]) =>
      exprs.filter((expr) => !findings.some((f) => f.file === file && f.expr === expr)).map((expr) => `${file}  ${expr}`),
    )
    expect(stale, 'Výraz už v kódu není — smažte ho z REVIEWED.').toEqual([])
  })

  it('vzor pro LIKE se neskládá ručně (`%${…}%`) — jen likeContains()', () => {
    const found: string[] = []
    for (const { file, sf } of FILES) {
      if (file === 'lib/security/sql.ts') continue
      const visit = (node: ts.Node) => {
        if (ts.isTemplateExpression(node)) {
          // Výraz přímo mezi `%` a `%` je hodnota pro LIKE; konstanta (značka ukázkových dat) smí.
          const literals = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)]
          node.templateSpans.forEach((span, i) => {
            const before = literals[i]!
            const after = literals[i + 1]!
            const expr = span.expression.getText(sf)
            if (before.endsWith('%') && (after.startsWith('%') || after === '') && !SAFE_TEXT[0]!.test(expr)) {
              found.push(`${file}:${sf.getLineAndCharacterOfPosition(span.expression.getStart(sf)).line + 1}  %\${${expr}}%`)
            }
          })
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
    expect(found, found.join('\n')).toEqual([])
  })

  it('skripty: do .query() s ${…} jen heslo role, které má ověřený tvar', () => {
    const found = SCRIPT_FILES.flatMap(({ file, source }) =>
      source.split('\n').flatMap((line, i) => {
        if (!/\.query\(\s*`[^`]*\$\{/.test(line)) return []
        if (/(ws|portal|admin|team)-create-role\.js$/.test(file) && /PASSWORD '\$\{password\}'/.test(line)) return []
        return [`${file}:${i + 1}  ${line.trim()}`]
      }),
    )
    expect(found, found.join('\n')).toEqual([])
    // Heslo do DDL hlídá tvar přímo ve skriptu.
    for (const name of ['ws-create-role.js', 'portal-create-role.js', 'admin-create-role.js', 'team-create-role.js']) {
      const source = SCRIPT_FILES.find((s) => s.file === `scripts/${name}`)?.source ?? ''
      expect(source, name).toMatch(/\[A-Za-z0-9_-\]\{43\}/)
    }
  })
})

describe('lib/security/sql', () => {
  it('escapeLike: %, _ a \\ jsou obyčejné znaky', () => {
    expect(escapeLike('100%')).toBe('100\\%')
    expect(escapeLike('a_b')).toBe('a\\_b')
    expect(escapeLike('c:\\cesta')).toBe('c:\\\\cesta')
    expect(escapeLike("O'Brien")).toBe("O'Brien")
  })

  it('likeContains a likePrefix obalí a ořízne', () => {
    expect(likeContains('Novák')).toBe('%Novák%')
    expect(likeContains('%_%')).toBe('%\\%\\_\\%%')
    expect(likePrefix('ab%')).toBe('ab\\%%')
    expect(likeContains('x'.repeat(500)).length).toBe(202)
  })

  it('pickAllowed nevrátí nic zděděného', () => {
    const allowed = { jmeno: 'name', email: 'email' }
    expect(pickAllowed(allowed, 'email', 'jmeno')).toBe('email')
    expect(pickAllowed(allowed, '__proto__', 'jmeno')).toBe('name')
    expect(pickAllowed(allowed, 'toString', 'jmeno')).toBe('name')
    expect(pickAllowed(allowed, ['email'], 'jmeno')).toBe('name')
    expect(() => pickAllowed(allowed, 'x', 'neni')).toThrow()
  })

  it('assertSqlIdentifier pustí jen bezpečný identifikátor', () => {
    expect(assertSqlIdentifier('ws_app')).toBe('ws_app')
    expect(() => assertSqlIdentifier('ws_app; DROP TABLE x')).toThrow()
    expect(() => assertSqlIdentifier('"x"')).toThrow()
    expect(() => assertSqlIdentifier('Role')).toThrow()
  })
})

describe('LIKE se zástupnými znaky v databázi', () => {
  it('hledání „%" nenajde všechno (PGlite)', async () => {
    const { PGlite } = await import('@electric-sql/pglite')
    const db = new PGlite()
    await db.exec(`CREATE TABLE t (name text); INSERT INTO t VALUES ('Novák'), ('100% spokojenost'), ('a_b'), ('axb');`)
    const count = async (p: string) => (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM t WHERE name ILIKE $1', [p])).rows[0]!.n
    expect(await count('%%%')).toBe(4) // bez escapování: všechno
    expect(await count(likeContains('%'))).toBe(1)
    expect(await count(likeContains('_'))).toBe(1)
    expect(await count(likeContains('novák'))).toBe(1)
    // Pokus o „útěk" z literálu je v parametru jen text.
    expect(await count(likeContains("' OR '1'='1"))).toBe(0)
    await db.close()
  })
})
