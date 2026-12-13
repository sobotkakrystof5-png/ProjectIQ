import { describe, expect, it } from 'vitest'
import { layoutLanes } from '@/lib/admin/calendar-lanes'

// R-197: telefonát smí být ve stejném čase jako schůzka, v mřížce proto
// souběžné termíny stojí vedle sebe, ne přes sebe.

const at = (h: number, m = 0) => h * 60 + m

describe('souběžné termíny vedle sebe', () => {
  it('termíny, které se nedotýkají, mají každý celou šířku', () => {
    const lanes = layoutLanes([
      { id: 'a', startMin: at(9), endMin: at(10) },
      { id: 'b', startMin: at(10), endMin: at(11) },
    ])
    expect(lanes.get('a')).toEqual({ lane: 0, lanes: 1 })
    expect(lanes.get('b')).toEqual({ lane: 0, lanes: 1 })
  })

  it('schůzka a telefonát ve stejném čase jsou ve dvou sloupcích', () => {
    const lanes = layoutLanes([
      { id: 'schuzka', startMin: at(10), endMin: at(11) },
      { id: 'telefonat', startMin: at(10, 15), endMin: at(10, 30) },
    ])
    expect(lanes.get('schuzka')).toEqual({ lane: 0, lanes: 2 })
    expect(lanes.get('telefonat')).toEqual({ lane: 1, lanes: 2 })
  })

  it('tři telefonáty na devátou jsou ve třech sloupcích', () => {
    const lanes = layoutLanes([
      { id: 'a', startMin: at(9), endMin: at(9, 15) },
      { id: 'b', startMin: at(9), endMin: at(9, 15) },
      { id: 'c', startMin: at(9), endMin: at(9, 15) },
    ])
    expect([...lanes.values()].map((l) => l.lanes)).toEqual([3, 3, 3])
    expect(new Set([...lanes.values()].map((l) => l.lane))).toEqual(new Set([0, 1, 2]))
  })

  it('uvolněný sloupec se ve skupině použije znovu', () => {
    // Schůzka 10–12, telefonát 10:00–10:15 a další 11:00–11:15: telefonáty
    // se vystřídají v jednom sloupci, skupina má dva sloupce.
    const lanes = layoutLanes([
      { id: 'schuzka', startMin: at(10), endMin: at(12) },
      { id: 't1', startMin: at(10), endMin: at(10, 15) },
      { id: 't2', startMin: at(11), endMin: at(11, 15) },
    ])
    expect(lanes.get('schuzka')).toEqual({ lane: 0, lanes: 2 })
    expect(lanes.get('t1')).toEqual({ lane: 1, lanes: 2 })
    expect(lanes.get('t2')).toEqual({ lane: 1, lanes: 2 })
  })

  it('termín kratší než čtvrt hodiny se počítá jako čtvrthodinový', () => {
    const lanes = layoutLanes([
      { id: 'a', startMin: at(9), endMin: at(9, 5) },
      { id: 'b', startMin: at(9, 10), endMin: at(9, 20) },
    ])
    expect(lanes.get('a')?.lanes).toBe(2)
    expect(lanes.get('b')?.lanes).toBe(2)
  })

  it('prázdný den nic nevrací', () => {
    expect(layoutLanes([]).size).toBe(0)
  })
})
