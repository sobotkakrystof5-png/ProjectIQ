import type { Metadata } from 'next'
import { AuthShell } from '@/components/ws/auth/auth-shell'
import { TeamForgotForm } from '@/components/team/auth-forms'

export const metadata: Metadata = { title: 'Nové heslo' }

export default function TymZapomenuteHesloPage() {
  return (
    <AuthShell>
      <TeamForgotForm />
    </AuthShell>
  )
}
