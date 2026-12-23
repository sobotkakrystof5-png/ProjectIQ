import type { Metadata } from 'next'
import Link from 'next/link'
import { AuthShell } from '@/components/ws/auth/auth-shell'
import { TEAM_SIGN_IN_PATH, TEAM_AUTH_HEADING } from '@/lib/team/paths'

export const metadata: Metadata = { title: 'Pozvánka neplatí' }

export default function TymPozvankaNeplatnaPage() {
  return (
    <AuthShell heading={TEAM_AUTH_HEADING}>
      <div className="rounded-box border border-navy-100 bg-surface p-6">
        <h1 className="text-xl font-semibold text-ink">Pozvánka už neplatí</h1>
        <p className="mt-2 text-sm text-quiet">
          Pozvánka platí týden a jen jednou. Napište Kryštofovi a pošle vám novou. Pokud už přístup máte, přihlaste se.
        </p>
        <Link
          href={TEAM_SIGN_IN_PATH}
          className="mt-5 inline-flex min-h-11 items-center rounded-full bg-navy-700 px-5 text-sm font-semibold text-white hover:bg-navy-800"
        >
          Přihlásit se
        </Link>
      </div>
    </AuthShell>
  )
}
