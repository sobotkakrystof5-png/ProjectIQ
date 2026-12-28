'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Users } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { keepDialogForPicker } from '@/components/admin/contact-picker'
import { FIELD_CLASS } from '@/components/admin/cold/lead-fields'
import { WarmListPicker, type WarmListOption } from '@/components/admin/warm/list-picker'
import { EMPTY_WARM_FORM, WarmPersonFields, type WarmForm } from '@/components/admin/warm/person-fields'
import { addAllFromHovoryAction, addWarmPersonAction, undoAddAllAction, undoAddWarmAction } from '@/app/warm-calls-actions'
import { pragueToUtc } from '@/lib/ws/time'
import { plural } from '@/lib/ws/plural'

const UNDO_MS = 10_000

/** Ruční přidání člověka: do Warm Calls i do Hovorů, kdo v Hovorech už je, se nezdvojí (R-219). */
export function AddWarmPerson({
  lists,
  listId,
  today,
  variant = 'primary',
}: {
  lists: WarmListOption[]
  /** Otevřený seznam se předvybere. */
  listId: string | null
  today: string
  variant?: 'primary' | 'outline'
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<WarmForm>(EMPTY_WARM_FORM)
  const [list, setList] = useState<string | null>(listId)
  const [talkedOn, setTalkedOn] = useState('')
  const [day, setDay] = useState('')
  const [time, setTime] = useState('09:00')
  const [saving, setSaving] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    const [h, m] = time.split(':').map(Number)
    setSaving(true)
    const res = await addWarmPersonAction({
      ...form,
      listId: list,
      talkedOn: talkedOn || null,
      callAt: day ? pragueToUtc(day, (h || 0) * 60 + (m || 0)).toISOString() : null,
    })
    setSaving(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    setOpen(false)
    setForm(EMPTY_WARM_FORM)
    setTalkedOn('')
    setDay('')
    router.refresh()
    toast.success(res.created ? `${res.name} je ve Warm Calls` : `${res.name} už ve Warm Calls byl`, {
      description: res.created ? 'Najdete ho i v Hovorech.' : 'Doplnili jsme, co je nové.',
      duration: UNDO_MS,
      undo: res.created
        ? async () => {
            const back = await undoAddWarmAction({ id: res.id, createdClientLead: res.createdClientLead })
            if (!back.ok) toast.error(back.error)
            router.refresh()
          }
        : undefined,
    })
  }

  return (
    <>
      <Button
        type="button"
        variant={variant}
        onClick={() => {
          setList(listId)
          setOpen(true)
        }}
      >
        <Plus size={16} strokeWidth={1.5} aria-hidden />
        Přidat člověka
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="overflow-y-auto sm:max-w-[480px]" onEscapeKeyDown={keepDialogForPicker}>
          <SheetHeader>
            <SheetTitle>Přidat člověka</SheetTitle>
            <SheetDescription>Stačí jméno a telefon. Uloží se do Warm Calls i do Hovorů.</SheetDescription>
          </SheetHeader>
          <form onSubmit={save} className="mt-6 flex flex-col gap-4">
            <WarmPersonFields form={form} setForm={setForm} suggest noteLabel="Na čem jste skončili" notePlaceholder="Třeba: líbilo se jí to, chce počkat na leden" noteMax={2000} />
            <WarmListPicker value={list} onChange={setList} lists={lists} label="Seznam" />
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
              Kdy jste spolu mluvili
              <Input type="date" value={talkedOn} max={today} onChange={(e) => setTalkedOn(e.target.value)} className={FIELD_CLASS} />
            </label>
            <div>
              <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-3">
                <label className="flex min-w-0 flex-col gap-1.5 text-sm font-semibold text-ink">
                  Kdy zavolat
                  <Input type="date" value={day} min={today} onChange={(e) => setDay(e.target.value)} className={FIELD_CLASS} />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
                  Čas
                  <Input type="time" value={time} disabled={!day} onChange={(e) => setTime(e.target.value)} className={FIELD_CLASS} />
                </label>
              </div>
              <p className="mt-1.5 text-sm text-quiet">Bez data bude na řadě hned.</p>
            </div>
            <div>
              <Button type="submit" disabled={saving}>
                {saving ? 'Přidávám…' : 'Přidat člověka'}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </>
  )
}

/** Všichni se zájmem z Hovorů jedním kliknutím; Zpět je zase vyřadí, Hovory se nemění. */
export function AddAllFromHovory({ count, listId, listName, variant = 'outline' }: { count: number; listId: string | null; listName: string | null; variant?: 'primary' | 'outline' }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  if (count === 0) return null

  async function add() {
    setBusy(true)
    const res = await addAllFromHovoryAction(listId)
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    router.refresh()
    toast.success(`Přidáno: ${plural(res.ids.length, ['člověk', 'lidé', 'lidí'])}`, {
      description: listName ? `Jsou v seznamu ${listName}. V Hovorech zůstali beze změny.` : 'V Hovorech zůstali beze změny.',
      duration: UNDO_MS,
      undo: async () => {
        const back = await undoAddAllAction(res.ids)
        if (!back.ok) toast.error(back.error)
        router.refresh()
      },
    })
  }

  return (
    <Button type="button" variant={variant} disabled={busy} onClick={() => void add()}>
      <Users size={16} strokeWidth={1.5} aria-hidden />
      Přidat z Hovorů všechny se zájmem ({count})
    </Button>
  )
}
