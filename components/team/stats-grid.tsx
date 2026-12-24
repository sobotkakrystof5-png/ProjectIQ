import { formatMinutes } from '@/lib/process/time'
import { onTimeShare, projectsWord, type TeamStats } from '@/lib/team/stats-model'

function overdueText(n: number): string {
  if (n === 1) return '1 úkol je teď po termínu'
  if (n <= 4) return `${n} úkoly jsou teď po termínu`
  return `${n} úkolů je teď po termínu`
}

/**
 * Čísla člověka z týmu (R-214, TM09): Přehled v `/tym` i admin (detail člověka).
 * Jen tokeny, které mají obě kostry (Dílky ve `/tym` i v adminu).
 */
export function TeamStatsGrid({ stats }: { stats: TeamStats }) {
  const share = onTimeShare(stats)
  const doneTasks = stats.tasksOnTime + stats.tasksLate
  const tile = 'rounded-box border border-navy-100 bg-surface p-4'
  const label = 'text-sm text-quiet'
  const big = 'mt-1 font-num text-2xl font-semibold text-ink'
  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className={tile}>
        <dt className={label}>Hotové zakázky</dt>
        <dd className={big}>{stats.doneTotal}</dd>
        <dd className="mt-1 text-sm text-quiet">
          tento měsíc <span className="font-num font-medium text-ink">{stats.doneMonth}</span>
        </dd>
      </div>
      <div className={tile}>
        <dt className={label}>Rozpracované</dt>
        <dd className={big}>{stats.openProjects}</dd>
        {stats.phases.length > 0 ? (
          <dd className="mt-1 space-y-0.5 text-sm text-quiet">
            {stats.phases.slice(0, 4).map((p) => (
              <p key={p.name} className="flex justify-between gap-2">
                <span className="min-w-0 truncate">{p.name}</span>
                <span className="font-num text-ink">{p.count}</span>
              </p>
            ))}
          </dd>
        ) : (
          <dd className="mt-1 text-sm text-quiet">{stats.openProjects === 0 ? 'Nic rozpracovaného' : projectsWord(stats.openProjects)}</dd>
        )}
      </div>
      <div className={tile}>
        <dt className={label}>Úkoly hotové včas</dt>
        <dd className={big}>{share === null ? '–' : `${share} %`}</dd>
        <dd className="mt-1 text-sm text-quiet">
          {doneTasks === 0 ? 'Zatím žádný hotový úkol s termínem' : `${stats.tasksOnTime} včas, ${stats.tasksLate} po termínu`}
        </dd>
        {stats.tasksOverdue > 0 && (
          <dd className="mt-1 text-sm font-medium text-danger">
            {overdueText(stats.tasksOverdue)}
          </dd>
        )}
      </div>
      <div className={tile}>
        <dt className={label}>Odpracováno tento týden</dt>
        <dd className={big}>{stats.weekMinutes ? formatMinutes(stats.weekMinutes) : '0 min'}</dd>
        <dd className="mt-1 text-sm text-quiet">
          tento měsíc <span className="font-num font-medium text-ink">{stats.monthMinutes ? formatMinutes(stats.monthMinutes) : '0 min'}</span>
        </dd>
      </div>
    </dl>
  )
}
