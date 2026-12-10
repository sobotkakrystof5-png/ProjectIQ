import Link from 'next/link'
import { ArrowRight, BookCheck, Check } from 'lucide-react'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { loadDiaryToday, type DiaryToday } from '@/lib/admin/diary/today'
import { cn } from '@/lib/utils'

/**
 * Efektivita na Dnes (R-189): nejdůležitější věci dne a kolik je hotovo.
 * Večer, když zítřek není naplánovaný, vede rovnou do plánování.
 */
export async function DiaryTodayCard({ nowIso }: { nowIso: string }) {
  const data = await loadDiaryToday(new Date(nowIso))
  return data ? <DiaryTodayCardView data={data} /> : null
}

export function DiaryTodayCardView({ data }: { data: DiaryToday }) {
  const { completion: c } = data
  const hasPriorities = c.prioritiesPlanned > 0
  return (
    <Card className="min-w-0 p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
          <span className="text-navy-500">
            <BookCheck size={16} strokeWidth={1.5} aria-hidden="true" />
          </span>
          Efektivita
        </h2>
        {c.planned > 0 && (
          <span className="font-num text-xs text-quiet">
            {c.done} z {c.planned} hotovo
          </span>
        )}
      </div>

      {data.top.length > 0 ? (
        <>
          <p className="mt-4 text-sm font-medium text-ink">{hasPriorities ? 'Nejdůležitější dnes' : 'Na řadě'}</p>
          <ul className="mt-1 space-y-1">
            {data.top.map((item) => (
              <li key={item.id} className="flex min-h-9 items-start gap-2 py-1 text-sm">
                <span
                  className={cn(
                    'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border',
                    item.status === 'done' ? 'border-navy-700 bg-navy-700 text-white' : 'border-navy-300',
                  )}
                  aria-hidden
                >
                  {item.status === 'done' && <Check size={12} strokeWidth={2.5} />}
                </span>
                <span className={cn('min-w-0 break-words', item.status === 'done' ? 'text-quiet line-through' : 'text-ink')}>
                  {item.text}
                  <span className="sr-only">{item.status === 'done' ? ' (hotovo)' : ''}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-4 text-sm text-quiet">{c.planned > 0 ? 'Všechno z dneška je hotové.' : 'Na dnešek nemáte plán.'}</p>
      )}

      <Link
        href={data.planTomorrow ? '/dashboard/efektivita?pohled=zitra' : '/dashboard/efektivita?pohled=dnes'}
        className="mt-3 inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-navy-700 hover:text-navy-900"
      >
        {data.planTomorrow ? 'Naplánovat zítřek' : c.planned > 0 ? 'Otevřít deník' : 'Naplánovat dnešek'}
        <ArrowRight size={15} strokeWidth={1.5} aria-hidden />
      </Link>
    </Card>
  )
}
