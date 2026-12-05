'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { lookupColdLeadAresAction } from '@/app/cold-calling-actions'
import type { ColdLeadCore } from '@/lib/admin/cold/queue'

/** Údaje firmy v cold callingu: stejná pole v panelu firmy i při ručním přidání. */

export const FIELD_CLASS =
  'h-11 w-full rounded-chip border border-input bg-surface px-3 text-[15px] text-ink focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'

export type ColdLeadForm = {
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

export const EMPTY_COLD_FORM: ColdLeadForm = {
  company: '',
  contactName: '',
  phone: '',
  email: '',
  website: '',
  ico: '',
  city: '',
  industry: '',
  note: '',
}

export const toColdForm = (l: ColdLeadCore): ColdLeadForm => ({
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

export function ColdLeadFields({
  idPrefix,
  form,
  setForm,
  autoFocus = false,
}: {
  idPrefix: string
  form: ColdLeadForm
  setForm: React.Dispatch<React.SetStateAction<ColdLeadForm>>
  autoFocus?: boolean
}) {
  const [ares, setAres] = useState(false)
  const set = (key: keyof ColdLeadForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))
  const id = (name: string) => `${idPrefix}-${name}`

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

  return (
    <>
      <Field id={id('company')} label="Firma">
        <Input id={id('company')} value={form.company} onChange={set('company')} maxLength={200} required autoFocus={autoFocus} className={FIELD_CLASS} />
      </Field>
      <Field id={id('phone')} label="Telefon">
        <Input id={id('phone')} value={form.phone} onChange={set('phone')} maxLength={40} inputMode="tel" required placeholder="777 123 456" className={FIELD_CLASS} />
      </Field>
      <Field id={id('ico')} label="IČO">
        <div className="flex gap-2">
          <Input id={id('ico')} value={form.ico} onChange={set('ico')} maxLength={20} inputMode="numeric" className={FIELD_CLASS} />
          <Button type="button" variant="outline" onClick={loadAres} disabled={ares}>
            {ares ? 'Načítám…' : 'Načíst z rejstříku'}
          </Button>
        </div>
      </Field>
      <Field id={id('contact')} label="Kontaktní osoba">
        <Input id={id('contact')} value={form.contactName} onChange={set('contactName')} maxLength={120} className={FIELD_CLASS} />
      </Field>
      <Field id={id('email')} label="E-mail">
        <Input id={id('email')} type="email" value={form.email} onChange={set('email')} maxLength={254} className={FIELD_CLASS} />
      </Field>
      <Field id={id('web')} label="Web">
        <Input id={id('web')} value={form.website} onChange={set('website')} maxLength={300} placeholder="firma.cz" className={FIELD_CLASS} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={id('city')} label="Město">
          <Input id={id('city')} value={form.city} onChange={set('city')} maxLength={120} className={FIELD_CLASS} />
        </Field>
        <Field id={id('industry')} label="Obor">
          <Input id={id('industry')} value={form.industry} onChange={set('industry')} maxLength={80} className={FIELD_CLASS} />
        </Field>
      </div>
      <Field id={id('note')} label="Poznámka k firmě">
        <textarea
          id={id('note')}
          value={form.note}
          onChange={set('note')}
          maxLength={2000}
          rows={3}
          className="w-full rounded-chip border border-input bg-surface px-3 py-2.5 text-[15px] text-ink focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
        />
      </Field>
    </>
  )
}
