import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../../..')
const ROUTE = 'app/api/interni/chromium/route.ts'

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'app', 'lib', 'components'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__') && fs.existsSync(path.join(ROOT, f)))
const using = (pattern: RegExp) => files.filter((f) => pattern.test(fs.readFileSync(path.join(ROOT, f), 'utf8')))

// 70 MB Chromia se jednou dostalo do všech stránek přes sdílený import a studený
// start trval 1,7 s. Smí ho importovat jen jedna routa a ta musí mít vlastní
// `maxDuration`, jinak ji Vercel sloučí s ostatními (DECISIONS #122).
describe('Chromium jen v jedné funkci', () => {
  it('@sparticuz/chromium importuje jen interní routa', () => {
    expect(using(/import\(\s*'@sparticuz\/chromium'|from '@sparticuz\/chromium'/)).toEqual([ROUTE])
  })

  it('žádná jiná routa nemá stejné maxDuration', () => {
    expect(using(/export const maxDuration = 90\b/)).toEqual([ROUTE])
  })
})
