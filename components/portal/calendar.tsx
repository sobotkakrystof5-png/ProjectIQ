'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { CalendarPlus, Check, ChevronLeft, ChevronRight, Copy, Loader2, Video } from 'lucide-react'
import { ProjectConsultations, type ClientConsultation, type ConsultationRequest } from '@/components/portal/consultations'
import { createCalendarFeedAction, revokeCalendarFeedAction } from '@/app/klient/konzultace/actions'
import {
  WEEKDAY_HEADS,
  dayNumber,
  groupItemsByDay,
  itemTimeRange,
  longDay,
  monthTitle,
  monthWeeks,
  shiftAnchor,
  weekDays,
  weekTitle,
  type CalendarItem,
  type CalendarView,
} from '@/lib/client-calendar/model'
import { addIsoDays } from '@/lib/prague-time'
import { canClientChange, groupSlotsByDay, slotTime, type FreeSlot } from '@/lib/consultations/rules'
import { countLabel } from '@/lib/portal/format'
import { cn } from '@/lib/utils'

/**
 * Společný kalendář klienta a Kryštofa (KP22, R-162, D-K21): měsíc, týden
 * a seznam. Jsou v něm konzultace, termíny (kdo je na tahu) a události, které
 * Kryštof označil „Vidí klient"; volné časy pro konzultace jsou šrafované.
 * Klik do volného času otevře rezervaci (stávající `ProjectConsultations`),
 * klik na vlastní konzultaci nabídne přesunout nebo zrušit (R-126). Pod
 * kalendářem je odběr do Google, Apple nebo Outlooku.
 *
 * Výchozí zobrazení je na telefonu seznam, jinde měsíc.
 */

const LIST_DAYS = 60

const OUTLINE =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-chip border border-navy-100 bg-surface px-3 text-sm font-medium text-ink hover:border-navy-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60'
const PRIMARY =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60'
const QUIET =
  'inline-flex min-h-11 items-center justify-center rounded-chip px-3 text-sm font-medium text-quiet hover:bg-navy-50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60'

/** Šrafování volných časů — tokeny Dílků, žádná natvrdo zapsaná barva. */
const HATCH = { backgroundImage: 'repeating-linear-gradient(135deg, rgb(var(--navy-400)) 0 2px, transparent 2px 6px)' }

const VIEWS: { id: CalendarView; label: string }[] = [
  { id: 'mesic', label: 'Měsíc' },
  { id: 'tyden', label: 'Týden' },
  { id: 'seznam', label: 'Seznam' },
]

function chipTone(item: CalendarItem): string {
  if (item.kind === 'consultation') return 'bg-navy-700 text-white'
  if (item.kind === 'event') return 'bg-navy-50 text-navy-800 ring-1 ring-inset ring-navy-200'
  if (item.state === 'overdue') return 'bg-ground text-danger ring-1 ring-inset ring-danger'
  if (item.who === 'vy') return 'bg-signal-bg text-signal-ink'
  return 'bg-ground text-quiet ring-1 ring-inset ring-navy-100'
}

function dotTone(item: CalendarItem): string {
  if (item.kind === 'consultation') return 'bg-navy-700'
  if (item.kind === 'event') return 'bg-navy-400'
  if (item.state === 'overdue') return 'bg-danger'
  return item.who === 'vy' ? 'bg-signal' : 'bg-navy-300'
}

const KIND_LABEL: Record<CalendarItem['kind'], string> = {
  consultation: 'Konzultace',
  event: 'Schůzka',
  deadline: 'Termín',
}

function whoLabel(item: CalendarItem): string | null {
  if (item.kind !== 'deadline') return null
  if (item.state === 'overdue') return item.who === 'vy' ? 'Po termínu, na tahu jste vy' : 'Po termínu, na tahu jsem já'
  return item.who === 'vy' ? 'Na tahu jste vy' : 'Na tahu jsem já'
}

/* ─── Jedna položka s akcemi ──────────────────────────────────────────────── */

function ItemRow({
  item,
  showProject,
  onRequest,
  disabled,
}: {
  item: CalendarItem
  showProject: boolean
  onRequest: (r: { kind: 'move' | 'cancel'; id: string }) => void
  disabled: boolean
}) {
  const time = itemTimeRange(item)
  const timed = item.startsAt !== null
  const changeable = item.kind === 'consultation' && item.startsAt !== null && canClientChange(item.startsAt)
  const who = whoLabel(item)
  const icsHref = item.id && item.kind !== 'deadline' ? `/api/klient/kalendar/${item.kind === 'consultation' ? 'konzultace' : 'udalost'}/${item.id}` : null
  return (
    <li className="rounded-chip border border-navy-100 bg-surface p-3">
      <div className="flex items-start gap-3">
        <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', dotTone(item))} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-medium text-ink">
            {item.title}
          </p>
          <p className="text-xs text-quiet">
            <span>{KIND_LABEL[item.kind]}</span>
            {time && <span className="font-num"> · {time}</span>}
            {showProject && <span> · {item.projectName}</span>}
          </p>
          {who && <p className={cn('text-xs', item.state === 'overdue' ? 'font-semibold text-danger' : 'text-quiet')}>{who}</p>}
          {item.note && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-quiet">{item.note}</p>}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 pl-5">
        {item.meetUrl && (
          <a href={item.meetUrl} target="_blank" rel="noopener noreferrer" className={PRIMARY}>
            <Video size={15} strokeWidth={1.5} aria-hidden="true" />
            Připojit se
          </a>
        )}
        {icsHref && timed && (
          <a href={icsHref} className={OUTLINE} download>
            <CalendarPlus size={15} strokeWidth={1.5} aria-hidden="true" />
            Přidat do kalendáře
          </a>
        )}
        {item.href && (
          <Link href={item.href} className={OUTLINE}>
            Otevřít
          </Link>
        )}
        {changeable && item.id && (
          <>
            <button type="button" className={OUTLINE} disabled={disabled} onClick={() => onRequest({ kind: 'move', id: item.id! })}>
              Přesunout
            </button>
            <button type="button" className={QUIET} disabled={disabled} onClick={() => onRequest({ kind: 'cancel', id: item.id! })}>
              Zrušit
            </button>
          </>
        )}
      </div>
      {item.kind === 'consultation' && !changeable && item.startsAt && new Date(item.startsAt).getTime() > Date.now() && (
        <p className="mt-2 pl-5 text-xs text-quiet">Do začátku zbývá méně než 24 hodin. Změnu mi prosím napište zprávou.</p>
      )}
    </li>
  )
}

/* ─── Odběr kalendáře ─────────────────────────────────────────────────────── */

function FeedPanel({ active, createdAt }: { active: boolean; createdAt: string | null }) {
  const [state, setState] = useState<{ active: boolean; url: string | null; webcal: string | null }>({ active, url: null, webcal: null })
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [pending, startTransition] = useTransition()

  function create() {
    setError(null)
    setCopied(false)
    startTransition(async () => {
      const res = await createCalendarFeedAction()
      if (!res.success) return setError(res.error)
      setState({ active: true, url: res.url, webcal: res.webcalUrl })
    })
  }

  function revoke() {
    setError(null)
    startTransition(async () => {
      const res = await revokeCalendarFeedAction()
      if (!res.success) return setError(res.error ?? 'Odběr se nepodařilo vypnout.')
      setState({ active: false, url: null, webcal: null })
    })
  }

  async function copy() {
    if (!state.url) return
    try {
      await navigator.clipboard.writeText(state.url)
      setCopied(true)
    } catch {
      setError('Zkopírujte odkaz prosím ručně, prohlížeč to nepovolil.')
    }
  }

  return (
    <details className="group mt-5 rounded-box border border-navy-100 bg-surface p-5">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-base font-semibold text-ink [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          <CalendarPlus size={18} strokeWidth={1.5} className="text-navy-600" aria-hidden="true" />
          Přidat do mého kalendáře
        </span>
        <ChevronRight size={16} strokeWidth={1.5} className="shrink-0 text-quiet transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className="mt-2 space-y-3 text-sm text-ink">
        <p className="text-quiet">
          Termíny, konzultace a schůzky se vám samy objeví v Google, Apple nebo Outlook kalendáři a změny se tam přepíšou.
          Jednotlivou schůzku si uložíte tlačítkem „Přidat do kalendáře“ u ní.
        </p>
        {state.url ? (
          <div className="space-y-3 rounded-chip border border-navy-100 p-4">
            <p className="font-medium">Váš odkaz na odběr</p>
            <div className="flex flex-wrap gap-2">
              <input
                readOnly
                value={state.url}
                aria-label="Odkaz na odběr kalendáře"
                onFocus={(e) => e.currentTarget.select()}
                className="min-h-11 min-w-0 flex-1 rounded-chip border border-navy-100 bg-surface px-3 font-num text-xs text-ink focus:outline-none focus:ring-2 focus:ring-navy-700"
              />
              <button type="button" className={OUTLINE} onClick={copy}>
                {copied ? <Check size={15} strokeWidth={1.5} aria-hidden="true" /> : <Copy size={15} strokeWidth={1.5} aria-hidden="true" />}
                {copied ? 'Zkopírováno' : 'Zkopírovat'}
              </button>
            </div>
            <ul className="space-y-1.5 text-quiet">
              <li>
                <span className="font-medium text-ink">Apple Kalendář:</span>{' '}
                <a href={state.webcal ?? undefined} className="font-semibold text-navy-700 hover:underline">Otevřít v Kalendáři</a>
              </li>
              <li>
                <span className="font-medium text-ink">Google Kalendář:</span> Další kalendáře → Z adresy URL → vložte odkaz.
              </li>
              <li>
                <span className="font-medium text-ink">Outlook:</span> Přidat kalendář → Přihlásit se k odběru z webu → vložte odkaz.
              </li>
            </ul>
            <p className="text-xs text-quiet">
              Tenhle odkaz vidíte jen teď. Kdo ho má, vidí vaše termíny a schůzky. Kdyby se dostal k někomu cizímu, vytvořte nový nebo odběr vypněte.
            </p>
          </div>
        ) : state.active ? (
          <p className="rounded-chip bg-navy-50 px-3 py-2 text-quiet">
            Odběr je zapnutý{createdAt ? ` od ${new Date(createdAt).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' })}` : ''}.
            Odkaz už nejde znovu ukázat; potřebujete-li ho jinam, vytvořte nový (starý přestane fungovat).
          </p>
        ) : null}
        {error && <p role="alert" className="text-danger">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={state.active ? OUTLINE : PRIMARY} onClick={create} disabled={pending}>
            {pending && <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
            {state.active ? 'Vytvořit nový odkaz' : 'Zapnout odběr'}
          </button>
          {state.active && (
            <button type="button" className={QUIET} onClick={revoke} disabled={pending}>
              Vypnout odběr
            </button>
          )}
        </div>
      </div>
    </details>
  )
}

/* ─── Kalendář ────────────────────────────────────────────────────────────── */

export function ClientCalendar({
  items,
  freeSlots,
  slotsByProject,
  today,
  projects,
  upcoming,
  preselectedProjectId,
  consultationsEnabled,
  feed,
}: {
  items: CalendarItem[]
  freeSlots: FreeSlot[]
  /** Zakázky člověka z týmu (D-T14): jeho volné časy. */
  slotsByProject: Record<string, FreeSlot[]>
  today: string
  projects: { id: string; name: string }[]
  upcoming: ClientConsultation[]
  preselectedProjectId: string
  consultationsEnabled: boolean
  feed: { available: boolean; active: boolean; createdAt: string | null }
}) {
  const [view, setView] = useState<CalendarView>('mesic')
  const [anchor, setAnchor] = useState(today)
  const [selected, setSelected] = useState<string | null>(today)
  const [request, setRequest] = useState<ConsultationRequest | null>(null)
  const [nonce, setNonce] = useState(0)

  // Na telefonu je výchozí seznam, jinde měsíc.
  useEffect(() => {
    if (window.matchMedia('(max-width: 639px)').matches) setView('seznam')
  }, [])

  const byDay = useMemo(() => groupItemsByDay(items), [items])
  // Časy v mřížce patří předvybrané zakázce (u zakázky člověka z týmu jeho volno).
  const gridSlots = slotsByProject[preselectedProjectId] ?? freeSlots
  const slotsByDay = useMemo(() => new Map(groupSlotsByDay(gridSlots).map((d) => [d.day, d.slots])), [gridSlots])
  const showProject = projects.length > 1

  function ask(r: { kind: 'move' | 'cancel'; id: string } | { kind: 'book'; day: string; start: string | null }) {
    const next = nonce + 1
    setNonce(next)
    setRequest({ ...r, nonce: next } as ConsultationRequest)
  }

  function go(direction: -1 | 1) {
    setAnchor((a) => shiftAnchor(a, view, direction))
  }

  function pick(day: string) {
    setSelected(day)
  }

  const title = view === 'mesic' ? monthTitle(anchor) : view === 'tyden' ? weekTitle(anchor) : `Příštích ${LIST_DAYS} dní`
  const itemsOf = (day: string) => byDay.get(day) ?? []

  /* Seznam: dny od dneška dál, které mají položku nebo volno; prázdné se vynechají. */
  const listDays = useMemo(() => {
    const out: string[] = []
    for (let i = 0; i < LIST_DAYS; i++) {
      const day = addIsoDays(today, i)
      if ((byDay.get(day)?.length ?? 0) > 0 || slotsByDay.has(day)) out.push(day)
    }
    return out
  }, [today, byDay, slotsByDay])

  const dayLabelOf = (day: string) => (day === today ? `Dnes · ${longDay(day)}` : longDay(day))

  return (
    <>
      <section className="mt-5 rounded-box border border-navy-100 bg-surface p-4 sm:p-5" aria-labelledby="kalendar-nadpis">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="kalendar-nadpis" className="text-base font-semibold text-ink first-letter:uppercase">{title}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {view !== 'seznam' && (
              <div className="flex items-center gap-1">
                <button type="button" className={OUTLINE} onClick={() => go(-1)} aria-label={view === 'mesic' ? 'Předchozí měsíc' : 'Předchozí týden'}>
                  <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button type="button" className={OUTLINE} onClick={() => { setAnchor(today); setSelected(today) }}>
                  Dnes
                </button>
                <button type="button" className={OUTLINE} onClick={() => go(1)} aria-label={view === 'mesic' ? 'Další měsíc' : 'Další týden'}>
                  <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            )}
            <div role="group" aria-label="Zobrazení kalendáře" className="flex rounded-chip border border-navy-100 p-0.5">
              {VIEWS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={view === v.id}
                  onClick={() => setView(v.id)}
                  className={cn(
                    'min-h-11 rounded-chip px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    view === v.id ? 'bg-navy-700 text-white' : 'text-ink hover:bg-navy-50',
                  )}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-quiet" aria-label="Legenda">
          <li className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-navy-700" aria-hidden="true" />Konzultace</li>
          <li className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-navy-400" aria-hidden="true" />Schůzka</li>
          <li className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-signal" aria-hidden="true" />Termín, na tahu jste vy</li>
          <li className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-navy-300" aria-hidden="true" />Termín, na tahu jsem já</li>
          {consultationsEnabled && gridSlots.length > 0 && (
            <li className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm" style={HATCH} aria-hidden="true" />Volno pro konzultaci</li>
          )}
        </ul>

        {view === 'mesic' && (
          <div className="mt-4">
            <div className="grid grid-cols-7 gap-px text-center text-xs font-medium uppercase tracking-wide text-quiet" aria-hidden="true">
              {WEEKDAY_HEADS.map((d) => <span key={d} className="py-1">{d}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {monthWeeks(anchor).flat().map((day) => {
                const list = itemsOf(day)
                const slots = slotsByDay.get(day) ?? []
                const inMonth = day.slice(0, 7) === anchor.slice(0, 7)
                const isToday = day === today
                const isSelected = day === selected
                const label = `${longDay(day)}${list.length ? `, ${countLabel(list.length, ['položka', 'položky', 'položek'])}` : ''}${slots.length && consultationsEnabled ? ', volno pro konzultaci' : ''}`
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => pick(day)}
                    aria-label={label}
                    aria-pressed={isSelected}
                    aria-current={isToday ? 'date' : undefined}
                    className={cn(
                      'flex min-h-14 flex-col items-stretch rounded-chip border p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-24 sm:p-1.5',
                      isSelected ? 'border-navy-700 bg-navy-50' : 'border-navy-100 bg-surface hover:border-navy-300',
                      !inMonth && 'opacity-50',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex h-6 w-6 items-center justify-center self-start rounded-full font-num text-xs font-semibold',
                        isToday ? 'bg-navy-700 text-white' : 'text-ink',
                      )}
                    >
                      {dayNumber(day)}
                    </span>
                    {/* Telefon: tečky. Širší obrazovka: krátké štítky. */}
                    <span className="mt-1 flex flex-wrap gap-0.5 sm:hidden" aria-hidden="true">
                      {list.slice(0, 4).map((i) => <span key={i.key} className={cn('h-1.5 w-1.5 rounded-full', dotTone(i))} />)}
                    </span>
                    <span className="mt-1 hidden min-w-0 flex-1 flex-col gap-0.5 sm:flex" aria-hidden="true">
                      {list.slice(0, 2).map((i) => (
                        <span key={i.key} className={cn('truncate rounded px-1 py-0.5 text-[11px] leading-tight', chipTone(i))}>
                          {i.startsAt ? `${slotTime(i.startsAt)} ` : ''}{i.title}
                        </span>
                      ))}
                      {list.length > 2 && <span className="px-1 text-[11px] text-quiet">+{list.length - 2} další</span>}
                    </span>
                    {slots.length > 0 && consultationsEnabled && <span className="mt-auto block h-1.5 w-full rounded-sm" style={HATCH} aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {view === 'tyden' && (
          <div className="mt-4 grid grid-cols-1 gap-2">
            {weekDays(anchor).map((day) => {
              const list = itemsOf(day)
              const slots = slotsByDay.get(day) ?? []
              const isSelected = day === selected
              return (
                <div key={day} className={cn('rounded-chip border p-2', isSelected ? 'border-navy-700 bg-navy-50' : 'border-navy-100')}>
                  <button
                    type="button"
                    onClick={() => pick(day)}
                    aria-pressed={isSelected}
                    className={cn('flex min-h-11 w-full items-center justify-between gap-2 rounded-chip text-left text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', day === today ? 'text-navy-700' : 'text-ink')}
                  >
                    <span>{day === today ? 'Dnes' : longDay(day)}</span>
                    {day === today && <span className="font-num text-xs font-normal text-quiet">{dayNumber(day)}.</span>}
                  </button>
                  <ul className="mt-1 space-y-1">
                    {list.map((i) => (
                      <li key={i.key} className={cn('break-words rounded px-1.5 py-1 text-xs leading-snug', chipTone(i))}>
                        {i.startsAt && <span className="font-num">{slotTime(i.startsAt)} </span>}
                        {i.title}
                      </li>
                    ))}
                  </ul>
                  {slots.length > 0 && consultationsEnabled && (
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-quiet">
                      <span className="h-2 w-4 shrink-0 rounded-sm" style={HATCH} aria-hidden="true" />
                      {countLabel(slots.length, ['volný čas', 'volné časy', 'volných časů'])}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {view === 'seznam' && (
          <div className="mt-4 space-y-5">
            {listDays.length === 0 && (
              <p className="text-sm text-quiet">V příštích dnech nic není. Termíny se tu objeví, jakmile se domluvíme.</p>
            )}
            {listDays.map((day) => {
              const slots = slotsByDay.get(day) ?? []
              return (
                <div key={day}>
                  <h3 className={cn('text-sm font-semibold', day === today ? 'text-navy-700' : 'text-ink')}>{dayLabelOf(day)}</h3>
                  <ul className="mt-2 space-y-2">
                    {itemsOf(day).map((i) => (
                      <ItemRow key={i.key} item={i} showProject={showProject} disabled={false} onRequest={ask} />
                    ))}
                  </ul>
                  {slots.length > 0 && consultationsEnabled && (
                    <SlotChips day={day} slots={slots} onPick={(start) => ask({ kind: 'book', day, start })} />
                  )}
                </div>
              )
            })}
          </div>
        )}

        {view !== 'seznam' && selected && (
          <div className="mt-5 border-t border-navy-100 pt-4" aria-live="polite">
            <h3 className="text-sm font-semibold text-ink">{dayLabelOf(selected)}</h3>
            {itemsOf(selected).length === 0 && !(slotsByDay.get(selected)?.length && consultationsEnabled) && (
              <p className="mt-2 text-sm text-quiet">Na tenhle den nic nemáme.</p>
            )}
            <ul className="mt-2 space-y-2">
              {itemsOf(selected).map((i) => (
                <ItemRow key={i.key} item={i} showProject={showProject} disabled={false} onRequest={ask} />
              ))}
            </ul>
            {(slotsByDay.get(selected)?.length ?? 0) > 0 && consultationsEnabled && (
              <SlotChips day={selected} slots={slotsByDay.get(selected) ?? []} onPick={(start) => ask({ kind: 'book', day: selected, start })} />
            )}
          </div>
        )}
      </section>

      {consultationsEnabled && (
        <ProjectConsultations
          key={preselectedProjectId}
          projectId={preselectedProjectId}
          projects={projects}
          today={today}
          upcoming={upcoming}
          freeSlots={freeSlots}
          slotsByProject={slotsByProject}
          title="Vaše konzultace"
          request={request}
        />
      )}

      {feed.available && <FeedPanel active={feed.active} createdAt={feed.createdAt} />}
    </>
  )
}

function SlotChips({ day, slots, onPick }: { day: string; slots: FreeSlot[]; onPick: (start: string) => void }) {
  return (
    <div className="mt-3">
      <p className="text-xs font-medium text-quiet">Volno pro konzultaci, klepněte na čas:</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {slots.map((s) => (
          <button
            key={`${day}-${s.startsAt}`}
            type="button"
            onClick={() => onPick(s.startsAt)}
            className="inline-flex min-h-11 items-center rounded-chip border border-navy-200 bg-surface px-3 font-num text-sm font-medium text-ink hover:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {slotTime(s.startsAt)}
          </button>
        ))}
      </div>
    </div>
  )
}
