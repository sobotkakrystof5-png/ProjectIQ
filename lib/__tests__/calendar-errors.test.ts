import { describe, expect, it, vi } from 'vitest'
import { CalendarUserError, toCalendarResult } from '@/lib/admin/calendar-errors'

// Vyhozenou chybu server action v produkci schová (React #441); okno události
// proto potřebuje chybu jako text.
describe('toCalendarResult', () => {
  it('vrátí data', async () => {
    expect(await toCalendarResult(async () => 5)).toEqual({ ok: true, data: 5 })
  })

  it('chybu pro člověka vrátí jejím textem', async () => {
    const res = await toCalendarResult(async () => {
      throw new CalendarUserError('Tento termín se překrývá s jinou událostí v kalendáři.')
    })
    expect(res).toEqual({ ok: false, error: 'Tento termín se překrývá s jinou událostí v kalendáři.' })
  })

  it('neznámou chybu zaloguje a vrátí obecnou větu bez textu z databáze', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await toCalendarResult(async () => {
      throw new Error('relation "calendar_events" does not exist')
    }, 'Přesunout se nepodařilo.')
    expect(res).toEqual({ ok: false, error: 'Přesunout se nepodařilo.' })
    expect(log).toHaveBeenCalledOnce()
    log.mockRestore()
  })

  it('přesměrování (např. na /login) propustí dál', async () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/login;307;' })
    await expect(toCalendarResult(async () => { throw redirect })).rejects.toBe(redirect)
  })
})
