'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { PhoneOutgoing } from 'lucide-react'
import { coldHistoryLinkAction } from '@/app/cold-calling-actions'
import { coldFirmHrefFor } from '@/lib/admin/cold/links'
import { cn } from '@/lib/utils'

/**
 * „Historie z cold callingu" u kontaktu a v rozbaleném řádku Hovorů (CC03).
 * Firma se dohledá až v prohlížeči, ať karta ani Hovory nečekají na dotaz
 * navíc; kontakt bez firmy z cold callingu nic neukáže.
 */
export function ColdHistoryLink({ contactId, clientLeadId, className }: { contactId?: string; clientLeadId?: string; className?: string }) {
  const [coldId, setColdId] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void coldHistoryLinkAction({ contactId: contactId ?? null, clientLeadId: clientLeadId ?? null }).then((id) => {
      if (alive) setColdId(id)
    })
    return () => {
      alive = false
    }
  }, [contactId, clientLeadId])
  if (!coldId) return null
  return (
    <Link
      href={coldFirmHrefFor(coldId)}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200',
        className,
      )}
    >
      <PhoneOutgoing size={15} strokeWidth={1.5} aria-hidden />
      Historie z cold callingu
    </Link>
  )
}
