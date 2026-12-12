'use client'

import { useState, useTransition } from 'react'
import { Card, CardHead } from '@/components/admin/card'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import { setInvoiceRemindersEnabled } from '@/app/dashboard/finance/reminder-actions'

/**
 * Vypínač připomínek splatnosti (R-194). Výchozí zapnuto; vypnutí platí
 * hned, i pro připomínky, které by odešly zítra.
 */
export function RemindersSwitch({ enabled, ready }: { enabled: boolean; ready: boolean }) {
  const [on, setOn] = useState(enabled)
  const [pending, start] = useTransition()

  const change = (next: boolean) => {
    setOn(next)
    start(async () => {
      const res = await setInvoiceRemindersEnabled(next)
      if (!res.success) {
        setOn(!next)
        toast.error(res.error)
        return
      }
      toast.success(next ? 'Připomínky zapnuté' : 'Připomínky vypnuté, klientům nic neodejde', {
        undo: () => change(!next),
      })
    })
  }

  return (
    <Card>
      <CardHead
        title="Připomínky splatnosti"
        hint="Den před splatností dostane klient e-mail z krystof@vizeon.cz s fakturou v příloze. Odchází dopoledne a jen jednou. Zaplacená nebo stornovaná faktura nic nedostane."
      />
      <div className="flex min-h-11 items-center justify-between gap-4">
        <label htmlFor="invoice-reminders" className="text-sm text-ink">
          Posílat připomínky automaticky
        </label>
        <Switch
          id="invoice-reminders"
          checked={on}
          onCheckedChange={change}
          disabled={pending || !ready}
        />
      </div>
      {!ready && (
        <p className="mt-3 text-sm text-quiet">
          Připomínky začnou fungovat po nasazení migrace 180_pripominky_faktur.
        </p>
      )}
    </Card>
  )
}
