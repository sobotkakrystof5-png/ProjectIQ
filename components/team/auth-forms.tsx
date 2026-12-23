'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'

import {
  confirmTeamTotp,
  createTeamAccountFromInvite,
  requestTeamPasswordReset,
  setTeamPassword,
  signInTeam,
  startTeamTotp,
  verifyTeamCode,
  type TeamTotpSetup,
} from '@/app/tym/actions'
import { TEAM_FORGOT_PATH, TEAM_HOME_PATH, TEAM_SIGN_IN_PATH } from '@/lib/team/paths'

// Formuláře přihlášení prostoru Tým (R-214, TM02). Odesílají server actions,
// prohlížeč na Supabase nesahá.

const FIELD =
  'min-h-11 w-full rounded-chip border border-navy-100 bg-surface px-3 py-2.5 text-sm text-ink transition-shadow focus:border-transparent focus:outline-none focus:ring-2 focus:ring-navy-700'
const BUTTON =
  'flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-navy-700 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50'
const CARD = 'rounded-box border border-navy-100 bg-surface p-6'
const LINK = 'inline-flex min-h-11 items-center text-sm font-medium text-navy-700 underline-offset-4 hover:underline'

function Chyba({ text }: { text: string }) {
  return (
    <p role="alert" className="rounded-chip bg-danger/10 px-3 py-2 text-sm text-danger">
      {text}
    </p>
  )
}

function Pole(props: {
  id: string
  label: string
  type: string
  value: string
  onChange: (v: string) => void
  autoComplete: string
  hint?: string
  autoFocus?: boolean
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={props.id} className="text-sm font-medium text-ink">
        {props.label}
      </label>
      <input
        id={props.id}
        name={props.id}
        type={props.type}
        autoComplete={props.autoComplete}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        required
        autoFocus={props.autoFocus}
        aria-describedby={props.hint ? `${props.id}-hint` : undefined}
        className={FIELD}
      />
      {props.hint && (
        <p id={`${props.id}-hint`} className="text-xs text-quiet">
          {props.hint}
        </p>
      )}
    </div>
  )
}

function Tlacitko({ pending, children, disabled }: { pending: boolean; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="submit" disabled={pending || disabled} className={BUTTON}>
      {pending && <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  )
}

function KodPole({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="kod" className="text-sm font-medium text-ink">
        Kód z aplikace
      </label>
      <input
        id="kod"
        name="kod"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
        required
        autoFocus
        placeholder="123456"
        className={`${FIELD} font-num tracking-[0.3em]`}
      />
    </div>
  )
}

export function TeamSignInForm({ next }: { next: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await signInTeam(email, password, next)
      if (!res.ok) {
        setError(res.error)
        return
      }
      router.push(res.next)
      router.refresh()
    })
  }

  return (
    <div className={CARD}>
      <h1 className="text-xl font-semibold text-ink">Přihlášení do týmu</h1>
      <p className="mt-1 text-sm text-quiet">Zakázky, které máte na starost pro VIZEON.</p>
      <form onSubmit={submit} className="mt-5 space-y-4">
        {error && <Chyba text={error} />}
        <Pole id="email" label="E-mail" type="email" value={email} onChange={setEmail} autoComplete="username" autoFocus />
        <Pole id="heslo" label="Heslo" type="password" value={password} onChange={setPassword} autoComplete="current-password" />
        <Tlacitko pending={pending}>Pokračovat</Tlacitko>
      </form>
      <Link href={TEAM_FORGOT_PATH} className={`${LINK} mt-2`}>
        Zapomněli jste heslo?
      </Link>
    </div>
  )
}

export function TeamInviteForm({ code, email, signInHref }: { code: string; email: string; signInHref: string }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await createTeamAccountFromInvite(code, password)
      if (!res.ok) {
        setError(res.error)
        return
      }
      router.push(res.next)
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      {error && <Chyba text={error} />}
      <div className="rounded-chip bg-navy-50 px-3 py-2 text-sm text-ink">
        Účet bude na e-mail <strong className="font-semibold">{email}</strong>.
      </div>
      <Pole
        id="heslo"
        label="Zvolte si heslo"
        type="password"
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        hint="Aspoň 12 znaků. Hned potom si zapnete ověřovací aplikaci v telefonu."
        autoFocus
      />
      <Tlacitko pending={pending}>Vytvořit přístup</Tlacitko>
      <p className="text-sm text-quiet">
        Účet už máte?{' '}
        <Link href={signInHref} className="font-medium text-navy-700 underline-offset-4 hover:underline">
          Přihlaste se
        </Link>
      </p>
    </form>
  )
}

export function TeamForgotForm() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await requestTeamPasswordReset(email)
      if (!res.ok) setError(res.error)
      else setSent(true)
    })
  }

  return (
    <div className={CARD}>
      <h1 className="text-xl font-semibold text-ink">Nové heslo</h1>
      {sent ? (
        <p className="mt-3 text-sm text-ink" role="status">
          Pokud k tomu e-mailu patří účet, poslali jsme na něj odkaz.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-4">
          <p className="text-sm text-quiet">Pošleme vám odkaz, přes který si nastavíte nové heslo.</p>
          {error && <Chyba text={error} />}
          <Pole id="email" label="E-mail" type="email" value={email} onChange={setEmail} autoComplete="username" autoFocus />
          <Tlacitko pending={pending}>Poslat odkaz</Tlacitko>
        </form>
      )}
      <Link href={TEAM_SIGN_IN_PATH} className={`${LINK} mt-2`}>
        Zpět na přihlášení
      </Link>
    </div>
  )
}

/** Nové heslo (z odkazu v e-mailu i z Profilu). */
export function TeamPasswordForm({ afterSave = TEAM_HOME_PATH, card = true }: { afterSave?: string | null; card?: boolean }) {
  const [password, setPassword] = useState('')
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await setTeamPassword(password)
      if (!res.ok) {
        setError(res.error)
        return
      }
      setPassword('')
      if (afterSave) router.push(afterSave)
      else setDone(true)
    })
  }

  const form = (
    <form onSubmit={submit} className="space-y-4">
      {error && <Chyba text={error} />}
      {done && (
        <p role="status" className="rounded-chip bg-navy-50 px-3 py-2 text-sm text-ink">
          Heslo je změněné.
        </p>
      )}
      <Pole
        id="nove-heslo"
        label="Nové heslo"
        type="password"
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        hint="Aspoň 12 znaků."
      />
      <Tlacitko pending={pending}>Uložit heslo</Tlacitko>
    </form>
  )
  if (!card) return form
  return (
    <div className={CARD}>
      <h1 className="mb-4 text-xl font-semibold text-ink">Nové heslo</h1>
      {form}
    </div>
  )
}

/** Kód z aplikace při přihlášení. */
export function TeamCodeForm({ next }: { next: string }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await verifyTeamCode(code, next)
      if (!res.ok) {
        setError(res.error)
        setCode('')
        return
      }
      router.push(res.next)
      router.refresh()
    })
  }

  return (
    <div className={CARD}>
      <h1 className="text-xl font-semibold text-ink">Kód z aplikace</h1>
      <p className="mt-1 text-sm text-quiet">Otevřete ověřovací aplikaci v telefonu a opište šestimístný kód.</p>
      <form onSubmit={submit} className="mt-5 space-y-4">
        {error && <Chyba text={error} />}
        <KodPole value={code} onChange={setCode} />
        <Tlacitko pending={pending} disabled={code.length !== 6}>
          Přihlásit se
        </Tlacitko>
      </form>
    </div>
  )
}

/**
 * Zapnutí ověřovací aplikace: QR kód nebo klíč k opsání, pak kód na potvrzení.
 * `mode="first"` při prvním přihlášení (povinné, D-T10), `mode="swap"` v Profilu.
 */
export function TeamTotpSetupForm({ next, mode }: { next: string; mode: 'first' | 'swap' }) {
  const [setup, setSetup] = useState<TeamTotpSetup | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [pending, start] = useTransition()
  const router = useRouter()

  function begin() {
    setError(null)
    start(async () => {
      const res = await startTeamTotp()
      if (!res.ok) setError(res.error)
      else setSetup(res.data)
    })
  }

  function confirm(e: React.FormEvent) {
    e.preventDefault()
    if (!setup) return
    setError(null)
    start(async () => {
      const res = await confirmTeamTotp(setup.factorId, code, next)
      if (!res.ok) {
        setError(res.error)
        setCode('')
        return
      }
      if (mode === 'swap') {
        setSetup(null)
        setCode('')
        setDone(true)
        router.refresh()
        return
      }
      router.push(res.next)
      router.refresh()
    })
  }

  if (!setup) {
    return (
      <div className="space-y-4">
        {error && <Chyba text={error} />}
        {done && (
          <p role="status" className="rounded-chip bg-navy-50 px-3 py-2 text-sm text-ink">
            Hotovo. Kódy teď chodí do nového telefonu, ten starý už neplatí.
          </p>
        )}
        <button type="button" onClick={begin} disabled={pending} className={BUTTON}>
          {pending && <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
          {mode === 'first' ? 'Zapnout ověřovací aplikaci' : 'Vyměnit telefon'}
        </button>
      </div>
    )
  }

  return (
    <form onSubmit={confirm} className="space-y-4">
      {error && <Chyba text={error} />}
      <ol className="list-decimal space-y-1 pl-5 text-sm text-ink">
        <li>Otevřete v telefonu ověřovací aplikaci (Google Authenticator, Microsoft Authenticator, 1Password…).</li>
        <li>Načtěte QR kód. Když to nejde, opište klíč pod ním.</li>
        <li>Opište šestimístný kód, který aplikace ukáže.</li>
      </ol>
      <div className="flex flex-col items-center gap-2 rounded-box border border-navy-100 bg-white p-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- data: URL z vlastního serveru */}
        <img src={setup.qr} alt="QR kód pro ověřovací aplikaci" width={200} height={200} className="h-[200px] w-[200px]" />
        <p className="break-all text-center font-num text-xs text-quiet">{setup.secret}</p>
      </div>
      <KodPole value={code} onChange={setCode} />
      <Tlacitko pending={pending} disabled={code.length !== 6}>
        Potvrdit
      </Tlacitko>
    </form>
  )
}
