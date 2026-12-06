'use client'

import { useOptimistic, useTransition } from 'react'
import { setContactVatAction } from '@/app/dashboard/kontakty/dph-actions'
import { VatToggle } from '@/components/admin/invoices/vat-toggle'
import { toast } from '@/components/ui/toast'
import type { ContactVatSource } from '@/lib/admin/contact-vat'

/**
 * Plátce DPH u kontaktu (migrace 169, R-182). Zápis přepíše i faktury
 * klienta, takže se počty v Fakturách a ve Financích změní hned.
 */

const SOURCE_TEXT: Record<ContactVatSource, string> = {
  kontakt: 'Označeno u kontaktu.',
  faktury: 'Podle faktur klienta (rejstřík ARES nebo ruční volba u faktury).',
  'bez-ico': 'Bez IČO a DIČ počítáme jako neplátce.',
}

export function ContactVatControl({
  contactId,
  value,
  source,
  invoices,
}: {
  contactId: string
  value: boolean | null
  source: ContactVatSource | null
  invoices: number
}) {
  const [current, setCurrent] = useOptimistic<boolean | null, boolean>(value, (_, next) => next)
  const [isPending, startTransition] = useTransition()

  function choose(next: boolean) {
    if (next === current && source === 'kontakt') return
    startTransition(async () => {
      setCurrent(next)
      try {
        const result = await setContactVatAction(contactId, next)
        if (result.error) {
          toast.error(result.error)
          return
        }
        const label = next ? 'Plátce DPH' : 'Neplátce DPH'
        const count = result.count ?? 0
        toast.success(count > 0 ? `${label}, uloženo i u faktur klienta (${count})` : `${label}, uloženo`)
      } catch {
        toast.error('Nepodařilo se uložit, zkuste to prosím znovu')
      }
    })
  }

  const hint = current === null && source === null ? 'Zatím nevíme. Vyberte, nebo se doplní z rejstříku u faktury.' : source ? SOURCE_TEXT[source] : null

  return (
    <div>
      <VatToggle label="Je klient plátce DPH?" value={current} disabled={isPending} onChoose={choose} />
      {hint && <p className="mt-1.5 text-xs text-quiet">{hint}</p>}
      <p className="mt-0.5 text-xs text-quiet">
        {invoices > 0
          ? `Platí i pro faktury tohoto klienta (${invoices}) a pro nové faktury.`
          : 'Nové faktury klienta to převezmou samy.'}
      </p>
    </div>
  )
}
