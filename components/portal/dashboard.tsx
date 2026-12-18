import Link from 'next/link'
import { CalendarClock, CalendarPlus, Check, ChevronRight, CircleAlert, Hourglass, Mail, MessageCircle, MessagesSquare, Paperclip, Phone } from 'lucide-react'
import type { OverviewProject, WaitingItem } from '@/lib/portal/overview'
import { OverviewProjectCard, WaitingCard } from '@/components/portal/overview'
import { currentPhase } from '@/lib/portal/phases'
import { countLabel, formatMoney } from '@/lib/portal/format'
import { deadlineWhen, type Countdown, type Deadline, type FeedItem, type StatusLine } from '@/lib/portal/dashboard'
import { availability, formatHours, pragueWeekTime, type ClientContact } from '@/lib/client-contact/schema'
import { formatPhone, mailtoHref, telHref, whatsappHref } from '@/lib/contacts/href'
import { cn, formatDate } from '@/lib/utils'
import { LivePreview } from '@/components/portal/live-preview'
import { StudioAvatar } from '@/components/portal/studio-avatar'
import type { MediaItem } from '@/lib/project-media/model'

/**
 * Nový Přehled klienta (KP18, R-162). Stavový řádek s rychlými akcemi, karta
 * Kryštofa, Termíny, Postup jako osa etap, Peníze a Co je nového. Všechno
 * kreslí server z dat přehledu; texty z databáze jsou vždy text, ne HTML.
 */

export const CARD = 'rounded-box border border-navy-100 bg-surface p-5'
const LABEL = 'text-xs font-semibold uppercase tracking-wider text-quiet'
const LINK = 'inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-navy-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-chip'
const ACTION =
  'inline-flex min-h-11 items-center gap-2 rounded-chip border border-navy-100 bg-surface px-4 text-sm font-semibold text-ink hover:border-navy-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

/* ─── Stavový řádek a rychlé akce ─────────────────────────────────────────── */

const TONE: Record<StatusLine['tone'], { box: string; icon: typeof Check }> = {
  // Žlutá plocha patří kartě Na tahu jste vy hned pod tím; tady jen okraj.
  signal: { box: 'border-signal-line bg-surface', icon: CircleAlert },
  info: { box: 'border-navy-100 bg-surface', icon: Hourglass },
  success: { box: 'border-navy-100 bg-surface', icon: Check },
  late: { box: 'border-danger bg-surface', icon: CircleAlert },
}

export function StatusHero({
  status,
  countdown,
  chatHref,
  consultHref,
  uploadHref,
}: {
  status: StatusLine
  countdown: Countdown | null
  chatHref: string
  consultHref: string | null
  /** Podklady k zakázce (KP24); bez jedné vybrané zakázky do zpráv. */
  uploadHref?: string
}) {
  const tone = TONE[status.tone]
  return (
    <section aria-labelledby="stav" className={cn('rounded-box border p-5 sm:p-6', tone.box)}>
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
            status.tone === 'signal' ? 'bg-signal-bg text-signal-ink' : status.tone === 'late' ? 'bg-ground text-danger' : 'bg-navy-50 text-navy-700',
          )}
        >
          <tone.icon size={19} strokeWidth={1.5} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="stav" className="break-words text-xl font-semibold text-ink sm:text-2xl">{status.title}</h2>
          {status.detail && <p className={cn('mt-1 break-words', status.tone === 'signal' ? 'text-signal-ink' : 'text-quiet')}>{status.detail}</p>}
          {countdown && (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-navy-50 px-3 py-1 text-sm font-medium text-navy-700">
              <CalendarClock size={14} strokeWidth={1.5} aria-hidden="true" />
              {countdown.text}
            </p>
          )}
        </div>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <Link href={chatHref} className={ACTION}>
          <MessagesSquare size={16} strokeWidth={1.5} aria-hidden="true" />
          Mám dotaz
        </Link>
        <Link href={uploadHref ?? chatHref} className={ACTION}>
          <Paperclip size={16} strokeWidth={1.5} aria-hidden="true" />
          Nahrát podklady
        </Link>
        {consultHref && (
          <Link href={consultHref} className={ACTION}>
            <CalendarPlus size={16} strokeWidth={1.5} aria-hidden="true" />
            Domluvit konzultaci
          </Link>
        )}
      </div>
    </section>
  )
}

/* ─── Karta Kryštofa ──────────────────────────────────────────────────────── */

export function StudioCard({ contact, chatHref, now = new Date() }: { contact: ClientContact | null; chatHref: string; now?: Date }) {
  const tel = telHref(contact?.phone)
  const wa = contact?.whatsapp ? whatsappHref(contact.phone) : null
  const mail = mailtoHref(contact?.email)
  const hours = contact ? formatHours(contact.hours) : null
  const state = contact ? availability(contact.hours, pragueWeekTime(now)) : 'unknown'
  return (
    <section aria-labelledby="kontakt" className={CARD}>
      <h2 id="kontakt" className={LABEL}>Váš kontakt</h2>
      {!contact ? (
        <p className="mt-2 text-sm text-ink">Napište mi ve Zprávách, ozvu se co nejdřív.</p>
      ) : (
      <div className="mt-3 flex items-center gap-3">
        <StudioAvatar contact={contact} size="md" />
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{contact.name ?? 'Váš kontakt'}</p>
          {contact.phone && <p className="font-num text-sm text-quiet">{formatPhone(contact.phone)}</p>}
        </div>
      </div>
      )}
      {state === 'away' && <p className="mt-3 text-sm text-ink">Teď nejspíš nezvednu, napište zprávu a ozvu se.</p>}
      {state === 'available' && <p className="mt-3 text-sm text-ink">Teď jsem k zastižení.</p>}
      {hours && <p className="mt-1 text-xs text-quiet">K zastižení {hours}</p>}
      <div className="mt-4 grid gap-2">
        {tel && (
          <a href={tel} className={cn(ACTION, 'justify-center border-navy-700 bg-navy-700 text-white hover:border-navy-800 hover:bg-navy-800')}>
            <Phone size={16} strokeWidth={1.5} aria-hidden="true" />
            Zavolat
          </a>
        )}
        <Link href={chatHref} className={cn(ACTION, 'justify-center')}>
          <MessagesSquare size={16} strokeWidth={1.5} aria-hidden="true" />
          Napsat zprávu
        </Link>
        {(wa || mail) && (
          <div className="grid grid-cols-2 gap-2">
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className={cn(ACTION, 'justify-center', !mail && 'col-span-2')}>
                <MessageCircle size={16} strokeWidth={1.5} aria-hidden="true" />
                WhatsApp
              </a>
            )}
            {mail && (
              <a href={mail} className={cn(ACTION, 'justify-center', !wa && 'col-span-2')}>
                <Mail size={16} strokeWidth={1.5} aria-hidden="true" />
                E-mail
              </a>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

/* ─── Termíny ─────────────────────────────────────────────────────────────── */

const WHO: Record<Deadline['who'], string> = { vy: 'Na tahu jste vy', my: 'Na tahu jsem já', spolu: 'Spolu' }

function DeadlineRow({ d, today, showProject }: { d: Deadline; today: string; showProject: boolean }) {
  return (
    <li>
      <Link href={d.href} className="group flex min-h-11 items-start gap-3 rounded-chip py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span
          className={cn(
            'mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full',
            d.state === 'overdue' ? 'bg-danger' : d.who === 'vy' ? 'bg-signal' : d.state === 'soon' ? 'bg-navy-700' : 'bg-navy-300',
          )}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-medium text-ink group-hover:underline">{d.title}</span>
          <span className="block text-xs text-quiet">
            <span className={cn(d.state === 'overdue' && 'font-semibold text-danger')}>
              {d.state === 'overdue' ? `Po termínu, ${deadlineWhen(d, today)}` : deadlineWhen(d, today)}
            </span>
            {' · '}
            {WHO[d.who]}
            {showProject ? ` · ${d.projectName}` : ''}
          </span>
        </span>
      </Link>
    </li>
  )
}

export function DeadlinesCard({ deadlines, today, showProject, emptyHref }: { deadlines: Deadline[]; today: string; showProject: boolean; emptyHref: string | null }) {
  const shown = deadlines.slice(0, 3)
  const rest = deadlines.slice(3)
  return (
    <section aria-labelledby="terminy" className={CARD}>
      <h2 id="terminy" className={LABEL}>Termíny</h2>
      {deadlines.length === 0 ? (
        <>
          <p className="mt-2 text-sm text-quiet">Zatím tu žádný termín není.</p>
          {emptyHref && (
            <Link href={emptyHref} className={LINK}>
              Domluvit konzultaci <ChevronRight size={15} strokeWidth={1.5} aria-hidden="true" />
            </Link>
          )}
        </>
      ) : (
        <>
          <ul className="mt-1">
            {shown.map((d) => <DeadlineRow key={d.key} d={d} today={today} showProject={showProject} />)}
          </ul>
          {rest.length > 0 && (
            <details className="group mt-1">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-semibold text-navy-700 hover:underline [&::-webkit-details-marker]:hidden">
                {`Další ${countLabel(rest.length, ['termín', 'termíny', 'termínů'])}`}
                <ChevronRight size={15} strokeWidth={1.5} className="transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
              </summary>
              <ul>
                {rest.map((d) => <DeadlineRow key={d.key} d={d} today={today} showProject={showProject} />)}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  )
}

/* ─── Postup ──────────────────────────────────────────────────────────────── */

function PhaseDots({ p }: { p: OverviewProject }) {
  const { phases } = p
  const current = currentPhase(phases)
  const doneCount = phases.filter((x) => x.status === 'done').length
  return (
    <>
      <ol className="mt-3 flex gap-1" aria-label={`Etapy: hotovo ${doneCount} z ${phases.length}`}>
        {phases.map((ph) => (
          <li
            key={ph.id}
            title={ph.name}
            className={cn(
              'h-2 flex-1 rounded-full',
              ph.status === 'done' ? 'bg-navy-700' : ph.id === current?.id ? 'bg-navy-300' : 'bg-navy-50',
            )}
          >
            <span className="sr-only">{`${ph.name}: ${ph.status === 'done' ? 'hotovo' : ph.id === current?.id ? 'teď probíhá' : 'čeká'}`}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sm text-ink">
        {current ? (
          <>
            <span className="font-medium">{current.name}</span>
            <span className="text-quiet">
              {' '}· etapa {phases.findIndex((x) => x.id === current.id) + 1} z {phases.length}
              {current.dueDate ? ` · do ${formatDate(current.dueDate)}` : ''}
            </span>
          </>
        ) : (
          'Všechny etapy jsou hotové.'
        )}
      </p>
    </>
  )
}

export function ProgressCard({ projects }: { projects: OverviewProject[] }) {
  return (
    <section aria-labelledby="postup" className={CARD}>
      <h2 id="postup" className={LABEL}>Postup</h2>
      <ul className="mt-1 divide-y divide-navy-100">
        {projects.map((p) => (
          <li key={p.project.id} className="py-4 first:pt-3 last:pb-0">
            <div className="flex items-start justify-between gap-3">
              <h3 className="min-w-0 break-words font-semibold text-ink">{p.project.name}</h3>
              <span className="shrink-0 rounded-full bg-navy-50 px-2.5 py-0.5 text-xs font-semibold text-navy-700">{p.project.statusLabel}</span>
            </div>
            {p.phases.length > 0 ? (
              <PhaseDots p={p} />
            ) : p.project.progress > 0 ? (
              <>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-navy-50" role="progressbar" aria-valuenow={p.project.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Postup zakázky ${p.project.name}`}>
                  <div className="h-full rounded-full bg-navy-700" style={{ width: `${p.project.progress}%` }} />
                </div>
                <p className="mt-2 text-sm text-quiet">Hotovo {p.project.progress} %</p>
              </>
            ) : (
              <p className="mt-2 text-sm text-quiet">Postup po etapách doplním, jakmile se domluvíme na plánu.</p>
            )}
            <div className="mt-1 flex flex-wrap gap-x-4">
              <Link href={`/klient/projekt/${p.project.id}`} className={LINK}>
                Detail zakázky <ChevronRight size={15} strokeWidth={1.5} aria-hidden="true" />
              </Link>
              <Link href={`/klient/zpravy/${p.project.id}`} className={LINK}>
                Zprávy{p.unread > 0 ? ` (${p.unread} nových)` : ''}
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/* ─── Peníze ──────────────────────────────────────────────────────────────── */

export function MoneyCard({ projects }: { projects: OverviewProject[] }) {
  const rows = projects.filter((p) => p.money || p.invoices.some((i) => i.state === 'open' || i.state === 'overdue'))
  if (rows.length === 0) return null
  const showProject = rows.length > 1
  return (
    <section aria-labelledby="penize" className={CARD}>
      <h2 id="penize" className={LABEL}>Peníze</h2>
      <ul className="mt-2 space-y-3">
        {rows.map((p) => {
          const toPay = p.invoices.filter((i) => i.state === 'open' || i.state === 'overdue').sort((a, b) => (a.dueOn ?? '').localeCompare(b.dueOn ?? ''))
          const m = p.money
          return (
            <li key={p.project.id} className="text-sm">
              {showProject && <p className="font-medium text-ink">{p.project.name}</p>}
              {m && (
                m.remaining === 0 && toPay.length === 0 ? (
                  <p className="text-ink">Všechno zaplaceno</p>
                ) : (
                  <dl className="space-y-1">
                    <div className="flex justify-between gap-3">
                      <dt className="text-quiet">Zaplaceno</dt>
                      <dd className="font-num text-ink">{formatMoney(m.paid)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-quiet">Zbývá</dt>
                      <dd className="font-num font-semibold text-ink">{formatMoney(m.remaining)}</dd>
                    </div>
                  </dl>
                )
              )}
              {toPay[0] && (
                <p className={cn('mt-1 text-xs', toPay[0].state === 'overdue' ? 'font-semibold text-danger' : 'text-quiet')}>
                  Faktura {toPay[0].number}
                  {toPay[0].state === 'overdue' ? ' je po splatnosti' : toPay[0].dueOn ? ` splatná ${formatDate(toPay[0].dueOn)}` : ''}
                  {toPay.length > 1 ? ` a ${countLabel(toPay.length - 1, ['další', 'další', 'dalších'])}` : ''}
                </p>
              )}
            </li>
          )
        })}
      </ul>
      <Link href="/klient/faktury" className={LINK}>
        Faktury <ChevronRight size={15} strokeWidth={1.5} aria-hidden="true" />
      </Link>
    </section>
  )
}

/* ─── Co je nového ────────────────────────────────────────────────────────── */

export function NewsCard({ items, showProject }: { items: FeedItem[]; showProject: boolean }) {
  return (
    <section aria-labelledby="novinky" className={CARD}>
      <h2 id="novinky" className={LABEL}>Co je nového</h2>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-quiet">Co uděláme, uvidíte tady.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {items.map((i) => (
            <li key={i.key} className="flex gap-3">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-navy-300" aria-hidden="true" />
              <div className="min-w-0">
                <p className="break-words text-sm text-ink">{i.title}</p>
                {i.body && <p className="mt-0.5 line-clamp-3 whitespace-pre-line break-words text-sm text-quiet">{i.body}</p>}
                <p className="text-xs text-quiet">
                  {formatDate(i.at)}
                  {i.projectName === null ? ' · Novinka v klientském prostoru' : showProject ? ` · ${i.projectName}` : ''}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/* ─── Přepínač zakázek ───────────────────────────────────────────────────── */

export function ProjectSwitch({ projects, active }: { projects: { id: string; name: string }[]; active: string | null }) {
  const chip = (on: boolean) =>
    cn(
      'inline-flex min-h-11 max-w-[16rem] shrink-0 items-center truncate rounded-full border px-4 text-sm',
      on ? 'border-navy-700 bg-navy-700 font-semibold text-white' : 'border-navy-100 bg-surface text-ink hover:border-navy-300',
    )
  return (
    <nav aria-label="Zakázka" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
      <Link href="/klient" aria-current={active === null ? 'page' : undefined} className={chip(active === null)}>
        Všechny zakázky
      </Link>
      {projects.map((p) => (
        <Link key={p.id} href={`/klient?zakazka=${p.id}`} aria-current={active === p.id ? 'page' : undefined} className={chip(active === p.id)}>
          <span className="truncate">{p.name}</span>
        </Link>
      ))}
    </nav>
  )
}

/* ─── Celé tělo Přehledu ─────────────────────────────────────────────────── */

/** Rozložení Přehledu (KP18). Stránka spočítá data, tohle je jen skládá. */
export function OverviewBody({
  switchProjects,
  focus,
  status,
  countdown,
  chatHref,
  consultHref,
  uploadHref,
  waiting,
  active,
  finished,
  projects,
  news,
  studio,
  deadlines,
  today,
  live,
}: {
  switchProjects: { id: string; name: string }[] | null
  focus: string | null
  status: StatusLine
  countdown: Countdown | null
  chatHref: string
  consultHref: string | null
  uploadHref?: string
  waiting: WaitingItem[]
  active: OverviewProject[]
  finished: OverviewProject[]
  projects: OverviewProject[]
  news: FeedItem[]
  studio: ClientContact | null
  deadlines: Deadline[]
  today: string
  /** Snímky živé verze zakázek (KP23). */
  live: { projectId: string; name: string; url: string | null; pc: MediaItem | null; tel: MediaItem | null }[]
}) {
  // Název zakázky u řádků jen tam, kde běží víc zakázek naráz.
  const many = active.length > 1
  return (
    <>
      {switchProjects && (
        <div className="mt-5">
          <ProjectSwitch projects={switchProjects} active={focus} />
        </div>
      )}
      <div className="mt-5">
        <StatusHero status={status} countdown={countdown} chatHref={chatHref} consultHref={consultHref} uploadHref={uploadHref} />
      </div>

      {/* Na telefonu sloupce zmizí (`contents`) a karty seřadí `order`. */}
      <div className="mt-4 flex flex-col gap-4 lg:mt-5 lg:grid lg:grid-cols-3 lg:items-start lg:gap-5">
        <div className="contents lg:col-span-2 lg:flex lg:flex-col lg:gap-5">
          {waiting.length > 0 && (
            <div className="order-1 lg:order-none">
              <WaitingCard items={waiting} />
            </div>
          )}
          {live.map((l) => (
            <div key={l.projectId} className="order-2 lg:order-none">
              <LivePreview projectName={l.name} url={l.url} pc={l.pc} tel={l.tel} showName={live.length > 1} />
            </div>
          ))}
          {active.length > 0 && (
            <div className="order-3 lg:order-none">
              <ProgressCard projects={active} />
            </div>
          )}
          <div className="order-6 lg:order-none">
            <NewsCard items={news} showProject={many} />
          </div>
        </div>
        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <div className="order-4 lg:order-none">
            <StudioCard contact={studio} chatHref={chatHref} />
          </div>
          <div className="order-2 lg:order-none">
            <DeadlinesCard deadlines={deadlines} today={today} showProject={many} emptyHref={consultHref} />
          </div>
          <div className="order-5 lg:order-none">
            <MoneyCard projects={projects} />
          </div>
        </div>
      </div>

      {finished.length > 0 && (
        <section className="mt-8" aria-labelledby="hotove">
          <h2 id="hotove" className="mb-3 text-sm font-semibold uppercase tracking-wider text-quiet">Hotové zakázky</h2>
          <ul className="grid gap-3 lg:grid-cols-2">
            {finished.map((p) => (
              <OverviewProjectCard key={p.project.id} p={p} today={today} />
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
