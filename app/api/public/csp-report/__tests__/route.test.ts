import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { CspViolation } from '@/lib/security/csp-report'

const recorded: CspViolation[][] = []
vi.mock('@/lib/admin/csp-reports', () => ({
  recordCspViolations: vi.fn(async (items: CspViolation[]) => {
    recorded.push(items)
    return items.length
  }),
}))

import { GET, POST } from '../route'

let ipCounter = 1
const nextIp = () => `203.0.113.${ipCounter++}`

function request(body: string, opts: { type?: string; ip?: string; length?: string } = {}): NextRequest {
  return new NextRequest('https://www.zakaziq.cz/api/public/csp-report', {
    method: 'POST',
    headers: {
      'content-type': opts.type ?? 'application/csp-report',
      'x-forwarded-for': opts.ip ?? nextIp(),
      ...(opts.length ? { 'content-length': opts.length } : {}),
    },
    body,
  })
}

const legacy = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    'csp-report': {
      'document-uri': 'https://www.zakaziq.cz/z/3f2a9c1e-8b7d-4e6f-9a0b-1c2d3e4f5a6b?token=tajne&email=a@b.cz',
      'effective-directive': 'script-src-elem',
      'violated-directive': "script-src-elem 'nonce-abc'",
      'blocked-uri': 'https://evil.example.com/x.js?user=jan.novak@example.cz',
      disposition: 'enforce',
      ...over,
    },
  })

beforeEach(() => {
  recorded.length = 0
})

describe('POST /api/public/csp-report', () => {
  it('report-uri: uloží jen direktivu, origin zdroje a cestu bez dotazu a id', async () => {
    const res = await POST(request(legacy()))
    expect(res.status).toBe(204)
    expect(recorded).toEqual([[{ directive: 'script-src-elem', source: 'https://evil.example.com', path: '/z/:id', disposition: 'enforce' }]])
    const stored = JSON.stringify(recorded)
    expect(stored).not.toContain('tajne')
    expect(stored).not.toContain('@')
  })

  it('report-to (Reporting API): pole hlášení, jiné typy se přeskočí', async () => {
    const body = JSON.stringify([
      { type: 'deprecation', body: { id: 'x' } },
      { type: 'csp-violation', body: { documentURL: 'https://www.zakaziq.cz/w/salon/kalendar', effectiveDirective: 'style-src-attr', blockedURL: 'inline', disposition: 'report' } },
      { type: 'csp-violation', body: { documentURL: 'https://www.zakaziq.cz/w/pozvanka/zw_a1b2c3d4e5f6', effectiveDirective: 'img-src', blockedURL: 'data:image/png;base64,AAAA' } },
    ])
    const res = await POST(request(body, { type: 'application/reports+json' }))
    expect(res.status).toBe(204)
    expect(recorded[0]).toEqual([
      { directive: 'style-src-attr', source: 'inline', path: '/w/salon/kalendar', disposition: 'report' },
      { directive: 'img-src', source: 'data', path: '/w/pozvanka/:id', disposition: 'enforce' },
    ])
  })

  it('hlášení z rozšíření prohlížeče se neukládá', async () => {
    const res = await POST(request(legacy({ 'blocked-uri': 'chrome-extension://abcdef/inject.js' })))
    expect(res.status).toBe(204)
    expect(recorded).toEqual([])
  })

  it('neplatný JSON → 400, nic se neuloží', async () => {
    expect((await POST(request('{"csp-report": '))).status).toBe(400)
    expect(recorded).toEqual([])
  })

  it('velké tělo → 413, i bez content-length', async () => {
    const big = JSON.stringify({ 'csp-report': { 'effective-directive': 'img-src', pad: 'x'.repeat(20_000) } })
    expect((await POST(request(big, { length: String(big.length) }))).status).toBe(413)
    expect((await POST(request(big))).status).toBe(413)
    expect(recorded).toEqual([])
  })

  it('limit na IP: 31. požadavek za minutu → 429', async () => {
    const ip = '198.51.100.7'
    const statuses: number[] = []
    for (let i = 0; i < 31; i++) statuses.push((await POST(request(legacy(), { ip }))).status)
    expect(statuses.slice(0, 30).every((s) => s === 204)).toBe(true)
    expect(statuses[30]).toBe(429)
    // Jiná IP limit nemá.
    expect((await POST(request(legacy()))).status).toBe(204)
  })

  it('výpadek databáze prohlížeči nevrací chybu', async () => {
    const { recordCspViolations } = await import('@/lib/admin/csp-reports')
    vi.mocked(recordCspViolations).mockRejectedValueOnce(Object.assign(new Error('x'), { code: '42P01' }))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await POST(request(legacy()))).status).toBe(204)
    spy.mockRestore()
  })

  it('GET → 405', async () => {
    expect(GET().status).toBe(405)
  })
})
