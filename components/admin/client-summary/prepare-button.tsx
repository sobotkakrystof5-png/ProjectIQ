'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { PenLine } from 'lucide-react'
import { createManualSummary } from '@/app/client-summary-actions'
import { Button } from '@/components/ui/button'

/**
 * Založení prázdného konceptu shrnutí (KP21) k ručnímu napsání: konzultace
 * bez nahrávky nebo jiná schůzka. Schůzky z Voice mají shrnutí u sebe
 * (R-170). Nic se neodešle, jen vznikne koncept, který Kryštof projde.
 */

export function PrepareSummary({
  consultationId,
  projects,
}: {
  consultationId?: string
  projects: { id: string; name: string }[]
}) {
  const router = useRouter()
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  if (projects.length === 0) {
    return <p className="text-sm text-quiet">Zakázka tohoto klienta zatím není v klientském prostoru. Pozvěte ho v detailu zakázky.</p>
  }

  const run = (fn: () => Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      setError(null)
      const res = await fn()
      if (!res.success) {
        setError(res.error ?? 'Nepovedlo se.')
        return
      }
      router.refresh()
    })

  return (
    <div className="space-y-3">
      {projects.length > 1 && (
        <label className="block">
          <span className="text-sm text-ink">Pro kterou zakázku</span>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="mt-1 block min-h-11 w-full rounded-box border border-navy-100 bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending} onClick={() => run(() => createManualSummary({ projectId, consultationId }))}>
          <PenLine size={15} strokeWidth={1.5} aria-hidden="true" />
          Napsat ručně
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
