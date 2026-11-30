'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, PenLine, Sparkles } from 'lucide-react'
import { createManualSummary, prepareMeetingSummary } from '@/app/client-summary-actions'
import { Button } from '@/components/ui/button'

/**
 * Založení konceptu shrnutí (KP21): návrh od AI ze schůzky ve Voice, nebo
 * prázdný koncept k ručnímu napsání (konzultace bez nahrávky). Nic se
 * neodešle, jen vznikne koncept, který Kryštof projde.
 */

export function PrepareSummary({
  meetingId,
  consultationId,
  projects,
  aiReady,
}: {
  /** Schůzka ve Voice → návrh od AI. Bez ní jen prázdný koncept. */
  meetingId?: string
  consultationId?: string
  projects: { id: string; name: string }[]
  aiReady: boolean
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
        {meetingId && (
          <Button disabled={pending || !aiReady} onClick={() => run(() => prepareMeetingSummary({ meetingId, projectId }))}>
            {pending ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Sparkles size={15} strokeWidth={1.5} aria-hidden="true" />}
            Připravit shrnutí pro klienta
          </Button>
        )}
        <Button variant={meetingId ? 'outline' : 'primary'} disabled={pending} onClick={() => run(() => createManualSummary({ projectId, consultationId }))}>
          <PenLine size={15} strokeWidth={1.5} aria-hidden="true" />
          Napsat ručně
        </Button>
      </div>
      {meetingId && !aiReady && <p className="text-xs text-quiet">Návrh od AI teď není k dispozici, shrnutí můžete napsat ručně.</p>}
      {pending && meetingId && <p className="text-xs text-quiet">Procházím přepis. Trvá to třeba minutu.</p>}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
