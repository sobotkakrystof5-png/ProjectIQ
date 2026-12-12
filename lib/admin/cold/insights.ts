import { NO_KEY, ratioPct, type ColdMetrics, type Ratio } from '@/lib/admin/cold/metrics'
import { PROGRESS, type ColdProgress } from '@/lib/admin/cold/progress'
import { plural } from '@/lib/ws/plural'

/**
 * „Co z čísel plyne" (R-184): pár vět z pravidel nad výkonem a Přehledem.
 * Žádný model, jen čísla, a každá věta až nad prahem dat, ať z dvou hovorů
 * nevzniká rada. Rozbor do hloubky dělá Claude ze zadání (`analysis-prompt.ts`).
 */

export type ColdInsightTone = 'good' | 'warn' | 'neutral'
export type ColdInsight = { key: string; tone: ColdInsightTone; text: string }

const WEEKDAY_NAMES = ['', 'v pondělí', 'v úterý', 've středu', 've čtvrtek', 'v pátek', 'v sobotu', 'v neděli']

const share = (r: Ratio) => (r.of ? r.n / r.of : 0)
const hovoru = (n: number) => plural(n, ['hovor', 'hovory', 'hovorů'])

type Slot = { label: string; calls: number; reached: number }

/** Nejlepší a nejhorší slot podle dovolatelnosti, když se liší dost. */
function bestWorst(slots: Slot[]): { best: Slot; worst: Slot } | null {
  const ok = slots.filter((s) => s.calls >= PROGRESS.insightSlotCalls)
  if (ok.length < 2) return null
  const rate = (s: Slot) => s.reached / s.calls
  const sorted = [...ok].sort((a, b) => rate(b) - rate(a) || b.calls - a.calls)
  const best = sorted[0]
  const worst = sorted[sorted.length - 1]
  if (rate(best) - rate(worst) < PROGRESS.insightSlotGap) return null
  return { best, worst }
}

const pctOf = (s: Slot) => ratioPct({ n: s.reached, of: s.calls })

export function coldInsights(p: ColdProgress, m: ColdMetrics): ColdInsight[] {
  const out: ColdInsight[] = []

  // 1. Úspěšnost tento týden proti minulému do stejné doby.
  const week = p.scores.find((s) => s.key === 'week')
  if (week && week.current.calls >= PROGRESS.insightMinReached && week.previous.calls >= PROGRESS.insightMinReached) {
    const cur = share(week.current.success)
    const prev = share(week.previous.success)
    const better = cur > prev
    out.push({
      key: 'week-success',
      tone: cur === prev ? 'neutral' : better ? 'good' : 'warn',
      text:
        cur === prev
          ? `Úspěšnost drží: tento týden i minulý týden schůzka z ${ratioPct(week.current.success)} zvednutých hovorů.`
          : `Tento týden domlouváte schůzku z ${ratioPct(week.current.success)} zvednutých hovorů, minulý týden do stejné doby z ${ratioPct(week.previous.success)}.`,
    })
  }

  // 2. Hovorů na schůzku.
  if (p.snapshot.estimate) {
    out.push({
      key: 'per-meeting',
      tone: 'neutral',
      text: `Na jednu schůzku teď potřebujete zhruba ${hovoru(Math.round(p.snapshot.estimate.perMeeting))}, které někdo zvedne (posledních ${PROGRESS.estimateWindowDays} dní).`,
    })
  }

  // 3. Kdy to zvedají: hodina.
  const hours = new Map<number, Slot>()
  const weekdays = new Map<number, Slot>()
  for (const row of m.heatmap.rows) {
    for (const c of row.cells) {
      const h = hours.get(c.hour) ?? { label: `mezi ${c.hour} a ${c.hour + 1}`, calls: 0, reached: 0 }
      h.calls += c.calls
      h.reached += c.reached
      hours.set(c.hour, h)
      const w = weekdays.get(row.weekday) ?? { label: WEEKDAY_NAMES[row.weekday], calls: 0, reached: 0 }
      w.calls += c.calls
      w.reached += c.reached
      weekdays.set(row.weekday, w)
    }
  }
  const hourPick = bestWorst([...hours.values()])
  if (hourPick) {
    out.push({
      key: 'best-hour',
      tone: 'good',
      text: `Nejčastěji to zvedají ${hourPick.best.label} (${pctOf(hourPick.best)}), nejméně ${hourPick.worst.label} (${pctOf(hourPick.worst)}).`,
    })
  }
  const dayPick = bestWorst([...weekdays.values()])
  if (dayPick) {
    out.push({
      key: 'best-weekday',
      tone: 'neutral',
      text: `Nejlépe se dovoláte ${dayPick.best.label} (${pctOf(dayPick.best)}), nejhůř ${dayPick.worst.label} (${pctOf(dayPick.worst)}).`,
    })
  }

  // 4. Obory, které fungují a nefungují.
  const works = m.industries.find((s) => s.key !== NO_KEY && s.mark === 'works')
  if (works) {
    out.push({
      key: 'industry-works',
      tone: 'good',
      text: `Nejlépe vychází obor ${works.label}: schůzka z ${ratioPct(works.totals.bookRate)} dovolaných firem, průměr ${ratioPct(m.totals.bookRate)}.`,
    })
  }
  const fails = m.industries.find((s) => s.key !== NO_KEY && s.mark === 'fails')
  if (fails) {
    out.push({
      key: 'industry-fails',
      tone: 'warn',
      text: `Obor ${fails.label} zatím nefunguje: schůzka z ${ratioPct(fails.totals.bookRate)} dovolaných firem při ${hovoru(fails.totals.calls)}.`,
    })
  }

  // 5. Moc nedovolaných za týden.
  const lw = p.lastWeek
  if (lw.dials >= PROGRESS.unreachedMinCalls && lw.unreached / lw.dials > PROGRESS.unreachedWarn) {
    out.push({
      key: 'unreached',
      tone: 'warn',
      text: `Za posledních 7 dní nikdo nezvedl ${ratioPct({ n: lw.unreached, of: lw.dials })} vytočení. Zkuste volat v jinou hodinu nebo jiný seznam.`,
    })
  }

  // 6. Cíl v posledních pracovních dnech.
  const g = p.recentGoalDays
  if (g.of >= 5) {
    out.push({
      key: 'goal-days',
      tone: g.n * 2 >= g.of ? 'good' : 'warn',
      text: `Cíl ${hovoru(p.goal)} jste za posledních ${plural(g.of, ['pracovní den', 'pracovní dny', 'pracovních dní'])} splnili ${g.n}×.`,
    })
  }

  return out.slice(0, 6)
}
