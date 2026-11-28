'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { addWorkItem } from '@/app/process-actions'

/** Ručně založená položka Procesu (KP19). Klient ji potvrdí „Ano, chci". */
export function AddWorkItemForm({ projectId }: { projectId: string }) {
  const router = useRouter()
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [pending, start] = useTransition()

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const res = await addWorkItem({ projectId, body })
          if (!res.success) {
            setError(res.error ?? 'Nepodařilo se to přidat.')
            setDone(false)
            return
          }
          setError(null)
          setDone(true)
          setBody('')
          router.refresh()
        })
      }}
      className="space-y-2"
    >
      <label className="block">
        <span className="text-sm text-ink">Co se má udělat</span>
        <textarea
          value={body}
          onChange={(e) => {
            setBody(e.target.value)
            setDone(false)
          }}
          maxLength={2000}
          rows={3}
          placeholder="Třeba: Přidat na úvod fotky dílny"
          className="mt-1 block w-full rounded-box border border-navy-100 bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || body.trim().length < 3}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
        >
          {pending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
          Přidat do Procesu
        </button>
        {done && <p role="status" className="text-sm text-quiet">Přidáno. Klient to uvidí v Procesu.</p>}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </form>
  )
}
