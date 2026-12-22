'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { createSiteRecurringAction, restoreSiteStatusAction, setSiteStatusAction } from '@/app/sites-actions'
import type { SiteStatus } from '@/lib/admin/sites/model'
import { SiteForm, type SiteFormValues } from './site-form'

/**
 * Akce webu v detailu (R-210): jedna hlavní podle stavu (spustit, obnovit),
 * ostatní tiché. Změna stavu se provede hned a toast nabídne Zpět (B9).
 */

const DONE: Record<SiteStatus, string> = {
  pending: 'Web čeká na spuštění',
  active: 'Web je ve správě',
  paused: 'Správa je pozastavená',
  ended: 'Správa je ukončená',
}

export function SiteStatusActions({ siteId, status }: { siteId: string; status: SiteStatus }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  const change = (next: SiteStatus) =>
    startTransition(async () => {
      const res = await setSiteStatusAction(siteId, next)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      router.refresh()
      const description =
        next === 'active' ? 'Pravidelná faktura běží.' : next === 'pending' ? undefined : 'Pravidelná faktura je vypnutá.'
      toast.success(DONE[next], {
        description,
        undo: async () => {
          const back = await restoreSiteStatusAction(siteId, res.previous)
          if (!back.ok) toast.error(back.error)
          router.refresh()
        },
      })
    })

  return (
    <div className="flex flex-wrap gap-2">
      {status === 'pending' && (
        <Button onClick={() => change('active')} disabled={pending}>
          Spustit správu
        </Button>
      )}
      {status === 'paused' && (
        <Button onClick={() => change('active')} disabled={pending}>
          Obnovit správu
        </Button>
      )}
      {status === 'ended' && (
        <Button variant="outline" onClick={() => change('active')} disabled={pending}>
          Vrátit do správy
        </Button>
      )}
      {status === 'active' && (
        <Button variant="outline" onClick={() => change('paused')} disabled={pending}>
          Pozastavit
        </Button>
      )}
      {status !== 'ended' && (
        <Button variant="ghost" onClick={() => change('ended')} disabled={pending}>
          Ukončit správu
        </Button>
      )}
    </div>
  )
}

/** Úprava údajů a tarifu: tlačítko rozbalí formulář na místě. */
export function SiteEditToggle({ siteId, initial, pending }: { siteId: string; initial: SiteFormValues; pending: boolean }) {
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Pencil size={16} strokeWidth={1.5} aria-hidden />
        Upravit
      </Button>
    )
  }
  return (
    <div className="w-full">
      <SiteForm mode="edit" siteId={siteId} initial={initial} pending={pending} onDone={() => setOpen(false)} />
    </div>
  )
}

/** Platby: založit pravidelnou fakturu k webu, který ji ještě nemá. */
export function CreateRecurringButton({ siteId }: { siteId: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  return (
    <Button
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await createSiteRecurringAction(siteId)
          if (!res.ok) {
            toast.error(res.error)
            return
          }
          toast.success('Pravidelná faktura je připravená', { description: 'Koncepty přijdou ke schválení ve Fakturách.' })
          router.refresh()
        })
      }
    >
      {pending ? 'Připravuji…' : 'Připravit pravidelnou fakturu'}
    </Button>
  )
}
