import { readdirSync, readFileSync, statSync } from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'

/**
 * Hlídací test nad zdrojákem (R-177, SC05): schůzka s Google Meet vzniká,
 * posouvá se a ruší jen ve službě `lib/admin/meetings/`. Dřív ji zakládalo
 * šest cest (kalendář, Hovory, okno e-mailu, AI asistent, konzultace,
 * převod události) a každá trochu jinak; staré cesty jsou smazané a tenhle
 * test hlídá, aby se nevrátily.
 *
 * - `createMeetEvent`, `moveGoogleEvent` a `deleteGoogleEvent` se volají jen
 *   ve `lib/admin/meetings/` a `lib/admin/google/` (typy smí kdokoli), schůzky
 *   týmu jen v `lib/team/meetings.ts` (TM08).
 * - Žádné `DELETE FROM client_leads` vázané na schůzku: zrušení schůzky
 *   kontakt v Hovorech nemaže (D-S6), smí jen služba při „Zpět" po založení.
 */

const ROOT = process.cwd()
const SCAN = ['app', 'lib', 'components']
// `lib/team/meetings.ts`: schůzky lidí z týmu z jejich vlastního Google účtu
// (R-214, TM08) mají svou jedinou službu; Kryštofovy schůzky se jí netýkají.
const ALLOWED_DIRS = ['lib/admin/meetings/', 'lib/admin/google/', 'lib/team/meetings.ts']
const GOOGLE_CALLS = /\b(createMeetEvent|moveGoogleEvent|deleteGoogleEvent)\b/

const LEAD_DELETE = /DELETE\s+FROM\s+client_leads/i
const EVENT_DELETE = /DELETE\s+FROM\s+calendar_events/i
/** Mazání události musí schůzku s Meetem i konzultaci výslovně vynechat. */
const NOT_MEETING = /'meet_url'\)\s+IS\s+NULL[\s\S]*'consultation_slot_id'\)\s+IS\s+NULL|'consultation_slot_id'\)\s+IS\s+NULL[\s\S]*'meet_url'\)\s+IS\s+NULL/i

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

const files = SCAN.flatMap((e) => walk(e)).map((f) => ({
  rel: f.split(path.sep).join('/'),
  source: readFileSync(path.join(ROOT, f), 'utf8'),
}))

/** Řádky bez komentářů a bez importu jen typů. */
function codeLines(source: string): { line: number; text: string }[] {
  return source
    .split('\n')
    .map((text, i) => ({ line: i + 1, text }))
    .filter(({ text }) => {
      const t = text.trim()
      return !t.startsWith('//') && !t.startsWith('*') && !t.startsWith('/*') && !/^import\s+type\b/.test(t)
    })
}

describe('schůzky jen přes službu', () => {
  it('Google Meet zakládá, posouvá a maže jen složka schůzek a Google', () => {
    const bad = files
      .filter((f) => !ALLOWED_DIRS.some((d) => f.rel.startsWith(d)))
      .flatMap((f) =>
        codeLines(f.source)
          // `typeof createMeetEvent` u podstrčených závislostí v testech je jen typ.
          .filter(({ text }) => GOOGLE_CALLS.test(text) && !/typeof\s+(createMeetEvent|moveGoogleEvent|deleteGoogleEvent)/.test(text))
          .map(({ line }) => `${f.rel}:${line}`),
      )
    expect(bad, 'Schůzku zakládejte, posouvejte a rušte přes `@/lib/admin/meetings` (R-177).').toEqual([])
  })

  it('stará služba schůzek z Hovorů neexistuje', () => {
    expect(files.some((f) => f.rel === 'lib/admin/lead-meeting.ts')).toBe(false)
    const legacy = files.find((f) => f.rel === 'lib/admin/meetings/legacy.ts')
    expect(legacy?.source).not.toMatch(/\bcreateMeetEvent\b/)
    expect(legacy?.source).not.toMatch(/scheduleCalendarMeeting|convertEventToMeeting|scheduleOutreachMeeting/)
  })

  it('mimo službu se kontakt v Hovorech se schůzkou nemaže', () => {
    // Událost a kontakt se smí mazat spolu (R-010) jen u obyčejné události:
    // příkaz musí schůzku s Meetem i konzultaci vynechat podmínkou.
    const bad: string[] = []
    for (const f of files) {
      if (f.rel.startsWith('lib/admin/meetings/')) continue
      const re = new RegExp(LEAD_DELETE.source, 'gi')
      let m: RegExpExecArray | null
      while ((m = re.exec(f.source))) {
        const start = f.source.lastIndexOf('`', m.index)
        const end = f.source.indexOf('`', m.index)
        const statement = f.source.slice(start, end)
        if (EVENT_DELETE.test(statement) && !NOT_MEETING.test(statement)) {
          bad.push(`${f.rel}:${f.source.slice(0, m.index).split('\n').length}`)
        }
      }
    }
    expect(bad, 'Zrušení schůzky nechá kontakt v Hovorech (D-S6); maže ho jen služba při „Zpět".').toEqual([])
  })
})
