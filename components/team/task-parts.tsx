import { ExternalLink, FileText, ImageIcon } from 'lucide-react'
import { formatSize } from '@/lib/project-documents/model'
import type { TaskDelivery, TaskEvent } from '@/lib/team/tasks'
import { taskEventLine } from '@/lib/team/tasks-model'

// Části úkolu sdílené prostorem /tym a adminem (R-214, TM04): odevzdání
// a historie. Soubory vydávají jen naše routy (`fileBase`), odkazy jen https.

const WHEN = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague',
  day: 'numeric',
  month: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

export const formatWhen = (iso: string): string => WHEN.format(new Date(iso)).replace(/\s/g, ' ')

export function TaskDeliveryCard({ delivery, fileBase, label }: { delivery: TaskDelivery; fileBase: string; label: string }) {
  return (
    <article className="rounded-chip border border-navy-100 bg-surface p-4">
      <p className="font-num text-xs text-quiet">
        {label} · {formatWhen(delivery.createdAt)}
      </p>
      <p className="mt-2 whitespace-pre-line text-[15px] text-ink">{delivery.what}</p>
      {delivery.how && (
        <>
          <p className="mt-3 text-xs font-medium uppercase tracking-[0.08em] text-quiet">Jak a kde</p>
          <p className="mt-1 whitespace-pre-line text-sm text-ink">{delivery.how}</p>
        </>
      )}
      {delivery.links.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1">
          {delivery.links.map((l) => (
            <li key={l}>
              <a
                href={l}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex min-h-11 max-w-full items-center gap-1.5 text-sm text-navy-700 underline-offset-4 hover:underline"
              >
                <ExternalLink size={14} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{l.replace(/^https:\/\//, '')}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {delivery.files.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {delivery.files.map((f) => (
            <li key={f.id}>
              <a
                href={`${fileBase}/${f.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-chip border border-navy-100 px-3 text-sm text-ink hover:border-navy-300 hover:bg-navy-50"
              >
                {f.mime.startsWith('image/') ? (
                  <ImageIcon size={16} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
                ) : (
                  <FileText size={16} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
                )}
                <span className="max-w-[14rem] truncate">{f.filename}</span>
                <span className="font-num text-xs text-quiet">{formatSize(f.size)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}

/** Historie úkolu, nejstarší nahoře. `memberName` = jméno člověka z týmu. */
export function TaskHistory({ events, memberName }: { events: TaskEvent[]; memberName: string }) {
  if (events.length === 0) return null
  return (
    <ol className="flex flex-col gap-3 border-l border-navy-100 pl-4">
      {events.map((e) => {
        const who = e.actor === 'admin' ? 'Kryštof' : e.actor === 'system' ? 'Systém' : memberName
        return (
          <li key={e.id} className="relative">
            <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-navy-300" aria-hidden="true" />
            <p className="text-sm text-ink">{taskEventLine(e.kind, who, e.body)}</p>
            {e.kind === 'returned' && e.body && <p className="mt-0.5 whitespace-pre-line text-sm text-quiet">„{e.body}“</p>}
            <p className="font-num text-xs text-quiet">{formatWhen(e.createdAt)}</p>
          </li>
        )
      })}
    </ol>
  )
}
