import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// Potvrzený odběratel z vizeon.cz (R-215). Zápis do databáze testuje lib/__tests__/newsletter.test.ts.

const afterCallbacks: (() => unknown)[] = []
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (cb: () => unknown) => void afterCallbacks.push(cb),
}))
vi.mock('@/lib/api-rate-limit', () => ({ isApiRateLimited: vi.fn(async () => false), recordApiRequest: vi.fn(async () => {}) }))
vi.mock('@/lib/notifications', () => ({ createNotification: vi.fn(async () => {}) }))
vi.mock('@/lib/email', () => ({ sendBrandedEmail: vi.fn(async () => ({})) }))
vi.mock('@/lib/admin/newsletter/store', () => ({
  isNewsletterReady: vi.fn(async () => true),
  saveSubscriber: vi.fn(async () => ({ state: 'new', callNew: true })),
}))

vi.mock('@/lib/admin/newsletter/sync', () => ({ pushSoon: vi.fn(async () => {}) }))

import { POST } from '../route'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { createNotification } from '@/lib/notifications'
import { sendBrandedEmail } from '@/lib/email'
import { isNewsletterReady, saveSubscriber } from '@/lib/admin/newsletter/store'
import { pushSoon } from '@/lib/admin/newsletter/sync'

const SECRET = 'newsletter-test-secret-0123456789abcdef'
const HEADER = 'x-vizeon-newsletter-signature'

const payload = (over: Record<string, unknown> = {}) => ({
  email: 'Jana@Salon.cz',
  website: 'https://salon.cz',
  source: 'homepage',
  callPromised: true,
  consentVersion: '2026-12-24',
  consentText: 'Souhlasím se zasíláním newsletteru.',
  requestedAt: '2026-12-20T10:00:00.000Z',
  confirmedAt: '2026-12-20T10:05:00.000Z',
  ...over,
})
const request = (body: unknown, headers: Record<string, string> = { [HEADER]: SECRET }) =>
  new NextRequest('http://localhost/api/public/vizeon-newsletter', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

describe('POST /api/public/vizeon-newsletter', () => {
  beforeEach(() => {
    process.env.VIZEON_NEWSLETTER_SECRET = SECRET
    process.env.VIZEON_LEAD_WEBHOOK_SECRET = 'vizeon-lead-secret-0123456789abcdef'
    process.env.ADMIN_EMAIL = 'admin@example.cz'
    afterCallbacks.length = 0
    vi.clearAllMocks()
    vi.mocked(isApiRateLimited).mockResolvedValue(false)
    vi.mocked(isNewsletterReady).mockResolvedValue(true)
    vi.mocked(saveSubscriber).mockResolvedValue({ state: 'new', callNew: true })
  })

  it('zapíše odběratele a odpoví tak, jak web čeká', async () => {
    const res = await POST(request(payload()))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(saveSubscriber).toHaveBeenCalledWith(expect.objectContaining({ email: 'jana@salon.cz', callPromised: true }))
  })

  it('upozornění jdou až po odpovědi: zvonek bez e-mailu člověka, e-mail jen u slíbeného hovoru', async () => {
    await POST(request(payload()))
    expect(createNotification).not.toHaveBeenCalled()
    await afterCallbacks[0]()
    expect(createNotification).toHaveBeenCalledWith(expect.objectContaining({ type: 'newsletter_subscriber', link: '/dashboard/newsletter?pohled=hovor' }))
    expect(JSON.stringify(vi.mocked(createNotification).mock.calls)).not.toContain('salon.cz')
    expect(sendBrandedEmail).toHaveBeenCalledTimes(1)
    expect(pushSoon).toHaveBeenCalledTimes(1)

    vi.mocked(saveSubscriber).mockResolvedValue({ state: 'new', callNew: false })
    await POST(request(payload({ callPromised: false })))
    await afterCallbacks[1]()
    expect(createNotification).toHaveBeenCalledTimes(2)
    expect(sendBrandedEmail).toHaveBeenCalledTimes(1)
  })

  it('opakovaný požadavek se znovu nehlásí a chyba e-mailu nic neshodí', async () => {
    vi.mocked(saveSubscriber).mockResolvedValueOnce({ state: 'known', callNew: false })
    await POST(request(payload()))
    await afterCallbacks[0]()
    expect(createNotification).not.toHaveBeenCalled()

    vi.mocked(sendBrandedEmail).mockRejectedValueOnce(new Error('resend'))
    await POST(request(payload()))
    await expect(Promise.resolve(afterCallbacks[1]())).resolves.toBeDefined()
  })

  it('bez klíče, s klíčem na poptávky nebo bez nastavené proměnné 401', async () => {
    expect((await POST(request(payload(), {}))).status).toBe(401)
    expect((await POST(request(payload(), { [HEADER]: process.env.VIZEON_LEAD_WEBHOOK_SECRET! }))).status).toBe(401)
    delete process.env.VIZEON_NEWSLETTER_SECRET
    expect((await POST(request(payload()))).status).toBe(401)
    expect(saveSubscriber).not.toHaveBeenCalled()
  })

  it('limit platí i pro špatný klíč a IP návštěvníka se bere jen s platným', async () => {
    const visitor = { 'x-visitor-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' }
    await POST(request(payload(), { [HEADER]: SECRET, ...visitor }))
    expect(recordApiRequest).toHaveBeenLastCalledWith('vizeon_newsletter', '203.0.113.7')
    await POST(request(payload(), { [HEADER]: 'spatne', ...visitor }))
    expect(recordApiRequest).not.toHaveBeenLastCalledWith('vizeon_newsletter', '203.0.113.7')
    vi.mocked(isApiRateLimited).mockResolvedValue(true)
    expect((await POST(request(payload(), { [HEADER]: 'spatne' }))).status).toBe(429)
  })

  it('špatná data 400, velké tělo 413', async () => {
    expect((await POST(request('{"email":'))).status).toBe(400)
    for (const bad of [
      { email: 'neni-email' }, { source: 'Homepage <b>' }, { callPromised: 'ano' }, { consentText: '' },
      { confirmedAt: '2026-12-20T09:00:00.000Z' }, { confirmedAt: '2999-01-01T00:00:00.000Z' }, { requestedAt: 'včera' },
    ]) {
      expect((await POST(request(payload(bad)))).status, JSON.stringify(bad)).toBe(400)
    }
    expect((await POST(request(payload({ consentText: 'x'.repeat(20_000) })))).status).toBe(413)
    expect(saveSubscriber).not.toHaveBeenCalled()
  })

  it('bez migrace 503 a při chybě databáze 500, web pak pošle e-mail', async () => {
    vi.mocked(isNewsletterReady).mockResolvedValueOnce(false)
    expect((await POST(request(payload()))).status).toBe(503)
    vi.mocked(saveSubscriber).mockRejectedValueOnce(Object.assign(new Error('db'), { code: '08006' }))
    const res = await POST(request(payload()))
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('08006')
    expect(afterCallbacks).toHaveLength(0)
  })
})
