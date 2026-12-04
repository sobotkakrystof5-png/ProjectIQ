'use client'

import { useRouter } from 'next/navigation'
import type { ColdOption } from '@/lib/admin/cold/queue'

/**
 * Filtry cold callingu jako výběry; stav je v adrese, změna = nová adresa
 * (stránkování se vrací na začátek a zavře se otevřená firma).
 */

const SELECT_CLASS =
  'h-11 min-w-0 max-w-full rounded-chip border border-input bg-surface px-3 text-[15px] text-ink focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'

export type ColdFilterDef = {
  param: string
  label: string
  /** Popisek volby „bez filtru". */
  all: string
  options: ColdOption[]
  value: string | null
}

export function ColdFilters({ basePath, query, filters }: { basePath: string; query: Record<string, string>; filters: ColdFilterDef[] }) {
  const router = useRouter()
  function change(param: string, value: string) {
    const next = new URLSearchParams(query)
    next.delete('page')
    next.delete('firma')
    if (value) next.set(param, value)
    else next.delete(param)
    const qs = next.toString()
    router.push(qs ? `${basePath}?${qs}` : basePath, { scroll: false })
  }
  return (
    <div className="flex flex-wrap items-end gap-3">
      {filters
        .filter((f) => f.options.length > 0)
        .map((f) => (
          <label key={f.param} className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-ink">
            {f.label}
            <select className={SELECT_CLASS} value={f.value ?? ''} onChange={(e) => change(f.param, e.target.value)}>
              <option value="">{f.all}</option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        ))}
    </div>
  )
}

export { SELECT_CLASS as COLD_SELECT_CLASS }
