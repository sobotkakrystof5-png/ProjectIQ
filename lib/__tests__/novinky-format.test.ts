import { execFileSync, spawnSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hasSkipMarker, isNewsFileName, parseNovinka, touchedAudiences } from '@/lib/novinky/format'
import { NEWS_LIMITS } from '@/lib/ws/news-format'

// Formát souboru novinky a git hook commit-msg (R-195).

const ok = (head: string, body = 'Text pro klienty.') => `---\n${head}\n---\n${body}\n`

describe('parseNovinka', () => {
  it('přečte hlavičku i text, štítek a publikum bez ohledu na diakritiku', () => {
    const r = parseNovinka('2026-12-12-nova-vec.md', ok('pro: Klient\nstitek: Vylepšení\nnadpis: "Rychlejší Přehled"\nodkaz: https://www.zakaziq.cz/x', 'První.\n\n\n\nDruhá.  '))
    expect(r).toEqual({
      ok: true,
      news: { key: '2026-12-12-nova-vec', audience: 'klient', tag: 'improvement', title: 'Rychlejší Přehled', body: 'První.\n\nDruhá.', link: 'https://www.zakaziq.cz/x' },
    })
    expect(parseNovinka('2026-12-12-a.md', ok('pro: workspace\nstitek: oprava\nnadpis: X'))).toMatchObject({ ok: true, news: { tag: 'fix', link: null } })
    expect(parseNovinka('2026-12-12-a.md', '﻿---\r\npro: workspace\r\nstitek: nove\r\nnadpis: X\r\n---\r\nY\r\n')).toMatchObject({ ok: true, news: { tag: 'new', body: 'Y' } })
  })

  it('odmítne špatný název, datum, hlavičku a délky s českou hláškou', () => {
    const err = (name: string, text: string) => {
      const r = parseNovinka(name, text)
      return r.ok ? null : r.error
    }
    const head = 'pro: workspace\nstitek: nove\nnadpis: X'
    expect(err('novinka.md', ok(head))).toContain('RRRR-MM-DD')
    expect(err('2026-12-12-Velka.md', ok(head))).toContain('malá písmena')
    expect(err('2026-02-30-a.md', ok(head))).toContain('neexistuje')
    expect(err('2026-12-12-a.md', 'pro: workspace')).toContain('začínat')
    expect(err('2026-12-12-a.md', '---\npro: workspace\n')).toContain('konec')
    expect(err('2026-12-12-a.md', ok('pro: workspace\nstitek: nove'))).toContain('nadpis')
    expect(err('2026-12-12-a.md', ok('pro: vsichni\nstitek: nove\nnadpis: X'))).toContain('workspace, klient, nebo tym')
    expect(err('2026-12-12-a.md', ok('pro: workspace\nstitek: super\nnadpis: X'))).toContain('nove, vylepseni')
    expect(err('2026-12-12-a.md', ok(`${head}\nautor: AI`))).toContain('neznámý klíč')
    expect(err('2026-12-12-a.md', ok(`${head}\nnadpis: Y`))).toContain('dvakrát')
    expect(err('2026-12-12-a.md', ok(`${head}\nodkaz: http://x.cz`))).toContain('https://')
    expect(err('2026-12-12-a.md', ok(head, ''))).toContain('chybí text')
    expect(err('2026-12-12-a.md', ok(`pro: workspace\nstitek: nove\nnadpis: ${'a'.repeat(NEWS_LIMITS.title + 1)}`))).toContain(`nejvýš ${NEWS_LIMITS.title}`)
    expect(err('2026-12-12-a.md', ok(head, 'b'.repeat(NEWS_LIMITS.body + 1)))).toContain(`nejvýš ${NEWS_LIMITS.body}`)
  })

  it('soubory novinek v repozitáři jdou přečíst', () => {
    const dir = path.resolve(__dirname, '../../novinky')
    const names = fs.readdirSync(dir).filter(isNewsFileName)
    for (const name of names) {
      const r = parseNovinka(name, fs.readFileSync(path.join(dir, name), 'utf8'))
      expect(r.ok ? null : r.error).toBeNull()
    }
    expect(isNewsFileName('NAVOD.md')).toBe(false)
  })
})

describe('které změny potřebují novinku', () => {
  it('Workspace a klientský prostor ano; admin, testy a dokumentace ne', () => {
    expect(
      touchedAudiences([
        'app/w/[business]/page.tsx',
        'components/ws/app/news-entry.tsx',
        'lib/ws/email/inbox.ts',
        'lib/ws/admin/news.ts',
        'lib/ws/__tests__/ws-admin.test.ts',
        'app/r/[slug]/page.tsx',
        'app/api/public/v1/requests/route.ts',
        'app/klient/page.tsx',
        'lib/portal/product-news.ts',
        'components/portal/dashboard.tsx',
        'app/dashboard/novinky/page.tsx',
        'components/admin/cold/call-mode.tsx',
        'lib/admin/today.ts',
        'docs/workspace/PLAN.md',
        'novinky/2026-12-12-a.md',
      ]),
    ).toEqual({
      workspace: ['app/w/[business]/page.tsx', 'components/ws/app/news-entry.tsx', 'lib/ws/email/inbox.ts', 'app/r/[slug]/page.tsx', 'app/api/public/v1/requests/route.ts'],
      klient: ['app/klient/page.tsx', 'lib/portal/product-news.ts', 'components/portal/dashboard.tsx'],
      // Tým je interní, novinku hook nevynucuje (R-214, TM09).
      tym: [],
    })
  })

  it('značka [bez novinky] platí ve zprávě, ne v komentářích gitu', () => {
    expect(hasSkipMarker('ws/kalendar: rychlejší dotaz\n\n[Bez novinky]')).toBe(true)
    expect(hasSkipMarker('ws/kalendar: oprava\n# [bez novinky] tohle je komentář gitu')).toBe(false)
  })
})

describe('git hook commit-msg', () => {
  const SCRIPT = path.resolve(__dirname, '../../scripts/novinky-check.mjs')
  let repo: string
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true })
    fs.writeFileSync(path.join(repo, rel), text)
  }
  const check = (message: string) => {
    write('.git/MSG', message)
    const r = spawnSync(process.execPath, ['--no-warnings', SCRIPT, '--commit-msg', path.join(repo, '.git/MSG')], { cwd: repo, encoding: 'utf8' })
    return { code: r.status, err: r.stderr }
  }

  beforeAll(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'novinky-hook-'))
    git('init', '-q')
  })
  afterAll(() => fs.rmSync(repo, { recursive: true, force: true }))

  it('admin a testy projdou bez novinky', () => {
    write('app/dashboard/page.tsx', 'x')
    write('lib/ws/__tests__/a.test.ts', 'x')
    git('add', '-A')
    expect(check('feat: admin').code).toBe(0)
  })

  it('změna Workspace bez novinky commit zastaví s návodem', () => {
    write('components/ws/app/a.tsx', 'x')
    git('add', '-A')
    const r = check('ws/kalendar: nový den')
    expect(r.code).toBe(1)
    expect(r.err).toContain('Mění se Workspace (components/ws/app/a.tsx)')
    expect(r.err).toContain('pro: workspace')
    expect(r.err).toContain('[bez novinky]')
  })

  it('projde s [bez novinky] nebo s novinkou pro správné publikum', () => {
    expect(check('ws/kalendar: refaktor\n\n[bez novinky]').code).toBe(0)
    write('novinky/2026-12-12-a.md', ok('pro: klient\nstitek: nove\nnadpis: X'))
    git('add', '-A')
    expect(check('ws/kalendar: nový den').code).toBe(1)
    write('novinky/2026-12-12-b.md', ok('pro: workspace\nstitek: nove\nnadpis: Nový den v kalendáři'))
    git('add', '-A')
    expect(check('ws/kalendar: nový den').code).toBe(0)
  })

  it('vadná novinka zastaví commit i se značkou', () => {
    write('novinky/2026-12-12-c.md', ok('pro: workspace\nstitek: nove'))
    git('add', '-A')
    const r = check('docs: x\n\n[bez novinky]')
    expect(r.code).toBe(1)
    expect(r.err).toContain('chybí nadpis')
  })
})
