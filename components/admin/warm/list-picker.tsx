'use client'

import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { COLD_SELECT_CLASS } from '@/components/admin/cold/filters'
import { FIELD_CLASS } from '@/components/admin/cold/lead-fields'
import { createWarmListAction, warmListOptionsAction } from '@/app/warm-calls-actions'
import { cn } from '@/lib/utils'

export type WarmListOption = { id: string; name: string }
const NEW = 'novy'

/**
 * Výběr seznamu Warm Calls (R-219), nový seznam jde založit rovnou tady.
 * Bez `lists` si seznamy načte sám (cold calling); když sekce ještě nemá
 * databázi, nevykreslí nic a hovor se zapíše bez seznamu.
 */
export function WarmListPicker({
  value,
  onChange,
  lists,
  label = 'Seznam ve Warm Calls',
  disabled = false,
  className,
}: {
  value: string | null
  onChange: (id: string | null) => void
  lists?: WarmListOption[]
  label?: string
  disabled?: boolean
  className?: string
}) {
  const id = useId()
  const [loaded, setLoaded] = useState<WarmListOption[] | null>(lists ?? null)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (lists) {
      setLoaded(lists)
      return
    }
    let alive = true
    warmListOptionsAction()
      .then((rows) => alive && setLoaded(rows))
      .catch((err: unknown) => console.error('[warm calls] seznamy se nenačetly', err))
    return () => {
      alive = false
    }
  }, [lists])

  if (!loaded) return null

  async function create() {
    if (busy) return
    setBusy(true)
    const res = await createWarmListAction(name)
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    setLoaded((l) => [...(l ?? []), { id: res.id, name: res.name }])
    setAdding(false)
    setName('')
    onChange(res.id)
  }

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <label htmlFor={id} className="flex flex-col gap-1 text-sm font-semibold text-ink">
        {label}
        <select
          id={id}
          className={cn(COLD_SELECT_CLASS, 'w-full')}
          disabled={disabled}
          value={adding ? NEW : (value ?? '')}
          onChange={(e) => {
            if (e.target.value === NEW) {
              setAdding(true)
              return
            }
            setAdding(false)
            onChange(e.target.value || null)
          }}
        >
          <option value="">Bez seznamu</option>
          {loaded.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
          <option value={NEW}>Nový seznam…</option>
        </select>
      </label>
      {adding && (
        <div className="flex gap-2">
          <Input
            aria-label="Název nového seznamu"
            value={name}
            autoFocus
            maxLength={80}
            placeholder="Třeba: Zavolat po Novém roce"
            className={FIELD_CLASS}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              // Výběr bývá uvnitř jiného formuláře nebo okna: Enter zakládá seznam, Escape zavře jen pole.
              if (e.key === 'Enter') {
                e.preventDefault()
                void create()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setAdding(false)
              }
            }}
          />
          <Button type="button" variant="outline" disabled={busy || name.trim() === ''} onClick={() => void create()}>
            Založit
          </Button>
        </div>
      )}
    </div>
  )
}
