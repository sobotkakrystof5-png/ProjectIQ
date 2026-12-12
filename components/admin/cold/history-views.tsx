import Link from 'next/link'
import { ChevronLeft, ChevronRight, Folder, FolderOpen } from 'lucide-react'
import { EmptyState } from '@/components/ws/brand'
import { CARD_CLASS, SECTION_LABEL } from '@/components/admin/card'
import { Stat } from '@/components/admin/stats/stat'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FirmPanelRoute } from '@/components/admin/cold/firm-panel-route'
import type { ColdDayFolder, ColdHistoryDay, ColdHistoryTotals } from '@/lib/admin/cold/history'
import type { ColdLeadDetail } from '@/lib/admin/cold/firms'
import { COLD_OUTCOME_LABELS, type ColdOutcome } from '@/lib/admin/cold/model'
import { formatClock, formatDayLong, formatRelativeDay, pragueToday } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

/**
 * Cold calling › Historie: složky po dnech volání → podsložky podle nahraného
 * seznamu → jednotlivé hovory. Proklik na hovor otevře panel firmy s tím hovorem
 * zvýrazněným, celou historií, poznámkou k doplnění a „Zavolat znovu".
 * Data: `lib/admin/cold/history.ts`. Navigaci a prázdné stavy dodá `views.tsx`.
 */

const PATH = '/dashboard/cold-calling'

export const historyHref = (q: { den?: string; pred?: string; hovor?: string } = {}): string => {
  const p = new URLSearchParams({ pohled: 'historie' })
  if (q.den) p.set('den', q.den)
  if (q.pred) p.set('pred', q.pred)
  if (q.hovor) p.set('hovor', q.hovor)
  return `${PATH}?${p.toString()}`
}

export const callAgainHref = (leadId: string): string => `${PATH}?pohled=volat&firma=${leadId}`

const OUTCOME_BADGE: Record<ColdOutcome, 'neutral' | 'confirmed' | 'strong' | 'danger'> = {
  no_answer: 'neutral',
  later: 'neutral',
  bad_number: 'neutral',
  not_interested: 'neutral',
  no_point: 'neutral',
  callback: 'confirmed',
  warm: 'strong',
  meeting: 'strong',
  do_not_call: 'danger',
}

const plural = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many)
const calls = (n: number) => `${n} ${plural(n, 'hovor', 'hovory', 'hovorů')}`
const meetings = (n: number) => `${n} ${plural(n, 'schůzka', 'schůzky', 'schůzek')}`

/** „1 h 15 min", „12 min", „40 s". */
export function formatTalk(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** „dnes · úterý 8. prosince", u jiného roku i rok. */
export function dayTitle(day: string, now: Date): string {
  const today = pragueToday(now)
  const long = formatDayLong(day)
  const year = day.slice(0, 4) !== today.slice(0, 4) ? ` ${day.slice(0, 4)}` : ''
  const rel = formatRelativeDay(day, today)
  return rel === 'dnes' || rel === 'včera' ? `${rel} · ${long}${year}` : `${long}${year}`
}

function totalsLine(t: ColdHistoryTotals): string {
  if (t.calls === 0) return 'bez hovorů'
  return [calls(t.reached), t.calls > t.reached ? `vytočeno ${t.calls}` : null, t.meetings > 0 ? meetings(t.meetings) : null, t.warm > 0 ? `${t.warm}× zájem` : null].filter(Boolean).join(' · ')
}

function folderLine(f: ColdHistoryTotals & { uploaded: boolean }): string {
  if (f.calls === 0) return 'nahráno, zatím nevoláno'
  return [totalsLine(f), f.uploaded ? 'nahráno tento den' : null].filter(Boolean).join(' · ')
}

// ─── Seznam dnů ──────────────────────────────────────────────────────────────

export function HistoryDays({ days, olderBefore, newerHref, nowIso }: { days: ColdHistoryDay[]; olderBefore: string | null; newerHref: string | null; nowIso: string }) {
  const now = new Date(nowIso)
  if (days.length === 0) {
    return (
      <EmptyState
        size="large"
        title="Zatím žádný hovor"
        description="Každý den, kdy budete volat, tu bude mít vlastní složku se seznamy a jednotlivými hovory."
        action={
          <Button asChild>
            <Link href={`${PATH}?pohled=volat`}>Začít volat</Link>
          </Button>
        }
      />
    )
  }
  return (
    <div className="flex flex-col gap-4">
      {days.map((d) => (
        <section key={d.day} aria-labelledby={`den-${d.day}`} className={cn(CARD_CLASS, 'p-0 sm:p-0')}>
          <Link
            href={historyHref({ den: d.day })}
            className="flex min-h-[56px] flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-t-box px-5 py-3 hover:bg-navy-50 dark:hover:bg-navy-800 sm:px-6"
          >
            <span id={`den-${d.day}`} className="flex items-center gap-2 text-base font-semibold text-ink">
              <FolderOpen size={18} strokeWidth={1.5} aria-hidden className="text-navy-700 dark:text-navy-200" />
              {cap(dayTitle(d.day, now))}
            </span>
            <span className="font-num text-sm text-quiet">
              {totalsLine(d)}
              {d.talkS > 0 ? ` · čas volání ${formatTalk(d.talkS)}` : ''}
            </span>
          </Link>
          <ul className="border-t border-navy-100 dark:border-navy-800">
            {d.folders.map((f) => (
              <li key={f.key} className="border-b border-navy-100 last:border-b-0 dark:border-navy-800">
                <Link
                  href={`${historyHref({ den: d.day })}#slozka-${f.key}`}
                  className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-5 py-2 pl-11 hover:bg-navy-50 dark:hover:bg-navy-800 sm:px-6 sm:pl-12"
                >
                  <span className="flex min-w-0 items-center gap-2 text-sm text-ink">
                    <Folder size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-quiet" />
                    <span className="truncate font-medium">{f.name}</span>
                    {f.fileName && f.fileName !== f.name && <span className="hidden truncate text-quiet sm:inline">{f.fileName}</span>}
                  </span>
                  <span className="font-num text-xs text-quiet">{folderLine(f)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {(olderBefore || newerHref) && (
        <nav aria-label="Starší a novější dny" className="flex flex-wrap justify-between gap-2">
          {newerHref ? (
            <Button asChild variant="ghost">
              <Link href={newerHref}>
                <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
                Nejnovější dny
              </Link>
            </Button>
          ) : (
            <span />
          )}
          {olderBefore && (
            <Button asChild variant="outline">
              <Link href={historyHref({ pred: olderBefore })}>
                Starší dny
                <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
              </Link>
            </Button>
          )}
        </nav>
      )}
    </div>
  )
}

// ─── Jeden den ───────────────────────────────────────────────────────────────

function FolderSection({ day, folder, activeCallId }: { day: string; folder: ColdDayFolder; activeCallId: string | null }) {
  const listQuery = folder.listId ? `&seznam=${folder.listId}` : ''
  return (
    <details id={`slozka-${folder.key}`} open className={cn(CARD_CLASS, 'group scroll-mt-24 p-0 sm:p-0')}>
      <summary className="flex min-h-[56px] cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-box px-5 py-3 hover:bg-navy-50 dark:hover:bg-navy-800 sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <Folder size={18} strokeWidth={1.5} aria-hidden className="shrink-0 text-navy-700 group-open:hidden dark:text-navy-200" />
          <FolderOpen size={18} strokeWidth={1.5} aria-hidden className="hidden shrink-0 text-navy-700 group-open:block dark:text-navy-200" />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-semibold text-ink">{folder.name}</span>
            {folder.fileName && folder.fileName !== folder.name && <span className="truncate text-xs text-quiet">{folder.fileName}</span>}
          </span>
        </span>
        <span className="font-num text-sm text-quiet">{folderLine(folder)}</span>
      </summary>

      <div className="border-t border-navy-100 dark:border-navy-800">
        {folder.items.length === 0 ? (
          <p className="px-5 py-4 text-sm text-quiet sm:px-6">Z tohohle seznamu se tento den nevolalo.</p>
        ) : (
          <ol aria-label={`Hovory ze seznamu ${folder.name}`}>
            {folder.items.map((c) => {
              const active = c.id === activeCallId
              return (
                <li key={c.id} className="border-b border-navy-100 last:border-b-0 dark:border-navy-800">
                  <Link
                    href={historyHref({ den: day, hovor: c.id })}
                    scroll={false}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'grid min-h-[52px] grid-cols-[3.25rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-5 py-2.5 hover:bg-navy-50 dark:hover:bg-navy-800 sm:grid-cols-[3.25rem_minmax(0,14rem)_auto_minmax(0,1fr)_auto] sm:px-6',
                      active && 'bg-navy-50 dark:bg-navy-800',
                    )}
                  >
                    <span className="font-num text-sm text-quiet">{formatClock(c.calledAt)}</span>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-semibold text-ink">{c.company}</span>
                      {(c.contactName || c.city) && <span className="truncate text-xs text-quiet">{[c.contactName, c.city].filter(Boolean).join(' · ')}</span>}
                    </span>
                    <span className="justify-self-end sm:justify-self-start">
                      <Badge variant={OUTCOME_BADGE[c.outcome]}>{COLD_OUTCOME_LABELS[c.outcome]}</Badge>
                    </span>
                    <span className="col-span-3 truncate text-sm text-quiet sm:col-span-1">{c.note ?? ''}</span>
                    <span className="hidden font-num text-xs text-quiet sm:block">
                      {c.durationS ? formatTalk(c.durationS) : ''}
                      {c.callerName ? `${c.durationS ? ' · ' : ''}${c.callerName}` : ''}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ol>
        )}
        <div className="flex flex-wrap gap-x-5 border-t border-navy-100 px-5 py-2 dark:border-navy-800 sm:px-6">
          <Link href={`${PATH}?pohled=volat${listQuery}`} className="inline-flex min-h-[44px] items-center text-sm font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200">
            Volat tenhle seznam
          </Link>
          {folder.listId && (
            <Link href={`${PATH}?pohled=firmy${listQuery}`} className="inline-flex min-h-[44px] items-center text-sm font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200">
              Všechny firmy ze seznamu
            </Link>
          )}
        </div>
      </div>
    </details>
  )
}

export function HistoryDay({
  day,
  totals,
  folders,
  prevDay,
  nextDay,
  activeCallId,
  lead,
  nowIso,
}: {
  day: string
  totals: ColdHistoryTotals
  folders: ColdDayFolder[]
  prevDay: string | null
  nextDay: string | null
  activeCallId: string | null
  lead: ColdLeadDetail | null
  nowIso: string
}) {
  const now = new Date(nowIso)
  const dayHref = historyHref({ den: day })
  return (
    <>
      <nav aria-label="Složka dne" className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-center gap-1.5 text-sm">
          <Link href={historyHref()} className="inline-flex min-h-[44px] items-center font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200">
            Historie
          </Link>
          <ChevronRight size={14} strokeWidth={1.5} aria-hidden className="text-quiet" />
          <span aria-current="page" className="font-semibold text-ink">
            {cap(dayTitle(day, now))}
          </span>
        </p>
        <span className="flex gap-2">
          {prevDay && (
            <Button asChild variant="ghost">
              <Link href={historyHref({ den: prevDay })} aria-label={`Předchozí den: ${dayTitle(prevDay, now)}`}>
                <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
                Předchozí
              </Link>
            </Button>
          )}
          {nextDay && (
            <Button asChild variant="ghost">
              <Link href={historyHref({ den: nextDay })} aria-label={`Další den: ${dayTitle(nextDay, now)}`}>
                Další
                <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
              </Link>
            </Button>
          )}
        </span>
      </nav>

      {totals.calls > 0 && (
        <section aria-label="Souhrn dne" className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Stat label="Hovory" value={totals.reached} />
          <Stat label="Vytočeno" value={totals.calls} />
          <Stat label="Schůzky" value={totals.meetings} />
          <Stat label="Zájem" value={totals.warm} />
          <Stat label="Čas volání" value={totals.talkS > 0 ? formatTalk(totals.talkS) : '—'} />
        </section>
      )}

      {folders.length === 0 ? (
        <EmptyState title="Tento den se nevolalo" description="Vyberte jiný den v Historii." />
      ) : (
        <div className="flex flex-col gap-4">
          <p className={SECTION_LABEL}>{folders.length === 1 ? 'Seznam' : `Seznamy (${folders.length})`}</p>
          {folders.map((f) => (
            <FolderSection key={f.key} day={day} folder={f} activeCallId={activeCallId} />
          ))}
        </div>
      )}

      {lead && (
        <FirmPanelRoute
          key={`${lead.id}-${activeCallId ?? ''}`}
          lead={lead}
          nowIso={nowIso}
          closeHref={dayHref}
          highlightCallId={activeCallId}
          callAgainHref={callAgainHref(lead.id)}
        />
      )}
    </>
  )
}
