import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { VizeonPage } from '@/components/vizeon/brand'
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
    <VizeonPage>
      <h1 className="font-vizeon text-[40px] font-medium leading-[1.05] tracking-[-0.01em] sm:text-[52px]">Odhlášení z e-mailů</h1>
      <div className="mt-6 flex flex-col gap-6">
        <UnsubscribeMailing token={token} email={message.email} done={message.unsubscribed} />
      </div>
    </VizeonPage>
  )
}
