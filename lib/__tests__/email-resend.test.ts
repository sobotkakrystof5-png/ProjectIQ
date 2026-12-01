import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// R-116: pošta z lib/email.ts jde jen přes Resend z vizeon.cz. Gmail záloha odešla (R-171, J4).

import { sendInvoiceEmail, sendPlainEmail } from '@/lib/email'

describe('lib/email přes Resend (R-116)', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.stubEnv('VIZEON_RESEND_API_KEY', 're_test')
    fetchMock.mockReset().mockResolvedValue(new Response(JSON.stringify({ id: 'e_1' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('obyčejný e-mail odejde přes Resend z vizeon.cz', async () => {
    const ok = await sendPlainEmail({ to: 'klient@example.cz', subject: 'Ukázky', text: 'Dobrý den' })
    expect(ok).toBe(true)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.resend.com/emails')
    const body = JSON.parse(init.body)
    expect(body.from).toMatch(/@vizeon\.cz>$/)
    expect(body.to).toEqual(['klient@example.cz'])
    expect(body.text).toBe('Dobrý den')
  })

  it('faktura nese PDF jako base64 přílohu', async () => {
    await sendInvoiceEmail({ to: 'k@example.cz', subject: 'Faktura', text: 'Posílám', pdfs: [{ filename: 'f.pdf', content: Buffer.from('PDF') }] })
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.attachments).toEqual([{ filename: 'f.pdf', content: Buffer.from('PDF').toString('base64'), content_type: 'application/pdf' }])
  })

  it('uvozovky v textu se escapují, jméno odběratele nevloží atribut do odkazu (R-139)', async () => {
    await sendInvoiceEmail({
      to: 'k@example.cz',
      subject: 'Faktura',
      text: 'Pro: https://x.cz"onmouseover="alert(1) a <b>tučně</b>',
      pdfs: [{ filename: 'f.pdf', content: Buffer.from('PDF') }],
    })
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.html).not.toContain('"onmouseover=')
    expect(body.html).toContain('&quot;onmouseover=')
    expect(body.html).not.toContain('<b>')
  })

  it('chyba Resendu vrátí false', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'nope' }), { status: 403 }))
    expect(await sendPlainEmail({ to: 'k@example.cz', subject: 'A', text: 'B' })).toBe(false)
  })

  it('bez klíče nic neodejde a vrátí false (žádná záloha přes Gmail)', async () => {
    vi.stubEnv('VIZEON_RESEND_API_KEY', '')
    expect(await sendPlainEmail({ to: 'k@example.cz', subject: 'A', text: 'B' })).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
