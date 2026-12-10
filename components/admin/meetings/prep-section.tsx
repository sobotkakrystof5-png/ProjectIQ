'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ChevronDown, FileText, Loader2 } from 'lucide-react'
import { getMeetingPrep } from '@/app/meeting-actions'
import { PrepView } from '@/components/admin/meetings/prep-view'
import { SECTION_LABEL } from '@/components/admin/card'
import { prepPath } from '@/lib/admin/meetings/prep-model'
import { cn } from '@/lib/utils'

type Loaded = NonNullable<Awaited<ReturnType<typeof getMeetingPrep>>>

/**
 * Sekce Podklady v panelu schůzky (R-191, RP02, D-RP4). Sbalená; data se
 * načtou až po prvním rozbalení, ať panel neotevírá o dotaz víc.
 */
export function PrepSection({ eventId }: { eventId: string }) {
  const [state, setState] = useState<'idle' | 'loading' | 'error' | 'done'>('idle')
  const [data, setData] = useState<Loaded | null>(null)

  async function load() {
    setState('loading')
    try {
      const res = await getMeetingPrep(eventId)
      if (!res) {
        setState('error')
        return
      }
      setData(res)
      setState('done')
    } catch {
      setState('error')
    }
  }

  return (
    <details
      className="group rounded-box border border-navy-100"
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open && state === 'idle') void load()
      }}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
        <span className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
          <FileText size={15} strokeWidth={1.5} aria-hidden="true" className="text-navy-500" />
          Podklady
        </span>
        <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" className="text-quiet transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-navy-100 px-4 py-4">
        {state === 'loading' && (
          <p className="flex items-center gap-2 text-quiet" role="status">
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            Načítám podklady…
          </p>
        )}
        {state === 'error' && (
          <p className="text-quiet">
            Podklady se nepodařilo načíst.{' '}
            <button type="button" className="min-h-11 font-medium text-navy-700 underline-offset-4 hover:underline" onClick={() => void load()}>
              Zkusit znovu
            </button>
          </p>
        )}
        {state === 'done' && data && <PrepView prep={data.prep} questions={data.questions} nowIso={data.nowIso} compact />}
        <Link
          href={prepPath(eventId)}
          className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-navy-700 underline-offset-4 hover:underline"
        >
          Otevřít celé podklady
        </Link>
      </div>
    </details>
  )
}
