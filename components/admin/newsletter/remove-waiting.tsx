'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { waitingContactAction } from '@/app/newsletter-actions'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import type { TransferSource } from '@/lib/admin/newsletter/transfer-model'

/** Odebere čekajícího z Newsletteru, v Kontaktech zůstává. V oznámení je Zpět. */
export function RemoveWaiting({ contactId, source, name }: { contactId: string; source: TransferSource; name: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const change = async (on: boolean): Promise<boolean> => {
    const res = await waitingContactAction(contactId, source, on).catch(() => ({ ok: false as const, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }))
    if (!res.ok) toast.error(res.error)
    router.refresh()
    return res.ok
  }
  return (
    <Button
      type="button"
      variant="ghost"
      disabled={pending}
      aria-label={`Odebrat z newsletteru: ${name}`}
      onClick={() =>
        start(async () => {
          if (await change(false)) toast.success('Odebráno z newsletteru', { description: `${name} zůstává v Kontaktech.`, undo: () => void change(true) })
        })
      }
    >
      Odebrat
    </Button>
  )
}
