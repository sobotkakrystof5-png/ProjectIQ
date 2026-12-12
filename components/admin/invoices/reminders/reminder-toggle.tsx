'use client'

import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { setInvoiceReminderOff } from '@/app/dashboard/finance/reminder-actions'

/** „Nepřipomínat" / „Připomínat" u jedné faktury, se Zpět v toastu. */
export function ReminderToggle({ invoiceId, number, off }: { invoiceId: string; number: string; off: boolean }) {
  const [isOff, setIsOff] = useState(off)
  const [pending, start] = useTransition()

  const change = (next: boolean) => {
    setIsOff(next)
    start(async () => {
      const res = await setInvoiceReminderOff(invoiceId, next)
      if (!res.success) {
        setIsOff(!next)
        toast.error(res.error)
        return
      }
      toast.success(next ? `Fakturu ${number} nepřipomenu` : `Fakturu ${number} zase připomenu`, {
        undo: () => change(!next),
      })
    })
  }

  return (
    <Button type="button" variant="ghost" onClick={() => change(!isOff)} disabled={pending}>
      {isOff ? 'Připomínat' : 'Nepřipomínat'}
    </Button>
  )
}
