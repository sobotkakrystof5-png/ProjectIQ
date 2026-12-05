'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { SECTION_LABEL } from '@/components/admin/card'
import { FIELD_CLASS } from '@/components/admin/cold/lead-fields'
import { restoreColdLeadStatusAction, setColdLeadStatusAction } from '@/app/cold-calling-actions'
import {
  callbackPresets,
  canSetColdStatus,
  COLD_MANUAL_LABELS,
  COLD_MANUAL_TO,
  COLD_STATUS_LABELS,
  type ColdManualStatus,
} from '@/lib/admin/cold/model'
import type { ColdLeadCore } from '@/lib/admin/cold/queue'
import { pragueToUtc } from '@/lib/ws/time'

/**
 * Ruční stav firmy bez hovoru: Volat, Zavolat znovu v termínu, Nezájem,
 * Špatné číslo, Nevolat, Vzdáno. Hovor se nezapisuje. Zpět v upozornění.
 */
export function ColdStatusSetter({
  lead,
  nowIso,
  onLeftQueue,
  onRestored,
}: {
  lead: ColdLeadCore
  nowIso: string
  /** Volací režim: firma po změně stavu z fronty zmizí. */
  onLeftQueue?: (leadId: string) => void
  onRestored?: (leadId: string) => void
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [day, setDay] = useState('')
  const [time, setTime] = useState('09:00')

  if (!canSetColdStatus(lead.status)) {
    const why =
      lead.status === 'do_not_call'
        ? 'Firma je na Nevolat. Ručně ji vrátit nejde.'
        : 'Firma už je v Hovorech. Další kroky řešíte tam.'
    return (
      <div className="mt-6">
        <p className={SECTION_LABEL}>Stav</p>
        <p className="mt-2 text-sm text-quiet">
          {COLD_STATUS_LABELS[lead.status]}. {why}
        </p>
      </div>
    )
  }

  async function apply(to: ColdManualStatus, at: Date | null) {
    setBusy(true)
    const res = await setColdLeadStatusAction({ leadId: lead.id, status: to, nextCallAt: at ? at.toISOString() : null })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    setPicking(false)
    if (to !== 'new') onLeftQueue?.(lead.id)
    router.refresh()
    toast.success(`${lead.company}: ${COLD_MANUAL_LABELS[to].toLowerCase()}`, {
      duration: 10_000,
      undo: async () => {
        const back = await restoreColdLeadStatusAction({ leadId: lead.id, current: to, previous: res.previous })
        if (!back.ok) {
          toast.error(back.error)
          return
        }
        onRestored?.(lead.id)
        router.refresh()
      },
    })
  }

  const options = COLD_MANUAL_TO.filter((s) => s !== lead.status || s === 'callback')

  return (
    <div className="mt-6">
      <p className={SECTION_LABEL}>Nastavit stav</p>
      <p className="mt-1 text-sm text-quiet">Bez hovoru, třeba když jste volali z mobilu. Do čísel hovorů se to nepočítá.</p>
      {picking ? (
        <div className="mt-3 flex flex-col gap-3 rounded-chip border border-navy-100 p-4" role="group" aria-label="Kdy zavolat znovu">
          <p className="text-sm font-semibold text-ink">Kdy zavolat znovu?</p>
          <div className="flex flex-wrap gap-2">
            {callbackPresets(new Date()).map((p) => (
              <Button key={p.key} type="button" variant="outline" disabled={busy} onClick={() => void apply('callback', p.at)}>
                {p.label}
              </Button>
            ))}
          </div>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!day) {
                toast.error('Vyberte prosím den.')
                return
              }
              const [h, m] = time.split(':').map(Number)
              void apply('callback', pragueToUtc(day, (h || 0) * 60 + (m || 0)))
            }}
          >
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              Den
              <Input type="date" value={day} min={nowIso.slice(0, 10)} onChange={(e) => setDay(e.target.value)} className={FIELD_CLASS} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              Čas
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={FIELD_CLASS} />
            </label>
            <Button type="submit" variant="outline" disabled={busy}>
              Uložit termín
            </Button>
            <Button type="button" variant="ghost" onClick={() => setPicking(false)}>
              Zrušit
            </Button>
          </form>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {options.map((s) => (
            <Button
              key={s}
              type="button"
              variant="outline"
              disabled={busy}
              className="justify-start"
              onClick={() => (s === 'callback' ? setPicking(true) : void apply(s, null))}
            >
              {COLD_MANUAL_LABELS[s]}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
