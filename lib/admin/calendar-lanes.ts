/**
 * Souběžné termíny jednoho dne vedle sebe (R-197).
 *
 * Od R-197 smí telefonát ležet ve stejném čase jako schůzka i jako další
 * telefonát. Mřížka kalendáře dřív kreslila každý blok přes celou šířku dne,
 * takže pozdější blok překryl ten pod ním a schůzka „zmizela". Tady se termíny,
 * které se časově dotýkají, rozdělí do sloupců: každá skupina souběžných
 * termínů dostane tolik sloupců, kolik jich v ní nejvýš běží naráz.
 *
 * Čistá funkce nad minutami od půlnoci (pražský den), bez Reactu.
 */

export type LaneInput = { id: string; startMin: number; endMin: number }

export type Lane = { lane: number; lanes: number }

/**
 * Minimální výška bloku v mřížce je čtvrt hodiny; kratší termín se při
 * hledání překryvu počítá jako čtvrthodinový, jinak by dva krátké telefonáty
 * za sebou byly nakreslené přes sebe.
 */
const MIN_SPAN = 15

export function layoutLanes(items: readonly LaneInput[]): Map<string, Lane> {
  const sorted = [...items].sort(
    (a, b) => a.startMin - b.startMin || b.endMin - a.endMin || a.id.localeCompare(b.id),
  )
  const result = new Map<string, Lane>()

  let group: { id: string; lane: number }[] = []
  // Konec každého sloupce v právě otevřené skupině.
  let laneEnds: number[] = []
  let groupEnd = -Infinity

  const closeGroup = () => {
    const lanes = Math.max(1, laneEnds.length)
    for (const g of group) result.set(g.id, { lane: g.lane, lanes })
    group = []
    laneEnds = []
  }

  for (const it of sorted) {
    const end = Math.max(it.endMin, it.startMin + MIN_SPAN)
    if (it.startMin >= groupEnd) closeGroup()
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= it.startMin)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(end)
    } else {
      laneEnds[lane] = end
    }
    group.push({ id: it.id, lane })
    groupEnd = Math.max(groupEnd, end)
  }
  closeGroup()
  return result
}
