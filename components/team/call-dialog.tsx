'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { PhoneCall } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { addTeamCall, undoTeamCall } from '@/app/tym/hovory/actions'
import { loadWorkOptions } from '@/app/tym/prace/actions'
import { CALL_MAX_DAYS_BACK } from '@/lib/team/calls-model'
import { addDays, pragueParts } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

/**
 * Zapsat hovor (R-214, TM07, D-T6): kdy, kdo volal, délka, co se domluvilo
 * a další krok s termínem (ukáže se v kalendáři). Jen u přidělené zakázky.
 * Po uložení toast se Zpět (15 minut).
 */

const areaClass = cn(inputClass, 'h-auto min-h-24 py-2.5 leading-relaxed')

export function CallButton({
  today,
  projectId,
  label = 'Zapsat hovor',
  variant = 'outline',
  className,
}: {
  today: string
  /** U zakázky: zakázka je pevná. */
  projectId?: string
  label?: string
  variant?: 'primary' | 'outline' | 'ghost'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant={variant} className={className} onClick={() => setOpen(true)}>
        <PhoneCall size={16} strokeWidth={1.5} aria-hidden="true" />
        {label}
      </Button>
      <DialogContent className="max-w-xl">
        {open && <CallForm today={today} projectId={projectId} onClose={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function nowClock(): string {
  const m = pragueParts(new Date()).minutes
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

function CallForm({ today, projectId: fixed, onClose }: { today: string; projectId?: string; onClose: () => void }) {
  const router = useRouter()
  const [projects, setProjects] = useState<{ id: string; name: string }[] | null>(fixed ? [] : null)
  const [projectId, setProjectId] = useState(fixed ?? '')
  const [day, setDay] = useState(today)
  const [time, setTime] = useState(nowClock)
  const [direction, setDirection] = useState<'out' | 'in'>('out')
  const [minutes, setMinutes] = useState('')
  const [summary, setSummary] = useState('')
  const [nextStep, setNextStep] = useState('')
  const [nextOn, setNextOn] = useState('')
  const [error, setError] = useState<{ text: string; field?: string } | null>(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (fixed) return
    let alive = true
    void loadWorkOptions().then((res) => {
      if (!alive) return
      if (res.ok) {
        setProjects(res.projects)
        if (res.projects.length === 1) setProjectId(res.projects[0].id)
      } else setError({ text: res.error })
    })
    return () => {
      alive = false
    }
  }, [fixed])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (sending) return
    setError(null)
    setSending(true)
    const id = crypto.randomUUID()
    const res = await addTeamCall({ id, projectId, day, time, direction, minutes, summary, nextStep, nextOn })
    setSending(false)
    if (!res.ok) {
      setError({ text: res.error, field: res.field })
      return
    }
    onClose()
    router.refresh()
    toast.success(nextStep.trim() ? 'Hovor je zapsaný, další krok je v kalendáři' : 'Hovor je zapsaný', {
      duration: 10_000,
      undo: async () => {
        const back = await undoTeamCall(id)
        if (!back.ok) toast.error(back.error)
        else toast.success('Hovor je vrácený')
        router.refresh()
      },
    })
  }

  const invalid = (field: string) => error?.field === field

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>Zapsat hovor</DialogTitle>
        <DialogDescription>Co jste s klientem probrali a co bude dál. Kryštof to uvidí u zakázky.</DialogDescription>
      </DialogHeader>

      {!fixed && (
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Zakázka
          <select
            className={inputClass}
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            disabled={!projects}
            aria-invalid={invalid('projectId')}
          >
            <option value="">{projects ? 'Vyberte zakázku' : 'Načítám…'}</option>
            {(projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium text-ink">Kdo volal</legend>
        <div className="grid grid-cols-2 gap-2">
          {(['out', 'in'] as const).map((d) => (
            <label
              key={d}
              className={cn(
                'flex min-h-11 cursor-pointer items-center justify-center rounded-chip border px-3 text-sm',
                direction === d ? 'border-navy-700 bg-navy-50 font-semibold text-ink' : 'border-navy-100 text-quiet',
              )}
            >
              <input type="radio" name="direction" className="sr-only" checked={direction === d} onChange={() => setDirection(d)} />
              {d === 'out' ? 'Volal(a) jsem já' : 'Volal klient'}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Den
          <input
            type="date"
            className={inputClass}
            value={day}
            min={addDays(today, -CALL_MAX_DAYS_BACK)}
            max={today}
            onChange={(e) => setDay(e.target.value)}
            aria-invalid={invalid('day')}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Čas
          <input type="time" className={cn(inputClass, 'font-num')} value={time} onChange={(e) => setTime(e.target.value)} aria-invalid={invalid('time')} />
        </label>
        <label className="col-span-2 flex flex-col gap-1.5 text-sm font-medium text-ink sm:col-span-1">
          Délka v minutách
          <input
            inputMode="numeric"
            className={cn(inputClass, 'font-num')}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            placeholder="Nepovinné"
            aria-invalid={invalid('minutes')}
          />
        </label>
      </div>

      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Co jste se domluvili
        <textarea
          className={areaClass}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          maxLength={2000}
          placeholder="Třeba: klient chce na úvod víc fotek, texty pošle do pátku."
          aria-invalid={invalid('summary')}
        />
      </label>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Další krok (nepovinné)
          <input
            className={inputClass}
            value={nextStep}
            onChange={(e) => setNextStep(e.target.value)}
            maxLength={300}
            placeholder="Třeba: zavolat, jestli dorazily texty"
            aria-invalid={invalid('nextStep')}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Do kdy
          <input
            type="date"
            className={inputClass}
            value={nextOn}
            min={today}
            max={addDays(today, 366)}
            onChange={(e) => setNextOn(e.target.value)}
            aria-invalid={invalid('nextOn')}
          />
        </label>
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error.text}
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={onClose}>
          Zavřít
        </Button>
        <Button type="submit" disabled={sending}>
          {sending ? 'Ukládám…' : 'Zapsat hovor'}
        </Button>
      </div>
    </form>
  )
}
