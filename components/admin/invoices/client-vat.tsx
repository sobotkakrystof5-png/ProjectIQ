'use client'

import { useOptimistic, useTransition } from 'react'
import { setInvoiceClientVat } from '@/app/dashboard/faktury/dph-actions'
import { toast } from '@/components/ui/toast'
import { cn } from '@/lib/utils'

/**
 * Plátce DPH u odběratele (migrace 168). Dvě tlačítka místo zaškrtávátka,
 * protože „nevíme" je taky stav — dokud ho rejstřík nedoplní nebo ho
 * Kryštof neurčí sám.
 */

const SOURCE_TEXT = {
  rejstrik: 'Podle rejstříku ARES.',
  rucne: 'Zadali jste ručně.',
  nenalezeno: 'IČO v rejstříku není. Určete to prosím sami.',
  'bez-ico': 'Bez IČO a DIČ počítáme jako neplátce.',
} as const

export function ClientVatControl({
  invoiceId,
  value,
  source,
  sameClient,
}: {
  invoiceId: string
  value: boolean | null
  source: keyof typeof SOURCE_TEXT | null
  sameClient: number
}) {
  const [current, setCurrent] = useOptimistic<boolean | null, boolean>(value, (_, next) => next)
  const [isPending, startTransition] = useTransition()

  function choose(next: boolean) {
    if (next === current) return
    startTransition(async () => {
      setCurrent(next)
      try {
        const result = await setInvoiceClientVat(invoiceId, next)
        if (result.error) {
          toast.error(result.error)
          return
        }
        const label = next ? 'Plátce DPH' : 'Neplátce DPH'
        toast.success(result.count && result.count > 1 ? `${label}, uloženo u ${result.count} faktur klienta` : `${label}, uloženo`)
      } catch {
        toast.error('Nepodařilo se uložit, zkuste to prosím znovu')
      }
    })
  }

  const hint =
    current === null && source === null
      ? 'Zatím nevíme. Doplní se z rejstříku podle IČO, nebo vyberte.'
      : source
        ? SOURCE_TEXT[source]
        : null

  return (
    <div>
      <div role="group" aria-label="Je odběratel plátce DPH?" className="inline-flex rounded-full border border-navy-100 bg-surface p-0.5">
        {[
          { v: true, label: 'Plátce DPH' },
          { v: false, label: 'Neplátce' },
        ].map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={current === option.v}
            disabled={isPending}
            onClick={() => choose(option.v)}
            className={cn(
              'h-11 rounded-full px-4 text-sm font-semibold transition-colors',
              current === option.v ? 'bg-navy-700 text-white' : 'text-quiet hover:text-ink',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint && <p className="mt-1.5 text-xs text-quiet">{hint}</p>}
      {sameClient > 1 && <p className="mt-0.5 text-xs text-quiet">Platí pro všechny faktury tohoto klienta ({sameClient}).</p>}
    </div>
  )
}
