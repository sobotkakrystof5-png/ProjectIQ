'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { Mail, Phone } from 'lucide-react'
import { forgetAddress, restoreAddress } from '@/app/contacts-actions'
import type { ContactAddress } from '@/lib/admin/contact-network'
import { MergeButton } from '@/components/admin/contacts/merge-actions'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { formatDate } from '@/lib/utils'
import { formatPhone } from '@/lib/contacts/href'

/** Odkud adresa přišla (R-199) — `contact_addresses.source` obyčejnou češtinou. */
const SOURCE_LABEL: Record<string, string> = {
  manual: 'zapsané ručně',
  kontakt: 'úprava kontaktu',
  backfill: 'starší záznamy',
  lead: 'Hovory',
  hovory: 'Hovory',
  project: 'zakázka',
  zakazka: 'zakázka',
  web: 'poptávka z webu',
  poptavka: 'poptávka z webu',
  schuzka: 'schůzka',
  konzultace: 'konzultace',
  faktura: 'faktura',
  email: 'odeslaný e-mail',
  voice: 'ZakazIQ Voice',
  cold: 'cold calling',
  asistent: 'AI asistent',
  'growth-os': 'AI asistent',
  nabidka: 'nabídka',
  prostor: 'klientský prostor',
}

export function sourceLabel(source: string): string {
  return SOURCE_LABEL[source] ?? source
}

/**
 * Všechny e-maily a telefony kontaktu (R-199): hlavní i ty dřívější a další,
 * odkud přišly a kdy naposledy. Hlavní se mění v Údajích; ostatní jde
 * zapomenout (překlep, cizí adresa) a „Zpět" je vrátí. Adresa, kterou má
 * jiný kontakt jako hlavní, nabídne sloučení.
 */
export function ContactAddresses({
  contactId,
  contactName,
  addresses,
}: {
  contactId: string
  contactName: string
  addresses: ContactAddress[]
}) {
  const [rows, setRows] = useState(addresses)
  const [pending, start] = useTransition()

  const forget = (row: ContactAddress) =>
    start(async () => {
      const result = await forgetAddress(contactId, row.id)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setRows((all) => all.filter((r) => r.id !== row.id))
      toast.success(`${row.value} už u kontaktu není`, {
        description: 'Našeptávač ho podle téhle adresy přestane nabízet.',
        undo: () =>
          start(async () => {
            const back = await restoreAddress(result.undo)
            if (!back.ok) toast.error(back.error)
            else setRows((all) => [...all, row])
          }),
      })
    })

  return (
    <ul className="flex flex-col gap-2">
      {rows.map((row) => {
        const Icon = row.kind === 'phone' ? Phone : Mail
        const href = row.kind === 'phone' ? `tel:${row.value}` : `mailto:${row.value}`
        return (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-box border border-navy-100 bg-surface px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <a
                href={href}
                aria-label={row.kind === 'phone' ? `Zavolat na ${row.value}` : `Napsat na ${row.value}`}
                className="flex size-11 shrink-0 items-center justify-center rounded-chip text-quiet transition-colors hover:bg-navy-50 hover:text-ink"
              >
                <Icon size={16} strokeWidth={1.75} aria-hidden />
              </a>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
                  <span className={row.kind === 'phone' ? 'font-num' : 'break-all'}>{row.kind === 'phone' ? (formatPhone(row.value) ?? row.value) : row.value}</span>
                  {row.primary && <Badge variant="neutral">Hlavní</Badge>}
                </p>
                <p className="text-xs text-quiet">
                  {sourceLabel(row.source)} · naposledy {formatDate(row.lastSeenAt)}
                  {row.heldBy && (
                    <>
                      {' · má ho i '}
                      <Link href={`/dashboard/kontakty/${row.heldBy.id}`} className="underline-offset-4 hover:underline">
                        {row.heldBy.name}
                      </Link>
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {row.heldBy && (
                <MergeButton sourceId={row.heldBy.id} targetId={contactId} sourceName={row.heldBy.name} targetName={contactName} />
              )}
              {!row.primary && (
                <Button type="button" variant="ghost" size="md" disabled={pending} onClick={() => forget(row)} className="min-h-11 px-3 text-sm">
                  Zapomenout
                </Button>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
