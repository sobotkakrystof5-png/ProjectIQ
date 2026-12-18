import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Check } from 'lucide-react'
import { AuthShell } from '@/components/ws/auth/auth-shell'
import { listPortalSpaces, requireClient } from '@/lib/portal/context'
import { PORTAL_HOME_PATH } from '@/lib/portal/paths'
import { signOutClient, switchClientSpace } from '../actions'

export const metadata: Metadata = { title: 'Vaše firmy' }

// Výběr firmy pro člověka, který má přístup do prostoru víc firem (Z2).
// Kdo je jen v jedné, sem nepatří a jde rovnou na přehled.
export default async function ProstorPage() {
  await requireClient()
  const spaces = await listPortalSpaces()
  if (spaces.length < 2) redirect(PORTAL_HOME_PATH)

  return (
    <AuthShell>
      <div className="rounded-box border border-navy-100 bg-surface p-6">
        <h1 className="text-xl font-semibold text-ink">Kterou firmu chcete otevřít?</h1>
        <p className="mt-2 text-sm text-quiet">Máte přístup do víc prostorů. Přepnout můžete kdykoli v menu.</p>
        <ul className="mt-4 space-y-2">
          {spaces.map((s) => (
            <li key={s.clientId}>
              <form action={switchClientSpace}>
                <input type="hidden" name="clientId" value={s.clientId} />
                <button
                  type="submit"
                  aria-current={s.current ? 'true' : undefined}
                  className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-chip border border-navy-100 px-4 py-3 text-left text-sm font-medium text-ink hover:border-navy-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0 [overflow-wrap:anywhere]">{s.clientName}</span>
                  {s.current && (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-quiet">
                      <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                      Teď otevřená
                    </span>
                  )}
                </button>
              </form>
            </li>
          ))}
        </ul>
        <form action={signOutClient}>
          <button type="submit" className="mt-4 inline-flex min-h-[44px] items-center rounded-chip px-1 text-sm text-quiet hover:text-ink">
            Odhlásit se
          </button>
        </form>
      </div>
    </AuthShell>
  )
}
