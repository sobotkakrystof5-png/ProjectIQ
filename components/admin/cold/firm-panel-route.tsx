'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ColdLeadPanel } from '@/components/admin/cold/lead-panel'
import type { ColdLeadDetail } from '@/lib/admin/cold/firms'

/** Panel firmy ve Firmách: otevřený, dokud je v adrese `?firma=…`; zavření parametr odebere. */
export function FirmPanelRoute({ lead, nowIso, closeHref }: { lead: ColdLeadDetail; nowIso: string; closeHref: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(true)
  return (
    <ColdLeadPanel
      lead={lead}
      calls={lead.calls}
      nowIso={nowIso}
      open={open}
      onClose={() => {
        setOpen(false)
        router.push(closeHref, { scroll: false })
      }}
    />
  )
}
