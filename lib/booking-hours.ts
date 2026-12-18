import { isoToPragueDateAndTime } from '@/lib/prague-time'

/**
 * Začátky hovorů pevné délky (podle zdroje: Prvotka 60, VIZEON 30 minut,
 * `BOOKING_MINUTES` v `lib/web-leads.ts`) z volných časů konzultací.
 *
 * Volné časy dává databáze (`consultation_free_slots`, migrace 123): volno pro
 * klienty mínus události, konzultace a plánované hovory, rozsekané po délce
 * slotu daného volna (15–180 minut). Hovor na hodinu se do 30minutového volna
 * nevejde do jednoho slotu, ale do dvou navazujících ano. Proto se navazující
 * volné sloty téhož pražského dne slijí do souvislých úseků a začátek hovoru
 * je každý začátek slotu, od kterého je souvisle volno aspoň `minutes` minut.
 *
 * Přes půlnoc se úseky neslévají: hovor začíná i končí v jednom pražském dni.
 *
 * Tahle funkce je jediná logika výběru začátků. Výpis termínů (GET) i ověření
 * rezervace (POST) ji volají nad stejným výsledkem databáze; rezervace pak pod
 * zámkem jen ověří, že sloty, na kterých začátek stojí (`evidence`), jsou
 * pořád volné (`lib/web-leads.ts`).
 */

export type FreeSlotRow = { starts_at: string | Date; ends_at: string | Date }

export type HourStart = {
  /** Okamžik začátku (UTC ISO). */
  startsAt: string
  /** Pražské datum `YYYY-MM-DD`. */
  date: string
  /** Pražský čas `HH:MM`. */
  time: string
  /** Volné sloty, které hovor pokrývají (překrývají `[startsAt, startsAt + minutes)`). */
  evidence: { startsAt: string; endsAt: string }[]
}

type Slot = { start: number; end: number; day: string }

const toMs = (v: string | Date): number => (v instanceof Date ? v.getTime() : new Date(v).getTime())

export function hourStartsFromFreeSlots(rows: readonly FreeSlotRow[], minutes = 60): HourStart[] {
  const need = minutes * 60_000
  const slots: Slot[] = rows
    .map((r) => ({ start: toMs(r.starts_at), end: toMs(r.ends_at) }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .map((s) => ({ ...s, day: isoToPragueDateAndTime(new Date(s.start).toISOString()).date }))
    .sort((a, b) => a.start - b.start || a.end - b.end)

  // Souvislé úseky v rámci jednoho pražského dne.
  const runs: { end: number; slots: Slot[] }[] = []
  for (const slot of slots) {
    const run = runs[runs.length - 1]
    if (run && run.slots[0].day === slot.day && slot.start <= run.end) {
      run.slots.push(slot)
      run.end = Math.max(run.end, slot.end)
    } else {
      runs.push({ end: slot.end, slots: [slot] })
    }
  }

  const out: HourStart[] = []
  const seen = new Set<number>()
  for (const run of runs) {
    for (const slot of run.slots) {
      if (seen.has(slot.start) || run.end - slot.start < need) continue
      seen.add(slot.start)
      const until = slot.start + need
      const startsAt = new Date(slot.start).toISOString()
      const local = isoToPragueDateAndTime(startsAt)
      out.push({
        startsAt,
        date: local.date,
        time: local.time.slice(0, 5),
        evidence: run.slots
          .filter((s) => s.start < until && s.end > slot.start)
          .map((s) => ({ startsAt: new Date(s.start).toISOString(), endsAt: new Date(s.end).toISOString() })),
      })
    }
  }
  return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt))
}

/** Tvar výpisu pro web: jen dny s aspoň jedním časem, seřazené. */
export function groupStartsByDay(starts: readonly HourStart[]): { date: string; times: string[] }[] {
  const days = new Map<string, string[]>()
  // Časy v rámci dne zůstanou v pořadí okamžiků (i v den změny času).
  for (const s of [...starts].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    const times = days.get(s.date)
    if (times) times.push(s.time)
    else days.set(s.date, [s.time])
  }
  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, times]) => ({ date, times }))
}
