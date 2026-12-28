'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { CARD_CLASS, SECTION_LABEL } from '@/components/admin/card'
import { MEETING_ACCENT } from '@/components/admin/meetings/meeting-panel'
import { restoreColdMeetingOutcomeAction, setColdMeetingOutcomeAction } from '@/app/cold-calling-actions'
import { COLD_MEETING_OUTCOMES, COLD_MEETING_OUTCOME_LABELS, formatColdWhen, type ColdMeetingOutcome } from '@/lib/admin/cold/model'
import type { ColdMeetingToConfirm } from '@/lib/admin/cold/handoff'
import { coldFirmHrefFor } from '@/lib/admin/cold/links'
import { setWarmMeetingOutcomeAction } from '@/app/warm-calls-actions'
import { warmPersonHref } from '@/lib/admin/warm/links'
import { cn } from '@/lib/utils'

/**
 * Proběhla? (R-179, plán oddíl 4, CC03): firmy, jejichž schůzka už začala
 * a nikdo nezapsal, jak dopadla. Jedno kliknutí, Zpět v upozornění.
 * Nahrávka z Voice u schůzky napoví Proběhla. Stejná karta je i ve Warm Calls (R-219).
 */
export function MeetingOutcomeCard({ items, nowIso, kind = 'cold' }: { items: Omit<ColdMeetingToConfirm, 'eventId'>[]; nowIso: string; kind?: 'cold' | 'warm' }) {
  const router = useRouter()
  const [, startTransition] = useTransition()
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const now = new Date(nowIso)
  const shown = items.filter((i) => !hidden.has(i.leadId))
  if (shown.length === 0) return null

  const refresh = () => startTransition(() => router.refresh())
  const show = (id: string) =>
    setHidden((s) => {
      const next = new Set(s)
      next.delete(id)
      return next
    })

  /** Zapíše výsledek a vrátí, jak ho vzít zpátky. */
  async function save(leadId: string, outcome: ColdMeetingOutcome): Promise<{ ok: false; error: string } | { ok: true; undo: () => Promise<{ ok: true } | { ok: false; error: string }> }> {
    if (kind === 'warm') {
      const res = await setWarmMeetingOutcomeAction({ leadId, outcome })
      return res.ok ? { ok: true, undo: () => setWarmMeetingOutcomeAction({ leadId, outcome: null }) } : res
    }
    const res = await setColdMeetingOutcomeAction({ leadId, outcome })
    return res.ok ? { ok: true, undo: () => restoreColdMeetingOutcomeAction({ leadId, previous: res.previous }) } : res
  }

  async function mark(item: Omit<ColdMeetingToConfirm, 'eventId'>, outcome: ColdMeetingOutcome) {
    setBusy(item.leadId)
    const res = await save(item.leadId, outcome)
    setBusy(null)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    setHidden((s) => new Set(s).add(item.leadId))
    toast.success(`${item.company}: ${COLD_MEETING_OUTCOME_LABELS[outcome]}`, {
      duration: 10_000,
      undo: async () => {
        const back = await res.undo()
        if (!back.ok) {
          toast.error(back.error)
          return
        }
        show(item.leadId)
        refresh()
      },
    })
    refresh()
  }

  return (
    <section className={cn(CARD_CLASS, 'flex flex-col gap-3')} aria-labelledby="cold-meeting-outcomes">
      <h2 id="cold-meeting-outcomes" className={SECTION_LABEL}>
        Proběhla schůzka?
      </h2>
      <ul className="flex flex-col gap-3">
        {shown.map((item) => (
          <li
            key={item.leadId}
            className="flex flex-col gap-3 border-l-[3px] pl-3 sm:flex-row sm:items-center sm:justify-between"
            style={{ borderColor: MEETING_ACCENT }}
          >
            <div className="min-w-0">
              <Link
                href={kind === 'warm' ? warmPersonHref(item.leadId) : coldFirmHrefFor(item.leadId)}
                className="inline-flex min-h-11 items-center font-semibold text-ink underline-offset-4 hover:underline"
              >
                {item.company}
              </Link>
              <p className="text-sm text-quiet">
                Schůzka {formatColdWhen(item.meetingAt, now)}
                {item.contactName ? ` · ${item.contactName}` : ''}
                {item.recorded ? ' · ke schůzce je nahrávka' : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label={`Jak dopadla schůzka: ${item.company}`}>
              {COLD_MEETING_OUTCOMES.map((o) => (
                <Button
                  key={o}
                  type="button"
                  variant={o === 'held' && item.recorded ? 'primary' : 'outline'}
                  disabled={busy === item.leadId}
                  onClick={() => void mark(item, o)}
                >
                  {COLD_MEETING_OUTCOME_LABELS[o]}
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
