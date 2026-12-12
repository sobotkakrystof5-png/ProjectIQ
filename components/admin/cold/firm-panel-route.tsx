'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ColdLeadPanel } from '@/components/admin/cold/lead-panel'
import type { ColdLeadDetail } from '@/lib/admin/cold/firms'

/**
 * Panel firmy ve Firmách a v Historii: otevřený, dokud je v adrese `?firma=…` (Historie `?hovor=…`); zavření parametr odebere.
 * Má výsledek hovoru (R-192), po zapsaném výsledku se zavře.
 */
export function FirmPanelRoute({
  lead,
  nowIso,
  closeHref,
  highlightCallId,
  callAgainHref,
}: {
  lead: ColdLeadDetail
  nowIso: string
  closeHref: string
  highlightCallId?: string | null
  callAgainHref?: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(true)
  return (
    <ColdLeadPanel
      lead={lead}
      calls={lead.calls}
      nowIso={nowIso}
      highlightCallId={highlightCallId}
      callAgainHref={callAgainHref}
      withCallResult
      open={open}
      onClose={() => {
        setOpen(false)
        router.push(closeHref, { scroll: false })
      }}
    />
  )
}
