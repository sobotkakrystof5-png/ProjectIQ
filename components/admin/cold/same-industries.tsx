'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { CARD_CLASS, SECTION_LABEL } from '@/components/admin/card'
import { FIELD_CLASS } from '@/components/admin/cold/lead-panel'
import { addIndustryAliasAction, removeIndustryAliasAction } from '@/app/cold-industry-actions'
import type { IndustryAlias } from '@/lib/admin/cold/industry'
import { plural } from '@/lib/ws/plural'
import { cn } from '@/lib/utils'

/**
 * Importy › Stejné obory (R-179, CC05): jednoduchý seznam „tenhle obor = tamten".
 * Spojení přepíše obor u firem cold callingu a sjednotí čísla i srovnání
 * s AI asistentem. Odpojení má Zpět v upozornění.
 */
export function SameIndustries({ aliases, names }: { aliases: IndustryAlias[]; names: string[] }) {
  const router = useRouter()
  const [, startTransition] = useTransition()
  const [alias, setAlias] = useState('')
  const [canonical, setCanonical] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = () => startTransition(() => router.refresh())

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const res = await addIndustryAliasAction({ alias, canonical })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    setAlias('')
    setCanonical('')
    toast.success(
      res.leads > 0
        ? `${res.alias.aliasLabel} = ${res.alias.canonicalLabel}. Upraveno ${plural(res.leads, ['firma', 'firmy', 'firem'])}.`
        : `${res.alias.aliasLabel} = ${res.alias.canonicalLabel}.`,
    )
    refresh()
  }

  async function remove(a: IndustryAlias) {
    setBusy(true)
    const res = await removeIndustryAliasAction({ aliasKey: a.aliasKey })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    toast.success(`${a.aliasLabel} už není ${a.canonicalLabel}.`, {
      duration: 10_000,
      undo: async () => {
        const back = await addIndustryAliasAction({ alias: a.aliasLabel, canonical: a.canonicalLabel })
        if (!back.ok) toast.error(back.error)
        refresh()
      },
    })
    refresh()
  }

  return (
    <section className={cn(CARD_CLASS, 'flex flex-col gap-4')} aria-labelledby="cold-same-industries">
      <div>
        <h2 id="cold-same-industries" className={SECTION_LABEL}>
          Stejné obory
        </h2>
        <p className="mt-1 text-sm text-quiet">
          Když se jeden obor píše víc způsoby, spojte je. Čísla v Přehledu i srovnání s AI asistentem je pak počítají dohromady.
          Kadeřnice, barbershop nebo nehtové studio poznáme sami.
        </p>
      </div>

      {aliases.length > 0 && (
        <ul className="flex flex-col divide-y divide-navy-100">
          {aliases.map((a) => (
            <li key={a.aliasKey} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="text-[15px] text-ink">
                {a.aliasLabel} <span className="text-quiet">=</span> <span className="font-semibold">{a.canonicalLabel}</span>
              </span>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void remove(a)}>
                Odpojit
              </Button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={add} className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] sm:items-end">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink" htmlFor="cold-alias">
          Tenhle obor
          <Input
            id="cold-alias"
            list="cold-industry-names"
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
            maxLength={80}
            required
            placeholder="např. Holičství"
            className={FIELD_CLASS}
          />
        </label>
        <span className="hidden h-11 items-center text-quiet sm:flex" aria-hidden="true">
          =
        </span>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink" htmlFor="cold-canonical">
          je totéž jako
          <Input
            id="cold-canonical"
            list="cold-industry-names"
            value={canonical}
            onChange={(e) => setCanonical(e.target.value)}
            maxLength={80}
            required
            placeholder="např. Barber"
            className={FIELD_CLASS}
          />
        </label>
        <Button type="submit" variant="outline" disabled={busy}>
          Spojit
        </Button>
        <datalist id="cold-industry-names">
          {names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </form>
    </section>
  )
}
