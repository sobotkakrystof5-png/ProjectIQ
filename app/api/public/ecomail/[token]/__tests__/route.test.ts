import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// Oznámení z Ecomailu (R-217): jen zvonek, obsah se nečte. Synchronizaci testuje lib/__tests__/newsletter-ecomail.test.ts.

const afterCallbacks: (() => unknown)[] = []
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (cb: () => unknown) => void afterCallbacks.push(cb),
}))
vi.mock('@/lib/api-rate-limit', () => ({ isApiRateLimited: vi.fn(async () => false), recordApiRequest: vi.fn(async () => {}) }))
vi.mock('@/lib/admin/newsletter/store', () => ({ isNewsletterReady: vi.fn(async () => true) }))
vi.mock('@/lib/admin/newsletter/sync', () => ({ noteHook: vi.fn(async () => {}), syncNewsletter: vi.fn(async () => ({ ran: false, reason: 'busy' })) }))

import { POST } from '../route'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { ecomailHookToken } from '@/lib/admin/newsletter/ecomail'
import { noteHook, syncNewsletter } from '@/lib/admin/newsletter/sync'

const call = (token: string, body = '[]') => {
  const req = new NextRequest(`https://www.zakaziq.cz/api/public/ecomail/${token}`, { method: 'POST', body })
  return { req, res: POST(req, { params: Promise.resolve({ token }) }) }
}

describe('POST /api/public/ecomail/[token]', () => {
  beforeEach(() => {
    process.env.ECOMAIL_API_KEY = 'ecomail-test-key'
    afterCallbacks.length = 0
    vi.clearAllMocks()
    vi.mocked(isApiRateLimited).mockResolvedValue(false)
  })

  it('správná adresa jen zazvoní, tělo s IP adresou čtenáře se nečte', async () => {
    const { req, res } = call(ecomailHookToken()!, JSON.stringify([{ msys: { message_event: { type: 'open', rcpt_to: 'jana@salon.cz', ip_address: '1.2.3.4' } } }]))
    expect((await res).status).toBe(200)
    expect(req.bodyUsed).toBe(false)
    expect(noteHook).toHaveBeenCalledTimes(1)
    expect(syncNewsletter).not.toHaveBeenCalled()
    await afterCallbacks[0]()
    expect(syncNewsletter).toHaveBeenCalledTimes(1)
    expect(recordApiRequest).not.toHaveBeenCalled()
  })

  it('špatná adresa 401 s limitem, bez klíče 503', async () => {
    expect((await call('x'.repeat(64)).res).status).toBe(401)
    expect((await call('kratke').res).status).toBe(401)
    expect(recordApiRequest).toHaveBeenCalledTimes(2)
    vi.mocked(isApiRateLimited).mockResolvedValue(true)
    expect((await call('kratke').res).status).toBe(429)
    delete process.env.ECOMAIL_API_KEY
    expect((await call('cokoli').res).status).toBe(503)
    expect(noteHook).not.toHaveBeenCalled()
  })

  it('výpadek databáze = 500, Ecomail to zkusí znovu', async () => {
    vi.mocked(noteHook).mockRejectedValueOnce(new Error('db'))
    expect((await call(ecomailHookToken()!).res).status).toBe(500)
    expect(afterCallbacks).toHaveLength(0)
  })
})
