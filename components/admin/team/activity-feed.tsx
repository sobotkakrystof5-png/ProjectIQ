import Link from 'next/link'
import { Clock, ExternalLink, MapPin, Paperclip, Phone } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { ActivityItem } from '@/lib/admin/team/activity'
import { ACTIVITY_LABEL } from '@/lib/admin/team/activity-model'
import { formatMinutes } from '@/lib/process/time'

/**
 * Proud událostí týmu (R-214, TM06): kdo, co, jak, kde, kdy, odkaz na živý web
 * a přílohy, hovory s klienty (TM07). Seskupené po pražských dnech. Serverová komponenta; obnovu bez
 * načtení stránky obstarává ChatLive na stránce.
 */

const DAY = new Intl.DateTimeFormat('cs-CZ', { weekday: 'long', day: 'numeric', month: 'numeric', timeZone: 'Europe/Prague' })
const TIME = new Intl.DateTimeFormat('cs-CZ', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' })
const DAY_KEY = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Prague' })

const KIND_VARIANT: Record<ActivityItem['kind'], 'neutral' | 'confirmed' | 'outline' | 'signal'> = {
  work: 'neutral',
  delivery: 'confirmed',
  message: 'outline',
  review: 'signal',
  call: 'neutral',
}

function groupByDay(items: ActivityItem[]): { key: string; label: string; items: ActivityItem[] }[] {
  const out: { key: string; label: string; items: ActivityItem[] }[] = []
  for (const it of items) {
    const d = new Date(it.at)
    const key = DAY_KEY.format(d)
    const last = out[out.length - 1]
    if (last && last.key === key) last.items.push(it)
    else out.push({ key, label: DAY.format(d), items: [it] })
  }
  return out
}

export function TeamActivityFeed({
  items,
  showMember = true,
  emptyText = 'Zatím se nic nestalo. Jakmile někdo z týmu zapíše práci, odevzdá úkol nebo napíše klientovi, uvidíte to tady.',
}: {
  items: ActivityItem[]
  showMember?: boolean
  emptyText?: string
}) {
  if (items.length === 0) return <p className="text-sm text-quiet">{emptyText}</p>
  return (
    <div className="flex flex-col gap-6">
      {groupByDay(items).map((g) => (
        <section key={g.key} aria-label={g.label}>
          <h3 className="mb-2 text-sm font-semibold first-letter:uppercase text-quiet">{g.label}</h3>
          <ul className="-mx-2 divide-y divide-navy-100">
            {g.items.map((it) => (
              <ActivityRow key={`${it.kind}-${it.id}`} item={it} showMember={showMember} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function ActivityRow({ item: it, showMember }: { item: ActivityItem; showMember: boolean }) {
  return (
    <li className="px-2 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <time dateTime={it.at} className="font-mono text-xs text-quiet">
          {TIME.format(new Date(it.at))}
        </time>
        {showMember && (
          <Link href={`/dashboard/tym/clovek/${it.memberId}`} className="font-semibold text-ink underline-offset-2 hover:underline">
            {it.memberName}
          </Link>
        )}
        <Badge variant={KIND_VARIANT[it.kind]}>{ACTIVITY_LABEL[it.kind]}</Badge>
        {it.projectId && it.projectName && (
          <Link href={`/dashboard/${it.projectId}`} className="min-w-0 truncate text-navy-700 underline-offset-2 hover:underline">
            {it.projectName}
          </Link>
        )}
      </div>

      {it.taskTitle && it.taskId && (
        <p className="mt-1 text-sm text-quiet">
          Úkol:{' '}
          <Link href={`/dashboard/tym/ukoly/${it.taskId}`} className="text-navy-700 underline-offset-2 hover:underline">
            {it.taskTitle}
          </Link>
        </p>
      )}
      {it.title && <p className="mt-1 whitespace-pre-line break-words text-[15px] text-ink">{it.title}</p>}
      {it.body && (
        <p className={`mt-1 whitespace-pre-line break-words text-sm ${it.kind === 'message' ? 'text-ink' : 'text-quiet'}`}>
          {it.kind === 'work' || it.kind === 'delivery' ? <span className="font-medium text-ink">Jak: </span> : null}
          {it.body}
        </p>
      )}

      {(it.place || it.minutes != null || it.link || it.files.length > 0) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-4 text-sm text-quiet">
          {it.minutes != null && it.minutes > 0 && (
            <span className="inline-flex items-center gap-1">
              <Clock size={14} strokeWidth={1.5} aria-hidden="true" />
              {formatMinutes(it.minutes)}
            </span>
          )}
          {it.place && (
            <span className="inline-flex min-w-0 items-center gap-1 break-words">
              {it.kind === 'call' ? (
                <Phone size={14} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <MapPin size={14} strokeWidth={1.5} aria-hidden="true" />
              )}
              {it.place}
            </span>
          )}
          {it.link && (
            <a
              href={it.link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 font-medium text-navy-700 underline-offset-2 hover:underline"
            >
              <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
              Otevřít odkaz
            </a>
          )}
          {it.files.map((f) => (
            <a
              key={f.id}
              href={f.href}
              className="inline-flex min-h-11 min-w-0 items-center gap-1 text-navy-700 underline-offset-2 hover:underline"
            >
              <Paperclip size={14} strokeWidth={1.5} aria-hidden="true" />
              <span className="truncate">{f.filename}</span>
            </a>
          ))}
        </div>
      )}
    </li>
  )
}
