'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarPlus, Check, Plus, Repeat, Sparkles, X } from 'lucide-react'
import {
  addObligationAction,
  addObligationToDiaryAction,
  restoreObligationAction,
  setClientRemindersAction,
  setObligationStatusAction,
  suggestObligationsAction,
} from '@/app/contract-obligation-actions'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { Card, CardHead } from '@/components/admin/card'
import { cn } from '@/lib/ws/utils'
import { formatCzDate } from '@/lib/admin/contracts/model'
import type { Obligation } from '@/lib/admin/contracts/obligations-model'

/**
 * Povinnosti ze smlouvy (R-205, SM06): návrhy (potvrdit, zahodit), platné
 * (Hotovo se Zpět, do Efektivity), přidání ručně. Připomínky chodí do zvonku
 * týden a den předem a do ranního přehledu.
 */

const daysLeft = (dueOn: string, today: string) =>
  Math.round((Date.parse(`${dueOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)

function whenLabel(dueOn: string | null, today: string): { text: string; tone: 'danger' | 'signal' | 'neutral' } {
  if (!dueOn) return { text: 'bez termínu', tone: 'neutral' }
  const left = daysLeft(dueOn, today)
  if (left < 0) return { text: `po termínu (${formatCzDate(dueOn)})`, tone: 'danger' }
  if (left === 0) return { text: 'dnes', tone: 'signal' }
  if (left <= 7) return { text: `${left === 1 ? 'zítra' : `za ${left} dní`} (${formatCzDate(dueOn)})`, tone: 'signal' }
  return { text: formatCzDate(dueOn), tone: 'neutral' }
}

export function ObligationsCard({
  contractId,
  obligations,
  today,
  clientReminders = false,
  hasClientEmail = false,
}: {
  contractId: string
  obligations: Obligation[]
  today: string
  clientReminders?: boolean
  hasClientEmail?: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [dueOn, setDueOn] = useState('')
  const [party, setParty] = useState<'us' | 'client'>('us')
  const [monthly, setMonthly] = useState(false)
  const [showDone, setShowDone] = useState(false)

  const suggested = obligations.filter((o) => o.status === 'suggested')
  const active = obligations.filter((o) => o.status === 'active')
  const done = obligations.filter((o) => o.status === 'done')
  const hasClientDuty = obligations.some((o) => o.party === 'client' && o.status !== 'dropped')

  const toggleClientReminders = (on: boolean) =>
    start(async () => {
      const res = await setClientRemindersAction(contractId, on)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      router.refresh()
      const previous = res.previous
      toast.success(on ? 'Klientovi připomenu jeho termíny e-mailem.' : 'Klientovi už e-mailem nepřipomínám.', {
        undo: async () => {
          await setClientRemindersAction(contractId, previous)
          router.refresh()
        },
      })
    })

  const act = (o: Obligation, action: 'confirm' | 'drop' | 'done') =>
    start(async () => {
      const res = await setObligationStatusAction(contractId, o.id, action)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      const before = res.before
      const msg =
        action === 'confirm'
          ? 'Povinnost platí, připomenu ji.'
          : action === 'drop'
            ? 'Povinnost zahozená.'
            : res.nextDueOn
              ? `Hotovo. Příště ${formatCzDate(res.nextDueOn)}.`
              : 'Hotovo.'
      toast.success(msg, { undo: () => void restoreObligationAction(contractId, o.id, before).then(() => router.refresh()) })
      router.refresh()
    })

  const toDiary = (o: Obligation) =>
    start(async () => {
      const res = await addObligationToDiaryAction(o.id)
      if (!res.ok) toast.error(res.error)
      else toast.success(`Přidáno do Efektivity na ${formatCzDate(res.day)}.`)
    })

  const suggest = () =>
    start(async () => {
      const res = await suggestObligationsAction(contractId)
      if (!res.ok) toast.error(res.error)
      else if (res.added > 0) toast.success(`Navrhl jsem ${res.added} ${res.added === 1 ? 'povinnost' : res.added < 5 ? 'povinnosti' : 'povinností'}. Potvrďte je.`)
      else toast.message('Nic nového jsem ve smlouvě nenašel.', { description: res.note ?? undefined })
      router.refresh()
    })

  const add = () =>
    start(async () => {
      const day = dueOn ? Number(dueOn.slice(8, 10)) : null
      const res = await addObligationAction(contractId, {
        title,
        dueOn: dueOn || null,
        party,
        monthlyDay: monthly ? day : null,
        clientVisible: true,
      })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setTitle('')
      setDueOn('')
      setMonthly(false)
      setAdding(false)
      toast.success('Povinnost přidaná.')
      router.refresh()
    })

  const row = (o: Obligation, mode: 'suggested' | 'active' | 'done') => {
    const when = whenLabel(o.dueOn, today)
    return (
      <li key={o.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-3">
        <div className="min-w-0 flex-1">
          <p className={cn('text-sm font-medium text-ink', mode === 'done' && 'text-quiet line-through')}>{o.title}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-quiet">
            <span className={cn('font-num', when.tone === 'danger' && 'text-danger', when.tone === 'signal' && 'text-signal-ink')}>{when.text}</span>
            {o.party === 'client' && <Badge variant="outline">Na klientovi</Badge>}
            {o.recurrence === 'monthly' && (
              <span className="inline-flex items-center gap-1">
                <Repeat size={12} strokeWidth={1.5} aria-hidden /> každý měsíc
              </span>
            )}
            {o.source === 'ai' && mode === 'suggested' && <span>návrh AI z článku</span>}
          </p>
          {o.detail && <p className="mt-1 text-xs text-quiet">{o.detail}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1">
          {mode === 'suggested' && (
            <>
              <Button variant="outline" onClick={() => act(o, 'confirm')} disabled={pending}>
                <Check size={16} strokeWidth={1.5} aria-hidden />
                Platí
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Zahodit: ${o.title}`} onClick={() => act(o, 'drop')} disabled={pending}>
                <X size={16} strokeWidth={1.5} aria-hidden />
              </Button>
            </>
          )}
          {mode === 'active' && (
            <>
              <Button variant="outline" onClick={() => act(o, 'done')} disabled={pending}>
                <Check size={16} strokeWidth={1.5} aria-hidden />
                Hotovo
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Přidat do Efektivity: ${o.title}`} title="Přidat do Efektivity" onClick={() => toDiary(o)} disabled={pending}>
                <CalendarPlus size={16} strokeWidth={1.5} aria-hidden />
              </Button>
            </>
          )}
        </div>
      </li>
    )
  }

  return (
    <Card id="povinnosti">
      <CardHead
        title="Povinnosti a termíny"
        hint="Co ze smlouvy plyne a do kdy. Připomenu týden a den předem ve zvonku i v ranním přehledu."
        action={
          <Button variant="ghost" onClick={suggest} disabled={pending}>
            <Sparkles size={16} strokeWidth={1.5} aria-hidden />
            Navrhnout ze smlouvy
          </Button>
        }
      />

      {suggested.length > 0 && (
        <div className="mb-4 rounded-chip border border-dashed border-signal-line bg-signal-bg px-4">
          <p className="pt-3 text-xs font-medium text-signal-ink">Návrhy ke kontrole</p>
          <ul className="divide-y divide-navy-100">{suggested.map((o) => row(o, 'suggested'))}</ul>
        </div>
      )}

      {active.length > 0 ? (
        <ul className="divide-y divide-navy-100">{active.map((o) => row(o, 'active'))}</ul>
      ) : (
        suggested.length === 0 && <p className="text-sm text-quiet">Zatím žádná. Navrhnu je ze smlouvy, nebo je přidejte ručně.</p>
      )}

      {done.length > 0 && (
        <div className="mt-3">
          <button type="button" className="min-h-11 text-sm text-quiet underline-offset-4 hover:underline" onClick={() => setShowDone((v) => !v)}>
            {showDone ? 'Skrýt hotové' : `Hotové (${done.length})`}
          </button>
          {showDone && <ul className="divide-y divide-navy-100">{done.map((o) => row(o, 'done'))}</ul>}
        </div>
      )}

      {(hasClientDuty || clientReminders) && (
        <div className="mt-4 border-t border-navy-100 pt-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="h-5 w-5 accent-navy-700"
              checked={clientReminders}
              disabled={pending || (!hasClientEmail && !clientReminders)}
              onChange={(e) => toggleClientReminders(e.target.checked)}
            />
            Připomínat klientovi jeho termíny e-mailem
          </label>
          <p className="text-xs text-quiet">
            {hasClientEmail
              ? 'Týden a den předem z krystof@vizeon.cz, na adresu, kam šla smlouva.'
              : 'Smlouva nemá e-mail klienta. Doplňte ho ve smluvní straně.'}
          </p>
        </div>
      )}

      {adding ? (
        <div className="mt-4 flex flex-col gap-3 border-t border-navy-100 pt-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="obligation-title" className="text-sm font-medium text-ink">
              Co je potřeba udělat
            </label>
            <input id="obligation-title" className={inputClass} value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} placeholder="Třeba: poslat měsíční report" />
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="obligation-due" className="text-sm font-medium text-ink">
                Termín
              </label>
              <input id="obligation-due" type="date" className={cn(inputClass, 'w-auto')} value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="obligation-party" className="text-sm font-medium text-ink">
                Kdo
              </label>
              <select id="obligation-party" className={cn(inputClass, 'w-auto')} value={party} onChange={(e) => setParty(e.target.value === 'client' ? 'client' : 'us')}>
                <option value="us">Já</option>
                <option value="client">Klient</option>
              </select>
            </div>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink">
              <input type="checkbox" className="h-5 w-5 accent-navy-700" checked={monthly} onChange={(e) => setMonthly(e.target.checked)} disabled={!dueOn} />
              Opakovat každý měsíc
            </label>
          </div>
          <div className="flex gap-2">
            <Button onClick={add} disabled={pending || !title.trim()}>
              Přidat povinnost
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Zrušit
            </Button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-navy-700 underline-offset-4 hover:underline">
          <Plus size={16} strokeWidth={1.5} aria-hidden />
          Přidat povinnost
        </button>
      )}
    </Card>
  )
}
