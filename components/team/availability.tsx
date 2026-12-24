'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { addAvailabilityAction, removeAvailabilityAction, restoreAvailabilityAction } from '@/app/tym/volno/actions'
import { groupByDay, type TeamAvailability } from '@/lib/team/availability-model'
import { CONSULTATION_SLOT_MINUTES } from '@/lib/consultations/rules'
import { addDays, formatClock, formatRelativeDay } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

/**
 * Volno pro klienty člověka z týmu (R-214, TM08b, D-T14): kdy si klient
 * u jeho zakázky v /klient smí domluvit konzultaci. Přidat volno (jednou nebo
 * každý týden), smazat jen den nebo celé, Zpět v toastu.
 */

const lengthLabel = (m: number) => (m < 60 ? `${m} min` : m === 60 ? '1 hodina' : `${m / 60} h`)

export function TeamAvailabilitySection({
  items,
  today,
  googleConnected,
}: {
  items: TeamAvailability[]
  today: string
  googleConnected: boolean
}) {
  const [open, setOpen] = useState(false)
  const days = groupByDay(items)
  return (
    <section aria-labelledby="volno" className="mb-8 rounded-box border border-navy-100 bg-surface p-4 md:p-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id="volno" className="text-base font-semibold text-ink">
          Volno pro klienty
        </h2>
        <Dialog open={open} onOpenChange={setOpen}>
          <Button type="button" variant="outline" onClick={() => setOpen(true)}>
            <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
            Přidat volno
          </Button>
          <DialogContent className="max-w-lg">{open && <AvailabilityForm today={today} onClose={() => setOpen(false)} />}</DialogContent>
        </Dialog>
      </div>
      <p className="text-sm text-quiet">
        V tomhle čase si klient u vaší zakázky domluví konzultaci sám. Bez volna jde konzultace ke Kryštofovi.
        {!googleConnected && ' Propojte si v Profilu Google účet, jinak ke konzultaci nevznikne odkaz na Meet.'}
      </p>
      {days.length === 0 ? (
        <p className="mt-3 text-sm text-quiet">Na další čtyři týdny nemáte žádné volno.</p>
      ) : (
        <ul className="mt-3 divide-y divide-navy-100">
          {days.map((d) => (
            <li key={d.day} className="py-2">
              <p className="text-xs font-medium text-quiet first-letter:uppercase">{formatRelativeDay(d.day, today)}</p>
              <ul className="mt-1 flex flex-col gap-1">
                {d.items.map((a) => (
                  <AvailabilityRow key={`${a.id}-${a.day}`} item={a} />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function AvailabilityRow({ item: a }: { item: TeamAvailability }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [asking, setAsking] = useState(false)

  const remove = (day: string | null) =>
    startTransition(async () => {
      const res = await removeAvailabilityAction({ id: a.id, day })
      if (!res.ok) return void toast.error(res.error)
      setAsking(false)
      router.refresh()
      toast.success(day ? 'Volno v tento den je smazané' : 'Volno je smazané', {
        duration: 10_000,
        undo: async () => {
          const back = await restoreAvailabilityAction(res.snapshot)
          if (!back.ok) toast.error(back.error)
          else toast.success('Volno je zpátky')
          router.refresh()
        },
      })
    })

  return (
    <li className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm text-ink">
        <span className="font-num">
          {formatClock(a.startsAt)}–{formatClock(a.endsAt)}
        </span>
        <span className="text-quiet">
          {' '}
          · konzultace po {lengthLabel(a.slotMinutes)}
          {a.repeatWeekly ? ' · každý týden' : ''}
        </span>
      </span>
      {asking ? (
        <span className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={() => remove(a.day)}>
            Jen tento den
          </Button>
          <Button type="button" variant="outline" disabled={pending} onClick={() => remove(null)}>
            Všechny týdny
          </Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
            Nechat
          </Button>
        </span>
      ) : (
        <Button type="button" variant="ghost" disabled={pending} onClick={() => (a.repeatWeekly ? setAsking(true) : remove(null))}>
          Smazat
        </Button>
      )}
    </li>
  )
}

function AvailabilityForm({ today, onClose }: { today: string; onClose: () => void }) {
  const router = useRouter()
  const [day, setDay] = useState(today)
  const [from, setFrom] = useState('09:00')
  const [to, setTo] = useState('12:00')
  const [slot, setSlot] = useState('30')
  const [repeat, setRepeat] = useState(false)
  const [until, setUntil] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (sending) return
    setError(null)
    setSending(true)
    const res = await addAvailabilityAction({ day, from, to, slotMinutes: slot, repeat, until: repeat ? until || null : null })
    setSending(false)
    if (!res.ok) return setError(res.error)
    onClose()
    router.refresh()
    toast.success(repeat ? 'Volno je přidané na každý týden' : 'Volno je přidané')
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>Přidat volno</DialogTitle>
        <DialogDescription>Klient si v tomhle čase domluví konzultaci přes Google Meet. Odkaz vznikne ve vašem Google účtu.</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="col-span-2 flex flex-col gap-1.5 text-sm font-medium text-ink sm:col-span-1">
          Den
          <input type="date" className={inputClass} value={day} min={today} max={addDays(today, 366)} onChange={(e) => setDay(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Od
          <input type="time" className={cn(inputClass, 'font-num')} value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Do
          <input type="time" className={cn(inputClass, 'font-num')} value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Jak dlouhá je jedna konzultace
        <select className={inputClass} value={slot} onChange={(e) => setSlot(e.target.value)}>
          {CONSULTATION_SLOT_MINUTES.map((m) => (
            <option key={m} value={m}>
              {lengthLabel(m)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium text-ink">
        <input type="checkbox" className="h-5 w-5 accent-navy-700" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
        Opakovat každý týden
      </label>
      {repeat && (
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Poslední den (nepovinné)
          <input type="date" className={inputClass} value={until} min={day} max={addDays(today, 366)} onChange={(e) => setUntil(e.target.value)} />
        </label>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={onClose}>
          Zavřít
        </Button>
        <Button type="submit" disabled={sending}>
          {sending ? 'Ukládám…' : 'Přidat volno'}
        </Button>
      </div>
    </form>
  )
}
