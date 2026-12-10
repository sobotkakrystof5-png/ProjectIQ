import Link from 'next/link'
import { ChevronDown, Sunrise } from 'lucide-react'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { loadBriefing } from '@/lib/admin/briefing/load'
import { type Briefing, briefingCounts, isBriefingEmpty, todayExtras, TODAY_EXTRA_LABELS } from '@/lib/admin/briefing/model'
import { cn } from '@/lib/utils'

const rowClass = 'flex min-h-[44px] items-center justify-between gap-3 rounded-chip px-3 py-2 text-sm hover:bg-navy-50'

/**
 * Ranní přehled na Dnes (R-189, RP01): totéž co e-mail v 7:00. Nahoře řádek
 * s počty (vede tam, kde věci jsou), pod ním jen to, co Dnes jinde nemá:
 * nabídky, koncepty faktur, dnes splatné a včerejší cold calling. Načítá se
 * zvlášť, ať nezdrží zbytek Dnes. Bez čehokoli se neukáže.
 */
export async function BriefingTodayCard({ nowIso }: { nowIso: string }) {
  const briefing = await loadBriefing(new Date(nowIso))
  return <BriefingTodayView briefing={briefing} />
}

/** Vykreslení bez načítání: zvlášť kvůli ověření vzhledu s vymyšlenými daty. */
export function BriefingTodayView({ briefing }: { briefing: Briefing }) {
  const extras = todayExtras(briefing)
  if (isBriefingEmpty(briefing) && extras.length === 0) return null
  const counts = briefingCounts(briefing)

  return (
    <Card className="min-w-0 p-0 sm:p-0">
      <details open className="group">
        <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 rounded-box px-5 py-3 sm:px-6 [&::-webkit-details-marker]:hidden">
          <span className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
            <span className="text-navy-500">
              <Sunrise size={16} strokeWidth={1.5} aria-hidden="true" />
            </span>
            Ranní přehled
          </span>
          <span className="flex items-center gap-2 text-xs text-quiet">
            <span className="hidden sm:inline sm:group-open:hidden">Rozbalit</span>
            <span className="hidden sm:group-open:inline">Sbalit</span>
            <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" className="transition-transform group-open:rotate-180" />
          </span>
        </summary>

        <div className="px-5 pb-5 sm:px-6 sm:pb-6">
          {counts.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Co dnes čeká">
              {counts.map((c) => (
                <li key={c.key}>
                  <Link
                    href={c.href}
                    className="inline-flex min-h-11 items-center gap-1 rounded-chip border border-navy-100 px-3 text-sm text-ink transition-colors hover:bg-navy-50"
                  >
                    <span className="font-num font-medium">{c.label.split(' ')[0]}</span>
                    {c.label.slice(c.label.indexOf(' ') + 1)}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {extras.length > 0 && (
            <ul className={cn('-mx-3', counts.length > 0 && 'mt-3')}>
              {extras.map((line, i) => (
                <li key={`${line.kind}-${i}`}>
                  <Link href={line.href} className={rowClass}>
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">{line.text}</span>
                      {line.detail && <span className="block truncate text-xs text-quiet">{line.detail}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-quiet">{TODAY_EXTRA_LABELS[line.kind]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </Card>
  )
}
