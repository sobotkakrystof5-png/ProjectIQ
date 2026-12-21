'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { assignLeadAction, removeAttributionAction, restoreAttributionAction, undoAssignLeadAction } from '@/app/ads-actions'

/** Ruční přiřazení poptávky ke kampani a jeho zrušení, obojí se Zpět (R-206, RK02). */

export function AssignLeadForm({
  accountId,
  kind,
  targetId,
  label,
  campaigns,
}: {
  accountId: string
  kind: 'project' | 'contact'
  targetId: string
  /** Komu poptávka patří, pro čtečku a toast. */
  label: string
  campaigns: { externalId: string; name: string }[]
}) {
  const router = useRouter()
  const id = useId()
  const [campaign, setCampaign] = useState('')
  const [pending, start] = useTransition()

  const submit = () =>
    start(async () => {
      const r = await assignLeadAction({ accountId, campaignExt: campaign, kind, targetId })
      if (!r.ok) {
        toast.error(r.error)
        return
      }
      router.refresh()
      toast.success('Poptávka je přiřazená ke kampani', {
        description: label,
        undo: () =>
          start(async () => {
            const u = await undoAssignLeadAction(r.id)
            if (u.ok) router.refresh()
            else toast.error(u.error)
          }),
      })
    })

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (campaign) submit()
      }}
    >
      <label htmlFor={id} className="sr-only">
        Kampaň pro {label}
      </label>
      <select
        id={id}
        value={campaign}
        onChange={(e) => setCampaign(e.target.value)}
        className="min-h-11 w-full min-w-0 max-w-xs rounded-chip border border-navy-100 bg-surface px-3 text-sm text-ink sm:w-64"
      >
        <option value="">Z které kampaně přišla?</option>
        {campaigns.map((c) => (
          <option key={c.externalId} value={c.externalId}>
            {c.name}
          </option>
        ))}
      </select>
      <Button type="submit" variant="outline" disabled={!campaign || pending}>
        {pending ? 'Ukládám…' : 'Přiřadit'}
      </Button>
    </form>
  )
}

export function RemoveAttributionButton({ attributionId, label }: { attributionId: string; label: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="ghost"
      disabled={pending}
      aria-label={`Zrušit přiřazení: ${label}`}
      onClick={() =>
        start(async () => {
          const r = await removeAttributionAction(attributionId)
          if (!r.ok) {
            toast.error(r.error)
            return
          }
          router.refresh()
          toast.success('Přiřazení je zrušené', {
            description: label,
            undo: () =>
              start(async () => {
                const u = await restoreAttributionAction(r.snapshot)
                if (u.ok) router.refresh()
                else toast.error(u.error)
              }),
          })
        })
      }
    >
      Zrušit přiřazení
    </Button>
  )
}
