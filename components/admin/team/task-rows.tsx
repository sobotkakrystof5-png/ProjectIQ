import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { TaskStatusBadge } from '@/components/team/task-list'
import { TaskDeliveryCard } from '@/components/team/task-parts'
import type { AdminTaskRow } from '@/lib/admin/team/tasks'
import { dueLabel } from '@/lib/team/tasks-model'
import { cn } from '@/lib/utils'
import { TeamTaskReview } from './task-review'

// Výpisy úkolů týmu v adminu (R-214, TM04).

export const ADMIN_TASK_FILES = '/api/tym-ukoly/soubory'

export function AdminTaskRows({ tasks, today, showMember = true }: { tasks: AdminTaskRow[]; today: string; showMember?: boolean }) {
  return (
    <ul className="divide-y divide-navy-100 overflow-hidden rounded-chip border border-navy-100">
      {tasks.map((t) => {
        const due = ['approved', 'cancelled', 'submitted'].includes(t.status) ? null : dueLabel(t.dueOn, today)
        const meta = [showMember ? t.memberName : null, t.projectName ?? 'Bez zakázky', due].filter(Boolean)
        return (
          <li key={t.id}>
            <Link href={`/dashboard/tym/ukoly/${t.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-navy-50">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 truncate font-medium text-ink">{t.title}</span>
                  <TaskStatusBadge task={t} />
                </div>
                <p className={cn('mt-0.5 truncate text-sm', t.overdue ? 'text-danger' : 'text-quiet')}>{meta.join(' · ')}</p>
              </div>
              <ChevronRight size={18} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

/** Odevzdané úkoly s posledním odevzdáním a tlačítky Schválit / Vrátit. */
export function AdminReviewList({ tasks }: { tasks: AdminTaskRow[] }) {
  return (
    <ul className="flex flex-col gap-4">
      {tasks.map((t) => (
        <li key={t.id} className="flex flex-col gap-3 rounded-chip border border-navy-100 p-4">
          <div>
            <Link
              href={`/dashboard/tym/ukoly/${t.id}`}
              className="inline-flex min-h-11 items-center font-semibold text-ink underline-offset-4 hover:underline"
            >
              {t.title}
            </Link>
            <p className="text-sm text-quiet">{[t.memberName, t.projectName ?? 'Bez zakázky'].join(' · ')}</p>
          </div>
          {t.delivery && <TaskDeliveryCard delivery={t.delivery} fileBase={ADMIN_TASK_FILES} label="Odevzdáno" />}
          <TeamTaskReview taskId={t.id} status={t.status} memberName={t.memberName} />
        </li>
      ))}
    </ul>
  )
}
