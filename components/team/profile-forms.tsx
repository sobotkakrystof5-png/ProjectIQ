'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, UserRound } from 'lucide-react'
import { updateTeamProfile } from '@/app/tym/profil/actions'
import { toast } from '@/components/ui/toast'

const FIELD =
  'min-h-11 w-full rounded-chip border border-navy-100 bg-surface px-3 py-2.5 text-sm text-ink focus:border-transparent focus:outline-none focus:ring-2 focus:ring-navy-700'
const PRIMARY =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-navy-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50'
const SECONDARY =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-navy-100 px-4 text-sm font-medium text-ink transition-colors hover:bg-navy-50 disabled:opacity-50'

export function TeamProfileForm({ name, chatName, phone }: { name: string; chatName: string | null; phone: string | null }) {
  const [chat, setChat] = useState(chatName ?? '')
  const [tel, setTel] = useState(phone ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await updateTeamProfile({ chatName: chat, phone: tel })
      if (!res.ok) {
        setError(res.error)
        return
      }
      toast.success('Uloženo')
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {error && (
        <p role="alert" className="rounded-chip bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="chat-name" className="text-sm font-medium text-ink">
          Jméno v chatu
        </label>
        <input id="chat-name" value={chat} onChange={(e) => setChat(e.target.value)} maxLength={60} placeholder={name} className={FIELD} />
        <p className="text-xs text-quiet">Když necháte prázdné, ukáže se {name}.</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="phone" className="text-sm font-medium text-ink">
          Telefon <span className="font-normal text-quiet">(nepovinně)</span>
        </label>
        <input
          id="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={tel}
          onChange={(e) => setTel(e.target.value)}
          maxLength={40}
          placeholder="+420 777 123 456"
          className={`${FIELD} font-num`}
        />
        <p className="text-xs text-quiet">Uvidí ho jen Kryštof.</p>
      </div>
      <button type="submit" disabled={pending} className={PRIMARY}>
        {pending && <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
        Uložit
      </button>
    </form>
  )
}

const MAX_BYTES = 2 * 1024 * 1024

export function TeamPhotoForm({ hasPhoto }: { hasPhoto: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [version, setVersion] = useState(0)
  const [shown, setShown] = useState(hasPhoto)
  const [pending, start] = useTransition()
  const router = useRouter()

  function upload(file: File) {
    if (file.size > MAX_BYTES) {
      toast.error('Fotka je moc velká. Nahrajte menší než 2 MB.')
      return
    }
    start(async () => {
      const body = new FormData()
      body.set('foto', file)
      const res = await fetch('/api/tym/foto', { method: 'POST', body })
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null
      if (!res.ok || !data?.ok) {
        toast.error(data?.error ?? 'Nahrání se nepovedlo. Zkuste to znovu.')
        return
      }
      setShown(true)
      setVersion((v) => v + 1)
      toast.success('Fotka nahraná')
      router.refresh()
    })
  }

  function remove() {
    start(async () => {
      const res = await fetch('/api/tym/foto', { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Smazání se nepovedlo. Zkuste to znovu.')
        return
      }
      setShown(false)
      toast.success('Fotka smazaná')
      router.refresh()
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-navy-50 text-quiet">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- vlastní fotka z naší routy
          <img src={`/api/tym/foto?v=${version}`} alt="Vaše fotka" className="size-full object-cover" />
        ) : (
          <UserRound size={32} strokeWidth={1.5} aria-hidden="true" />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) upload(file)
          }}
        />
        <button type="button" onClick={() => input.current?.click()} disabled={pending} className={SECONDARY}>
          {pending && <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
          {shown ? 'Změnit fotku' : 'Nahrát fotku'}
        </button>
        {shown && (
          <button type="button" onClick={remove} disabled={pending} className={SECONDARY}>
            Smazat
          </button>
        )}
      </div>
      <p className="w-full text-xs text-quiet">JPG, PNG nebo WebP do 2 MB.</p>
    </div>
  )
}
