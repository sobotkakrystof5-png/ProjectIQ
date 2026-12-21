import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { splitStatements } = require('../../scripts/lib/split-sql.cjs') as {
  splitStatements: (raw: string) => string[]
}

describe('splitStatements (běhoun migrací)', () => {
  it('dělí podle středníku', () => {
    expect(splitStatements('SELECT 1;\nSELECT 2;')).toEqual(['SELECT 1', 'SELECT 2'])
  })

  it('nedělí středník v řetězci, komentáři ani v identifikátoru', () => {
    const sql = [
      "COMMENT ON TABLE t IS 'první; druhá ''věta''';",
      '-- komentář; se středníkem',
      'SELECT 1 /* blok; s ; středníky */ AS "a;b";',
      "SELECT E'zpětné \\' lomítko; dál';",
    ].join('\n')
    const out = splitStatements(sql)
    expect(out).toHaveLength(3)
    expect(out[0]).toBe("COMMENT ON TABLE t IS 'první; druhá ''věta'''")
    expect(out[1]).toContain('"a;b"')
    expect(out[2]).toBe("SELECT E'zpětné \\' lomítko; dál'")
  })

  it('drží tělo funkce v dolarových uvozovkách pohromadě', () => {
    const sql = `CREATE FUNCTION f() RETURNS int AS $fn$
BEGIN
  PERFORM 1; -- uvnitř
  RETURN $$x;y$$::text::int;
END $fn$ LANGUAGE plpgsql;
SELECT $1::int;`
    const out = splitStatements(sql)
    expect(out).toHaveLength(2)
    expect(out[0]).toContain('RETURN $$x;y$$')
    expect(out[1]).toBe('SELECT $1::int')
  })

  it('každá migrace v repu dá příkazy se sudým počtem apostrofů mimo dolarová těla', () => {
    const dir = join(process.cwd(), 'migrations')
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql'))) {
      for (const stmt of splitStatements(readFileSync(join(dir, file), 'utf8'))) {
        const bare = stmt.replace(/\$([A-Za-z_][A-Za-z0-9_]*)?\$[\s\S]*?\$\1\$/g, '')
        const quotes = (bare.replace(/E'(?:\\.|[^'\\])*'/g, '').match(/'/g) ?? []).length
        expect(quotes % 2, `${file}: ${stmt.slice(0, 80)}`).toBe(0)
      }
    }
  })
})
