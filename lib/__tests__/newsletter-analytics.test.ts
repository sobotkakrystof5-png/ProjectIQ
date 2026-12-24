import { describe, expect, it } from 'vitest'
import { formatRate, lastYear, mergeLinks, plainLink, rate, totals, usualLabel } from '@/lib/admin/newsletter/analytics'

const send = (delivered: number, opened: number, clicked: number, unsubscribed = 0) => ({ delivered, opened, clicked, unsubscribed })

describe('čísla z rozesílek (R-217)', () => {
  it('podíl z doručených, bez doručených nic', () => {
    expect(rate(6, 38)).toBe(15.8)
    expect(rate(0, 0)).toBeNull()
    expect(formatRate(15.8)).toBe('15,8 %')
    expect(formatRate(null)).toBe('–')
  })
  it('průměr váží velké rozesílky víc než malé', () => {
    expect(totals([send(100, 40, 10), send(10, 10, 10)])).toEqual({ delivered: 110, open: 45.5, click: 18.2, unsub: 0 })
    expect(totals([])).toEqual({ delivered: 0, open: null, click: null, unsub: null })
  })
  it('srovnání jen když má smysl', () => {
    expect(usualLabel([send(100, 40, 10)], 'click')).toBe('obvykle 10 %')
    expect(usualLabel([send(12, 6, 6)], 'click')).toBeUndefined()
    expect(usualLabel([], 'open')).toBeUndefined()
  })
  it('rok po měsících přes přelom roku, prázdný měsíc je nula', () => {
    const year = lastYear([{ month: '2026-12', count: 4 }, { month: '2026-01', count: 1 }, { month: '2025-01', count: 9 }], '2026-12')
    expect(year).toHaveLength(12)
    expect(year[0]).toEqual({ month: '2026-01', count: 1 })
    expect(year[1]).toEqual({ month: '2026-02', count: 0 })
    expect(year[11]).toEqual({ month: '2026-12', count: 4 })
    expect(lastYear([], '2027-02')[0].month).toBe('2026-03')
  })
  it('stejná stránka se sečte, ať je odkaz se značkami nebo bez', () => {
    expect(plainLink('https://www.vizeon.cz/blog/x/?utm_source=n&utm_medium=e&strana=2')).toBe('vizeon.cz/blog/x?strana=2')
    expect(plainLink('https://vizeon.cz/')).toBe('vizeon.cz')
    expect(plainLink('nesmysl')).toBe('nesmysl')
    expect(
      mergeLinks([
        { url: 'https://vizeon.cz/a?utm_source=n', subscriberId: '1' },
        { url: 'https://vizeon.cz/a', subscriberId: '1' },
        { url: 'https://vizeon.cz/a/', subscriberId: '2' },
        { url: 'https://vizeon.cz/b', subscriberId: '2' },
      ]),
    ).toEqual([{ url: 'vizeon.cz/a', people: 2, clicks: 3 }, { url: 'vizeon.cz/b', people: 1, clicks: 1 }])
  })
})
