'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/components/ui/toast'
import {
  deleteDiaryItemAction,
  moveDiaryItemsAction,
  reorderDiaryItemsAction,
  restoreDiaryItemAction,
  restoreDiaryItemStatusAction,
  restoreDiaryLinkAction,
  setDiaryItemStatusAction,
  setDiaryLinkAction,
  undoMoveDiaryItemsAction,
  updateDiaryItemAction,
} from '@/app/diary-actions'
import { DiaryItemRow, type DiaryRowActions } from '@/components/admin/diary/item-row'
import { sortDiaryItems, type DiaryItem } from '@/lib/admin/diary/model'
import { cn } from '@/lib/utils'

/**
 * Seznam úkolů jednoho dne (R-189). Odškrtnutí se ukáže hned a zapíše na
 * pozadí; zahození, smazání, přesun a odebrání odkazu mají Zpět v upozornění.
 * Na počítači jde úkol přetáhnout: v rámci dne mění pořadí, ze sloupce
 * „Dnes nesplněno" do „Zítra" ho přesune (na telefonu tlačítko Na zítra).
 */

const DRAG_TYPE = 'application/x-zakaziq-diary'
type DragPayload = { id: string; day: string }

/** Úkol přesunutý na jiný den (tlačítkem i přetažením) — společné upozornění se Zpět. */
export function useMoveToDay() {
  const router = useRouter()
  return async (ids: string[], toDay: string, label: string) => {
    const res = await moveDiaryItemsAction(ids, toDay)
    if (!res.ok) {
      toast.error(res.error)
      return false
    }
    router.refresh()
    toast.success(label, {
      undo: async () => {
        const back = await undoMoveDiaryItemsAction(
          res.moved.map((i) => i.id),
          res.originals,
        )
        if (!back.ok) toast.error(back.error)
        router.refresh()
      },
    })
    return true
  }
}

export function DiaryItemList({
  day,
  items,
  moveTo,
  acceptFrom,
  empty,
  className,
}: {
  day: string
  items: DiaryItem[]
  /** Den, kam vede tlačítko „Na zítra" (jen ve sloupci nesplněných). */
  moveTo?: string
  /** Z kterého dne sem jde úkol přetáhnout (přesun na tento den). */
  acceptFrom?: string
  empty?: React.ReactNode
  className?: string
}) {
  const router = useRouter()
  const moveToDay = useMoveToDay()
  const [, startTransition] = useTransition()
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [overrides, setOverrides] = useState<Record<string, Partial<DiaryItem>>>({})
  const [dragOver, setDragOver] = useState(false)

  // Nová data ze serveru přepíší místní okamžité změny.
  useEffect(() => setOverrides({}), [items])

  const shown = sortDiaryItems(items.map((i) => ({ ...i, ...overrides[i.id] })))

  const run = (id: string, fn: () => Promise<void>) => {
    setBusy((s) => new Set(s).add(id))
    startTransition(async () => {
      try {
        await fn()
      } finally {
        setBusy((s) => {
          const next = new Set(s)
          next.delete(id)
          return next
        })
      }
    })
  }

  const actions: DiaryRowActions = {
    toggleDone(item) {
      const status = item.status === 'done' || item.status === 'dropped' ? 'open' : 'done'
      setOverrides((o) => ({ ...o, [item.id]: { status, doneAt: status === 'done' ? new Date().toISOString() : null } }))
      run(item.id, async () => {
        const res = await setDiaryItemStatusAction(item.id, status)
        if (!res.ok) {
          setOverrides((o) => ({ ...o, [item.id]: {} }))
          toast.error(res.error)
        }
        router.refresh()
      })
    },
    togglePriority(item) {
      run(item.id, async () => {
        const res = await updateDiaryItemAction(item.id, { isPriority: !item.isPriority })
        if (!res.ok) toast.error(res.error)
        router.refresh()
      })
    },
    rename(item, text) {
      setOverrides((o) => ({ ...o, [item.id]: { text, uncertain: false } }))
      run(item.id, async () => {
        const res = await updateDiaryItemAction(item.id, { text })
        if (!res.ok) {
          setOverrides((o) => ({ ...o, [item.id]: {} }))
          toast.error(res.error)
          return
        }
        router.refresh()
        toast.success('Úkol upravený', {
          undo: async () => {
            const back = await updateDiaryItemAction(item.id, { text: res.before.text })
            if (!back.ok) toast.error(back.error)
            router.refresh()
          },
        })
      })
    },
    drop(item) {
      run(item.id, async () => {
        const res = await setDiaryItemStatusAction(item.id, 'dropped')
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        router.refresh()
        toast.success('Úkol zahozený', {
          description: item.text,
          undo: async () => {
            const back = await restoreDiaryItemStatusAction(res.before)
            if (!back.ok) toast.error(back.error)
            router.refresh()
          },
        })
      })
    },
    remove(item) {
      run(item.id, async () => {
        const res = await deleteDiaryItemAction(item.id)
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        router.refresh()
        toast.success('Úkol smazaný', {
          description: item.text,
          undo: async () => {
            const back = await restoreDiaryItemAction(res.item)
            if (!back.ok) toast.error(back.error)
            router.refresh()
          },
        })
      })
    },
    link(item, action) {
      run(item.id, async () => {
        const res = await setDiaryLinkAction(item.id, action)
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        router.refresh()
        if (action === 'confirm') return
        toast.success('Propojení odebrané', {
          undo: async () => {
            const back = await restoreDiaryLinkAction(item.id, res.before)
            if (!back.ok) toast.error(back.error)
            router.refresh()
          },
        })
      })
    },
    ...(moveTo
      ? {
          moveToTomorrow(item: DiaryItem) {
            run(item.id, async () => {
              await moveToDay([item.id], moveTo, 'Přesunuto na zítřek')
            })
          },
        }
      : {}),
  }

  const onDragStart = (item: DiaryItem) => (e: React.DragEvent<HTMLLIElement>) => {
    const payload: DragPayload = { id: item.id, day: item.day }
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload))
    e.dataTransfer.effectAllowed = 'move'
  }

  const readPayload = (e: React.DragEvent): DragPayload | null => {
    try {
      const raw = e.dataTransfer.getData(DRAG_TYPE)
      const parsed = raw ? (JSON.parse(raw) as DragPayload) : null
      return parsed && typeof parsed.id === 'string' && typeof parsed.day === 'string' ? parsed : null
    } catch {
      return null
    }
  }

  const onDrop = (e: React.DragEvent<HTMLUListElement>) => {
    e.preventDefault()
    setDragOver(false)
    const payload = readPayload(e)
    if (!payload) return
    if (payload.day !== day) {
      if (acceptFrom && payload.day === acceptFrom) run(payload.id, async () => void (await moveToDay([payload.id], day, 'Přesunuto na zítřek')))
      return
    }
    // Pořadí v rámci dne: vložit před úkol, na který se pustilo (jinak na konec).
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-diary-id]')?.dataset.diaryId
    const ids = shown.map((i) => i.id).filter((id) => id !== payload.id)
    const at = target && target !== payload.id ? ids.indexOf(target) : ids.length
    ids.splice(at < 0 ? ids.length : at, 0, payload.id)
    run(payload.id, async () => {
      const res = await reorderDiaryItemsAction(day, ids)
      if (!res.ok) toast.error(res.error)
      router.refresh()
    })
  }

  return (
    <ul
      className={cn('flex min-h-11 flex-col rounded-box transition-colors duration-200', dragOver && 'bg-navy-50 dark:bg-navy-900', className)}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setDragOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false)
      }}
      onDrop={onDrop}
    >
      {shown.length === 0 && empty}
      {shown.map((item) => (
        <DiaryItemRow key={item.id} item={item} actions={actions} busy={busy.has(item.id)} draggable onDragStart={onDragStart(item)} />
      ))}
    </ul>
  )
}
