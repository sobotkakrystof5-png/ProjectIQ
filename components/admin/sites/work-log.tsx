'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, EyeOff, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { addWorkAction, deleteWorkAction, restoreWorkAction, setWorkVisibilityAction } from '@/app/sites-actions'
import { WORK_KINDS, WORK_KIND_LABEL, formatMinutes, type WorkKind } from '@/lib/admin/sites/model'
import { periodLabel } from '@/lib/admin/invoice-draft-schema'
import type { WorkEntry } from '@/lib/admin/sites/queries'
import { cn } from '@/lib/utils'

/**
 * Deník prací webu (R-210, D-SW10): co se udělalo, kdy a kolik minut. Článek
 * se počítá kusem, ne časem. Smazání se provede hned, toast nabídne Zpět.
 */

const LABEL = 'mb-1.5 block text-sm font-medium text-ink'

export function WorkLogForm({ siteId, today }: { siteId: string; today: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [kind, setKind] = useState<WorkKind>('edit')
  const [text, setText] = useState('')
  const [minutes, setMinutes] = useState('15')
  const [doneOn, setDoneOn] = useState(today)
  const [visible, setVisible] = useState(true)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (pending) return
    setError(null)
    const m = kind === 'article' ? 0 : Math.round(Number(minutes.replace(',', '.')))
    if (!Number.isFinite(m)) {
      setError('Čas napište v minutách číslem.')
      return
    }
    startTransition(async () => {
      const res = await addWorkAction(siteId, { doneOn, kind, text, minutes: m, visibleToClient: visible })
      if (!res.ok) {
        setError(res.error)
        return
      }
      setText('')
      toast.success('Zapsáno do deníku')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {error && (
        <p role="alert" className="rounded-chip border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}
      <div>
        <label htmlFor="work-text" className={LABEL}>
          Co jste udělali
        </label>
        <textarea
          id="work-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          rows={2}
          placeholder="Nová fotka na úvodní stránku, oprava otevírací doby…"
          className={cn(inputClass, 'h-auto py-2.5')}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="work-kind" className={LABEL}>
            Druh
          </label>
          <select id="work-kind" value={kind} onChange={(e) => setKind(e.target.value as WorkKind)} className={inputClass}>
            {WORK_KINDS.map((k) => (
              <option key={k} value={k}>
                {WORK_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="work-minutes" className={LABEL}>
            Čas (minut)
          </label>
          <input
            id="work-minutes"
            value={kind === 'article' ? '' : minutes}
            onChange={(e) => setMinutes(e.target.value)}
            disabled={kind === 'article'}
            placeholder={kind === 'article' ? 'Článek se počítá kusem' : undefined}
            inputMode="numeric"
            className={cn(inputClass, 'font-num')}
          />
        </div>
        <div>
          <label htmlFor="work-day" className={LABEL}>
            Kdy
          </label>
          <input
            id="work-day"
            type="date"
            value={doneOn}
            onChange={(e) => setDoneOn(e.target.value)}
            className={cn(inputClass, 'font-num')}
          />
        </div>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink">
        <input
          type="checkbox"
          checked={visible}
          onChange={(e) => setVisible(e.target.checked)}
          className="h-5 w-5 shrink-0 accent-navy-700"
        />
        Ukázat klientovi v měsíční zprávě
      </label>
      <div>
        <Button type="submit" disabled={pending || text.trim() === ''}>
          {pending ? 'Zapisuji…' : 'Zapsat'}
        </Button>
      </div>
    </form>
  )
}

export function WorkLogList({ siteId, entries }: { siteId: string; entries: WorkEntry[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  const remove = (id: string) =>
    startTransition(async () => {
      const res = await deleteWorkAction(id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      router.refresh()
      toast.success('Záznam smazaný', {
        undo: async () => {
          const back = await restoreWorkAction(res.deleted)
          if (!back.ok) toast.error(back.error)
          router.refresh()
        },
      })
    })

  const toggle = (entry: WorkEntry) =>
    startTransition(async () => {
      const res = await setWorkVisibilityAction(entry.id, siteId, !entry.visibleToClient)
      if (!res.ok) toast.error(res.error)
      router.refresh()
    })

  const months = new Map<string, WorkEntry[]>()
  for (const e of entries) {
    const key = e.doneOn.slice(0, 7)
    months.set(key, [...(months.get(key) ?? []), e])
  }

  return (
    <div className="flex flex-col gap-6">
      {[...months.entries()].map(([month, list]) => (
        <section key={month} aria-label={periodLabel(month)}>
          <h3 className="mb-2 font-num text-xs font-medium uppercase tracking-[0.12em] text-quiet">{periodLabel(month)}</h3>
          <ul className="divide-y divide-navy-100">
            {list.map((e) => (
              <li key={e.id} className="flex items-start gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">{e.text}</p>
                  <p className="mt-0.5 text-xs text-quiet">
                    <span className="font-num">{e.doneOn.slice(8, 10)}. {e.doneOn.slice(5, 7)}.</span>
                    {' · '}
                    {WORK_KIND_LABEL[e.kind]}
                    {e.kind !== 'article' && e.minutes > 0 && (
                      <>
                        {' · '}
                        <span className="font-num">{formatMinutes(e.minutes)}</span>
                      </>
                    )}
                    {!e.visibleToClient && ' · jen pro vás'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggle(e)}
                  disabled={pending}
                  aria-label={e.visibleToClient ? 'Skrýt před klientem' : 'Ukázat klientovi'}
                  title={e.visibleToClient ? 'Klient záznam uvidí ve zprávě' : 'Klient záznam neuvidí'}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-quiet hover:bg-navy-50 hover:text-ink"
                >
                  {e.visibleToClient ? <Eye size={18} strokeWidth={1.5} aria-hidden /> : <EyeOff size={18} strokeWidth={1.5} aria-hidden />}
                </button>
                <button
                  type="button"
                  onClick={() => remove(e.id)}
                  disabled={pending}
                  aria-label="Smazat záznam"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-quiet hover:bg-navy-50 hover:text-danger"
                >
                  <Trash2 size={18} strokeWidth={1.5} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
