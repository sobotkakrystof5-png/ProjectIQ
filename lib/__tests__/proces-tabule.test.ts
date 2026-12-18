import { describe, expect, it } from 'vitest'
import {
  agoLabel,
  boardClients,
  columnOf,
  daysSince,
  fillWeeks,
  monthKeys,
  overallRate,
  rateExtremes,
  splitBoard,
  waitLabel,
  weekRange,
  weekStart,
  type BoardEntry,
} from '@/lib/process/board'

// Práce › Proces (KP20, R-162): rozdělení tabule, stáří položek, týdny a sazby.

const entry = (over: Partial<BoardEntry>): BoardEntry => ({
  id: 'x',
  projectId: 'p',
  projectName: 'Web',
  clientId: 'c',
  clientName: 'Klient',
  body: 'Něco',
  status: 'accepted',
  proposedBy: 'client',
  confirmedAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  minutes: 0,
  ...over,
})

describe('Proces — sloupce tabule', () => {
  it('požadavek klienta čeká na Kryštofa, jeho vlastní návrh je u klienta', () => {
    expect(columnOf({ status: 'pending', proposedBy: 'client' })).toBe('on_me')
    expect(columnOf({ status: 'pending', proposedBy: 'admin' })).toBe('with_client')
    expect(columnOf({ status: 'review', proposedBy: 'client' })).toBe('with_client')
    expect(columnOf({ status: 'accepted', proposedBy: 'admin' })).toBe('accepted')
    expect(columnOf({ status: 'in_progress', proposedBy: 'client' })).toBe('in_progress')
    expect(columnOf({ status: 'done', proposedBy: 'client' })).toBe('done')
    expect(columnOf({ status: 'postponed', proposedBy: 'client' })).toBeNull()
    expect(columnOf({ status: 'declined', proposedBy: 'admin' })).toBeNull()
  })

  it('nejdéle čekající nahoře, hotové od nejnovějšího', () => {
    const { onMe, columns } = splitBoard([
      entry({ id: 'a2', status: 'pending', updatedAt: '2026-12-05T10:00:00.000Z' }),
      entry({ id: 'a1', status: 'pending', updatedAt: '2026-12-01T10:00:00.000Z' }),
      entry({ id: 'd1', status: 'done', updatedAt: '2026-12-01T10:00:00.000Z' }),
      entry({ id: 'd2', status: 'done', updatedAt: '2026-12-09T10:00:00.000Z' }),
      entry({ id: 'r1', status: 'review', updatedAt: '2026-12-08T10:00:00.000Z' }),
      entry({ id: 'n1', status: 'declined' }),
    ])
    expect(onMe.map((i) => i.id)).toEqual(['a1', 'a2'])
    expect(columns.done.map((i) => i.id)).toEqual(['d2', 'd1'])
    expect(columns.with_client.map((i) => i.id)).toEqual(['r1'])
    expect(columns.accepted).toHaveLength(0)
  })

  it('klienti pro filtr jednou a podle abecedy', () => {
    expect(
      boardClients([
        { clientId: '2', clientName: 'Žabka' },
        { clientId: '1', clientName: 'Čistírna' },
        { clientId: '2', clientName: 'Žabka' },
        { clientId: '3', clientName: 'Alfa' },
      ]),
    ).toEqual([
      { id: '3', name: 'Alfa' },
      { id: '1', name: 'Čistírna' },
      { id: '2', name: 'Žabka' },
    ])
  })
})

describe('Proces — jak dlouho položka čeká', () => {
  it('počítá pražské dny, ne 24hodinové úseky', () => {
    // 23:30 v Praze včera a 0:30 dnes jsou dva různé dny, i když mezi nimi je hodina.
    const now = new Date('2026-12-10T00:30:00+01:00')
    expect(daysSince('2026-12-09T23:30:00+01:00', now)).toBe(1)
    expect(daysSince('2026-12-10T00:10:00+01:00', now)).toBe(0)
    expect(daysSince('2026-12-03T12:00:00+01:00', now)).toBe(7)
    // Budoucnost (posunuté hodiny) nikdy záporně.
    expect(daysSince('2026-12-11T12:00:00+01:00', now)).toBe(0)
  })

  it('věty', () => {
    expect([0, 1, 2, 4, 5, 12].map(agoLabel)).toEqual(['dnes', 'včera', 'před 2 dny', 'před 4 dny', 'před 5 dny', 'před 12 dny'])
    expect([0, 1, 2, 4, 5, 12].map(waitLabel)).toEqual(['od dneška', 'od včera', '2 dny', '4 dny', '5 dní', '12 dní'])
  })
})

describe('Proces — týdny a měsíce', () => {
  it('týden začíná pondělím podle pražského času', () => {
    expect(weekStart(new Date('2026-12-10T12:00:00+01:00'))).toBe('2026-12-07') // čtvrtek
    expect(weekStart(new Date('2026-12-07T00:15:00+01:00'))).toBe('2026-12-07') // pondělí po půlnoci
    expect(weekStart(new Date('2026-12-06T23:59:00+01:00'))).toBe('2026-11-30') // neděle
    expect(weekStart(new Date('2027-01-01T10:00:00+01:00'))).toBe('2026-12-28') // přes rok
    expect(weekRange('2026-12-28')).toBe('28. 12. – 3. 1.')
  })

  it('doplní chybějící týdny nulou, od nejstaršího', () => {
    const weeks = fillWeeks(
      [
        { week: '2026-12-07', minutes: 90 },
        { week: '2026-11-23', minutes: 30 },
        { week: '2026-01-05', minutes: 999 }, // mimo okno
      ],
      new Date('2026-12-10T12:00:00+01:00'),
      4,
    )
    expect(weeks).toEqual([
      { week: '2026-11-16', minutes: 0 },
      { week: '2026-11-23', minutes: 30 },
      { week: '2026-11-30', minutes: 0 },
      { week: '2026-12-07', minutes: 90 },
    ])
  })

  it('tento a minulý měsíc, i přes leden', () => {
    expect(monthKeys(new Date('2026-12-10T12:00:00+01:00'))).toEqual({ current: '2026-12', previous: '2026-11' })
    expect(monthKeys(new Date('2027-01-01T00:30:00+01:00'))).toEqual({ current: '2027-01', previous: '2026-12' })
  })
})

describe('Proces — sazby', () => {
  const p = (projectId: string, price: number | null, minutes: number) => ({ projectId, projectName: projectId, price, minutes })

  it('průměr váží zakázky podle hodin a vynechá ty bez ceny nebo pod 15 minut', () => {
    // 20 000 Kč za 10 h a 5 000 Kč za 10 h → 25 000 / 20 h = 1 250 Kč/h.
    expect(overallRate([p('a', 20000, 600), p('b', 5000, 600), p('c', null, 600), p('d', 9000, 10)])).toBe(1250)
    expect(overallRate([p('c', null, 600)])).toBeNull()
    expect(overallRate([])).toBeNull()
  })

  it('nejlíp a nejhůř jen když je s čím srovnávat', () => {
    expect(rateExtremes([p('a', 20000, 600)])).toBeNull()
    const ex = rateExtremes([p('a', 20000, 600), p('b', 5000, 600), p('c', 9000, 120), p('d', null, 60)])
    expect(ex?.best.projectId).toBe('c')
    expect(ex?.best.rate).toBe(4500)
    expect(ex?.worst.projectId).toBe('b')
    expect(ex?.worst.rate).toBe(500)
  })
})
