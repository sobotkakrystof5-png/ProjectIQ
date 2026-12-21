'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input, inputClass } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'
import { cn } from '@/lib/utils'
import {
  addManualChangeAction,
  confirmOutcomeAction,
  createLearningAction,
  dismissAlertAction,
  restoreAlertAction,
  undoOutcomeAction,
  updateChangeNotesAction,
  updateLearningAction,
} from '@/app/ads-actions'
import { OUTCOME_LABELS, OUTCOMES, type AdsOutcome } from '@/lib/admin/ads/review'
import { CHANGE_KIND_LABELS } from '@/lib/admin/ads/journal'
import { ADS_LEVEL_LABELS, type AdsLevel } from '@/lib/admin/ads/model'

/** Ovládání Deníku, poznatků a upozornění Reklam (R-206, RK03). Všechno se Zpět, kde to jde. */

const textareaClass = cn(inputClass, 'h-auto min-h-[88px] py-2.5 leading-relaxed')

function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done?: () => void) =>
    start(async () => {
      const r = await fn()
      if (!r.ok) {
        toast.error(r.error ?? 'Nepodařilo se to uložit.')
        return
      }
      router.refresh()
      done?.()
    })
  return { pending, run, start, router }
}

// ─── Upozornění ─────────────────────────────────────────────────────────────

export function DismissAlertButton({ id, label }: { id: string; label: string }) {
  const { pending, run, start, router } = useRun()
  return (
    <Button
      type="button"
      variant="ghost"
      className="text-quiet"
      disabled={pending}
      aria-label={`Skrýt upozornění: ${label}`}
      onClick={() =>
        run(
          () => dismissAlertAction(id),
          () =>
            toast.success('Upozornění je skryté', {
              description: 'Stejné se týden neozve.',
              undo: () =>
                start(async () => {
                  const u = await restoreAlertAction(id)
                  if (u.ok) router.refresh()
                  else toast.error(u.error)
                }),
            }),
        )
      }
    >
      Skrýt
    </Button>
  )
}

// ─── Proč a Co čekám ────────────────────────────────────────────────────────

export function ChangeNotes({ id, why, expected }: { id: string; why: string | null; expected: string | null }) {
  const { pending, run } = useRun()
  const [editing, setEditing] = useState(false)
  const [w, setW] = useState(why ?? '')
  const [e, setE] = useState(expected ?? '')
  const whyId = useId()
  const expId = useId()

  if (!editing) {
    return (
      <div className="space-y-1 text-sm">
        {why || expected ? (
          <>
            {why && (
              <p className="text-ink">
                <span className="text-quiet">Proč: </span>
                {why}
              </p>
            )}
            {expected && (
              <p className="text-ink">
                <span className="text-quiet">Co čekám: </span>
                {expected}
              </p>
            )}
            <button type="button" onClick={() => setEditing(true)} className="min-h-11 text-sm font-medium text-navy-700 hover:text-navy-900">
              Upravit
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setEditing(true)} className="min-h-11 text-sm font-medium text-navy-700 hover:text-navy-900">
            Doplnit, proč a co čekáte
          </button>
        )}
      </div>
    )
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(ev) => {
        ev.preventDefault()
        run(() => updateChangeNotesAction({ id, why: w, expected: e }), () => setEditing(false))
      }}
    >
      <label htmlFor={whyId} className="flex flex-col gap-1.5 text-sm text-ink">
        Proč ke změně došlo
        <textarea id={whyId} value={w} maxLength={1000} onChange={(ev) => setW(ev.target.value)} className={textareaClass} placeholder="Třeba: lead byl moc drahý" />
      </label>
      <label htmlFor={expId} className="flex flex-col gap-1.5 text-sm text-ink">
        Co od toho čekáte
        <textarea id={expId} value={e} maxLength={1000} onChange={(ev) => setE(ev.target.value)} className={textareaClass} placeholder="Třeba: lead pod 300 Kč do týdne" />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Ukládám…' : 'Uložit'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
          Zrušit
        </Button>
      </div>
    </form>
  )
}

// ─── Výsledek po 7 dnech ────────────────────────────────────────────────────

export function OutcomeControls({ id, suggested, evidence }: { id: string; suggested: AdsOutcome; evidence: string }) {
  const { pending, run, start, router } = useRun()
  const [choice, setChoice] = useState<AdsOutcome>(suggested)
  const groupId = useId()
  const confirm = (outcome: AdsOutcome) =>
    run(
      () => confirmOutcomeAction({ id, outcome, note: evidence }),
      () =>
        toast.success(`Zapsáno: ${OUTCOME_LABELS[outcome]}`, {
          undo: () =>
            start(async () => {
              const u = await undoOutcomeAction(id)
              if (u.ok) router.refresh()
              else toast.error(u.error)
            }),
        }),
    )
  return (
    <div className="space-y-2">
      <fieldset>
        <legend id={groupId} className="sr-only">
          Jak změna dopadla
        </legend>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby={groupId}>
          {OUTCOMES.map((o) => (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={choice === o}
              onClick={() => setChoice(o)}
              className={cn(
                'min-h-11 rounded-full border px-4 text-sm font-medium transition-colors',
                choice === o ? 'border-navy-700 bg-navy-700 text-white' : 'border-navy-100 bg-surface text-ink hover:bg-navy-50',
              )}
            >
              {OUTCOME_LABELS[o]}
              {o === suggested && <span className="sr-only"> (návrh)</span>}
            </button>
          ))}
        </div>
      </fieldset>
      <Button type="button" disabled={pending} onClick={() => confirm(choice)}>
        {pending ? 'Ukládám…' : choice === suggested ? 'Potvrdit návrh' : 'Zapsat výsledek'}
      </Button>
    </div>
  )
}

// ─── Poznatky ───────────────────────────────────────────────────────────────

export function LearningDialog({
  accountId,
  changeId,
  defaultEvidence,
  trigger,
}: {
  accountId: string
  changeId?: string
  defaultEvidence?: string
  trigger: { label: string; variant?: 'primary' | 'outline' | 'ghost' }
}) {
  const { pending, run } = useRun()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [evidence, setEvidence] = useState(defaultEvidence ?? '')
  const textId = useId()
  const evId = useId()
  return (
    <>
      <Button type="button" variant={trigger.variant ?? 'outline'} onClick={() => setOpen(true)}>
        {trigger.label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Nový poznatek</DialogTitle>
            <DialogDescription>Krátká věta, co z reklam plyne. Rozbory s ní budou počítat.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(ev) => {
              ev.preventDefault()
              run(
                () => createLearningAction({ accountId, text, evidence, changeId: changeId ?? null }),
                () => {
                  setOpen(false)
                  setText('')
                  toast.success('Poznatek je uložený')
                },
              )
            }}
          >
            <label htmlFor={textId} className="flex flex-col gap-1.5 text-sm text-ink">
              Poznatek
              <Input id={textId} value={text} maxLength={500} required onChange={(ev) => setText(ev.target.value)} placeholder="Třeba: video s člověkem má levnější lead" />
            </label>
            <label htmlFor={evId} className="flex flex-col gap-1.5 text-sm text-ink">
              Čím je to podložené <span className="text-quiet">(nepovinné)</span>
              <textarea id={evId} value={evidence} maxLength={1000} onChange={(ev) => setEvidence(ev.target.value)} className={textareaClass} />
            </label>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Zrušit
              </Button>
              <Button type="submit" disabled={pending || text.trim() === ''}>
                {pending ? 'Ukládám…' : 'Uložit poznatek'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function LearningActions({ id, confidence, active, label }: { id: string; confidence: 'once' | 'repeated'; active: boolean; label: string }) {
  const { pending, run, start, router } = useRun()
  const set = (patch: { confidence?: 'once' | 'repeated'; active?: boolean }, message: string, undo: { confidence?: 'once' | 'repeated'; active?: boolean }) =>
    run(
      () => updateLearningAction({ id, ...patch }),
      () =>
        toast.success(message, {
          undo: () =>
            start(async () => {
              const u = await updateLearningAction({ id, ...undo })
              if (u.ok) router.refresh()
              else toast.error(u.error)
            }),
        }),
    )
  return (
    <div className="flex flex-wrap gap-1">
      {active && confidence === 'once' && (
        <Button type="button" variant="ghost" disabled={pending} aria-label={`Potvrdilo se znovu: ${label}`} onClick={() => set({ confidence: 'repeated' }, 'Poznatek je ověřený opakovaně', { confidence: 'once' })}>
          Potvrdilo se znovu
        </Button>
      )}
      {active ? (
        <Button type="button" variant="ghost" className="text-quiet" disabled={pending} aria-label={`Archivovat: ${label}`} onClick={() => set({ active: false }, 'Poznatek je v archivu', { active: true })}>
          Archivovat
        </Button>
      ) : (
        <Button type="button" variant="ghost" disabled={pending} aria-label={`Vrátit z archivu: ${label}`} onClick={() => set({ active: true }, 'Poznatek je zpátky', { active: false })}>
          Vrátit
        </Button>
      )}
    </div>
  )
}

// ─── Ruční záznam ───────────────────────────────────────────────────────────

const MANUAL_KINDS = ['other', 'creative', 'budget', 'status', 'targeting', 'bid', 'optimization'] as const

export function ManualChangeDialog({
  accountId,
  items,
}: {
  accountId: string
  items: { level: AdsLevel; externalId: string; name: string; campaignName: string | null }[]
}) {
  const { pending, run } = useRun()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState('account:')
  const [kind, setKind] = useState<(typeof MANUAL_KINDS)[number]>('other')
  const [description, setDescription] = useState('')
  const [why, setWhy] = useState('')
  const [expected, setExpected] = useState('')
  const ids = { target: useId(), kind: useId(), desc: useId(), why: useId(), exp: useId() }

  const submit = () => {
    const [level, ...rest] = target.split(':')
    const externalId = rest.join(':')
    run(
      () => addManualChangeAction({ accountId, level, externalId: level === 'account' ? null : externalId, kind, description, why, expected }),
      () => {
        setOpen(false)
        setDescription('')
        setWhy('')
        setExpected('')
        toast.success('Změna je v deníku', { description: 'Za 7 dní ukážu, jak dopadla.' })
      },
    )
  }

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        Zapsat změnu
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Zapsat změnu do deníku</DialogTitle>
            <DialogDescription>Změny v Ads Manageru se zapisují samy. Sem patří, co synchronizace nepozná, třeba nová cena na webu.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(ev) => {
              ev.preventDefault()
              submit()
            }}
          >
            <label htmlFor={ids.target} className="flex flex-col gap-1.5 text-sm text-ink">
              Čeho se změna týká
              <select id={ids.target} value={target} onChange={(ev) => setTarget(ev.target.value)} className={inputClass}>
                <option value="account:">Celý účet</option>
                {items.map((i) => (
                  <option key={`${i.level}:${i.externalId}`} value={`${i.level}:${i.externalId}`}>
                    {ADS_LEVEL_LABELS[i.level]}: {i.name}
                    {i.campaignName ? ` (${i.campaignName})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor={ids.kind} className="flex flex-col gap-1.5 text-sm text-ink">
              Co se změnilo
              <select id={ids.kind} value={kind} onChange={(ev) => setKind(ev.target.value as (typeof MANUAL_KINDS)[number])} className={inputClass}>
                {MANUAL_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {CHANGE_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor={ids.desc} className="flex flex-col gap-1.5 text-sm text-ink">
              Popis
              <Input id={ids.desc} value={description} maxLength={300} required onChange={(ev) => setDescription(ev.target.value)} placeholder="Třeba: nová cena na webu 249 Kč" />
            </label>
            <label htmlFor={ids.why} className="flex flex-col gap-1.5 text-sm text-ink">
              Proč <span className="text-quiet">(nepovinné)</span>
              <textarea id={ids.why} value={why} maxLength={1000} onChange={(ev) => setWhy(ev.target.value)} className={textareaClass} />
            </label>
            <label htmlFor={ids.exp} className="flex flex-col gap-1.5 text-sm text-ink">
              Co čekáte <span className="text-quiet">(nepovinné)</span>
              <textarea id={ids.exp} value={expected} maxLength={1000} onChange={(ev) => setExpected(ev.target.value)} className={textareaClass} />
            </label>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Zrušit
              </Button>
              <Button type="submit" disabled={pending || description.trim() === ''}>
                {pending ? 'Ukládám…' : 'Zapsat'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
