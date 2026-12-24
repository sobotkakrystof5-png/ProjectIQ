import { beforeEach, describe, expect, it, vi } from 'vitest'

// Akce stránky Newsletter (R-215): bez přihlášení nic, neplatný vstup se k databázi nedostane.

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: vi.fn() }))
vi.mock('@/lib/admin/newsletter/sync', () => ({
  connectEcomail: vi.fn(async () => ({ ok: true })),
  disconnectEcomail: vi.fn(async () => {}),
  pushSoon: vi.fn(async () => {}),
  syncNewsletter: vi.fn(async () => ({ ran: true, ok: true, sends: 1, pushed: { sent: 0, failed: 0, erased: 0 } })),
}))
vi.mock('@/lib/auth', () => ({ requireAuth: vi.fn(async () => ({})) }))
vi.mock('@/lib/admin/newsletter/store', () => ({
  deleteSubscriber: vi.fn(async () => true),
  exportSubscribers: vi.fn(async () => [{ email: 'jana@salon.cz', website: null, source: 'blog', confirmedAt: '2026-12-20T10:05:00.000Z' }]),
  saveSubscriber: vi.fn(async () => ({ state: 'new', callNew: false })),
  setCallDone: vi.fn(async () => true),
  setUnsubscribed: vi.fn(async () => true),
}))

import {
  addFromMailAction, callDoneAction, connectEcomailAction, deleteSubscriberAction, disconnectEcomailAction,
  exportSubscribersAction, syncEcomailAction, unsubscribeAction,
} from '@/app/newsletter-actions'
import { requireAuth } from '@/lib/auth'
import * as store from '@/lib/admin/newsletter/store'
import * as sync from '@/lib/admin/newsletter/sync'

const ID = '6f1c2f0e-3a59-4b0e-9a51-0c6f4c0f7a11'
const MAIL = `E-mail: jana@salon.cz
Web: neuvedl
Slíbený hovor: ne
Odkud: Článek na blogu, pruh dole
Přihlášeno: 2026-12-20T10:00:00.000Z
Potvrzeno: 2026-12-20T10:05:00.000Z
Verze souhlasu: 2026-12-24
Znění souhlasu: Souhlasím.`

describe('akce Newsletteru', () => {
  beforeEach(() => vi.clearAllMocks())

  it('bez přihlášení neprojde žádná a databáze se nedotkne', async () => {
    vi.mocked(requireAuth).mockRejectedValue(new Error('Neautorizovaný přístup'))
    for (const run of [
      () => unsubscribeAction(ID, true), () => callDoneAction(ID, true), () => deleteSubscriberAction(ID),
      () => exportSubscribersAction(), () => addFromMailAction(MAIL),
      () => connectEcomailAction(), () => disconnectEcomailAction(), () => syncEcomailAction(),
    ]) await expect(run()).rejects.toThrow('Neautorizovaný')
    for (const fn of [...Object.values(store), ...Object.values(sync)]) if (vi.isMockFunction(fn)) expect(fn).not.toHaveBeenCalled()
    vi.mocked(requireAuth).mockResolvedValue({} as never)
  })

  it('neplatné id a zmizelý odběratel vrátí větu, ne výjimku', async () => {
    expect(await deleteSubscriberAction("1' OR 1=1")).toMatchObject({ ok: false })
    expect(store.deleteSubscriber).not.toHaveBeenCalled()
    vi.mocked(store.setUnsubscribed).mockResolvedValueOnce(false)
    expect(await unsubscribeAction(ID, true)).toMatchObject({ ok: false, error: expect.stringContaining('Obnovte') })
    vi.mocked(store.setCallDone).mockRejectedValueOnce(Object.assign(new Error('x'), { code: '08006' }))
    expect(await callDoneAction(ID, true)).toEqual({ ok: false, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' })
  })

  it('zápis z e-mailu jen s dokladem souhlasu, vývoz vrací CSV a počet', async () => {
    expect(await addFromMailAction(MAIL)).toEqual({ ok: true, email: 'jana@salon.cz' })
    expect(store.saveSubscriber).toHaveBeenCalledWith(expect.objectContaining({ website: null, source: 'blog', callPromised: false }))
    expect(await addFromMailAction(MAIL.split('\n').slice(0, 7).join('\n'))).toMatchObject({ ok: false })
    expect(await addFromMailAction({ text: MAIL })).toMatchObject({ ok: false })
    expect(store.saveSubscriber).toHaveBeenCalledTimes(1)
    expect(await exportSubscribersAction()).toMatchObject({ ok: true, count: 1, csv: expect.stringContaining('jana@salon.cz') })
  })

  it('synchronizace řekne, jak dopadla', async () => {
    expect(await syncEcomailAction()).toEqual({ ok: true, message: 'Data z Ecomailu jsou načtená.' })
    vi.mocked(sync.syncNewsletter).mockResolvedValueOnce({ ran: false, reason: 'busy' })
    expect(await syncEcomailAction()).toMatchObject({ ok: true, message: expect.stringContaining('před chvílí') })
    vi.mocked(sync.syncNewsletter).mockResolvedValueOnce({ ran: false, reason: 'not_connected' })
    expect(await syncEcomailAction()).toMatchObject({ ok: false })
    vi.mocked(sync.syncNewsletter).mockResolvedValueOnce({ ran: true, ok: false, error: 'Ecomail klíč nepřijal.' })
    expect(await syncEcomailAction()).toEqual({ ok: false, error: 'Ecomail klíč nepřijal.' })
  })
})
