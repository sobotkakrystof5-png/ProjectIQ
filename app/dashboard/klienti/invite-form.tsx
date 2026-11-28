'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/components/ui/toast'
import { UserPlus, X } from 'lucide-react'
import { inviteClientAction } from './actions'

const INPUT = 'w-full min-h-11 text-sm border border-navy-100 rounded-chip px-3 py-2 bg-surface focus:outline-none focus:ring-2 focus:ring-navy-500/20 focus:border-navy-500'

/**
 * Pozvat klienta (S17, od R-154 bez Clerku): účet a byznys ze šablony oboru +
 * pozvánka e-mailem. Klient po registraci rovnou zadá kartu (krok 2 průvodce).
 */
export function InviteClientForm({ industries }: { industries: { key: string; label: string }[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setError(null)
    start(async () => {
      const res = await inviteClientAction({
        email: String(form.get('email') ?? ''),
        businessName: String(form.get('businessName') ?? ''),
        industry: String(form.get('industry') ?? ''),
        origin: String(form.get('origin') ?? 'web_client'),
      })
      if (!res.ok) {
        setError(res.error)
        return
      }
      if (res.data.inviteSent) toast.success('Účet je založený a pozvánka odešla.')
      else toast.warning('Účet je založený, ale pozvánka neodešla. Pošli ji znovu v detailu.')
      setOpen(false)
      router.push(`/dashboard/klienti/${res.data.accountId}`)
    })
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-medium text-white transition-colors hover:bg-navy-800"
      >
        <UserPlus size={15} strokeWidth={1.5} />
        Pozvat klienta
      </button>
    )
  }

  return (
    <form onSubmit={onSubmit} className="w-full bg-surface border border-navy-100 rounded-box p-4 space-y-3 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">Pozvat klienta</p>
        <button type="button" onClick={() => setOpen(false)} aria-label="Zavřít" className="p-1.5 rounded-chip text-quiet hover:bg-muted">
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>
      <p className="text-[12px] text-quiet">
        Založí účet a byznys podle šablony oboru a pošle klientovi z krystof@vizeon.cz pozvánku. Klient si nastaví přístup, zadá kartu a podle typu účtu má 14 nebo 30 dní zdarma.
      </p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="space-y-1">
          <span className="text-[12px] font-medium text-quiet">E-mail klienta</span>
          <input name="email" type="email" required maxLength={254} autoComplete="off" className={INPUT} />
        </label>
        <label className="space-y-1">
          <span className="text-[12px] font-medium text-quiet">Název byznysu</span>
          <input name="businessName" required minLength={2} maxLength={80} className={INPUT} />
        </label>
        <label className="space-y-1">
          <span className="text-[12px] font-medium text-quiet">Obor</span>
          <select name="industry" required defaultValue={industries[0]?.key} className={INPUT}>
            {industries.map((i) => (
              <option key={i.key} value={i.key}>
                {i.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[12px] font-medium text-quiet">Typ účtu</span>
          <select name="origin" required defaultValue="web_client" className={INPUT}>
            <option value="web_client">Klient webu (30 dní zdarma)</option>
            <option value="pilot">Pilot (30 dní zdarma)</option>
            <option value="self">Běžný účet (14 dní zdarma)</option>
          </select>
        </label>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center rounded-chip bg-navy-700 px-4 text-sm font-medium text-white transition-colors hover:bg-navy-800 disabled:opacity-60"
        >
          {pending ? 'Zakládám…' : 'Založit a pozvat'}
        </button>
      </div>
    </form>
  )
}
