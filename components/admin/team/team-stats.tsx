import Link from 'next/link'
import { formatMinutes } from '@/lib/process/time'
import { onTimeShare } from '@/lib/team/stats-model'
import type { MemberStatsRow } from '@/lib/admin/team/stats'

/**
 * Čísla týmu po lidech (R-214, TM09): stejná čísla jako Přehled člověka.
 * Řádky místo tabulky, ať se to vejde i na telefon.
 */
export function TeamStatsTable({ rows }: { rows: MemberStatsRow[] }) {
  const sum = rows.reduce(
    (a, r) => ({ done: a.done + r.stats.doneMonth, open: a.open + r.stats.openProjects, overdue: a.overdue + r.stats.tasksOverdue, month: a.month + r.stats.monthMinutes }),
    { done: 0, open: 0, overdue: 0, month: 0 },
  )
  const cell = 'flex flex-col'
  const dt = 'text-xs text-quiet'
  const dd = 'font-num text-sm text-ink'
  return (
    <div>
      <p className="mb-3 text-sm text-quiet">
        Tento měsíc hotovo <span className="font-num font-medium text-ink">{sum.done}</span>, rozpracováno{' '}
        <span className="font-num font-medium text-ink">{sum.open}</span>, odpracováno{' '}
        <span className="font-num font-medium text-ink">{sum.month ? formatMinutes(sum.month) : '0 min'}</span>
        {sum.overdue > 0 && (
          <>
            , po termínu <span className="font-num font-medium text-danger">{sum.overdue}</span>
          </>
        )}
        .
      </p>
      <ul className="divide-y divide-navy-100">
        {rows.map((r) => {
          const share = onTimeShare(r.stats)
          return (
            <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <Link
                href={`/dashboard/tym/clovek/${r.id}`}
                className="inline-flex min-h-11 items-center font-medium text-ink hover:underline sm:w-48 sm:shrink-0"
              >
                {r.name}
                {r.status === 'disabled' && <span className="ml-2 text-xs font-normal text-quiet">vypnutý</span>}
              </Link>
              <dl className="grid flex-1 grid-cols-3 gap-x-4 gap-y-2 sm:grid-cols-6">
                <div className={cell}>
                  <dt className={dt}>Hotové</dt>
                  <dd className={dd}>{r.stats.doneTotal}</dd>
                  <dd className="text-xs text-quiet">tento měsíc {r.stats.doneMonth}</dd>
                </div>
                <div className={cell}>
                  <dt className={dt}>Rozpracované</dt>
                  <dd className={dd}>{r.stats.openProjects}</dd>
                </div>
                <div className={cell}>
                  <dt className={dt}>Úkoly včas</dt>
                  <dd className={dd}>{share === null ? '–' : `${share} %`}</dd>
                </div>
                <div className={cell}>
                  <dt className={dt}>Po termínu</dt>
                  <dd className={r.stats.tasksOverdue > 0 ? 'font-num text-sm font-medium text-danger' : dd}>{r.stats.tasksOverdue}</dd>
                </div>
                <div className={cell}>
                  <dt className={dt}>Týden</dt>
                  <dd className={dd}>{r.stats.weekMinutes ? formatMinutes(r.stats.weekMinutes) : '0 min'}</dd>
                </div>
                <div className={cell}>
                  <dt className={dt}>Měsíc</dt>
                  <dd className={dd}>{r.stats.monthMinutes ? formatMinutes(r.stats.monthMinutes) : '0 min'}</dd>
                </div>
              </dl>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
