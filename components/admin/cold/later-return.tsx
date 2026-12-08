'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { returnColdLaterAction, undoReturnColdLaterAction } from '@/app/cold-calling-actions'

/**
 * Vrácení firem ze Zavolat jindy do fronty (R-187): jedna firma (`ids`), nebo
 * `count` nejdéle čekajících. Firma jde do fronty mezi domluvené hovory, Zpět ji vrátí.
 */

const firmy = (n: number) => (n === 1 ? 'firma' : n >= 2 && n <= 4 ? 'firmy' : 'firem')

export function ReturnLaterButton({
  ids,
  count,
  label,
  variant = 'outline',
}: {
  ids?: string[]
  count?: number
  label: string
  variant?: 'outline' | 'primary' | 'ghost'
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function run() {
    if (busy) return
    setBusy(true)
    const res = await returnColdLaterAction(ids ? { ids } : { count })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    const n = res.ids.length
    toast.success(n === 1 ? 'Firma je zpátky ve frontě' : `${n} ${firmy(n)} zpátky ve frontě`, {
      description: 'Přijde na řadu mezi domluvenými hovory.',
      undo: async () => {
        const back = await undoReturnColdLaterAction({ ids: res.ids, at: res.at })
        if (!back.ok) {
          toast.error(back.error)
          return
        }
        router.refresh()
      },
    })
    router.refresh()
  }

  return (
    <Button type="button" variant={variant} disabled={busy} onClick={() => void run()}>
      {busy ? 'Vracím…' : label}
    </Button>
  )
}
