'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { ContactPicker } from '@/components/admin/contact-picker'
import { createSiteAction, updateSiteAction } from '@/app/sites-actions'
import { BILLINGS, BILLING_LABEL, DEFAULT_PLAN, type SiteBilling } from '@/lib/admin/sites/model'
import { cn } from '@/lib/utils'

/**
 * Formulář webu ve správě (R-210): nový web (ručně, nebo „Převést do správy"
 * ze zakázky s předvyplněním) i úprava. Tarif má výchozí hodnoty podle
 * Pravidel smluv (R-207): 999 Kč, hodina úprav a až 4 články měsíčně.
 */

export type SiteFormValues = {
  name: string
  url: string
  monthlyPrice: number
  billing: SiteBilling
  includedMinutes: number
  includedArticles: number
  startedOn: string
  note: string
  reportEmail: string
}

export type SiteFormContact = {
  id: string | null
  name: string
  email: string
  phone: string
}

type Props =
  | { mode: 'new'; initial?: Partial<SiteFormValues>; contact?: SiteFormContact; projectId?: string | null; projectLabel?: string | null }
  | { mode: 'edit'; siteId: string; initial: SiteFormValues; pending?: boolean; onDone?: () => void }

const DEFAULTS: SiteFormValues = {
  name: '',
  url: '',
  monthlyPrice: DEFAULT_PLAN.monthlyPrice,
  billing: 'monthly',
  includedMinutes: DEFAULT_PLAN.includedMinutes,
  includedArticles: DEFAULT_PLAN.includedArticles,
  startedOn: '',
  note: '',
  reportEmail: '',
}

const LABEL = 'mb-1.5 block text-sm font-medium text-ink'
const HINT = 'mt-1.5 text-xs text-quiet'

function toNumber(v: string): number {
  const n = Number(v.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}

export function SiteForm(props: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const init = { ...DEFAULTS, ...(props.initial ?? {}) }
  const [v, setV] = useState({
    ...init,
    monthlyPrice: String(init.monthlyPrice),
    includedMinutes: String(init.includedMinutes),
    includedArticles: String(init.includedArticles),
  })
  const startContact = props.mode === 'new' ? props.contact : undefined
  const [contactName, setContactName] = useState(startContact?.name ?? '')
  const [contactEmail, setContactEmail] = useState(startContact?.email ?? '')
  const [contactPhone, setContactPhone] = useState(startContact?.phone ?? '')
  const [contactId, setContactId] = useState<string | null>(startContact?.id ?? null)
  const [createInvoice, setCreateInvoice] = useState(true)

  const set = (patch: Partial<typeof v>) => setV((cur) => ({ ...cur, ...patch }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (pending) return
    setError(null)
    const fields = {
      name: v.name,
      url: v.url,
      monthlyPrice: toNumber(v.monthlyPrice),
      billing: v.billing,
      includedMinutes: Math.round(toNumber(v.includedMinutes)),
      includedArticles: Math.round(toNumber(v.includedArticles)),
      startedOn: v.startedOn,
      note: v.note,
      reportEmail: v.reportEmail,
    }
    if ([fields.monthlyPrice, fields.includedMinutes, fields.includedArticles].some((n) => Number.isNaN(n))) {
      setError('Cenu, minuty a počet článků napište číslem.')
      return
    }
    startTransition(async () => {
      if (props.mode === 'edit') {
        const res = await updateSiteAction(props.siteId, fields)
        if (!res.ok) {
          setError(res.error)
          return
        }
        toast.success('Uloženo')
        router.refresh()
        props.onDone?.()
        return
      }
      const res = await createSiteAction({
        ...fields,
        contactId: contactId ?? '',
        contactName,
        contactEmail,
        contactPhone,
        projectId: props.projectId ?? '',
        createInvoice,
      })
      if (!res.ok) {
        setError(res.error)
        return
      }
      if (res.invoiceError) toast.warning('Web je ve správě, fakturu připravte v záložce Platby', { description: res.invoiceError })
      else toast.success(createInvoice ? 'Web je ve správě, pravidelná faktura připravená' : 'Web je ve správě')
      router.push(`/dashboard/sprava/${res.id}`)
    })
  }

  const isNew = props.mode === 'new'
  const urlRequired = !(props.mode === 'edit' && props.pending)

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      {error && (
        <p role="alert" className="rounded-chip border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}

      {isNew && (
        <div>
          <label htmlFor="site-contact" className={LABEL}>
            Klient
          </label>
          <ContactPicker
            id="site-contact"
            value={contactName}
            onChange={(next) => {
              setContactName(next)
              setContactId(null)
            }}
            onPick={(c) => {
              setContactName(c.company && c.company !== c.name ? `${c.name} (${c.company})` : c.name)
              setContactEmail(c.email ?? '')
              setContactPhone(c.phone ?? '')
              setContactId(c.id)
              if (!v.name) set({ name: c.company || c.name })
            }}
            placeholder="Jméno klienta nebo firma"
            className={inputClass}
            maxLength={200}
            required
          />
          <p className={HINT}>
            {contactId
              ? 'Web se připojí ke kontaktu, který jste vybrali.'
              : 'Vyberte z kontaktů. Když klient v kontaktech není, založí se nový.'}
          </p>
          {!contactId && contactName.trim() !== '' && (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="site-contact-email" className={LABEL}>
                  E-mail klienta
                </label>
                <input
                  id="site-contact-email"
                  type="email"
                  inputMode="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  maxLength={254}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="site-contact-phone" className={LABEL}>
                  Telefon klienta
                </label>
                <input
                  id="site-contact-phone"
                  type="tel"
                  inputMode="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  maxLength={40}
                  className={inputClass}
                />
              </div>
            </div>
          )}
          {props.projectLabel && <p className={HINT}>Ze zakázky: {props.projectLabel}</p>}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="site-name" className={LABEL}>
            Název webu
          </label>
          <input
            id="site-name"
            value={v.name}
            onChange={(e) => set({ name: e.target.value })}
            maxLength={160}
            required
            placeholder="Kavárna U Mostu"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="site-url" className={LABEL}>
            Adresa webu
          </label>
          <input
            id="site-url"
            value={v.url}
            onChange={(e) => set({ url: e.target.value })}
            maxLength={300}
            required={urlRequired}
            inputMode="url"
            placeholder="kavarna.cz"
            className={inputClass}
          />
          {!urlRequired && <p className={HINT}>Web zatím neběží? Adresu doplňte, až ho spustíte.</p>}
        </div>
      </div>

      <fieldset className="flex flex-col gap-4 rounded-chip border border-navy-100 p-4">
        <legend className="px-1 text-sm font-medium text-ink">Tarif</legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="site-price" className={LABEL}>
              Cena za měsíc (Kč)
            </label>
            <input
              id="site-price"
              value={v.monthlyPrice}
              onChange={(e) => set({ monthlyPrice: e.target.value })}
              inputMode="decimal"
              className={cn(inputClass, 'font-num')}
            />
          </div>
          <div>
            <label htmlFor="site-minutes" className={LABEL}>
              Úpravy v ceně (minut)
            </label>
            <input
              id="site-minutes"
              value={v.includedMinutes}
              onChange={(e) => set({ includedMinutes: e.target.value })}
              inputMode="numeric"
              className={cn(inputClass, 'font-num')}
            />
          </div>
          <div>
            <label htmlFor="site-articles" className={LABEL}>
              Články v ceně (za měsíc)
            </label>
            <input
              id="site-articles"
              value={v.includedArticles}
              onChange={(e) => set({ includedArticles: e.target.value })}
              inputMode="numeric"
              className={cn(inputClass, 'font-num')}
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="site-billing" className={LABEL}>
              Platba
            </label>
            <select
              id="site-billing"
              value={v.billing}
              onChange={(e) => set({ billing: e.target.value as SiteBilling })}
              className={inputClass}
            >
              {BILLINGS.map((b) => (
                <option key={b} value={b}>
                  {BILLING_LABEL[b]}
                </option>
              ))}
            </select>
            <p className={HINT}>
              {v.billing === 'yearly'
                ? 'Jedna faktura za 12 měsíců, vždy v měsíci, kdy správa začala.'
                : 'Faktura každý měsíc ve stejný den, kdy správa začala.'}
            </p>
          </div>
          <div>
            <label htmlFor="site-start" className={LABEL}>
              Správa od
            </label>
            <input
              id="site-start"
              type="date"
              value={v.startedOn}
              onChange={(e) => set({ startedOn: e.target.value })}
              className={cn(inputClass, 'font-num')}
            />
            {isNew && <p className={HINT}>Prázdné = dnes.</p>}
          </div>
        </div>
      </fieldset>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="site-report-email" className={LABEL}>
            E-mail pro zprávy a faktury
          </label>
          <input
            id="site-report-email"
            type="email"
            inputMode="email"
            value={v.reportEmail}
            onChange={(e) => set({ reportEmail: e.target.value })}
            maxLength={254}
            placeholder="Prázdné = e-mail klienta"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="site-note" className={LABEL}>
            Poznámka
          </label>
          <textarea
            id="site-note"
            value={v.note}
            onChange={(e) => set({ note: e.target.value })}
            maxLength={4000}
            rows={3}
            placeholder="Hosting, přístupy jsou ve správci hesel, co klient chce hlídat…"
            className={cn(inputClass, 'h-auto py-2.5')}
          />
        </div>
      </div>

      {isNew && (
        <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-ink">
          <input
            type="checkbox"
            checked={createInvoice}
            onChange={(e) => setCreateInvoice(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-navy-700"
          />
          <span>
            Připravit pravidelnou fakturu
            <span className="block text-quiet">Koncept faktury přijde ke schválení, nic neodejde samo.</span>
          </span>
        </label>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Ukládám…' : isNew ? 'Převzít do správy' : 'Uložit'}
        </Button>
        {props.mode === 'edit' && props.onDone && (
          <Button variant="ghost" onClick={props.onDone} disabled={pending}>
            Zrušit
          </Button>
        )}
      </div>
    </form>
  )
}
