'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Card, CardHead } from '@/components/admin/card'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import { saveClientContactAction } from '@/app/client-contact-actions'
import { ClientPhotoField } from '@/components/admin/client-photo-field'
import { WEEKDAYS, formatHours, type ClientContact } from '@/lib/client-contact/schema'
import { formatPhone } from '@/lib/contacts/href'

/**
 * Kontakt pro klienty (KP18, R-162). Co tu Kryštof vyplní, uvidí každý klient
 * v klientském prostoru: kartu s Zavolat, WhatsApp a E-mail a podle hodin větu
 * „Teď nejspíš nezvednu" (D-K28). Údaje z faktury se sem neberou.
 */

type Row = { on: boolean; from: string; to: string }

const DEFAULT_ROW: Row = { on: false, from: '09:00', to: '17:00' }

function initialRows(contact: ClientContact | null): Row[] {
  return WEEKDAYS.map(({ day }) => {
    const h = contact?.hours.find((x) => x.day === day)
    if (h) return { on: true, from: h.from, to: h.to }
    // Prázdný kontakt: předvyplnit pracovní dny, uloží se až kliknutím.
    return contact ? DEFAULT_ROW : { ...DEFAULT_ROW, on: day <= 5 }
  })
}

export function ClientContactCard({ contact, photoAt = null }: { contact: ClientContact | null; photoAt?: string | null }) {
  const router = useRouter()
  const [name, setName] = useState(contact?.name ?? '')
  const [phone, setPhone] = useState(contact?.phone ? (formatPhone(contact.phone) ?? contact.phone) : '')
  const [email, setEmail] = useState(contact?.email ?? '')
  const [whatsapp, setWhatsapp] = useState(contact?.whatsapp ?? false)
  const [rows, setRows] = useState<Row[]>(() => initialRows(contact))
  const [error, setError] = useState<{ message: string; field?: string } | null>(null)
  const [pending, start] = useTransition()

  const setRow = (i: number, patch: Partial<Row>) => setRows((all) => all.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const hours = rows.flatMap((r, i) => (r.on ? [{ day: i + 1, from: r.from, to: r.to }] : []))
  const summary = formatHours(hours)

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await saveClientContactAction({ name, phone, email, whatsapp, hours })
      if (!res.success) {
        setError({ message: res.error, field: res.field })
        return
      }
      toast.success(name || phone || email ? 'Kontakt pro klienty je uložený.' : 'Kontakt pro klienty je smazaný.')
      router.refresh()
    })
  }

  const fieldError = (field: string) => (error?.field === field ? error.message : null)
  const errId = (field: string) => (fieldError(field) ? `kontakt-${field}-chyba` : undefined)

  return (
    <Card id="kontakt-pro-klienty">
      <CardHead
        title="Kontakt pro klienty"
        hint="Tohle uvidí klienti v klientském prostoru: tlačítka Zavolat, WhatsApp a E-mail. Mimo hodiny, kdy jste k zastižení, k tlačítku Zavolat přibude věta, že nejspíš nezvednete."
      />
      <div className="mb-5">
        <ClientPhotoField photoAt={photoAt} name={name} />
      </div>
      <form onSubmit={save} className="space-y-5" noValidate>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="kontakt-jmeno">Jméno</Label>
            <Input id="kontakt-jmeno" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Jméno a příjmení" className="mt-1.5 min-h-11" />
          </div>
          <div>
            <Label htmlFor="kontakt-telefon">Telefon</Label>
            <Input
              id="kontakt-telefon"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={40}
              placeholder="777 123 456"
              aria-invalid={fieldError('phone') ? true : undefined}
              aria-describedby={errId('phone')}
              className="mt-1.5 min-h-11"
            />
            {fieldError('phone') && <p id={errId('phone')} role="alert" className="mt-1 text-sm text-danger">{fieldError('phone')}</p>}
          </div>
          <div>
            <Label htmlFor="kontakt-email">E-mail</Label>
            <Input
              id="kontakt-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={160}
              aria-invalid={fieldError('email') ? true : undefined}
              aria-describedby={errId('email')}
              className="mt-1.5 min-h-11"
            />
            {fieldError('email') && <p id={errId('email')} role="alert" className="mt-1 text-sm text-danger">{fieldError('email')}</p>}
          </div>
        </div>

        <div className="flex min-h-11 items-center gap-3">
          <Switch id="kontakt-whatsapp" checked={whatsapp} onCheckedChange={setWhatsapp} aria-describedby={errId('whatsapp')} />
          <Label htmlFor="kontakt-whatsapp" className="cursor-pointer">Nabízet WhatsApp na stejném čísle</Label>
        </div>
        {fieldError('whatsapp') && <p id={errId('whatsapp')} role="alert" className="-mt-3 text-sm text-danger">{fieldError('whatsapp')}</p>}

        <fieldset>
          <legend className="text-sm font-medium text-ink">Kdy jste k zastižení</legend>
          <ul className="mt-2 divide-y divide-navy-100 rounded-box border border-navy-100">
            {WEEKDAYS.map((d, i) => {
              const r = rows[i]
              return (
                <li key={d.day} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2">
                  <div className="flex min-h-11 w-32 items-center gap-3">
                    <Checkbox id={`kontakt-den-${d.day}`} checked={r.on} onCheckedChange={(v) => setRow(i, { on: v === true })} />
                    <Label htmlFor={`kontakt-den-${d.day}`} className="cursor-pointer">{d.long}</Label>
                  </div>
                  {r.on ? (
                    <div className="flex items-center gap-2">
                      <Input type="time" aria-label={`${d.long} od`} value={r.from} onChange={(e) => setRow(i, { from: e.target.value })} className="min-h-11 w-28 font-num" />
                      <span className="text-quiet" aria-hidden="true">–</span>
                      <Input type="time" aria-label={`${d.long} do`} value={r.to} onChange={(e) => setRow(i, { to: e.target.value })} className="min-h-11 w-28 font-num" />
                    </div>
                  ) : (
                    <span className="text-sm text-quiet">Nezvedám</span>
                  )}
                </li>
              )
            })}
          </ul>
          <p className="mt-2 text-xs text-quiet">
            {summary ? `Klient uvidí: K zastižení ${summary}.` : 'Bez hodin klient žádnou větu o dostupnosti neuvidí.'}
          </p>
          {fieldError('hours') && <p role="alert" className="mt-1 text-sm text-danger">{fieldError('hours')}</p>}
        </fieldset>

        {error && !['phone', 'email', 'whatsapp', 'hours'].includes(error.field ?? '') && (
          <p role="alert" className="text-sm text-danger">{error.message}</p>
        )}
        <Button type="submit" disabled={pending} className="min-h-11">
          {pending ? 'Ukládám…' : 'Uložit kontakt'}
        </Button>
      </form>
    </Card>
  )
}
