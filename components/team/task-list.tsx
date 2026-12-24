import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { TEAM_TASKS_PATH } from '@/lib/team/paths'
import {
  dueLabel,
  formatTaskDay,
  TASK_STATUS_LABEL,
  taskTone,
  type TeamTaskItem,
} from '@/lib/team/tasks-model'
import { cn } from '@/lib/utils'

/** Štítek stavu úkolu; po termínu má přednost. */
export function TaskStatusBadge({ task }: { task: Pick<TeamTaskItem, 'status' | 'overdue'> }) {
  return (
    <Badge variant={taskTone(task.status, task.overdue)}>
      {task.overdue && task.status !== 'returned' ? 'Po termínu' : TASK_STATUS_LABEL[task.status]}
    </Badge>
  )
}

/** Řádky úkolů: název, zakázka, plán a termín. Celý řádek vede na detail. */
export function TeamTaskList({ tasks, today, showProject = true }: { tasks: TeamTaskItem[]; today: string; showProject?: boolean }) {
  return (
    <ul className="divide-y divide-navy-100 overflow-hidden rounded-box border border-navy-100 bg-surface">
      {tasks.map((t) => {
        const due = dueLabel(t.dueOn, today)
        const meta = [
          showProject ? (t.projectName ?? 'Bez zakázky') : null,
          t.plannedOn && !['submitted', 'approved', 'cancelled'].includes(t.status)
            ? t.plannedOn === today
              ? 'Naplánováno na dnes'
              : `Naplánováno na ${formatTaskDay(t.plannedOn)}`
            : null,
        ].filter(Boolean)
        return (
          <li key={t.id}>
            <Link
              href={`${TEAM_TASKS_PATH}/${t.id}`}
              className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-navy-50 md:px-5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 truncate font-semibold text-ink">{t.title}</span>
                  <TaskStatusBadge task={t} />
                </div>
                {meta.length > 0 && <p className="mt-0.5 truncate text-sm text-quiet">{meta.join(' · ')}</p>}
                {due && !['submitted', 'approved', 'cancelled'].includes(t.status) && (
                  <p className={cn('mt-0.5 text-sm sm:hidden', t.overdue ? 'text-danger' : 'text-quiet')}>{due}</p>
                )}
                {t.status === 'returned' && t.feedback && (
                  <p className="mt-1 line-clamp-2 text-sm text-danger">Co opravit: {t.feedback}</p>
                )}
              </div>
              {due && !['submitted', 'approved', 'cancelled'].includes(t.status) && (
                <span className={cn('hidden shrink-0 text-sm sm:block', t.overdue ? 'text-danger' : 'text-quiet')}>{due}</span>
              )}
              <ChevronRight size={18} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
