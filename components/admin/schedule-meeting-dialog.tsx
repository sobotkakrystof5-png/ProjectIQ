'use client'

import { useRouter } from 'next/navigation'
import { MeetingDialog } from '@/components/admin/meetings/meeting-dialog-lazy'
import { defaultIntro } from '@/lib/admin/meeting-email'
import type { OutreachQueueRow } from '@/lib/admin/outreach-view'

/**
 * „Domluvit schůzku" u firmy od AI asistenta (R-112). Od R-177 (SC02) je to
 * stejný formulář schůzky jako v kalendáři: Google Meet, schůzka v kalendáři,
 * pozvánka každému kontaktu za 15 s se „Zpět", připomínky. Firma se tím
 * převezme a schůzka nese `outreach_lead_id`, takže ji AI asistent vidí.
 */

export type MeetingReadiness = { google: boolean; mail: boolean }

export function ScheduleMeetingDialog({
  row,
  nowIso,
  open,
  onOpenChange,
}: {
  row: OutreachQueueRow
  nowIso: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const callback = row.callbackAt && Date.parse(row.callbackAt) > Date.parse(nowIso) ? row.callbackAt : null
  const person = { name: row.contactName ?? row.company, email: row.email ?? '', phone: row.phone ?? '' }
  return (
    <MeetingDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Domluvit schůzku: ${row.company}`}
      context={{ kind: 'asistent', outreachId: row.id }}
      initial={{
        title: `Schůzka: ${row.company}`.slice(0, 120),
        startsAt: callback,
        minutes: 30,
        guests: [{ contactId: row.contactId ?? null, ...person }],
        intro: defaultIntro(Boolean(row.demoUrl), row.lastCallAt),
        demoUrl: row.demoUrl,
        hint: row.callbackText ? `Klient v hovoru řekl: „${row.callbackText}"` : null,
      }}
      onDone={() => router.refresh()}
      onReload={() => router.refresh()}
    />
  )
}
