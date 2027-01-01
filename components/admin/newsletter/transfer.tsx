'use client'

import { createContext, useCallback, useContext, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { MailCheck, MailPlus, MailX } from 'lucide-react'
import { transferToNewsletterAction, undoTransferAction } from '@/app/newsletter-actions'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { toast } from '@/components/ui/toast'
import { MARK_LABEL, TRANSFER_LIMIT, transferSummary, type NewsletterMark, type TransferSource } from '@/lib/admin/newsletter/transfer-model'
import { cn } from '@/lib/ws/utils'

/**
 * Převod kontaktů do Newsletteru (R-222) z Kontaktů, Hovorů a od AI asistenta. Kontakt zůstává,
 * kde je. `NewsletterPicker` obalí seznam, `PickBox` je zatržítko v řádku, `TransferButton`
 * jeden člověk. Bez `marks` (chybí migrace) se nic z toho neukáže.
 */

type Marks = Record<string, NewsletterMark>
type Picker = { from: TransferSource; marks: Marks; picked: ReadonlySet<string>; toggle: (ids: string[], on: boolean) => void }

const Context = createContext<Picker | null>(null)
const key = (email: string | null): string => email?.trim().toLowerCase() ?? ''

function useTransfer(from: TransferSource) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const run = (ids: string[], done?: () => void) =>
    start(async () => {
      const res = await transferToNewsletterAction(from, ids).catch(() => ({ ok: false as const, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }))
      if (!res.ok) return void toast.error(res.error)
      done?.()
      router.refresh()
      const { title, description } = transferSummary(res.result)
      const { added, waiting } = res.result
      if (added.length === 0) return void toast.info(title, { description })
      toast.success(title, {
        description,
        duration: 10_000,
        action: waiting > 0 ? { label: 'Zapsat souhlasy', onClick: () => router.push('/dashboard/newsletter?pohled=souhlas') } : undefined,
        undo: () =>
          start(async () => {
            const back = await undoTransferAction(added).catch(() => ({ ok: false as const, error: 'Vrácení se nepovedlo.' }))
            if (!back.ok) toast.error(back.error)
            router.refresh()
          }),
      })
    })
  return { pending, run }
}

export function NewsletterPicker({ from, marks, children }: { from: TransferSource; marks: Marks | null; children: React.ReactNode }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const toggle = useCallback((ids: string[], on: boolean) => {
    setPicked((current) => {
      const next = new Set(current)
      for (const id of ids) on ? next.add(id) : next.delete(id)
      return next
    })
  }, [])
  const { pending, run } = useTransfer(from)
  const value = useMemo(() => (marks ? { from, marks, picked, toggle } : null), [from, marks, picked, toggle])
  const n = picked.size
  const clear = () => setPicked(new Set())

  return (
    <Context.Provider value={value}>
      {children}
      {n > 0 && (
        <div
          role="region"
          aria-label="Vybrané kontakty"
          className="sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-box border border-navy-200 bg-surface px-4 py-3 shadow-lg shadow-navy-950/10 lg:bottom-4"
        >
          <div className="flex flex-1 items-center justify-between gap-2 sm:justify-start sm:gap-4">
            <p className="text-sm text-ink" aria-live="polite">
              Vybráno <span className="font-num font-semibold">{n}</span>
              {n > TRANSFER_LIMIT && <span className="text-danger"> (najednou jde nejvýš {TRANSFER_LIMIT})</span>}
            </p>
            <Button type="button" variant="ghost" onClick={clear} disabled={pending}>Zrušit výběr</Button>
          </div>
          <Button type="button" className="max-sm:w-full" onClick={() => run([...picked], clear)} disabled={pending || n > TRANSFER_LIMIT}>
            <MailPlus size={16} strokeWidth={1.5} aria-hidden />
            {pending ? 'Přidávám…' : 'Přidat do newsletteru'}
          </Button>
        </div>
      )}
    </Context.Provider>
  )
}

const MARK_ICON = { odebira: MailCheck, ceka: MailPlus, odhlaseny: MailX } as const

/** Zatržítko v řádku. Kdo v Newsletteru už je, má místo něj ikonu stavu; bez e-mailu je místo prázdné. */
export function PickBox({ id, email, name, className }: { id: string; email: string | null; name: string; className?: string }) {
  const ctx = useContext(Context)
  if (!ctx) return null
  const mark = ctx.marks[key(email)]
  const Icon = mark ? MARK_ICON[mark] : null
  return (
    <span className={cn('inline-flex size-5 shrink-0 items-center justify-center', className)}>
      {Icon ? (
        <span title={MARK_LABEL[mark]} className={mark === 'odebira' ? 'text-navy-700' : 'text-quiet'}>
          <Icon size={16} strokeWidth={1.5} aria-hidden />
          <span className="sr-only">{MARK_LABEL[mark]}</span>
        </span>
      ) : (
        key(email) !== '' && <Checkbox checked={ctx.picked.has(id)} onCheckedChange={(on) => ctx.toggle([id], on === true)} aria-label={`Vybrat do newsletteru: ${name}`} />
      )}
    </span>
  )
}

/** Vybere všechny na stránce, kteří mají e-mail a v Newsletteru ještě nejsou. */
export function PickAll({ rows, label }: { rows: { id: string; email: string | null }[]; label?: string }) {
  const ctx = useContext(Context)
  if (!ctx) return null
  const ids = rows.filter((r) => key(r.email) !== '' && !ctx.marks[key(r.email)]).map((r) => r.id)
  if (ids.length === 0) return null
  const chosen = ids.filter((id) => ctx.picked.has(id)).length
  const box = (
    <Checkbox
      checked={chosen === ids.length ? true : chosen > 0 ? 'indeterminate' : false}
      onCheckedChange={(on) => ctx.toggle(ids, on === true)}
      aria-label="Vybrat do newsletteru všechny na stránce"
    />
  )
  return label ? <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 self-start pl-4 text-sm text-ink">{box}{label}</label> : box
}

/** Jeden člověk. Stav bere ze seznamu (`NewsletterPicker`), nebo z `mark` na jeho kartě. */
export function TransferButton({ from, id, email, mark: given }: { from: TransferSource; id: string; email: string | null; mark?: NewsletterMark | null }) {
  const ctx = useContext(Context)
  const { pending, run } = useTransfer(from)
  if ((!ctx && given === undefined) || key(email) === '') return null
  const mark = given ?? ctx?.marks[key(email)]
  if (mark) return <p className="text-sm text-quiet">{MARK_LABEL[mark]}</p>
  return (
    <Button type="button" variant="outline" disabled={pending} onClick={() => run([id])}>
      <MailPlus size={16} strokeWidth={1.5} aria-hidden />
      {pending ? 'Přidávám…' : 'Přidat do newsletteru'}
    </Button>
  )
}
