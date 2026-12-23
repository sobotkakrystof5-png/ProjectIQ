import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthShell } from '@/components/ws/auth/auth-shell'
import { TeamSignInForm } from '@/components/team/auth-forms'
import { getTeamState, teamRedirectFor } from '@/lib/team/context'
import { safeTeamNext, TEAM_MFA_PATH, TEAM_AUTH_HEADING } from '@/lib/team/paths'

export const metadata: Metadata = { title: 'Přihlášení' }

// Přihlášení e-mailem a heslem, pak vždy kód z ověřovací aplikace (D-T10).
// Kdo už je přihlášený, jde rovnou dál; `next` jen uvnitř /tym.
export default async function TymPrihlaseniPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeTeamNext((await searchParams).next)
  const state = await getTeamState()
  if (state.kind === 'ok') redirect(next)
  if (state.kind === 'needs-mfa') redirect(`${TEAM_MFA_PATH}?next=${encodeURIComponent(next)}`)
  if (state.kind === 'admin') redirect(teamRedirectFor(state) ?? '/dashboard')
  return (
    <AuthShell heading={TEAM_AUTH_HEADING}>
      <TeamSignInForm next={next} />
    </AuthShell>
  )
}
