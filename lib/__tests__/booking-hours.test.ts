import { describe, expect, it } from 'vitest'
import { groupStartsByDay, hourStartsFromFreeSlots, type FreeSlotRow } from '@/lib/booking-hours'

/**
 * Začátky hovorů na hodinu z volných slotů (Prvotka). Sloty jsou ve tvaru,
 * jaký vrací `consultation_free_slots`; zima = Praha UTC+1.
 */

const DAY = '2027-01-15'
/** Pražský čas `HH:MM` dne DAY (zima, UTC+1) jako okamžik. */
const at = (time: string, day = DAY): string => {
  const [h, m] = time.split(':').map(Number)
  const [y, mo, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, d, h - 1, m)).toISOString()
}
/** Sloty délky `minutes` od `from` do `to` (pražský čas). */
const slots = (from: string, to: string, minutes: number, day = DAY): FreeSlotRow[] => {
  const out: FreeSlotRow[] = []
  for (let t = new Date(at(from, day)).getTime(); t + minutes * 60_000 <= new Date(at(to, day)).getTime(); t += minutes * 60_000) {
    out.push({ starts_at: new Date(t).toISOString(), ends_at: new Date(t + minutes * 60_000).toISOString() })
  }
  return out
}
const times = (rows: FreeSlotRow[]) => hourStartsFromFreeSlots(rows, 60).map((s) => `${s.date} ${s.time}`)

describe('hourStartsFromFreeSlots', () => {
  it('30minutové volno: hodina jde od každého slotu, za kterým navazuje další', () => {
    expect(times(slots('14:00', '16:00', 30))).toEqual([`${DAY} 14:00`, `${DAY} 14:30`, `${DAY} 15:00`])
  })

  it('60minutové volno: každý slot je jeden začátek', () => {
    expect(times(slots('14:00', '16:00', 60))).toEqual([`${DAY} 14:00`, `${DAY} 15:00`])
  })

  it('díra uprostřed (obsazený slot) úsek rozdělí', () => {
    const rows = slots('14:00', '17:00', 30).filter((s) => s.starts_at !== at('15:00'))
    expect(times(rows)).toEqual([`${DAY} 14:00`, `${DAY} 15:30`, `${DAY} 16:00`])
  })

  it('přes půlnoc se úseky neslévají', () => {
    const next = '2027-01-16'
    // Volno do 24:00 (Postgres `time` ho umí): poslední slot končí o půlnoci.
    const rows: FreeSlotRow[] = [
      { starts_at: at('23:00'), ends_at: at('23:30') },
      { starts_at: at('23:30'), ends_at: at('00:00', next) },
      ...slots('00:00', '01:00', 30, next),
    ]
    // 23:30 + 00:00 by dalo hodinu, ale přes půlnoc ne.
    expect(times(rows)).toEqual([`${DAY} 23:00`, `${next} 00:00`])
  })

  it('45 a 90minutové volno', () => {
    expect(times(slots('14:00', '16:15', 45))).toEqual([`${DAY} 14:00`, `${DAY} 14:45`])
    expect(times(slots('14:00', '15:30', 90))).toEqual([`${DAY} 14:00`])
  })

  it('krátké osamocené sloty nedají nic', () => {
    expect(times(slots('14:00', '14:30', 30))).toEqual([])
    expect(times([])).toEqual([])
  })

  it('evidence jsou přesně sloty, které hodinu pokrývají', () => {
    const start = hourStartsFromFreeSlots(slots('14:00', '16:00', 30)).find((s) => s.time === '14:30')
    expect(start?.evidence).toEqual([
      { startsAt: at('14:30'), endsAt: at('15:00') },
      { startsAt: at('15:00'), endsAt: at('15:30') },
    ])
  })

  it('překrývající se volna různé délky (DISTINCT ON v SQL) sedí dohromady', () => {
    // Slot 14:00–15:00 z hodinového volna a 14:30–14:45 z čtvrthodinového.
    const rows: FreeSlotRow[] = [
      { starts_at: at('14:00'), ends_at: at('15:00') },
      { starts_at: at('14:30'), ends_at: at('14:45') },
      { starts_at: at('15:00'), ends_at: at('15:30') },
    ]
    expect(times(rows)).toEqual([`${DAY} 14:00`, `${DAY} 14:30`])
  })

  it('30minutový hovor (VIZEON, R-194): osamocený půlhodinový slot stačí, hodina ne', () => {
    const half = (rows: FreeSlotRow[]) => hourStartsFromFreeSlots(rows, 30).map((s) => s.time)
    expect(half(slots('14:00', '14:30', 30))).toEqual(['14:00'])
    expect(times(slots('14:00', '14:30', 30))).toEqual([])
    // Čtvrthodinové volno: začátek tam, kde navazují dva sloty; evidence jsou oba.
    expect(half(slots('14:00', '15:00', 15))).toEqual(['14:00', '14:15', '14:30'])
    expect(hourStartsFromFreeSlots(slots('14:00', '14:30', 15), 30)[0]?.evidence).toEqual([
      { startsAt: at('14:00'), endsAt: at('14:15') },
      { startsAt: at('14:15'), endsAt: at('14:30') },
    ])
  })
})

describe('groupStartsByDay', () => {
  it('jen dny s časy, seřazené', () => {
    const rows = [...slots('09:00', '10:00', 60, '2027-01-17'), ...slots('14:00', '15:30', 30)]
    expect(groupStartsByDay(hourStartsFromFreeSlots(rows))).toEqual([
      { date: DAY, times: ['14:00', '14:30'] },
      { date: '2027-01-17', times: ['09:00'] },
    ])
  })
})
