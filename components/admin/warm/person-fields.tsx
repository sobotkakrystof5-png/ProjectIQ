'use client'

import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { ContactPicker } from '@/components/admin/contact-picker'
import { FIELD_CLASS } from '@/components/admin/cold/lead-fields'

export type WarmForm = { company: string; contactName: string; phone: string; email: string; note: string }
export const EMPTY_WARM_FORM: WarmForm = { company: '', contactName: '', phone: '', email: '', note: '' }

export const WARM_TEXTAREA =
  'w-full rounded-chip border border-input bg-surface px-3 py-2.5 text-[15px] text-ink focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'

/** Údaje člověka: stejná pole při přidání i v panelu. Při přidání našeptává z celé sítě kontaktů (R-199). */
export function WarmPersonFields({
  form,
  setForm,
  suggest = false,
  noteLabel,
  notePlaceholder,
  noteMax,
}: {
  form: WarmForm
  setForm: React.Dispatch<React.SetStateAction<WarmForm>>
  suggest?: boolean
  noteLabel: string
  notePlaceholder?: string
  noteMax: number
}) {
  const id = useId()
  const set = (key: keyof WarmForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))
  const label = 'text-sm font-semibold text-ink'
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-company`} className={label}>
          Firma nebo jméno
        </label>
        {suggest ? (
          <ContactPicker
            id={`${id}-company`}
            value={form.company}
            onChange={(company) => setForm((f) => ({ ...f, company }))}
            onPick={(c) =>
              setForm((f) => ({
                ...f,
                company: c.company ?? c.name,
                contactName: c.company && c.company !== c.name ? c.name : f.contactName,
                phone: c.phone ?? f.phone,
                email: c.email ?? f.email,
              }))
            }
            placeholder="Začněte psát, známé kontakty se nabídnou"
            required
            maxLength={200}
            autoFocus
            className={FIELD_CLASS}
          />
        ) : (
          <Input id={`${id}-company`} value={form.company} onChange={set('company')} required maxLength={200} className={FIELD_CLASS} />
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-phone`} className={label}>
          Telefon
        </label>
        <Input id={`${id}-phone`} value={form.phone} onChange={set('phone')} required inputMode="tel" maxLength={40} placeholder="777 123 456" className={FIELD_CLASS} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-contact`} className={label}>
            S kým mluvíte
          </label>
          <Input id={`${id}-contact`} value={form.contactName} onChange={set('contactName')} maxLength={120} className={FIELD_CLASS} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-email`} className={label}>
            E-mail
          </label>
          <Input id={`${id}-email`} type="email" value={form.email} onChange={set('email')} maxLength={254} className={FIELD_CLASS} />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-note`} className={label}>
          {noteLabel}
        </label>
        <textarea id={`${id}-note`} value={form.note} onChange={set('note')} rows={3} maxLength={noteMax} placeholder={notePlaceholder} className={WARM_TEXTAREA} />
      </div>
    </>
  )
}
