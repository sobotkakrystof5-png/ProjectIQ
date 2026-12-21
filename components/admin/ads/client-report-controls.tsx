'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { publishClientReportAction, saveClientReportNoteAction, unpublishClientReportAction } from '@/app/ads-actions'
import { CLIENT_REPORT_NOTE_MAX } from '@/lib/admin/ads/client-report-model'

/**
 * Reklamy › Klienti (R-206, RK07): slovo od vás ke zprávě, Zveřejnit
 * v klientském prostoru (se Zpět) a stažení zveřejněné zprávy.
 */

const FIELD =
  'w-full rounded-chip border border-navy-100 bg-surface px-3 py-2.5 text-sm text-ink focus:border-navy-400 focus:outline-none focus:ring-2 focus:ring-navy-100'

export function ClientReportDraft({
  accountId,
  month,
  monthLabel,
  note,
  inPortal,
}: {
  accountId: string
  month: string
  monthLabel: string
  note: string
  inPortal: boolean
}) {
  const router = useRouter()
  const id = useId()
  const [text, setText] = useState(note)
  const [pending, start] = useTransition()
  const tooLong = text.length > CLIENT_REPORT_NOTE_MAX

  const save = () =>
    start(async () => {
      const r = await saveClientReportNoteAction({ accountId, month, note: text })
      if (r.ok) {
        toast.success('Poznámka je uložená.')
        router.refresh()
      } else toast.error(r.error)
    })

  const publish = () =>
    start(async () => {
      const r = await publishClientReportAction({ accountId, month, note: text })
      if (!r.ok) {
        toast.error(r.error)
        return
      }
      router.refresh()
      const reportId = r.id
      toast.success(r.message, {
        undo: reportId
          ? () =>
              start(async () => {
                const u = await unpublishClientReportAction(reportId)
                if (u.ok) router.refresh()
                else toast.error(u.error)
              })
          : undefined,
      })
    })

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          Slovo od vás <span className="font-normal text-quiet">(nepovinné)</span>
        </label>
        <textarea
          id={id}
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-invalid={tooLong}
          aria-describedby={`${id}-hint`}
          placeholder="Co jste v reklamách tento měsíc dělali a co chystáte dál."
          className={FIELD}
        />
        <p id={`${id}-hint`} className={tooLong ? 'text-sm text-danger' : 'text-sm text-quiet'}>
          {tooLong
            ? `Text je delší než ${CLIENT_REPORT_NOTE_MAX} znaků.`
            : 'Klient ho uvidí pod čísly. Čísla se při zveřejnění zmrazí, pozdější opravy z Mety zprávu nezmění.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending || tooLong} onClick={publish}>
          {pending ? 'Ukládám…' : `Zveřejnit zprávu za ${monthLabel}`}
        </Button>
        <Button variant="outline" disabled={pending || tooLong || text === note} onClick={save}>
          Uložit poznámku
        </Button>
      </div>
      {!inPortal && <p className="text-sm text-signal-ink">Zakázka zatím není v klientském prostoru, klient zprávu uvidí až po pozvání.</p>}
    </div>
  )
}

export function UnpublishClientReportButton({ id, monthLabel }: { id: string; monthLabel: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="outline"
      disabled={pending}
      aria-label={`Stáhnout zprávu za ${monthLabel} z klientského prostoru`}
      onClick={() =>
        start(async () => {
          const r = await unpublishClientReportAction(id)
          if (r.ok) {
            toast.success(r.message, { description: 'Zprávu můžete upravit a zveřejnit znovu.' })
            router.refresh()
          } else toast.error(r.error)
        })
      }
    >
      {pending ? 'Stahuji…' : 'Stáhnout z prostoru'}
    </Button>
  )
}
