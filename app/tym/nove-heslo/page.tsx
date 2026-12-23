import type { Metadata } from 'next'
import { AuthShell } from '@/components/ws/auth/auth-shell'
import { TeamPasswordForm } from '@/components/team/auth-forms'
import { requireTeam } from '@/lib/team/context'
import { TEAM_NEW_PASSWORD_PATH, TEAM_AUTH_HEADING } from '@/lib/team/paths'

export const metadata: Metadata = { title: 'Nové heslo' }

// Z odkazu v e-mailu. Heslo jde změnit až po kódu z ověřovací aplikace:
// samotný odkaz z e-mailu (bez telefonu) na změnu nestačí.
export default async function TymNoveHesloPage() {
  await requireTeam(TEAM_NEW_PASSWORD_PATH)
  return (
    <AuthShell heading={TEAM_AUTH_HEADING}>
      <TeamPasswordForm />
    </AuthShell>
  )
}
