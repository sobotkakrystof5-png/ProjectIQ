import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Upomínka (R-223): kdo ji smí spustit a co projde do odeslání. */

const sendMock = vi.fn()
const limitedMock = vi.fn()
let session: unknown = { email: 'admin@example.cz' }

vi.mock('@/lib/auth', () => ({ getAdminSession: async () => session }))
vi.mock('@/lib/api-auth', () => ({ getClientIp: () => '1.2.3.4' }))
vi.mock('@/lib/api-rate-limit', () => ({ isApiRateLimited: () => limitedMock(), recordApiRequest: async () => {} }))
vi.mock('@/lib/admin/invoice-reminders/overdue-store', () => ({ sendOverdueReminder: (...a: unknown[]) => sendMock(...a) }))

import { POST } from '../route'

const ID = '11111111-1111-4111-8111-111111111111'
const good = { to: 'klient@example.cz', subject: 'Upomínka\r\nBcc: x@example.cz', text: 'Text', level: 1 }
const call = (body: unknown, origin: string | null = 'https://admin.test', id = ID) =>
  POST(
    {
      url: `https://admin.test/api/invoices/${id}/upominka`,
      headers: new Headers(origin ? { origin } : {}),
      json: async () => body,
    } as unknown as Parameters<typeof POST>[0],
    { params: Promise.resolve({ id }) },
  )

beforeEach(() => {
  session = { email: 'admin@example.cz' }
  limitedMock.mockReset().mockResolvedValue(false)
  sendMock.mockReset().mockResolvedValue({ ok: true, number: '2026008', level: 1 })
})

describe('POST /api/invoices/[id]/upominka', () => {
  it('pošle a z předmětu odstraní odřádkování', async () => {
    expect((await call(good)).status).toBe(200)
    expect(sendMock).toHaveBeenCalledWith(ID, { ...good, subject: 'Upomínka Bcc: x@example.cz' })
  })

  it('odmítne cizího, cizí původ, špatné id, vadná data a příliš mnoho pokusů', async () => {
    expect((await call(good, 'https://zlo.test')).status).toBe(403)
    expect((await call(good, null)).status).toBe(403)
    expect((await call(good, undefined, 'abc')).status).toBe(404)
    expect((await call({ ...good, to: 'neni-email' })).status).toBe(400)
    expect((await call({ ...good, text: ' ' })).status).toBe(400)
    expect((await call({ ...good, level: 10 })).status).toBe(400)
    limitedMock.mockResolvedValue(true)
    expect((await call(good)).status).toBe(429)
    session = null
    expect((await call(good)).status).toBe(401)
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('předá chybu z odeslání', async () => {
    sendMock.mockResolvedValue({ ok: false, error: '1. upomínka už odešla.', status: 409 })
    const res = await call(good)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: '1. upomínka už odešla.' })
  })
})
