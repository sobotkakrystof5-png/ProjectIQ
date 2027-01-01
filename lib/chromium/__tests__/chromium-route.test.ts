import fs from 'node:fs'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Celá cesta jako na Vercelu: volající → `callChromium` → routa → prohlížeč.
// Jen balíček pro Linux nahrazuje Chrome z počítače.
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
vi.mock('server-only', () => ({}))
vi.mock('@sparticuz/chromium', () => ({ default: { args: [], executablePath: async () => CHROME } }))

const { POST } = await import('@/app/api/interni/chromium/route')
const { renderPdf } = await import('@/lib/invoice-pdf/render')
const { takeSnapshots } = await import('@/lib/project-media/snapshot')

const SECRET = 'test-cron-secret-0123456789'
const request = (body: string, auth?: string) =>
  new NextRequest('https://www.zakaziq.cz/api/interni/chromium', { method: 'POST', body, headers: auth ? { authorization: auth } : {} })

let called: string[] = []
beforeEach(() => {
  called = []
  vi.stubEnv('CRON_SECRET', SECRET)
  vi.stubEnv('VERCEL', '1')
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://www.zakaziq.cz')
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    called.push(url)
    return POST(new NextRequest(url, { method: 'POST', body: init.body as string, headers: init.headers }))
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('interní routa s Chromiem', () => {
  it('bez klíče nebo se špatným klíčem nic neudělá', async () => {
    const job = JSON.stringify({ kind: 'pdf', html: '<p>x</p>' })
    expect((await POST(request(job))).status).toBe(401)
    expect((await POST(request(job, 'Bearer spatny'))).status).toBe(401)
  })

  it('neznámou práci odmítne', async () => {
    expect((await POST(request('{"kind":"shell"}', `Bearer ${SECRET}`))).status).toBe(400)
    expect((await POST(request('neni json', `Bearer ${SECRET}`))).status).toBe(400)
  })

  it('soukromou adresu nevyfotí a volající dostane tutéž chybu jako dřív', async () => {
    await expect(takeSnapshots('https://127.0.0.1/')).rejects.toMatchObject({ name: 'SnapshotError' })
    expect(called).toEqual(['https://www.zakaziq.cz/api/interni/chromium'])
  })

  it.skipIf(!fs.existsSync(CHROME))('vytiskne PDF přes hlavní doménu', async () => {
    const pdf = await renderPdf('<!doctype html><title>Faktura</title><h1>Příliš žluťoučký kůň</h1>')
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.length).toBeGreaterThan(1000)
    expect(called).toEqual(['https://www.zakaziq.cz/api/interni/chromium'])
  })
})
