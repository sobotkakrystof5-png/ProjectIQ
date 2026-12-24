'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { cancelTeamReview, requestTeamReview } from '@/app/tym/prace/actions'

/**
 * „Poslat klientovi ke schválení" u rozpracované položky Procesu (R-214,
 * TM05, D-T3). Položka jde nejdřív Kryštofovi; Zpět ji vezme zpátky.
 */
export function SendForReviewButton({ itemId }: { itemId: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await requestTeamReview(itemId)
          if (!res.ok) {
            toast.error(res.error)
            return
          }
          toast.success('Posláno Kryštofovi', {
            description: 'Klient to uvidí, až to Kryštof schválí.',
            undo: async () => {
              const back = await cancelTeamReview(itemId)
              if (!back.ok) toast.error(back.error)
              router.refresh()
            },
          })
          router.refresh()
        })
      }
    >
      <Send size={16} strokeWidth={1.5} aria-hidden="true" />
      Poslat ke schválení
    </Button>
  )
}
