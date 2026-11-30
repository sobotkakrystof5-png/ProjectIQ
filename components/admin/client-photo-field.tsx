'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { toast } from '@/components/ui/toast'
import { shrinkImage } from '@/lib/client-files/shrink-image'
import { adminStudioPhotoUrl, initials } from '@/lib/client-contact/schema'

/**
 * Fotka do karty „Váš kontakt" v klientském prostoru (KP24, R-162). Bez fotky
 * klient vidí iniciály. Velkou fotku z telefonu prohlížeč před odesláním zmenší.
 */
export function ClientPhotoField({ photoAt, name }: { photoAt: string | null; name: string }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null)

  async function send(method: 'POST' | 'DELETE', body?: FormData) {
    setBusy(method === 'POST' ? 'upload' : 'remove')
    try {
      const res = await fetch('/api/profil/foto', { method, body })
      const data = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null
      if (!res.ok || !data?.success) {
        toast.error(data?.error ?? 'Nepovedlo se. Zkuste to prosím znovu.')
        return
      }
      toast.success(method === 'POST' ? 'Fotka je nahraná. Klienti ji uvidí v kartě s kontaktem.' : 'Fotka je odebraná, klienti uvidí iniciály.')
      router.refresh()
    } catch {
      toast.error('Nepovedlo se spojit se serverem. Zkuste to prosím znovu.')
    } finally {
      setBusy(null)
      if (input.current) input.current.value = ''
    }
  }

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const chosen = e.target.files?.[0]
    if (!chosen) return
    const file = await shrinkImage(chosen)
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Fotka je moc velká. Největší může mít 2 MB.')
      if (input.current) input.current.value = ''
      return
    }
    const form = new FormData()
    form.append('file', file)
    await send('POST', form)
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      {photoAt ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={adminStudioPhotoUrl(photoAt)} alt="Vaše fotka v kartě kontaktu" width={56} height={56} className="h-14 w-14 shrink-0 rounded-full border border-navy-100 object-cover" />
      ) : (
        <span className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-navy-700 font-semibold text-white" aria-hidden="true">
          {initials(name || null)}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">Fotka</p>
        <p className="text-sm text-quiet">{photoAt ? 'Klienti ji vidí v kartě s kontaktem.' : 'Bez fotky klienti uvidí iniciály. PNG, JPG nebo WebP.'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <label className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-chip border border-navy-200 px-4 text-sm font-medium text-ink hover:bg-navy-50 ${busy ? 'pointer-events-none opacity-60' : ''}`}>
          {busy === 'upload' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {photoAt ? 'Vyměnit fotku' : 'Nahrát fotku'}
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pick} disabled={busy !== null} />
        </label>
        {photoAt && (
          <button
            type="button"
            onClick={() => send('DELETE')}
            disabled={busy !== null}
            className="inline-flex min-h-11 items-center px-3 text-sm text-quiet hover:text-ink disabled:opacity-60"
          >
            {busy === 'remove' ? 'Odebírám…' : 'Odebrat'}
          </button>
        )}
      </div>
    </div>
  )
}
