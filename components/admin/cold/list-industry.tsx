'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { Card, CardHead } from '@/components/admin/card'
import { FIELD_CLASS } from '@/components/admin/cold/lead-panel'
import { setColdListIndustryAction, undoColdListIndustryAction } from '@/app/cold-calling-actions'
import { plural } from '@/lib/ws/plural'

/**
 * Obor pro celý seznam najednou (R-192). Firmy bez oboru Přehled podle oborů
 * nevidí; obor se doplní jen jim (a jejich hovorům), firmy s oborem zůstanou.
 * Uložení se Zpět.
 */

type ListRow = { id: string; name: string; withoutIndustry: number }

const firem = (n: number) => plural(n, ['firma', 'firmy', 'firem'])

function ListRowForm({ list, datalistId }: { list: ListRow; datalistId: string }) {
  const router = useRouter()
  const ids = useId()
  const [value, setValue] = useState('')
  const [pending, start] = useTransition()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const industry = value.trim()
    if (!industry) {
      toast.error('Napište prosím obor.')
      return
    }
    start(async () => {
      const res = await setColdListIndustryAction({ listId: list.id, industry })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setValue('')
      router.refresh()
      const done = res
      toast.success(`${done.listName}: obor ${done.industry} u ${done.count === 1 ? 'jedné firmy' : firem(done.count)}`, {
        undo: async () => {
          const back = await undoColdListIndustryAction({ listId: list.id, industry: done.industry, leadIds: done.leadIds })
          if (!back.ok) toast.error(back.error)
          router.refresh()
        },
      })
    })
  }

  return (
    <li className="flex flex-col gap-2 border-t border-navy-100 py-3 first:border-t-0 dark:border-navy-800 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="font-semibold text-ink">{list.name}</p>
        <p className="text-sm text-quiet">{firem(list.withoutIndustry)} bez oboru</p>
      </div>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <label htmlFor={`${ids}-obor`} className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Obor
          <input
            id={`${ids}-obor`}
            list={datalistId}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={80}
            placeholder="Třeba Kadeřnictví"
            className={FIELD_CLASS}
          />
        </label>
        <Button type="submit" variant="outline" disabled={pending}>
          Doplnit obor
        </Button>
      </form>
    </li>
  )
}

export function ListIndustryFill({ lists, industries }: { lists: ListRow[]; industries: string[] }) {
  const datalistId = useId()
  const missing = lists.filter((l) => l.withoutIndustry > 0)
  if (missing.length === 0) return null
  return (
    <Card>
      <CardHead
        title="Seznamy bez oboru"
        hint="Firmy bez oboru Přehled podle oborů nevidí. Obor doplníte celému seznamu najednou, firmy, které obor mají, zůstanou beze změny."
      />
      <datalist id={datalistId}>
        {industries.map((i) => (
          <option key={i} value={i} />
        ))}
      </datalist>
      <ul className="mt-3">
        {missing.map((l) => (
          <ListRowForm key={l.id} list={l} datalistId={datalistId} />
        ))}
      </ul>
    </Card>
  )
}
