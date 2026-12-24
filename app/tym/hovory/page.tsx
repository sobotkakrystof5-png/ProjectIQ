import { EmptyState } from '@/components/ws/brand/empty-state'
import { CallButton } from '@/components/team/call-dialog'
import { TeamCallList } from '@/components/team/call-list'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { requireTeam } from '@/lib/team/context'
import { TEAM_CALLS_PATH } from '@/lib/team/paths'
import { loadTeamCalls } from '@/lib/team/calls'
import { pragueToday } from '@/lib/ws/time'

export const metadata = { title: 'Hovory' }

// Hovory s klienty (R-214, TM07, D-T6): nahoře nehotové další kroky (po
// termínu první), pod nimi moje hovory za 90 dní. Zapsat hovor je hlavní akce.
export default async function TeamCallsPage() {
  const ctx = await requireTeam(TEAM_CALLS_PATH)
  const today = pragueToday()
  const calls = await loadTeamCalls(ctx.memberId, null)
  const steps = calls
    .filter((c) => c.nextStep && !c.nextDoneAt)
    .sort((a, b) => (a.nextOn ?? '').localeCompare(b.nextOn ?? ''))
  const stepIds = new Set(steps.map((c) => c.id))
  const rest = calls.filter((c) => c.mine && !stepIds.has(c.id))

  return (
    <TeamShell ctx={ctx} section="hovory">
      <TeamPageHeader title="Hovory">
        <CallButton today={today} variant="primary" />
      </TeamPageHeader>
      <TeamContent>
        {calls.length === 0 ? (
          <EmptyState
            title="Zatím žádné hovory"
            description="Po hovoru s klientem si zapište, co jste se domluvili a co bude dál. Další krok se objeví v kalendáři."
          />
        ) : (
          <div className="flex flex-col gap-8">
            {steps.length > 0 && (
              <section aria-labelledby="dalsi-kroky">
                <h2 id="dalsi-kroky" className="mb-3 text-lg font-semibold text-ink">
                  Další kroky <span className="font-num text-base font-normal text-quiet">{steps.length}</span>
                </h2>
                <TeamCallList calls={steps} today={today} />
              </section>
            )}
            {rest.length > 0 && (
              <section aria-labelledby="hovory">
                <h2 id="hovory" className="mb-3 text-lg font-semibold text-ink">
                  Moje hovory
                </h2>
                <TeamCallList calls={rest} today={today} />
              </section>
            )}
          </div>
        )}
      </TeamContent>
    </TeamShell>
  )
}
