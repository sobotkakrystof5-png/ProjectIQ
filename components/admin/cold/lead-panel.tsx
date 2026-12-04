'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Phone } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { SECTION_LABEL } from '@/components/admin/card'
import { CallHistory } from '@/components/admin/cold/call-history'
import {
  giveUpColdLeadAction,
  lookupColdLeadAresAction,
  saveColdLeadAction,
  undoGiveUpColdLeadAction,
} from '@/app/cold-calling-actions'
import { COLD_STATUS_LABELS, formatColdWhen, type ColdStatus } from '@/lib/admin/cold/model'
import type { ColdCallRow, ColdLeadCore } from '@/lib/admin/cold/queue'
import { formatPhone } from '@/lib/contacts/href'

/**
 * Detail firmy v pravém panelu (R-179, CC02): doplnění údajů s ARES podle IČO,
 * historie hovorů a Vzdát se Zpět. Stejný panel otevírají Firmy (z adresy)
 * i volací režim (bez opuštění režimu).
 */

export const FIELD_CLASS =
  'h-11 w-full rounded-chip border border-input bg-surface px-3 text-[15px] text-ink focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'

const GIVE_UP_FROM: readonly ColdStatus[] = ['new', 'no_answer', 'callback', 'not_interested', 'bad_number']

type Form = {
  company: string
  contactName: string
  phone: string
  email: string
  website: string
  ico: string
  city: string
  industry: string
  note: string
}

const toForm = (l: ColdLeadCore): Form => ({
  company: l.company,
  contactName: l.contactName ?? '',
  phone: l.phone,
  email: l.email ?? '',
  website: l.website ?? '',
  ico: l.ico ?? '',
  city: l.city ?? '',
  industry: l.industry ?? '',
  note: l.note ?? '',
})

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}
      </label>
      {children}
    </div>
  )
}

export function ColdLeadPanel({
  lead,
  calls,
  nowIso,
  open,
  onClose,
  onGaveUp,
  onRestored,
}: {
  lead: ColdLeadCore
  calls: ColdCallRow[]
  nowIso: string
  open: boolean
  onClose: () => void
  /** Volací režim firmu po Vzdát schová z fronty. */
  onGaveUp?: (leadId: string) => void
  /** …a po Zpět ji zase ukáže. */
  onRestored?: (leadId: string) => void
}) {
  const router = useRouter()
  const now = new Date(nowIso)
  const [form, setForm] = useState<Form>(() => toForm(lead))
  const [saving, setSaving] = useState(false)
  const [ares, setAres] = useState(false)
  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const res = await saveColdLeadAction({ id: lead.id, ...form })
    setSaving(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    toast.success('Uloženo')
    router.refresh()
  }

  async function loadAres() {
    if (form.ico.trim() === '') {
      toast.error('Napište nejdřív IČO.')
      return
    }
    setAres(true)
    const res = await lookupColdLeadAresAction(form.ico)
    setAres(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    setForm((f) => ({ ...f, company: res.name, city: res.city ?? f.city }))
    toast.message('Doplněno z rejstříku', { description: 'Zkontrolujte údaje a uložte.' })
  }

  async function giveUp() {
    const res = await giveUpColdLeadAction(lead.id)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    onGaveUp?.(lead.id)
    onClose()
    router.refresh()
    toast.success(`${lead.company}: vzdáno`, {
      duration: 10_000,
      undo: async () => {
        const back = await undoGiveUpColdLeadAction({ leadId: lead.id, ...res.previous })
        if (!back.ok) {
          toast.error(back.error)
          return
        }
        onRestored?.(lead.id)
        router.refresh()
      },
    })
  }

  const statusLine = [
    COLD_STATUS_LABELS[lead.status],
    lead.attempts > 0 ? `${lead.attempts}× voláno` : 'ještě nevoláno',
    lead.nextCallAt && (lead.status === 'callback' || lead.status === 'no_answer') ? `další hovor ${formatColdWhen(lead.nextCallAt, now)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="right" className="overflow-y-auto sm:max-w-[480px]">
        <SheetHeader>
          <SheetTitle>{lead.company}</SheetTitle>
          <SheetDescription>{statusLine}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href={`tel:${lead.phone}`}>
              <Phone size={16} strokeWidth={1.5} aria-hidden />
              <span className="font-num">{formatPhone(lead.phone) ?? lead.phone}</span>
            </a>
          </Button>
          {lead.website && (
            <Button asChild variant="ghost">
              <a href={lead.website} target="_blank" rel="noopener noreferrer">
                Otevřít web
              </a>
            </Button>
          )}
        </div>

        <form onSubmit={save} className="mt-6 flex flex-col gap-4">
          <p className={SECTION_LABEL}>Údaje</p>
          <Field id="cold-company" label="Firma">
            <Input id="cold-company" value={form.company} onChange={set('company')} maxLength={200} required className={FIELD_CLASS} />
          </Field>
          <Field id="cold-ico" label="IČO">
            <div className="flex gap-2">
              <Input id="cold-ico" value={form.ico} onChange={set('ico')} maxLength={20} inputMode="numeric" className={FIELD_CLASS} />
              <Button type="button" variant="outline" onClick={loadAres} disabled={ares}>
                {ares ? 'Načítám…' : 'Načíst z rejstříku'}
              </Button>
            </div>
          </Field>
          <Field id="cold-contact" label="Kontaktní osoba">
            <Input id="cold-contact" value={form.contactName} onChange={set('contactName')} maxLength={120} className={FIELD_CLASS} />
          </Field>
          <Field id="cold-phone" label="Telefon">
            <Input id="cold-phone" value={form.phone} onChange={set('phone')} maxLength={40} inputMode="tel" required className={FIELD_CLASS} />
          </Field>
          <Field id="cold-email" label="E-mail">
            <Input id="cold-email" type="email" value={form.email} onChange={set('email')} maxLength={254} className={FIELD_CLASS} />
          </Field>
          <Field id="cold-web" label="Web">
            <Input id="cold-web" value={form.website} onChange={set('website')} maxLength={300} placeholder="firma.cz" className={FIELD_CLASS} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="cold-city" label="Město">
              <Input id="cold-city" value={form.city} onChange={set('city')} maxLength={120} className={FIELD_CLASS} />
            </Field>
            <Field id="cold-industry" label="Obor">
              <Input id="cold-industry" value={form.industry} onChange={set('industry')} maxLength={80} className={FIELD_CLASS} />
            </Field>
          </div>
          <Field id="cold-note" label="Poznámka k firmě">
            <textarea
              id="cold-note"
              value={form.note}
              onChange={set('note')}
              maxLength={2000}
              rows={3}
              className="w-full rounded-chip border border-input bg-surface px-3 py-2.5 text-[15px] text-ink focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          </Field>
          <div>
            <Button type="submit" disabled={saving}>
              {saving ? 'Ukládám…' : 'Uložit'}
            </Button>
          </div>
        </form>

        <div className="mt-8">
          <p className={SECTION_LABEL}>Hovory</p>
          <CallHistory calls={calls} nowIso={nowIso} className="mt-3" />
        </div>

        {GIVE_UP_FROM.includes(lead.status) && (
          <div className="mt-8 border-t border-navy-100 pt-5">
            <p className="text-sm text-quiet">Firma zmizí z fronty. Vrátit jde hned v upozornění.</p>
            <Button type="button" variant="ghost" className="mt-2 -ml-3" onClick={giveUp}>
              Vzdát firmu
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
