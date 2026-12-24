import Link from 'next/link'
import { ListChecks } from 'lucide-react'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { adminDb } from '@/lib/admin/db'
import { isTeamReady } from '@/lib/admin/team/service'
import { isTasksReady, teamTaskCounts } from '@/lib/admin/team/tasks'
import { workReviewCount } from '@/lib/admin/team/work'
import { plural } from '@/lib/ws/plural'
import { formatHours } from '@/lib/process/time'
import { cn } from '@/lib/utils'

/**
 * Tým na Dnes (R-214, TM04–TM06): hotová práce a úkoly ke kontrole, úkoly po
 * termínu, co dnes tým zapsal (odkaz na Co se děje) a Zadat úkol.
 * Jen když je v týmu aspoň jeden člověk. Načítá se zvlášť ve vlastním
 * Suspense (jako cold calling, CC05), ať nezdrží dávku Dnes.
 */
export async function TeamTodayCard() {
  if (!(await isTeamReady().catch(() => false)) || !(await isTasksReady().catch(() => false))) return null
  const [people, counts, work, todayRows] = await Promise.all([
    adminDb`SELECT count(*)::int AS n FROM team.members WHERE status <> 'disabled'`.catch(() => [{ n: 0 }]),
    teamTaskCounts().catch(() => ({ review: 0, overdue: 0 })),
    workReviewCount().catch(() => 0),
    adminDb`
      SELECT (SELECT count(*)::int FROM team.work_log
               WHERE created_at >= (date_trunc('day', now() AT TIME ZONE 'Europe/Prague') AT TIME ZONE 'Europe/Prague')) AS logs,
             (SELECT COALESCE(sum(minutes), 0)::int FROM team.work_log
               WHERE created_at >= (date_trunc('day', now() AT TIME ZONE 'Europe/Prague') AT TIME ZONE 'Europe/Prague')) AS minutes
    `.catch(() => [{ logs: 0, minutes: 0 }]),
  ])
  const today = todayRows[0] as { logs?: number; minutes?: number } | undefined
  const logsToday = Number(today?.logs ?? 0)
  const minutesToday = Number(today?.minutes ?? 0)
  if (Number((people[0] as { n: number } | undefined)?.n ?? 0) === 0) return null
  const rowClass = '-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-chip px-2 py-1.5 hover:bg-navy-50'

  return (
    <Card className="min-w-0 p-5">
      <h2 className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
        <span className="text-navy-500">
          <ListChecks size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        Tým
      </h2>
      <ul className="mt-3 space-y-1">
        {work > 0 && (
          <li>
            <Link href="/dashboard/tym#ke-kontrole" className={rowClass}>
              <span className="text-sm font-medium text-ink">Hotová práce pro klienta</span>
              <span className="shrink-0 text-sm text-quiet">{plural(work, ['položka', 'položky', 'položek'])}</span>
            </Link>
          </li>
        )}
        {counts.review > 0 && (
          <li>
            <Link href="/dashboard/tym#ke-kontrole" className={rowClass}>
              <span className="text-sm font-medium text-ink">Ke kontrole</span>
              <span className="shrink-0 text-sm text-quiet">{plural(counts.review, ['úkol', 'úkoly', 'úkolů'])}</span>
            </Link>
          </li>
        )}
        {counts.overdue > 0 && (
          <li>
            <Link href="/dashboard/tym#ukoly" className={rowClass}>
              <span className="text-sm font-medium text-danger">Po termínu</span>
              <span className="shrink-0 text-sm text-quiet">{plural(counts.overdue, ['úkol', 'úkoly', 'úkolů'])}</span>
            </Link>
          </li>
        )}
        <li>
          <Link href="/dashboard/tym/deje" className={rowClass}>
            <span className="text-sm font-medium text-ink">{logsToday > 0 ? 'Dnes zapsali' : 'Co se děje'}</span>
            <span className="shrink-0 text-sm text-quiet">
              {logsToday > 0
                ? `${plural(logsToday, ['zápis', 'zápisy', 'zápisů'])}${minutesToday > 0 ? ` · ${formatHours(minutesToday)}` : ''}`
                : 'dnes zatím nic'}
            </span>
          </Link>
        </li>
        <li>
          <Link href="/dashboard/tym#zadat-ukol" className={rowClass}>
            <span className="text-sm text-navy-700">Zadat úkol</span>
          </Link>
        </li>
      </ul>
    </Card>
  )
}
