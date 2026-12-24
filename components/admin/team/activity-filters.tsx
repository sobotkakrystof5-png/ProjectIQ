'use client'

import { useTransition } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { inputClass } from '@/components/ui/input'
import { ACTIVITY_KINDS, ACTIVITY_LABEL, type ActivityKind } from '@/lib/admin/team/activity-model'
import { cn } from '@/lib/utils'

/**
 * Filtr proudu Co se děje (R-214, TM06): člověk, zakázka, druh. Stav drží adresa
 * (?clovek=&zakazka=&druh=), server ji znovu ověří; tady se jen přepíše URL.
 */

type Option = { id: string; name: string }

export function TeamActivityFilters({
  members,
  projects,
  value,
}: {
  members: Option[]
  projects: Option[]
  value: { memberId: string | null; projectId: string | null; kind: ActivityKind | null }
}) {
  const router = useRouter()
  const pathname = usePathname()
  const [pending, startTransition] = useTransition()

  const set = (key: 'clovek' | 'zakazka' | 'druh', v: string) => {
    const params = new URLSearchParams()
    const next = {
      clovek: value.memberId ?? '',
      zakazka: value.projectId ?? '',
      druh: value.kind ?? '',
      [key]: v,
    }
    for (const [k, val] of Object.entries(next)) if (val) params.set(k, val)
    const qs = params.toString()
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }))
  }

  const any = value.memberId || value.projectId || value.kind
  const field = cn(inputClass, 'min-h-11 w-full sm:w-auto sm:min-w-44')

  return (
    <div className={cn('flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end', pending && 'opacity-70')} aria-busy={pending}>
      <label className="flex flex-col gap-1 text-sm font-medium text-ink">
        Člověk
        <select className={field} value={value.memberId ?? ''} onChange={(e) => set('clovek', e.target.value)}>
          <option value="">Všichni</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium text-ink">
        Zakázka
        <select className={field} value={value.projectId ?? ''} onChange={(e) => set('zakazka', e.target.value)}>
          <option value="">Všechny</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium text-ink">
        Co
        <select className={field} value={value.kind ?? ''} onChange={(e) => set('druh', e.target.value)}>
          <option value="">Všechno</option>
          {ACTIVITY_KINDS.map((k) => (
            <option key={k} value={k}>
              {ACTIVITY_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      {any && (
        <button
          type="button"
          onClick={() => startTransition(() => router.replace(pathname, { scroll: false }))}
          className="inline-flex min-h-11 items-center self-start px-1 text-sm font-medium text-navy-700 hover:underline sm:self-end"
        >
          Zrušit filtr
        </button>
      )}
    </div>
  )
}
