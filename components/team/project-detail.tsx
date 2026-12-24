import { Check, Download, ExternalLink, Mail, Phone } from 'lucide-react'
import { TeamStatusPill } from '@/components/team/project-list'
import { TeamTaskList } from '@/components/team/task-list'
import { TeamContent, TeamPageHeader } from '@/components/team/team-shell'
import { formatPhone, mailtoHref, telHref } from '@/lib/contacts/href'
import { STATUS_SHORT, type WorkItemStatus } from '@/lib/process/model'
import { formatSize } from '@/lib/project-documents/model'
import { TEAM_PROJECTS_PATH } from '@/lib/team/paths'
import type { TeamMediaItem, TeamPhase, TeamProjectBundle } from '@/lib/team/projects'
import type { TeamTaskItem } from '@/lib/team/tasks-model'
import { itemOpenForWork, itemTeamState, type TeamWorkLog } from '@/lib/team/work-model'
import { WorkLogButton } from '@/components/team/work-log-dialog'
import { TeamWorkLogList } from '@/components/team/work-log-list'
import { SendForReviewButton } from '@/components/team/work-review'
import { StartTimerButton } from '@/components/team/work-timer'
import { CallButton } from '@/components/team/call-dialog'
import { TeamCallList } from '@/components/team/call-list'
import { MeetingButton } from '@/components/team/meetings'
import type { TeamCall } from '@/lib/team/calls-model'
import { formatDayShort } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

// Detail přidělené zakázky pro člověka z týmu (R-214, TM02): zadání, etapy,
// Proces jen ke čtení, obrázky, dokumenty a podklady, kontakt na klienta.
// Peníze tu nejsou (D-T2), soubory vydávají jen routy /api/tym/*. TM05:
// zápisy práce, stopky a „Poslat ke schválení" u rozpracované položky
// (nejdřív Kryštofovi, D-T3). TM07: hovory s klientem a další kroky.

const MEDIA_LABEL: Record<string, string> = {
  snimek_pc: 'Živý web, počítač',
  snimek_tel: 'Živý web, telefon',
  navrh: 'Návrh',
  hotove: 'Hotové',
  pred: 'Před',
}

const PHASE_LABEL: Record<TeamPhase['status'], string> = { waiting: 'Čeká', running: 'Probíhá', done: 'Hotovo' }

function Card({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-box border border-navy-100 bg-surface p-4 md:p-5', className)} aria-label={title}>
      <h2 className="mb-3 text-base font-semibold text-ink">{title}</h2>
      {children}
    </section>
  )
}

function safeWebUrl(url: string | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch {
    return null
  }
}

function MediaGrid({ items }: { items: TeamMediaItem[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {items.map((m) => (
        <li key={m.id}>
          <a
            href={`/api/tym/media/${m.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="block overflow-hidden rounded-chip border border-navy-100 bg-navy-50 hover:border-navy-300"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- soubor vydává naše routa po kontrole přidělení */}
            <img
              src={`/api/tym/media/${m.id}`}
              alt={m.caption ?? MEDIA_LABEL[m.kind] ?? 'Obrázek zakázky'}
              loading="lazy"
              width={m.width ?? undefined}
              height={m.height ?? undefined}
              className="aspect-[4/3] w-full object-cover object-top"
            />
          </a>
          <p className="mt-1 truncate text-xs text-quiet">{m.caption ?? MEDIA_LABEL[m.kind] ?? 'Obrázek'}</p>
        </li>
      ))}
    </ul>
  )
}

export function TeamProjectView({
  bundle,
  today,
  tasks = [],
  logs = [],
  calls = [],
  timerRunning = false,
  googleConnected = false,
}: {
  bundle: TeamProjectBundle
  today: string
  tasks?: TeamTaskItem[]
  logs?: TeamWorkLog[]
  calls?: TeamCall[]
  timerRunning?: boolean
  /** TM08: Google účet propojený → Nová schůzka s klientem. */
  googleConnected?: boolean
}) {
  const { project: p, phases, workItems, media, documents } = bundle
  const web = safeWebUrl(p.projectUrl)
  const tel = telHref(p.clientPhone)
  const mail = mailtoHref(p.clientEmail)
  const visibleItems = workItems.filter((w) => w.status !== 'declined')

  return (
    <>
      <TeamPageHeader title={p.title} eyebrow={p.serviceType ?? 'Zakázka'} back={{ href: TEAM_PROJECTS_PATH, label: 'Zakázky' }}>
        <div className="flex items-center gap-3">
          <TeamStatusPill status={p.status} label={p.statusLabel} />
          {p.deadline && (
            <span className={cn('text-sm', p.deadline < today && p.status !== 'done' ? 'text-danger' : 'text-quiet')}>
              Termín <span className="font-num">{formatDayShort(p.deadline)}</span>
            </span>
          )}
        </div>
      </TeamPageHeader>
      <TeamContent>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-4">
            <Card title="Zadání">
              {p.description ? (
                <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{p.description}</p>
              ) : (
                <p className="text-sm text-quiet">Zadání zatím není sepsané. Zeptejte se Kryštofa.</p>
              )}
            </Card>

            {tasks.length > 0 && (
              <section aria-labelledby="ukoly-zakazky">
                <h2 id="ukoly-zakazky" className="mb-3 text-base font-semibold text-ink">
                  Úkoly k zakázce
                </h2>
                <TeamTaskList tasks={tasks} today={today} showProject={false} />
              </section>
            )}

            <Card title="Etapy">
              {phases.length === 0 ? (
                <p className="text-sm text-quiet">Zakázka zatím nemá etapy.</p>
              ) : (
                <ol className="space-y-3">
                  {phases.map((ph) => (
                    <li key={ph.id} className="rounded-chip border border-navy-100 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={cn('font-medium', ph.status === 'done' ? 'text-quiet' : 'text-ink')}>{ph.name}</span>
                        <span className="flex items-center gap-2 text-xs text-quiet">
                          {ph.dueDate && <span className="font-num">{formatDayShort(ph.dueDate)}</span>}
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5',
                              ph.status === 'running' ? 'bg-navy-700 text-white' : 'bg-navy-50 text-quiet',
                            )}
                          >
                            {PHASE_LABEL[ph.status]}
                          </span>
                        </span>
                      </div>
                      {ph.description && <p className="mt-1 text-sm text-quiet">{ph.description}</p>}
                      {ph.tasks.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {ph.tasks.map((t, i) => (
                            <li key={i} className="flex items-start gap-2 text-sm">
                              <span
                                className={cn(
                                  'mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-tiny border',
                                  t.done ? 'border-navy-700 bg-navy-700 text-white' : 'border-navy-300',
                                )}
                                aria-hidden="true"
                              >
                                {t.done && <Check size={12} strokeWidth={2} />}
                              </span>
                              <span className={t.done ? 'text-quiet line-through' : 'text-ink'}>
                                {t.body}
                                <span className="sr-only">{t.done ? ' (hotovo)' : ''}</span>
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </Card>

            <Card title="Co se s klientem domluvilo">
              {visibleItems.length === 0 ? (
                <p className="text-sm text-quiet">Zatím tu nic není.</p>
              ) : (
                <ul className="divide-y divide-navy-100">
                  {visibleItems.map((w) => {
                    const state = itemTeamState(w)
                    return (
                      <li key={w.id} className="py-2 text-sm">
                        <div className="flex items-start justify-between gap-3">
                          <span className={cn('min-w-0', w.status === 'done' ? 'text-quiet' : 'text-ink')}>{w.body}</span>
                          <span className="shrink-0 whitespace-nowrap text-xs text-quiet">
                            {state === 'waiting' ? (
                              <span className="rounded-full bg-signal px-2 py-0.5 font-medium text-signal-ink">Čeká na Kryštofa</span>
                            ) : (
                              (STATUS_SHORT[w.status as WorkItemStatus] ?? w.status)
                            )}
                          </span>
                        </div>
                        {state === 'returned' && w.teamReturnNote && (
                          <p className="mt-1 rounded-chip bg-navy-50 px-3 py-2 text-ink">
                            <span className="font-medium">Kryštof vrátil:</span> {w.teamReturnNote}
                          </p>
                        )}
                        {itemOpenForWork(w) && state !== 'waiting' && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            <SendForReviewButton itemId={w.id} />
                            {!timerRunning && <StartTimerButton projectId={p.id} itemId={w.id} variant="ghost" />}
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </Card>

            <section aria-labelledby="zapisy-prace" className="rounded-box border border-navy-100 bg-surface p-4 md:p-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 id="zapisy-prace" className="text-base font-semibold text-ink">
                  Zápisy práce
                </h2>
                <div className="flex flex-wrap gap-2">
                  {!timerRunning && <StartTimerButton projectId={p.id} />}
                  <WorkLogButton today={today} defaults={{ projectId: p.id }} variant="outline" label="Zapsat" />
                </div>
              </div>
              <TeamWorkLogList logs={logs} />
            </section>

            <section aria-labelledby="hovory" className="rounded-box border border-navy-100 bg-surface p-4 md:p-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 id="hovory" className="text-base font-semibold text-ink">
                  Hovory
                </h2>
                <div className="flex flex-wrap gap-2">
                  {tel && (
                    <a
                      href={tel}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-chip border border-navy-200 px-4 text-sm font-medium text-navy-700 hover:bg-navy-50"
                    >
                      <Phone size={16} strokeWidth={1.5} aria-hidden="true" />
                      Zavolat
                    </a>
                  )}
                  <CallButton today={today} projectId={p.id} label="Zapsat hovor" />
                </div>
              </div>
              {calls.length === 0 ? (
                <p className="text-sm text-quiet">Po hovoru s klientem si zapište, co jste se domluvili a co bude dál.</p>
              ) : (
                <TeamCallList calls={calls} today={today} showProject={false} />
              )}
            </section>

            {media.length > 0 && (
              <Card title="Obrázky">
                <MediaGrid items={media} />
              </Card>
            )}
          </div>

          <div className="space-y-4">
            <Card title="Klient">
              <p className="font-medium text-ink">{p.clientName}</p>
              {p.company && p.company !== p.clientName && <p className="text-sm text-quiet">{p.company}</p>}
              <div className="mt-3 flex flex-col gap-2">
                {tel && (
                  <a href={tel} className="inline-flex min-h-11 items-center gap-2 rounded-chip px-2 text-sm text-ink hover:bg-navy-50">
                    <Phone size={16} strokeWidth={1.5} aria-hidden="true" />
                    <span className="font-num">{formatPhone(p.clientPhone)}</span>
                  </a>
                )}
                {mail && (
                  <a href={mail} className="inline-flex min-h-11 min-w-0 items-center gap-2 rounded-chip px-2 text-sm text-ink hover:bg-navy-50">
                    <Mail size={16} strokeWidth={1.5} aria-hidden="true" />
                    <span className="truncate">{p.clientEmail}</span>
                  </a>
                )}
                {!tel && !mail && <p className="text-sm text-quiet">Kontakt na klienta tu není.</p>}
              </div>
              {googleConnected && !p.closed && (
                <div className="mt-3">
                  <MeetingButton
                    today={today}
                    projects={[{ id: p.id, name: p.title, clientEmail: p.clientEmail }]}
                    projectId={p.id}
                    label="Naplánovat schůzku"
                    variant="outline"
                  />
                </div>
              )}
              {web && (
                <a
                  href={web}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-navy-100 px-4 text-sm font-medium text-ink hover:bg-navy-50"
                >
                  Otevřít web
                  <ExternalLink size={16} strokeWidth={1.5} aria-hidden="true" />
                </a>
              )}
            </Card>

            <Card title="Dokumenty a podklady">
              {documents.length === 0 ? (
                <p className="text-sm text-quiet">Žádné dokumenty ani podklady od klienta.</p>
              ) : (
                <ul className="space-y-1">
                  {documents.map((d) => (
                    <li key={d.id}>
                      <a
                        href={`/api/tym/dokumenty/${d.id}`}
                        className="flex min-h-11 items-center gap-3 rounded-chip px-2 py-1.5 hover:bg-navy-50"
                      >
                        <Download size={16} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-ink">{d.title}</span>
                          <span className="block text-xs text-quiet">
                            {d.kind === 'podklad' ? 'Od klienta' : 'Dokument'} · <span className="font-num">{formatSize(d.sizeBytes)}</span>
                          </span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      </TeamContent>
    </>
  )
}
