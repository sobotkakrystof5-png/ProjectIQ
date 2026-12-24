import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { UnsubscribeMailing } from '@/components/mailing/unsubscribe'
import { findMessage } from '@/lib/admin/mailing/store'
import { publicToken } from '@/lib/public-token'

// Odhlášení z e-mailových vln (R-216). Otevření nic nemění, odhlásí až tlačítko:
// odkazy v e-mailu otevírají i kontroly na poštovních serverech.

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Odhlášení z e-mailů', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function UnsubscribePage(props: { params: Promise<{ token: string }> }) {
  const token = publicToken((await props.params).token)
  const message = token ? await findMessage(token) : null
  if (!token || !message) notFound()
  return (
    <main className="min-h-screen bg-ground px-4 py-10 sm:py-16">
      <div className="mx-auto flex max-w-lg flex-col gap-6">
        <p className="text-lg font-semibold tracking-[0.06em] text-ink">VIZEON</p>
        <section className="flex flex-col gap-4 rounded-box border border-navy-100 bg-surface p-5 sm:p-6">
          <h1 className="text-2xl font-semibold text-ink">Odhlášení z e-mailů</h1>
          <UnsubscribeMailing token={token} email={message.email} done={message.unsubscribed} />
        </section>
      </div>
    </main>
  )
}
