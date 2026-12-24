import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { TeamCalendarMonth } from '@/components/team/calendar-month'
import { TeamSchedule } from '@/components/team/schedule'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { requireTeam } from '@/lib/team/context'
import { TEAM_CALENDAR_PATH } from '@/lib/team/paths'
import { loadTeamCalendar } from '@/lib/team/calls'
import { loadTeamMeetings } from '@/lib/team/meetings'
import { teamGoogleStatus } from '@/lib/team/google'
import { loadTeamProjects } from '@/lib/team/projects'
import { MeetingButton, TeamMeetingList } from '@/components/team/meetings'
import { TeamAvailabilitySection } from '@/components/team/availability'
import { loadTeamAvailability } from '@/lib/team/availability'
import { TEAM_PROFILE_PATH } from '@/lib/team/paths'
import { buildSchedule, monthGrid, parseMonth, SCHEDULE_WEEKS, shiftMonth } from '@/lib/team/calls-model'
import { addDays, pragueToday, weekStartOf } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

export const metadata = { title: 'Kalendář' }

// Kalendář a harmonogram (R-214, TM07). Kalendář: měsíc s úkoly, etapami,
// termíny zakázek, dalšími kroky z hovorů a schůzkami k zakázkám (jen ke
// čtení). TM08: nahoře vlastní schůzky s klientem z Google účtu (Nová
// schůzka, Připojit se, Posunout, Zrušit). Harmonogram: deset týdnů od
// tohoto pondělí, zakázky a etapy na ose a co se kryje. TM08b (D-T14): Volno
// pro klienty — v něm si klient u zakázky domluví konzultaci (bez migrace 206 skryté).

const MONTH = new Intl.DateTimeFormat('cs-CZ', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export default async function TeamCalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const ctx = await requireTeam(TEAM_CALENDAR_PATH)
  const sp = await searchParams
  const today = pragueToday()
  const schedule = (Array.isArray(sp.pohled) ? sp.pohled[0] : sp.pohled) === 'harmonogram'
  const month = parseMonth(sp.mesic, today)

  const grid = monthGrid(month)
  const scheduleFrom = weekStartOf(today)
  const range = schedule ? { from: scheduleFrom, to: addDays(scheduleFrom, SCHEDULE_WEEKS * 7 - 1) } : grid
  const [items, meetings, google, projects, availability] = await Promise.all([
    loadTeamCalendar(ctx.memberId, range.from, range.to),
    loadTeamMeetings(ctx.memberId),
    teamGoogleStatus(ctx.memberId),
    loadTeamProjects(ctx.memberId),
    schedule ? Promise.resolve(null) : loadTeamAvailability(ctx.memberId, today, addDays(today, 27)),
  ])
  const openProjects = projects.filter((p) => !p.closed).map((p) => ({ id: p.id, name: p.title, clientEmail: null }))
  const plan = schedule ? buildSchedule(items, scheduleFrom) : null
  const [y, m] = month.split('-').map(Number)
  const tab = (active: boolean) =>
    cn(
      'inline-flex min-h-11 items-center rounded-chip px-4 text-sm',
      active ? 'bg-navy-700 font-semibold text-white' : 'text-quiet hover:bg-navy-50 hover:text-ink',
    )

  return (
    <TeamShell ctx={ctx} section="kalendar">
      <TeamPageHeader title={schedule ? 'Harmonogram' : 'Kalendář'}>
        <nav className="flex gap-1 rounded-card border border-navy-100 bg-surface p-1" aria-label="Pohled">
          <Link href={TEAM_CALENDAR_PATH} className={tab(!schedule)} aria-current={!schedule ? 'page' : undefined}>
            Kalendář
          </Link>
          <Link href={`${TEAM_CALENDAR_PATH}?pohled=harmonogram`} className={tab(schedule)} aria-current={schedule ? 'page' : undefined}>
            Harmonogram
          </Link>
        </nav>
      </TeamPageHeader>
      <TeamContent>
        {!schedule && (
          <section aria-labelledby="schuzky" className="mb-8 rounded-box border border-navy-100 bg-surface p-4 md:p-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 id="schuzky" className="text-base font-semibold text-ink">
                Schůzky s klienty
              </h2>
              {google.configured && google.connected && openProjects.length > 0 && <MeetingButton today={today} projects={openProjects} />}
            </div>
            {google.configured && !google.connected && (
              <p className="text-sm text-quiet">
                Schůzky s odkazem na Google Meet zakládáte ze svého Google účtu.{' '}
                <Link href={TEAM_PROFILE_PATH} className="inline-flex min-h-11 items-center font-medium text-navy-700 hover:underline">
                  Propojit v Profilu
                </Link>
              </p>
            )}
            {meetings.length > 0 ? (
              <TeamMeetingList meetings={meetings} today={today} />
            ) : (
              google.configured && google.connected && <p className="text-sm text-quiet">Žádná naplánovaná schůzka.</p>
            )}
          </section>
        )}
        {!schedule && availability && (
          <TeamAvailabilitySection items={availability} today={today} googleConnected={google.configured && google.connected} />
        )}
        {plan ? (
          <TeamSchedule from={scheduleFrom} rows={plan.rows} overlaps={plan.overlaps} today={today} />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold first-letter:uppercase text-ink">{MONTH.format(new Date(Date.UTC(y, m - 1, 15)))}</h2>
              <div className="flex items-center gap-1">
                <Link
                  href={`${TEAM_CALENDAR_PATH}?mesic=${shiftMonth(month, -1)}`}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-chip text-quiet hover:bg-navy-50"
                  aria-label="Předchozí měsíc"
                >
                  <ChevronLeft size={18} strokeWidth={1.5} aria-hidden="true" />
                </Link>
                {month !== today.slice(0, 7) && (
                  <Link href={TEAM_CALENDAR_PATH} className="inline-flex min-h-11 items-center rounded-chip px-3 text-sm text-navy-700 hover:bg-navy-50">
                    Dnes
                  </Link>
                )}
                <Link
                  href={`${TEAM_CALENDAR_PATH}?mesic=${shiftMonth(month, 1)}`}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-chip text-quiet hover:bg-navy-50"
                  aria-label="Další měsíc"
                >
                  <ChevronRight size={18} strokeWidth={1.5} aria-hidden="true" />
                </Link>
              </div>
            </div>
            <TeamCalendarMonth month={month} days={grid.days} items={items} today={today} />
          </div>
        )}
      </TeamContent>
    </TeamShell>
  )
}
