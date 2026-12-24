import type { TeamNews } from '@/lib/team/stats'

const DAY = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' })
const TAG: Record<string, string> = { new: 'Nové', improvement: 'Vylepšení', fix: 'Oprava' }

/** Novinky pro tým (R-214, TM09): nadpis, text, štítek, datum, odkaz. Text jen jako text. */
export function TeamNewsList({ news }: { news: TeamNews[] }) {
  return (
    <ul className="divide-y divide-navy-100">
      {news.map((n) => (
        <li key={n.id} className="py-4 first:pt-0 last:pb-0">
          <p className="flex flex-wrap items-center gap-2 text-xs text-quiet">
            <span className="rounded-chip bg-navy-50 px-2 py-0.5 font-medium text-navy-700">{TAG[n.tag] ?? 'Novinka'}</span>
            <time dateTime={n.publishedAt} className="font-num">
              {DAY.format(new Date(n.publishedAt))}
            </time>
          </p>
          <h3 className="mt-1.5 font-semibold text-ink">{n.title}</h3>
          <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-ink">{n.body}</p>
          {n.link && (
            <a
              href={n.link}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-navy-500 hover:text-navy-700"
            >
              Víc informací
            </a>
          )}
        </li>
      ))}
    </ul>
  )
}
