import { readdirSync, readFileSync, statSync } from 'fs'
import path from 'path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * Hlídací test nad zdrojákem (plán Z6, audit K1): `after()` nesmí čekat na
 * „Zpět" (`setTimeout`, `sleep`, pomocná funkce, která uspí), pokud záměr
 * není předem zapsaný v databázi. Jinak zpráva neodejde nikdy, když funkce
 * skončí dřív než odklad — a nikdo se to nedozví.
 *
 * Správná cesta je `deferAfterUndo` z `lib/admin/deferred-jobs.ts`: zapíše
 * záměr do `admin_deferred` a doručí ho `after()` nebo minutový spouštěč.
 * Výjimka = řádek v `ALLOWED` s důvodem, proč záměr v databázi už je.
 */

const ROOT = process.cwd()
const SCAN = ['app', 'lib', 'components']

/** Co v `after()` znamená čekání. */
const SLEEPS = /\bsetTimeout\s*\(|\bsleep\s*\(|\bdeliverAfterDelay\s*\(|\bprepareProjectDoneDraftLater\s*\(/

const ALLOWED: Record<string, string> = {
  // Fronta sama: záměr je zapsaný před `after()`; čekání bez fronty jen bez migrace 158.
  'lib/admin/deferred-jobs.ts': 'fronta admin_deferred',
  // Pozvánka na schůzku: záměr je `calendar_events.invite_status = pending`
  // s `invite_send_after`, doručí ho `sendOverdueInvites` každou minutu (R-114, R-137).
  'app/meeting-actions.ts': 'calendar_events.invite_status',
  // Shrnutí schůzky: `meeting_summaries.status = sending` se `send_at`,
  // doručí ho `flushDueSummaries` každou minutu (KP21, R-170).
  'app/client-summary-actions.ts': 'meeting_summaries.send_at',
  'app/meeting-summary-actions.ts': 'meeting_summaries.send_at',
}

function walk(entry: string, out: string[] = []): string[] {
  const full = path.join(ROOT, entry)
  if (statSync(full).isFile()) return /\.(ts|tsx)$/.test(entry) ? [...out, entry] : out
  for (const child of readdirSync(full, { withFileTypes: true })) {
    if (child.name === 'node_modules' || child.name === '__tests__' || child.name.startsWith('.')) continue
    const rel = path.join(entry, child.name)
    if (child.isDirectory()) walk(rel, out)
    else if (/\.(ts|tsx)$/.test(child.name) && !/\.test\.tsx?$/.test(child.name)) out.push(rel)
  }
  return out
}

type Finding = { file: string; line: number }

function sleepingAfters(): Finding[] {
  const out: Finding[] = []
  for (const file of SCAN.flatMap((e) => walk(e))) {
    const rel = file.split(path.sep).join('/')
    const source = readFileSync(path.join(ROOT, file), 'utf8')
    if (!source.includes('after(')) continue
    const sf = ts.createSourceFile(rel, source, ts.ScriptTarget.Latest, true, rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'after' &&
        node.arguments.some((a) => SLEEPS.test(a.getText(sf)))
      ) {
        out.push({ file: rel, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 })
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return out
}

describe('odklad kvůli „Zpět"', () => {
  const findings = sleepingAfters()

  it('`after()` nečeká, dokud záměr není zapsaný v databázi', () => {
    const bad = findings.filter((f) => !ALLOWED[f.file]).map((f) => `${f.file}:${f.line}`)
    expect(
      bad,
      'Zapište záměr přes `deferAfterUndo` (lib/admin/deferred-jobs.ts), nebo do ALLOWED s důvodem, kde už záměr v databázi je.',
    ).toEqual([])
  })

  it('výjimky nejsou zastaralé', () => {
    const used = new Set(findings.map((f) => f.file))
    expect(Object.keys(ALLOWED).filter((f) => !used.has(f))).toEqual([])
  })

  it('stará pomocná funkce s čekáním v paměti už neexistuje', () => {
    const src = readFileSync(path.join(ROOT, 'lib/admin/invoice-drafts.ts'), 'utf8')
    expect(src).not.toMatch(/prepareProjectDoneDraftLater/)
  })
})
