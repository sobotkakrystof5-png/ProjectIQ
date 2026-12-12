'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { SECTION_LABEL } from '@/components/admin/card'
import { ColdWhenPicker } from '@/components/admin/cold/call-result'
import { restoreColdLeadStatusAction, setColdLeadStatusAction } from '@/app/cold-calling-actions'
import { canSetColdStatus, COLD_MANUAL_LABELS, COLD_MANUAL_TO, COLD_STATUS_LABELS, type ColdManualStatus } from '@/lib/admin/cold/model'
import type { ColdLeadCore } from '@/lib/admin/cold/queue'

/**
 * Stav firmy bez hovoru: Zpátky do fronty, Zavolat v termínu, Zavolat jindy,
 * Nezájem, Nemá cenu volat, Nevolat, Vzdáno. Hovor se nezapisuje, do čísel se
 * to nepočítá (výsledek hovoru zapisuje `ColdCallResult`, R-192). Nevolat jde
 * zrušit jen po potvrzení. Zpět v upozornění.
 */
export function ColdStatusSetter({
  lead,
  nowIso,
  title = 'Nastavit stav',
  onLeftQueue,
  onRestored,
}: {
  lead: ColdLeadCore
  nowIso: string
  /** Nadpis části; `null`, když ho nese tlačítko nad ní. */
  title?: string | null
  /** Volací režim: firma po změně stavu z fronty zmizí. */
  onLeftQueue?: (leadId: string) => void
  onRestored?: (leadId: string) => void
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [confirmingUnblock, setConfirmingUnblock] = useState(false)
  const heading = title ? <p className={SECTION_LABEL}>{title}</p> : null
  const wrap = title ? 'mt-6' : 'mt-3'

  if (!canSetColdStatus(lead.status)) {
    return (
      <div className={wrap}>
        {heading}
        <p className="mt-2 text-sm text-quiet">{COLD_STATUS_LABELS[lead.status]}. Firma už je v Hovorech. Další kroky řešíte tam.</p>
      </div>
    )
  }

  async function apply(to: ColdManualStatus, at: Date | null) {
    const wasBlocked = lead.status === 'do_not_call'
    setBusy(true)
    const res = await setColdLeadStatusAction({ leadId: lead.id, status: to, nextCallAt: at ? at.toISOString() : null })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    setPicking(false)
    setConfirmingUnblock(false)
    if (to !== 'new') onLeftQueue?.(lead.id)
    router.refresh()
    toast.success(`${lead.company}: ${wasBlocked && to === 'new' ? 'Nevolat zrušené' : COLD_MANUAL_LABELS[to].toLowerCase()}`, {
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

  // Nevolat: firma si nepřeje, abyste jí volali. Zrušit to jde, ale až po potvrzení.
  if (lead.status === 'do_not_call') {
    return (
      <div className={wrap}>
        {heading}
        <p className="mt-2 text-sm text-quiet">Firma je na Nevolat, do fronty nepřijde.</p>
        {confirmingUnblock ? (
          <div
            role="group"
            aria-label="Zrušit Nevolat"
            className="mt-3 flex flex-col gap-3 rounded-box border border-navy-100 p-4"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setConfirmingUnblock(false)
              }
            }}
          >
            <p className="text-sm font-semibold text-ink">Opravdu zrušit Nevolat u {lead.company}?</p>
            <p className="text-sm text-quiet">Firma se vrátí do fronty jako nová. Udělejte to jen tehdy, když jí volání nevadí.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={busy} onClick={() => void apply('new', null)} autoFocus>
                {busy ? 'Ruším…' : 'Zrušit Nevolat'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirmingUnblock(false)}>
                Nechat
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <Button type="button" variant="outline" onClick={() => setConfirmingUnblock(true)}>
              Zrušit Nevolat
            </Button>
          </div>
        )}
      </div>
    )
  }

  // Nezvedl bez hovoru nedává smysl; ten se zapisuje jako výsledek hovoru.
  const options = COLD_MANUAL_TO.filter((s) => s !== 'no_answer' && (s !== lead.status || s === 'callback'))

  return (
    <div className={wrap}>
      {heading}
      <p className="mt-1 text-sm text-quiet">Když jste nevolali, třeba jen chcete firmu odložit. Do čísel hovorů se to nepočítá.</p>
      {picking ? (
        <div className="mt-3">
          <ColdWhenPicker
            title="Kdy zavolat?"
            busy={busy}
            submitLabel="Uložit termín"
            minDate={nowIso.slice(0, 10)}
            onPick={(at) => (at ? void apply('callback', at) : undefined)}
            onCancel={() => setPicking(false)}
          />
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
