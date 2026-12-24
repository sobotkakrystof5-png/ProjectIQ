import { ExternalLink, Paperclip } from 'lucide-react'
import { formatMinutes } from '@/lib/process/time'
import type { TeamWorkLog } from '@/lib/team/work-model'

/**
 * Zápisy práce (R-214, TM05): kdo, kdy, co, jak, kde, odkaz, obrázky a čas.
 * U zakázky všech lidí z týmu (i předchozího), v Přehledu jen moje.
 */

const dayFmt = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', timeZone: 'Europe/Prague' })

function formatDay(day: string): string {
  return dayFmt.format(new Date(`${day}T12:00:00Z`))
}

export function TeamWorkLogList({ logs, showProject = false }: { logs: TeamWorkLog[]; showProject?: boolean }) {
  if (logs.length === 0) return <p className="text-sm text-quiet">Zatím tu nic není. Co uděláte, zapište tlačítkem Zapsat práci.</p>
  return (
    <ul className="divide-y divide-navy-100">
      {logs.map((l) => (
        <li key={l.id} className="py-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="min-w-0 font-medium text-ink">{l.what}</p>
            <span className="shrink-0 whitespace-nowrap text-xs text-quiet">
              <span className="font-num">{formatDay(l.day)}</span>
              {l.minutes ? <span className="font-num"> · {formatMinutes(l.minutes)}</span> : null}
            </span>
          </div>
          {l.how && <p className="mt-1 whitespace-pre-line text-quiet">{l.how}</p>}
          <p className="mt-1 text-xs text-quiet">
            {[
              l.mine ? null : l.author,
              showProject ? l.projectName : null,
              l.taskTitle ? `Úkol: ${l.taskTitle}` : null,
              l.itemBody ? `Položka: ${l.itemBody.length > 60 ? `${l.itemBody.slice(0, 59)}…` : l.itemBody}` : null,
              l.place,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {(l.link || l.files.length > 0) && (
            <div className="mt-1 flex flex-wrap gap-x-3">
              {l.link && (
                <a
                  href={l.link}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex min-h-11 items-center gap-1.5 text-navy-700 underline underline-offset-2"
                >
                  <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
                  Otevřít na webu
                </a>
              )}
              {l.files.map((f) => (
                <a
                  key={f.id}
                  href={`/api/tym/prace/soubory/${f.id}`}
                  className="inline-flex min-h-11 max-w-full items-center gap-1.5 text-navy-700 underline underline-offset-2"
                >
                  <Paperclip size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span className="truncate">{f.filename}</span>
                </a>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
