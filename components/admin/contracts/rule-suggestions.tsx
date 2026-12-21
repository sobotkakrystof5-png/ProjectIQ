'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { decideRuleSuggestionAction, undoRuleSuggestionAction } from '@/app/contract-ai-actions'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { Card, CardHead } from '@/components/admin/card'
import type { RuleSuggestion } from '@/lib/admin/contracts/learn'

/** Návrhy pravidel z ručních oprav (D-SM5): přidat do Pravidel, nebo zahodit, obojí se Zpět. */
export function RuleSuggestions({ suggestions }: { suggestions: RuleSuggestion[] }) {
  const router = useRouter()
  const [hidden, setHidden] = useState<string[]>([])
  const [pending, start] = useTransition()
  const visible = suggestions.filter((s) => !hidden.includes(s.id))
  if (visible.length === 0) return null

  const decide = (s: RuleSuggestion, decision: 'accepted' | 'dropped') =>
    start(async () => {
      const res = await decideRuleSuggestionAction(s.id, decision)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setHidden((h) => [...h, s.id])
      router.refresh()
      toast.success(decision === 'accepted' ? 'Přidáno do Pravidel' : 'Návrh zahozený', {
        undo: () =>
          start(async () => {
            const undo = await undoRuleSuggestionAction(s.id, res.rulesVersionId)
            if (!undo.ok) {
              toast.error(undo.error)
              return
            }
            setHidden((h) => h.filter((x) => x !== s.id))
            router.refresh()
          }),
      })
    })

  return (
    <Card className="border-dashed border-signal-line bg-signal-bg">
      <CardHead title="Návrhy z vašich oprav" hint="Když přepíšete článek od AI, navrhnu z toho pravidlo. Přidané platí pro další smlouvy." />
      <ul className="flex flex-col gap-3">
        {visible.map((s) => (
          <li key={s.id} className="flex flex-col gap-2 rounded-chip border border-navy-100 bg-surface p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 text-sm">
              <p className="text-ink">{s.text}</p>
              {s.fromTitle && <p className="mt-0.5 text-xs text-quiet">Z opravy ve smlouvě {s.fromTitle}</p>}
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="ghost" onClick={() => decide(s, 'dropped')} disabled={pending}>
                Zahodit
              </Button>
              <Button variant="outline" onClick={() => decide(s, 'accepted')} disabled={pending}>
                Přidat do Pravidel
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}
