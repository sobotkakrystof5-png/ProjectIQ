import Link from 'next/link'
import { ArrowRight, PhoneCall } from 'lucide-react'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { loadColdToday } from '@/lib/admin/cold/today'
import { coldFirmHrefFor } from '@/lib/admin/cold/links'
import { formatColdWhen } from '@/lib/admin/cold/model'
import { plural } from '@/lib/ws/plural'
import { cn } from '@/lib/utils'
import { TodayStrip } from '@/components/admin/cold/progress/today-strip'

/**
 * Cold calling na Dnes (R-179, CC05): Zavolat v termínu na dnešek a „Proběhla
 * schůzka?". Bez obojího se neukáže. Načítá se zvlášť, ať nezdrží zbytek Dnes.
 */
export async function ColdTodayCard({ nowIso }: { nowIso: string }) {
  const now = new Date(nowIso)
  const data = await loadColdToday(now)
  if (!data) return null
  const rowClass = '-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-chip px-2 py-1.5 hover:bg-navy-50'
  return (
    <Card className="min-w-0 p-5">
      <h2 className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
        <span className="text-navy-500">
          <PhoneCall size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        Cold calling
      </h2>

      <div className="mt-4">
        <TodayStrip snapshot={data.snapshot} compact />
      </div>

      {data.callbacks > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium text-ink">
            Zavolat v termínu <span className="font-normal text-quiet">· {plural(data.callbacks, ['firma', 'firmy', 'firem'])}</span>
          </p>
          <ul className="mt-1 space-y-1">
            {data.nextCallbacks.map((c) => (
              <li key={c.leadId}>
                <Link href={coldFirmHrefFor(c.leadId)} className={rowClass}>
                  <span className="truncate text-sm text-ink">{c.company}</span>
                  <span className="shrink-0 text-xs text-quiet">{formatColdWhen(c.nextCallAt, now)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.meetings.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium text-ink">Proběhla schůzka?</p>
          <ul className="mt-1 space-y-1">
            {data.meetings.slice(0, 3).map((m) => (
              <li key={m.leadId}>
                <Link href={coldFirmHrefFor(m.leadId)} className={rowClass}>
                  <span className="truncate text-sm text-ink">{m.company}</span>
                  <span className="shrink-0 text-xs text-quiet">{formatColdWhen(m.meetingAt, now)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {data.meetings.length > 3 && (
            <p className="mt-1 text-xs text-quiet">a další {data.meetings.length - 3}</p>
          )}
        </div>
      )}

      <Link
        href="/dashboard/cold-calling?pohled=volat"
        className="mt-3 inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-navy-700 hover:text-navy-900"
      >
        {data.queued > 0 || data.callbacks > 0
          ? data.snapshot.calls > 0
            ? 'Pokračovat ve volání'
            : 'Začít volat'
          : data.meetings.length > 0
            ? 'Zapsat, jak dopadly'
            : 'Otevřít cold calling'}
        <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
      </Link>
    </Card>
  )
}
