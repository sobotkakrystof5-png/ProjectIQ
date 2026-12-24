import Link from 'next/link'
import { CALENDAR_LABEL, calendarHref, itemsByDay, type CalendarItem, type CalendarKind } from '@/lib/team/calls-model'
import { formatDayLong } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

/**
 * Kalendář člověka z týmu (R-214, TM07): na počítači mřížka měsíce, na
 * telefonu seznam dnů. Úkoly, etapy, termíny zakázek, další kroky z hovorů
 * a schůzky k zakázkám (jen ke čtení). Tón jen tam, kde něco znamená
 * (po termínu, R-103).
 */

const TIME = new Intl.DateTimeFormat('cs-CZ', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' })
const WEEKDAYS = ['po', 'út', 'st', 'čt', 'pá', 'so', 'ne']

const KIND_CLASS: Record<CalendarKind, string> = {
  meeting: 'border-l-navy-700 bg-navy-50',
  call_step: 'border-l-navy-500 bg-surface',
  task_due: 'border-l-navy-700 bg-surface',
  task_planned: 'border-l-navy-300 bg-surface',
  phase: 'border-l-navy-300 bg-navy-50',
  project: 'border-l-navy-900 bg-navy-100',
}

function label(it: CalendarItem): string {
  const when = it.kind === 'meeting' && it.startsAt ? `${TIME.format(new Date(it.startsAt))} ` : ''
  return `${when}${it.title}`
}

function late(it: CalendarItem, today: string): boolean {
  const done = it.status === 'done' || it.status === 'submitted'
  return !done && (it.kind === 'task_due' || it.kind === 'call_step' || it.kind === 'phase') && (it.endsOn ?? '9999') < today
}

function Chip({ it, today, compact }: { it: CalendarItem; today: string; compact?: boolean }) {
  const href = calendarHref(it)
  const body = (
    <>
      <span className="sr-only">{CALENDAR_LABEL[it.kind]}: </span>
      <span className={cn('block truncate', late(it, today) && 'text-danger')}>{label(it)}</span>
      {!compact && it.projectName && it.kind !== 'project' && <span className="block truncate text-xs text-quiet">{it.projectName}</span>}
    </>
  )
  const cls = cn('block rounded-[6px] border-l-[3px] px-2 text-left text-ink', KIND_CLASS[it.kind], compact ? 'py-0.5 text-xs' : 'min-h-11 py-1.5 text-sm')
  return href ? (
    <Link href={href} className={cn(cls, 'hover:underline')} title={`${CALENDAR_LABEL[it.kind]}: ${it.title}`}>
      {body}
    </Link>
  ) : (
    <span className={cls}>{body}</span>
  )
}

export function TeamCalendarMonth({ month, days, items, today }: { month: string; days: string[]; items: CalendarItem[]; today: string }) {
  const byDay = itemsByDay(items)
  const listDays = days.filter((d) => d.startsWith(month) && (byDay.get(d)?.length ?? 0) > 0)

  return (
    <>
      <div className="hidden overflow-hidden rounded-card border border-navy-100 bg-surface md:block">
        <div className="grid grid-cols-7 border-b border-navy-100 bg-navy-50 text-center text-xs font-medium uppercase text-quiet">
          {WEEKDAYS.map((w) => (
            <div key={w} className="py-2">
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const list = byDay.get(d) ?? []
            const other = !d.startsWith(month)
            return (
              <div key={d} className={cn('min-h-28 min-w-0 border-b border-r border-navy-100 p-1.5', other && 'bg-ground/60')}>
                <div
                  className={cn(
                    'mb-1 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 font-num text-xs',
                    d === today ? 'bg-navy-700 font-semibold text-white' : other ? 'text-quiet/70' : 'text-quiet',
                  )}
                >
                  {Number(d.slice(8))}
                </div>
                <div className="flex flex-col gap-1">
                  {list.slice(0, 4).map((it) => (
                    <Chip key={`${it.kind}-${it.refId}`} it={it} today={today} compact />
                  ))}
                  {list.length > 4 && <span className="px-1 text-xs text-quiet">+ {list.length - 4} další</span>}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="flex flex-col gap-5 md:hidden">
        {listDays.length === 0 ? (
          <p className="text-sm text-quiet">V tomhle měsíci nic naplánovaného nemáte.</p>
        ) : (
          listDays.map((d) => (
            <section key={d} aria-label={formatDayLong(d)}>
              <h3 className={cn('mb-2 text-sm font-semibold first-letter:uppercase', d === today ? 'text-navy-700' : 'text-quiet')}>
                {d === today ? 'Dnes · ' : ''}
                {formatDayLong(d)}
              </h3>
              <div className="flex flex-col gap-1.5">
                {(byDay.get(d) ?? []).map((it) => (
                  <Chip key={`${it.kind}-${it.refId}`} it={it} today={today} />
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </>
  )
}
