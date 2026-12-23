import { TEAM_AUTH_HEADING } from '@/lib/team/paths'
import type { Metadata } from 'next'
import { AuthShell } from '@/components/ws/auth/auth-shell'
import { TeamForgotForm } from '@/components/team/auth-forms'

export const metadata: Metadata = { title: 'Nové heslo' }

export default function TymZapomenuteHesloPage() {
  return (
    <AuthShell heading={TEAM_AUTH_HEADING}>
      <TeamForgotForm />
    </AuthShell>
  )
}
