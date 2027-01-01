'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Flame } from 'lucide-react'
import { toast } from '@/components/ui/toast'
import { addWarmFromHovoryAction, undoAddWarmAction, warmLinkAction } from '@/app/warm-calls-actions'
import { warmPersonHref } from '@/lib/admin/warm/links'

const CLASS = 'inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-navy-700 underline-offset-4 hover:underline disabled:opacity-60'

/**
 * Rozbalený řádek Hovorů (R-219): odkaz do Warm Calls, nebo přidání jedním
 * klikem. Dohledá se až v prohlížeči, ať Hovory nečekají na dotaz navíc.
 */
export function WarmLink({ clientLeadId, canAdd }: { clientLeadId: string; canAdd: boolean }) {
  const router = useRouter()
  /** `undefined` = ještě nevíme, nebo sekce nemá databázi: neukáže se nic. */
  const [warmId, setWarmId] = useState<string | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    warmLinkAction(clientLeadId)
      .then((id) => alive && setWarmId(id))
      .catch((err: unknown) => console.error('[warm calls] odkaz se nenačetl', err))
    return () => {
      alive = false
    }
  }, [clientLeadId])

  async function add() {
    setBusy(true)
    const res = await addWarmFromHovoryAction({ clientLeadId })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    setWarmId(res.id)
    router.refresh()
    toast.success(`${res.name} je ve Warm Calls`, {
      duration: 10_000,
      undo: res.created
        ? async () => {
            const back = await undoAddWarmAction({ id: res.id, createdClientLead: null })
            if (!back.ok) {
              toast.error(back.error)
              return
            }
            setWarmId(null)
            router.refresh()
          }
        : undefined,
    })
  }

  if (warmId === undefined || (warmId === null && !canAdd)) return null
  if (warmId) {
    return (
      <Link href={warmPersonHref(warmId)} className={CLASS}>
        <Flame size={15} strokeWidth={1.5} aria-hidden />
        Otevřít ve Warm Calls
      </Link>
    )
  }
  return (
    <button type="button" className={CLASS} disabled={busy} onClick={() => void add()}>
      <Flame size={15} strokeWidth={1.5} aria-hidden />
      Přidat do Warm Calls
    </button>
  )
}
