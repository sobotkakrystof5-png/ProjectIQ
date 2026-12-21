'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { History, RotateCcw } from 'lucide-react'
import { restoreRulesVersionAction, saveRulesAction, undoRulesSaveAction } from '@/app/contract-actions'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { Card, CardHead } from '@/components/admin/card'
import { inputClass } from '@/components/ui/input'
import { cn } from '@/lib/ws/utils'
import { RULES_BODY_MAX, RULES_TOPICS, rulesProgress } from '@/lib/admin/contracts/rules-text'
import type { RulesVersion } from '@/lib/admin/contracts/store'

/**
 * Pravidla smluv (R-205, D-SM3): jeden text s nadpisy, každé uložení je nová
 * verze, Zpět ji vrátí. Vpravo přehled témat z plánu a co u nich doplnit.
 */

const when = (isoValue: string) =>
  new Date(isoValue).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export function RulesEditor({ initialBody, versions }: { initialBody: string; versions: RulesVersion[] }) {
  const router = useRouter()
  const [body, setBody] = useState(initialBody)
  const [saved, setSaved] = useState(initialBody)
  const [note, setNote] = useState('')
  const [pending, start] = useTransition()
  const progress = useMemo(() => rulesProgress(body), [body])
  const dirty = body.trim() !== saved.trim()

  const save = () =>
    start(async () => {
      const res = await saveRulesAction(body, note || null)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      const previous = saved
      setSaved(body)
      setNote('')
      router.refresh()
      toast.success('Pravidla uložená', {
        description: 'Nové smlouvy a úpravy AI se budou řídit touhle verzí.',
        undo: () =>
          start(async () => {
            const undo = await undoRulesSaveAction(res.id)
            if (!undo.ok) {
              toast.error(undo.error)
              return
            }
            setBody(previous)
            setSaved(previous)
            router.refresh()
            toast.message('Vráceno na předchozí verzi')
          }),
      })
    })

  const restore = (v: RulesVersion) =>
    start(async () => {
      const res = await restoreRulesVersionAction(v.id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setBody(v.body)
      setSaved(v.body)
      router.refresh()
      toast.success('Starší verze je zase platná', {
        undo: () =>
          start(async () => {
            const undo = await undoRulesSaveAction(res.id)
            if (undo.ok) router.refresh()
            else toast.error(undo.error)
          }),
      })
    })

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card className="min-w-0">
        <CardHead
          title="Text Pravidel"
          hint="Pište obyčejně, každé téma pod nadpis začínající „## “. Co necháte jako [DOPLNIT], AI nedoplní."
        />
        <label htmlFor="rules-body" className="sr-only">
          Text Pravidel
        </label>
        <textarea
          id="rules-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={RULES_BODY_MAX}
          rows={24}
          spellCheck
          className={cn(inputClass, 'h-auto min-h-[28rem] py-3 font-num text-[13px] leading-relaxed')}
        />
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Co se změnilo (nepovinné)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={inputClass} placeholder="Třeba „záloha 50 %“" />
          </label>
          <Button onClick={save} disabled={pending || !dirty}>
            {pending ? 'Ukládám…' : 'Uložit Pravidla'}
          </Button>
        </div>
        <p className="mt-2 font-num text-xs text-quiet">
          {body.length.toLocaleString('cs-CZ')} / {RULES_BODY_MAX.toLocaleString('cs-CZ')} znaků
        </p>
      </Card>

      <div className="flex min-w-0 flex-col gap-5">
        <Card>
          <CardHead title="Témata" hint={`Vyplněno ${progress.filled} z ${progress.total}.`} />
          <ul className="flex flex-col gap-3">
            {RULES_TOPICS.map((t) => {
              const missing = progress.missing.includes(t.title)
              return (
                <li key={t.key} className="text-sm">
                  <p className="flex items-center gap-2 font-medium text-ink">
                    <span
                      aria-hidden
                      className={cn('h-2.5 w-2.5 shrink-0 rounded-[3px]', missing ? 'border border-dashed border-signal-line bg-signal-bg' : 'bg-navy-700')}
                    />
                    {t.title}
                    <span className="sr-only">{missing ? ' – chybí' : ' – vyplněno'}</span>
                  </p>
                  {missing && <p className="mt-0.5 pl-[18px] text-quiet">{t.ask}</p>}
                </li>
              )
            })}
          </ul>
        </Card>

        <Card>
          <CardHead title="Verze" hint="Každá smlouva si pamatuje verzi, se kterou vznikla." />
          {versions.length === 0 ? (
            <p className="text-sm text-quiet">Zatím žádná uložená verze. Výchozí text se uloží s první smlouvou.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-navy-100">
              {versions.map((v, i) => (
                <li key={v.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 text-sm">
                    <p className="flex items-center gap-1.5 font-num text-xs text-quiet">
                      <History size={13} strokeWidth={1.5} aria-hidden />
                      {when(v.createdAt)}
                      {i === 0 && <span className="font-sans font-medium text-ink">· platná</span>}
                    </p>
                    <p className="truncate text-ink">{v.note ?? (v.source === 'learned' ? 'Pravidlo z oprav' : 'Úprava')}</p>
                    {v.usedBy > 0 && <p className="text-xs text-quiet">Smluv z ní: {v.usedBy}</p>}
                  </div>
                  {i > 0 && (
                    <Button variant="ghost" size="icon" onClick={() => restore(v)} disabled={pending} aria-label={`Obnovit verzi z ${when(v.createdAt)}`}>
                      <RotateCcw size={16} strokeWidth={1.5} aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}
