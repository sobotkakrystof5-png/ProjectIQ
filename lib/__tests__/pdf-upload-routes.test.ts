import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// Z4, F5 (audit #28): PDF faktur chodí přes route handlery se stropem 4 MB,
// server actions mají strop 1 MB. Tady se hlídá ochrana rout: přihlášení,
// shodný Origin, strop těla a to, že se volá tatáž logika jako dřív.

const session = vi.hoisted(() => ({ value: null as null | { email: string } }))
const calls = vi.hoisted(() => ({ create: [] as FormData[], update: [] as [string, FormData][], project: [] as unknown[], ws: [] as string[] }))

vi.mock('@/lib/auth', () => ({ getAdminSession: async () => session.value }))
vi.mock('@/app/dashboard/finance/invoice-actions', () => ({
  createInvoice: async (fd: FormData) => (calls.create.push(fd), { id: 'nova' }),
  updateInvoice: async (id: string, fd: FormData) => (calls.update.push([id, fd]), {}),
}))
vi.mock('@/app/actions', () => ({
  createProjectRecord: async (payload: unknown, extra: unknown, fd: FormData) => (
    calls.project.push({ payload, extra, invoice: fd.get('invoice_number') }), { id: 'zakazka' }
  ),
}))
vi.mock('@/app/w/[business]/faktury/actions', () => ({
  importInvoiceAction: async () => (calls.ws.push('ulozit'), { ok: true, data: { id: 'f' } }),
  extractInvoiceAction: async () => (calls.ws.push('prepsat'), { ok: true, data: {} }),
}))

import { POST as archiv } from '@/app/api/invoices/archiv/route'
import { POST as nova } from '@/app/api/projects/nova/route'
import { POST as prijata } from '@/app/api/ws/[business]/faktury/prijata/route'

const ORIGIN = 'https://www.zakaziq.cz'

async function request(url: string, form: FormData, origin: string | null = ORIGIN): Promise<NextRequest> {
  // Tělo předem serializované (jako od prohlížeče, i s délkou): přerušení
  // streamu z FormData v testu jinak končí neodchycenou chybou undici.
  const encoded = new Response(form)
  const body = new Uint8Array(await encoded.arrayBuffer())
  const headers = new Headers({ 'content-type': encoded.headers.get('content-type') ?? '', 'content-length': String(body.byteLength) })
  if (origin) headers.set('origin', origin)
  return new NextRequest(`${ORIGIN}${url}`, { method: 'POST', body, headers })
}

const invoiceForm = (extra: Record<string, string> = {}) => {
  const fd = new FormData()
  fd.set('invoice_number', '2026001')
  for (const [k, v] of Object.entries(extra)) fd.set(k, v)
  return fd
}

beforeEach(() => {
  session.value = { email: 'admin@example.cz' }
  calls.create.length = 0
  calls.update.length = 0
  calls.project.length = 0
  calls.ws.length = 0
})

describe('/api/invoices/archiv', () => {
  it('bez přihlášení 401, s cizím Origin 403 — a nic se neuloží', async () => {
    session.value = null
    expect((await archiv(await request('/api/invoices/archiv', invoiceForm()))).status).toBe(401)
    session.value = { email: 'admin@example.cz' }
    expect((await archiv(await request('/api/invoices/archiv', invoiceForm(), 'https://zle.example'))).status).toBe(403)
    expect((await archiv(await request('/api/invoices/archiv', invoiceForm(), null))).status).toBe(403)
    expect(calls.create).toHaveLength(0)
  })

  it('PDF nad 4 MB odmítne 413', async () => {
    const fd = invoiceForm()
    fd.set('pdf', new File([new Uint8Array(4 * 1024 * 1024 + 300 * 1024)], 'velka.pdf', { type: 'application/pdf' }))
    expect((await archiv(await request('/api/invoices/archiv', fd))).status).toBe(413)
    expect(calls.create).toHaveLength(0)
  })

  it('PDF větší než 1 MB projde a bez id založí, s id upraví', async () => {
    const fd = invoiceForm()
    fd.set('pdf', new File([new Uint8Array(2 * 1024 * 1024)], 'faktura.pdf', { type: 'application/pdf' }))
    const created = await archiv(await request('/api/invoices/archiv', fd))
    expect(created.status).toBe(200)
    expect(await created.json()).toEqual({ success: true, id: 'nova' })
    expect((calls.create[0].get('pdf') as File).size).toBe(2 * 1024 * 1024)

    const id = '11111111-1111-4111-8111-111111111111'
    expect((await archiv(await request('/api/invoices/archiv', invoiceForm({ id })))).status).toBe(200)
    expect(calls.update[0][0]).toBe(id)
    expect((await archiv(await request('/api/invoices/archiv', invoiceForm({ id: 'nesmysl' })))).status).toBe(404)
  })
})

describe('/api/projects/nova', () => {
  it('založí zakázku i s fakturou z jednoho formuláře', async () => {
    const fd = invoiceForm({ payload: JSON.stringify({ client_name: 'Kavárna' }), closeExtra: JSON.stringify({ difficulty: 3 }) })
    const res = await nova(await request('/api/projects/nova', fd))
    expect(res.status).toBe(200)
    expect(calls.project).toEqual([{ payload: { client_name: 'Kavárna' }, extra: { difficulty: 3 }, invoice: '2026001' }])
  })

  it('bez přihlášení, s cizím Origin a s nečitelnými daty nic nezaloží', async () => {
    session.value = null
    expect((await nova(await request('/api/projects/nova', invoiceForm({ payload: '{}' })))).status).toBe(401)
    session.value = { email: 'admin@example.cz' }
    expect((await nova(await request('/api/projects/nova', invoiceForm({ payload: '{}' }), 'https://zle.example'))).status).toBe(403)
    expect((await nova(await request('/api/projects/nova', invoiceForm({ payload: 'není json' })))).status).toBe(400)
    expect((await nova(await request('/api/projects/nova', invoiceForm({ payload: '[1]' })))).status).toBe(400)
    expect(calls.project).toHaveLength(0)
  })
})

describe('/api/ws/[business]/faktury/prijata', () => {
  const params = { params: Promise.resolve({ business: 'salon' }) }
  const wsForm = (slug = 'salon') => {
    const fd = new FormData()
    fd.set('slug', slug)
    return fd
  }

  it('uložení i přepis jdou přes tytéž akce jako dřív', async () => {
    expect((await prijata(await request('/api/ws/salon/faktury/prijata?akce=ulozit', wsForm()), params)).status).toBe(200)
    expect((await prijata(await request('/api/ws/salon/faktury/prijata?akce=prepsat', wsForm()), params)).status).toBe(200)
    expect(calls.ws).toEqual(['ulozit', 'prepsat'])
  })

  it('cizí Origin, jiný byznys ve formuláři a neznámá akce nic nespustí', async () => {
    expect((await prijata(await request('/api/ws/salon/faktury/prijata?akce=ulozit', wsForm(), 'https://zle.example'), params)).status).toBe(403)
    expect((await prijata(await request('/api/ws/salon/faktury/prijata?akce=ulozit', wsForm('jiny')), params)).status).toBe(400)
    expect((await prijata(await request('/api/ws/salon/faktury/prijata?akce=smazat', wsForm()), params)).status).toBe(400)
    expect(calls.ws).toHaveLength(0)
  })
})
