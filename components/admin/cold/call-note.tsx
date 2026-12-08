'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { FIELD_CLASS } from '@/components/admin/cold/lead-fields'
import { updateColdCallNoteAction } from '@/app/cold-calling-actions'
import { cn } from '@/lib/utils'

/** Poznámka k minulému hovoru: zobrazit, dopsat nebo opravit (Historie, panel firmy). */
export function CallNote({ callId, note, editable }: { callId: string; note: string | null; editable: boolean }) {
  const router = useRouter()
  const [value, setValue] = useState(note ?? '')
  const [saved, setSaved] = useState(note)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const res = await updateColdCallNoteAction({ callId, note: value.trim() || null })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    setSaved(res.note)
    setEditing(false)
    toast.success('Poznámka uložená')
    router.refresh()
  }

  if (editing) {
    return (
      <form onSubmit={save} className="mt-2 flex flex-col gap-2">
        <label htmlFor={`note-${callId}`} className="sr-only">
          Poznámka k hovoru
        </label>
        <textarea
          id={`note-${callId}`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={2000}
          rows={3}
          autoFocus
          className={cn(FIELD_CLASS, 'h-auto min-h-[88px] resize-y py-2')}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? 'Ukládám…' : 'Uložit'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setValue(saved ?? '')
              setEditing(false)
            }}
          >
            Zrušit
          </Button>
        </div>
      </form>
    )
  }

  return (
    <>
      {saved && <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{saved}</p>}
      {editable && (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="mt-1 min-h-[44px] text-sm font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200"
        >
          {saved ? 'Upravit poznámku' : 'Dopsat poznámku'}
        </button>
      )}
    </>
  )
}
