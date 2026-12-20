'use client'

import { useId, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { connectAdsAccountAction, disconnectAdsAccountAction, reconnectAdsAccountAction, setAdsAccountOwnerAction } from '@/app/ads-actions'

/** Tlačítka Nastavení › Účty (R-205, RK05): připojit, odpojit se Zpět, čí je účet. */

export function ConnectAdsAccountButton({ externalId, name, again = false }: { externalId: string; name: string; again?: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant={again ? 'outline' : 'primary'}
      disabled={pending}
      aria-label={`${again ? 'Znovu připojit' : 'Připojit'} účet ${name}`}
      onClick={() =>
        start(async () => {
          const r = await connectAdsAccountAction({ externalId })
          if (r.ok) {
            toast.success(r.message)
            router.refresh()
          } else toast.error(r.error)
        })
      }
    >
      {pending ? 'Připojuji a načítám čísla…' : again ? 'Znovu připojit' : 'Připojit'}
    </Button>
  )
}

export function DisconnectAdsAccountButton({ id, name }: { id: string; name: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="ghost"
      disabled={pending}
      aria-label={`Odpojit účet ${name}`}
      onClick={() =>
        start(async () => {
          const r = await disconnectAdsAccountAction(id)
          if (!r.ok) {
            toast.error(r.error)
            return
          }
          router.refresh()
          toast.success(r.message, {
            undo: () =>
              start(async () => {
                const u = await reconnectAdsAccountAction(id)
                if (u.ok) router.refresh()
                else toast.error(u.error)
              }),
          })
        })
      }
    >
      Odpojit
    </Button>
  )
}

export function AdsAccountOwnerSelect({ id, owner, name }: { id: string; owner: 'self' | 'client'; name: string }) {
  const router = useRouter()
  const selectId = useId()
  const [pending, start] = useTransition()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={selectId} className="text-xs text-quiet">
        Čí je účet<span className="sr-only"> {name}</span>
      </label>
      <select
        id={selectId}
        defaultValue={owner}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value === 'client' ? 'client' : 'self'
          start(async () => {
            const r = await setAdsAccountOwnerAction({ id, owner: next })
            if (r.ok) {
              toast.success(r.message)
              router.refresh()
            } else toast.error(r.error)
          })
        }}
        className="min-h-11 w-full min-w-0 max-w-xs rounded-chip border border-navy-100 bg-surface px-3 text-sm text-ink sm:w-56"
      >
        <option value="self">Moje podnikání</option>
        <option value="client">Klient (platí reklamy sám)</option>
      </select>
    </div>
  )
}
