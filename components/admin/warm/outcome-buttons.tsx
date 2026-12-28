'use client'

import { Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { COLD_BUTTON_LABELS } from '@/lib/admin/cold/model'
import type { WarmButton } from '@/lib/admin/warm/model'
import { cn } from '@/lib/utils'

const HINTS: Partial<Record<WarmButton, string>> = {
  no_answer: 'Znovu za 2 pracovní dny',
  callback: 'Vyberete kdy',
  meeting: 'Meet a pozvánka',
  do_not_call: 'Nepřeje si další hovory',
  meeting_existing: 'Bez termínu v kalendáři',
}

/** Výsledky hovoru, stejná slova jako v cold callingu (R-219). Ve volacím režimu mají číselné zkratky. */
export function WarmOutcomeButtons({
  buttons,
  busy,
  onPick,
  shortcuts = false,
  className,
}: {
  buttons: readonly WarmButton[]
  busy: boolean
  onPick: (button: WarmButton) => void
  shortcuts?: boolean
  className?: string
}) {
  return (
    <div className={cn('grid gap-2', className)}>
      {buttons.map((o, i) => (
        <Button
          key={o}
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => onPick(o)}
          className="h-auto min-h-11 justify-between whitespace-normal py-2 text-left"
        >
          <span className="flex flex-col">
            <span className="inline-flex items-center gap-2">
              {o === 'meeting' && <Video size={16} strokeWidth={1.5} aria-hidden />}
              {COLD_BUTTON_LABELS[o]}
            </span>
            {HINTS[o] && <span className="text-xs font-normal text-quiet">{HINTS[o]}</span>}
          </span>
          {shortcuts && (
            <kbd className="hidden font-num text-xs text-quiet sm:inline" aria-hidden>
              {i + 1}
            </kbd>
          )}
        </Button>
      ))}
    </div>
  )
}
