import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AuthShell } from '@/components/ws/auth/auth-shell'
import { TeamInviteForm } from '@/components/team/auth-forms'
import { acceptTeamInvite, signOutTeam } from '../../actions'
import { getTeamIdentity } from '@/lib/team/context'
import { hashTeamInviteCode, isTeamInviteCodeShape } from '@/lib/team/invite'
import { TEAM_INVITE_PATH, TEAM_SIGN_IN_PATH, TEAM_AUTH_HEADING } from '@/lib/team/paths'
import { teamInviteEmailByHash } from '@/lib/supabase/signup-hook'

export const metadata: Metadata = { title: 'Pozvánka do týmu', referrer: 'no-referrer' }

const BUTTON =
  'inline-flex min-h-11 items-center rounded-full bg-navy-700 px-5 text-sm font-semibold text-white hover:bg-navy-800'
const SECONDARY =
  'inline-flex min-h-11 items-center rounded-full border border-navy-100 px-5 text-sm font-medium text-ink hover:border-navy-300'

async function invitedEmail(code: string): Promise<string | null> {
  try {
    return await teamInviteEmailByHash(hashTeamInviteCode(code))
  } catch {
    return null
  }
}

// Kód je v adrese jen na jedno použití. Pozvánku uplatní až tlačítko (ne samotné
// otevření odkazu, aby ji nespotřeboval náhled v e-mailu ani chat). Pozvánka je
// vázaná na e-mail (migrace 195): přístup se zakládá jen s ním.
export default async function TymPozvankaPage({ params }: { params: Promise<{ kod: string }> }) {
  const { kod } = await params
  if (!isTeamInviteCodeShape(kod)) redirect(`${TEAM_INVITE_PATH}/neplatna`)
  const email = await invitedEmail(kod)
  if (!email) redirect(`${TEAM_INVITE_PATH}/neplatna`)

  const identity = await getTeamIdentity()
  const signInHref = `${TEAM_SIGN_IN_PATH}?next=${encodeURIComponent(`${TEAM_INVITE_PATH}/${kod}`)}`
  const sameEmail = identity?.email === email.trim().toLowerCase()

  async function accept() {
    'use server'
    await acceptTeamInvite(kod)
  }

  return (
    <AuthShell heading={TEAM_AUTH_HEADING}>
      <div className="rounded-box border border-navy-100 bg-surface p-6">
        <h1 className="text-xl font-semibold text-ink">Pozvánka do týmu VIZEON</h1>
        <p className="mt-2 text-sm text-quiet">
          Uvidíte tu zakázky, které máte na starost: zadání, etapy, podklady a kontakt na klienta.
        </p>

        {identity && sameEmail && !identity.admin && (
          <form action={accept} className="mt-5">
            <button type="submit" className={BUTTON}>
              Přijmout pozvánku
            </button>
          </form>
        )}

        {identity && (!sameEmail || identity.admin) && (
          <div className="mt-5 space-y-3">
            <p className="text-sm text-ink">
              Pozvánka je pro e-mail <strong className="font-semibold">{email}</strong>, ale jste přihlášení jiným účtem.
              Odhlaste se a pokračujte s tímhle e-mailem.
            </p>
            <form action={signOutTeam}>
              <button type="submit" className={SECONDARY}>
                Odhlásit se
              </button>
            </form>
          </div>
        )}

        {!identity && <TeamInviteForm code={kod} email={email} signInHref={signInHref} />}
      </div>
    </AuthShell>
  )
}
