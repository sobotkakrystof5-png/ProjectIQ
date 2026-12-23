import type { Metadata, Viewport } from 'next'
import { headers } from 'next/headers'
import { WsRoot } from '@/components/ws/ws-root'
import { wsFontVariables } from '@/lib/ws/fonts'
import '../ws-tokens.css'

export const metadata: Metadata = {
  title: { default: 'Tým', template: '%s · ZakazIQ Tým' },
  // Za přihlášením, do vyhledávačů nepatří.
  robots: { index: false, follow: false },
}

export const viewport: Viewport = {
  themeColor: '#f4f6fb',
  viewportFit: 'cover',
}

// CSP na /tym je vynucená s nonce z proxy.ts (profil workspace): nonce dostanou
// jen dynamicky renderované stránky.
export const dynamic = 'force-dynamic'

// Prostor Tým (R-214, TM02): lidé, kteří dělají weby pro VIZEON. Přihlášení přes
// Supabase Auth na serveru (app/tym/actions.ts), člověka určuje team.members.
export default async function TymLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined
  return (
    <WsRoot fontClassName={wsFontVariables} nonce={nonce}>
      {children}
    </WsRoot>
  )
}
