import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Odeslání vystavené faktury klientovi (AD12).
 *
 * Route sahá ven (pošta) a vyrábí PDF, takže se hlídá hlavně to, kdo ji smí
 * spustit: přihlášení, shodný `Origin` (server actions to mají vestavěné,
 * route handler ne) a strop na počet odeslání. A pak to, co nesmí odejít:
 * stornovaný doklad a archiv cizích PDF.
 */

const loadIssuedMock = vi.fn()
const renderMock = vi.fn()
const sendMock = vi.fn()
const sqlMock = vi.fn()
const limitedMock = vi.fn()
let session: unknown = { email: 'admin@example.cz' }

vi.mock('@/lib/auth', () => ({ getAdminSession: async () => session }))
vi.mock('@/lib/db', () => ({ sql: (...args: unknown[]) => sqlMock(...args) }))
vi.mock('@/lib/admin/invoice-issue', () => ({ loadIssuedInvoiceForPdf: (...a: unknown[]) => loadIssuedMock(...a) }))
vi.mock('@/lib/invoice-pdf/render', () => ({ renderInvoicePdf: (...a: unknown[]) => renderMock(...a) }))
vi.mock('@/lib/email', () => ({ sendInvoiceEmail: (...a: unknown[]) => sendMock(...a) }))
// Text e-mailu je šablona z Údajů dodavatele (R-139); tady se jen podstrčí.
const templateMock = vi.fn()
vi.mock('@/lib/admin/invoice-email-settings', () => ({ loadInvoiceEmailTemplate: (...a: unknown[]) => templateMock(...a) }))
// Předávací dokument (AD16) — přikládá se jen na zaškrtnutí.
const handoverMock = vi.fn()
const handoverRenderMock = vi.fn()
const adminDbMock = vi.fn()
vi.mock('@/lib/admin/handover', () => ({ loadHandoverForPdf: (...a: unknown[]) => handoverMock(...a) }))
vi.mock('@/lib/invoice-pdf/handover', () => ({ renderHandoverPdf: (...a: unknown[]) => handoverRenderMock(...a) }))
vi.mock('@/lib/admin/db', () => ({ adminDb: (...a: unknown[]) => adminDbMock(...a) }))
vi.mock('@/lib/api-auth', () => ({ getClientIp: () => '1.2.3.4' }))
vi.mock('@/lib/api-rate-limit', () => ({
  isApiRateLimited: (...a: unknown[]) => limitedMock(...a),
  recordApiRequest: async () => {},
}))

import { DEFAULT_INVOICE_EMAIL_TEMPLATE } from '@/lib/admin/invoice-email-template'
import { POST } from '../route'

const ID = '11111111-1111-4111-8111-111111111111'
const params = Promise.resolve({ id: ID })

const invoice = {
  invoice: {
    number: '2026001',
    issuer: { name: 'Kryštof Sobotka' },
    counterparty: { name: 'Jan Novák' },
    amount: 12500,
    currency: 'CZK',
    dueOn: '2026-11-26',
    cancelled: false,
  },
  filename: 'faktura-2026001.pdf',
}

const request = (body: unknown, origin: string | null = 'https://admin.test') =>
  ({
    url: 'https://admin.test/api/invoices/' + ID + '/email',
    headers: new Headers(origin ? { origin } : {}),
    json: async () => body,
  }) as unknown as Parameters<typeof POST>[0]

beforeEach(() => {
  session = { email: 'admin@example.cz' }
  loadIssuedMock.mockReset().mockResolvedValue(invoice)
  renderMock.mockReset().mockResolvedValue(Buffer.from('%PDF-1.4 test'))
  sendMock.mockReset().mockResolvedValue({ ok: true, id: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c" })
  templateMock.mockReset().mockResolvedValue({ template: { ...DEFAULT_INVOICE_EMAIL_TEMPLATE }, custom: false })
  sqlMock.mockReset().mockResolvedValue([])
  limitedMock.mockReset().mockResolvedValue(false)
  adminDbMock.mockReset().mockResolvedValue([{ project_id: '22222222-2222-4222-8222-222222222222' }])
  handoverMock.mockReset().mockResolvedValue({
    doc: { summary: 'Hotovo.', items: [], access: [], maintenance: { included: [], excluded: [] }, note: '' },
    projectTitle: 'Web', clientName: 'Jan Novák', issuerName: 'Kryštof Sobotka',
    issuedOn: '2026-11-13', filename: 'predani-web-2026-11-13.pdf',
  })
  handoverRenderMock.mockReset().mockResolvedValue(Buffer.from('%PDF-1.4 predani'))
})

describe('POST /api/invoices/[id]/email', () => {
  it('pošle fakturu s PDF v příloze a zapíše, že odešla', async () => {
    const res = await POST(request({ to: 'klient@example.cz' }), { params })
    expect(res.status).toBe(200)
    const [opts] = sendMock.mock.calls[0] as [{ to: string; subject: string; pdfs: { filename: string }[] }]
    expect(opts.to).toBe('klient@example.cz')
    expect(opts.subject).toBe('Faktura 2026001')
    // Bez zaškrtnutí jde v příloze jen faktura — předávací dokument až na požádání (AD16).
    expect(opts.pdfs.map((pdf) => pdf.filename)).toEqual(['faktura-2026001.pdf'])
    // `sent_at` se zapíše až po úspěšném odeslání
    expect(sqlMock).toHaveBeenCalledTimes(1)
    // …i s id e-mailu od Resendu, podle kterého webhook zapíše doručení (migrace 170)
    expect(sqlMock.mock.calls[0].slice(1)).toEqual(['klient@example.cz', '4ef9a417-02e9-4d39-ad75-9611e0fcc33c', ID])
  })

  it('databáze bez migrace 170 zapíše odeslání postaru', async () => {
    sqlMock.mockRejectedValueOnce(Object.assign(new Error('column'), { code: '42703' }))
    const res = await POST(request({ to: 'klient@example.cz' }), { params })
    expect(res.status).toBe(200)
    expect(sqlMock).toHaveBeenCalledTimes(2)
    expect(sqlMock.mock.calls[1].slice(1)).toEqual(['klient@example.cz', ID])
  })

  it('bez přihlášení nic neodešle', async () => {
    session = null
    const res = await POST(request({ to: 'klient@example.cz' }), { params })
    expect(res.status).toBe(401)
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('požadavek z cizí stránky odmítne (CSRF)', async () => {
    const res = await POST(request({ to: 'klient@example.cz' }, 'https://utocnik.example'), { params })
    expect(res.status).toBe(403)
    expect(sendMock).not.toHaveBeenCalled()
    const bezOrigin = await POST(request({ to: 'klient@example.cz' }, null), { params })
    expect(bezOrigin.status).toBe(403)
  })

  it('neplatná adresa neprojde a Chromium se ani nespustí', async () => {
    for (const to of ['nesmysl', '', 'a@b.cz\nbcc: nekdo@jinde.cz']) {
      const res = await POST(request({ to }), { params })
      expect(res.status).toBe(400)
    }
    expect(renderMock).not.toHaveBeenCalled()
  })

  it('bez uložené šablony odejde dosavadní výchozí text', async () => {
    const res = await POST(request({ to: 'klient@example.cz' }), { params })
    expect(res.status).toBe(200)
    const [opts] = sendMock.mock.calls[0] as [{ subject: string; text: string }]
    expect(opts.subject).toBe('Faktura 2026001')
    expect(opts.text).toBe(
      'Dobrý den,\n\nposílám fakturu 2026001 se splatností 26. 11. 2026.\nNajdete ji v příloze.\n\nDěkuju,\nKryštof Sobotka',
    )
  })

  it('předmět a text se berou z uložené šablony', async () => {
    templateMock.mockResolvedValue({
      template: {
        subject: 'Faktura {cislo} pro {odberatel}',
        body: 'Ahoj,\n\nfaktura {cislo} na {castka} je splatná {splatnost}.\n\n{dodavatel}',
      },
      custom: true,
    })
    const res = await POST(request({ to: 'klient@example.cz' }), { params })
    expect(res.status).toBe(200)
    const [opts] = sendMock.mock.calls[0] as [{ subject: string; text: string }]
    expect(opts.subject).toBe('Faktura 2026001 pro Jan Novák')
    expect(opts.text.replace(/[\u00a0\u202f]/g, ' ')).toBe(
      'Ahoj,\n\nfaktura 2026001 na 12 500 Kč je splatná 26. 11. 2026.\n\nKryštof Sobotka',
    )
  })

  it('předmět a text zadané přímo v požadavku mají přednost před šablonou', async () => {
    const res = await POST(request({ to: 'klient@example.cz', subject: 'Vlastní předmět', text: 'Vlastní text' }), { params })
    expect(res.status).toBe(200)
    const [opts] = sendMock.mock.calls[0] as [{ subject: string; text: string }]
    expect(opts.subject).toBe('Vlastní předmět')
    expect(opts.text).toBe('Vlastní text')
  })

  it('archiv cizího PDF ani cizí adresa nejsou k odeslání', async () => {
    loadIssuedMock.mockResolvedValue(null)
    expect((await POST(request({ to: 'klient@example.cz' }), { params })).status).toBe(404)
    expect((await POST(request({ to: 'klient@example.cz' }), { params: Promise.resolve({ id: 'neco' }) })).status).toBe(404)
  })

  it('stornovanou fakturu neodešle', async () => {
    loadIssuedMock.mockResolvedValue({ ...invoice, invoice: { ...invoice.invoice, cancelled: true } })
    const res = await POST(request({ to: 'klient@example.cz' }), { params })
    expect(res.status).toBe(400)
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('při zahlcení vrátí 429 a nic nepošle', async () => {
    limitedMock.mockResolvedValue(true)
    const res = await POST(request({ to: 'klient@example.cz' }), { params })
    expect(res.status).toBe(429)
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('když pošta selže, `sent_at` se nezapíše', async () => {
    sendMock.mockResolvedValue({ ok: false, id: null })
    const res = await POST(request({ to: 'klient@example.cz' }), { params })
    expect(res.status).toBe(502)
    expect(sqlMock).not.toHaveBeenCalled()
  })

  it('selhání Chromia je 503, ne tichý e-mail bez přílohy', async () => {
    renderMock.mockRejectedValue(new Error('chromium_missing'))
    const res = await POST(request({ to: 'klient@example.cz' }), { params })
    expect(res.status).toBe(503)
    expect(sendMock).not.toHaveBeenCalled()
  })
})

describe('p\u0159ed\u00e1vac\u00ed dokument v p\u0159\u00edloze (AD16)', () => {
  it('p\u0159ilo\u017e\u00ed se, kdy\u017e si o to \u010dlov\u011bk \u0159ekne', async () => {
    const res = await POST(request({ to: 'klient@example.cz', predani: true }), { params })
    expect(res.status).toBe(200)
    const [opts] = sendMock.mock.calls[0] as [{ pdfs: { filename: string }[] }]
    expect(opts.pdfs.map((pdf) => pdf.filename)).toEqual([
      'faktura-2026001.pdf',
      'predani-web-2026-11-13.pdf',
    ])
  })

  it('nevypln\u011bn\u00fd dokument e-mail zastav\u00ed, a\u0165 klient nedostane polovinu', async () => {
    handoverMock.mockResolvedValue(null)
    const res = await POST(request({ to: 'klient@example.cz', predani: true }), { params })
    expect(res.status).toBe(400)
    expect(sendMock).not.toHaveBeenCalled()
  })
})
