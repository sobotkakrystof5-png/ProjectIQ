import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthShell } from '@/components/ws/auth/auth-shell'
import { TeamCodeForm, TeamTotpSetupForm } from '@/components/team/auth-forms'
import { getTeamState, teamRedirectFor } from '@/lib/team/context'
import { safeTeamNext, TEAM_AUTH_HEADING } from '@/lib/team/paths'
import { createSupabaseServerClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Ověření' }

// Druhý krok přihlášení (D-T10). Kdo ověřovací aplikaci ještě nemá (první
// přihlášení po pozvánce), musí si ji zapnout; jinak opíše kód. Bez aktivního
// členství v týmu se sem nikdo nedostane.
export default async function TymOvereniPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeTeamNext((await searchParams).next)
  const state = await getTeamState()
  if (state.kind === 'ok') redirect(next)
  if (state.kind !== 'needs-mfa') redirect(teamRedirectFor(state, next) ?? '/tym/prihlaseni')

  const supabase = await createSupabaseServerClient()
  const { data } = await supabase.auth.mfa.listFactors()
  const hasFactor = (data?.totp?.length ?? 0) > 0

  return (
    <AuthShell heading={TEAM_AUTH_HEADING}>
      {hasFactor ? (
        <TeamCodeForm next={next} />
      ) : (
        <div className="rounded-box border border-navy-100 bg-surface p-6">
          <h1 className="text-xl font-semibold text-ink">Zapněte si ověřovací aplikaci</h1>
          <p className="mt-2 text-sm text-quiet">
            Uvidíte údaje klientů, proto se do týmu přihlašuje heslem a kódem z telefonu. Zabere to minutu.
          </p>
          <div className="mt-5">
            <TeamTotpSetupForm next={next} mode="first" />
          </div>
        </div>
      )}
    </AuthShell>
  )
}
