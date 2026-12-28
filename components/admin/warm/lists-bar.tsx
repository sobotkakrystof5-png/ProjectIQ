'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { FIELD_CLASS } from '@/components/admin/cold/lead-fields'
import { createWarmListAction, deleteWarmListAction, renameWarmListAction, restoreWarmListAction } from '@/app/warm-calls-actions'
import { WARM_PATH } from '@/lib/admin/warm/links'

/** Nový seznam a úpravy otevřeného seznamu (R-219). Smazání seznamu lidi nechá, Zpět ho vrátí i s nimi. */
export function WarmListActions({ current }: { current: { id: string; name: string } | null }) {
  const router = useRouter()
  const [mode, setMode] = useState<null | 'new' | 'rename'>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    const res = mode === 'rename' && current ? await renameWarmListAction({ id: current.id, name }) : await createWarmListAction(name)
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    setMode(null)
    setName('')
    if ('id' in res && typeof res.id === 'string') router.push(`${WARM_PATH}?seznam=${res.id}`, { scroll: false })
    else router.refresh()
  }

  async function remove() {
    if (!current || busy) return
    setBusy(true)
    const res = await deleteWarmListAction(current.id)
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    router.push(WARM_PATH, { scroll: false })
    toast.success(`Seznam ${res.deleted.name} je smazaný`, {
      description: res.deleted.leadIds.length > 0 ? 'Lidé zůstali, najdete je v Bez seznamu.' : undefined,
      duration: 10_000,
      undo: async () => {
        const back = await restoreWarmListAction(res.deleted)
        if (!back.ok) {
          toast.error(back.error)
          return
        }
        router.push(`${WARM_PATH}?seznam=${res.deleted.id}`, { scroll: false })
      },
    })
  }

  if (mode) {
    return (
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={mode === 'new' ? 'Název nového seznamu' : 'Nový název seznamu'}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setMode(null)}
          autoFocus
          required
          maxLength={80}
          placeholder="Třeba: Zavolat po Novém roce"
          className={`${FIELD_CLASS} w-full sm:w-72`}
        />
        <Button type="submit" disabled={busy}>
          {mode === 'new' ? 'Založit' : 'Přejmenovat'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setMode(null)}>
          Zrušit
        </Button>
      </form>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        onClick={() => {
          setName('')
          setMode('new')
        }}
      >
        <Plus size={16} strokeWidth={1.5} aria-hidden />
        Nový seznam
      </Button>
      {current && (
        <>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setName(current.name)
              setMode('rename')
            }}
          >
            <Pencil size={16} strokeWidth={1.5} aria-hidden />
            Přejmenovat
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void remove()}>
            <Trash2 size={16} strokeWidth={1.5} aria-hidden />
            Smazat seznam
          </Button>
        </>
      )}
    </div>
  )
}
