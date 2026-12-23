import { TEAM_AUTH_HEADING } from '@/lib/team/paths'
import type { Metadata } from 'next'
import { AuthShell } from '@/components/ws/auth/auth-shell'
import { signOutTeam } from '../actions'

export const metadata: Metadata = { title: 'Bez přístupu' }

// Přihlášený účet, který v týmu není nebo ho Kryštof vypnul (D-T11).
export default function TymBezPristupuPage() {
  return (
    <AuthShell heading={TEAM_AUTH_HEADING}>
      <div className="rounded-box border border-navy-100 bg-surface p-6">
        <h1 className="text-xl font-semibold text-ink">Do týmu teď nemáte přístup</h1>
        <p className="mt-2 text-sm text-quiet">
          Účet buď v týmu není, nebo je přístup vypnutý. Když si myslíte, že jde o omyl, napište Kryštofovi.
        </p>
        <form action={signOutTeam} className="mt-5">
          <button
            type="submit"
            className="inline-flex min-h-11 items-center rounded-full border border-navy-100 px-5 text-sm font-medium text-ink hover:border-navy-300"
          >
            Odhlásit se
          </button>
        </form>
      </div>
    </AuthShell>
  )
}
