'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Download, MailPlus } from 'lucide-react'
import { addFromMailAction, exportSubscribersAction } from '@/app/newsletter-actions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'

const FAILED = 'Něco se nepovedlo. Zkuste to prosím znovu.'

/** Seznam jako soubor: jen ti, kdo právě odebírají (R-215). Do Ecomailu se předávají sami (R-217), tohle je záloha. */
export function ExportButton({ count }: { count: number }) {
  const [pending, start] = useTransition()
  const download = () =>
    start(async () => {
      const result = await exportSubscribersAction().catch(() => ({ ok: false as const, error: FAILED }))
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      // BOM, ať Excel otevře češtinu správně.
      const url = URL.createObjectURL(new Blob(['\uFEFF' + result.csv], { type: 'text/csv;charset=utf-8;' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'newsletter-odberatele.csv'
      link.click()
      URL.revokeObjectURL(url)
    })
  return (
    <Button variant="outline" onClick={download} disabled={pending || count === 0}>
      <Download size={15} strokeWidth={1.5} aria-hidden="true" />
      {pending ? 'Připravuje se…' : 'Stáhnout seznam'}
    </Button>
  )
}

/** Odběratel, kterého web při výpadku ZakazIQ poslal na info@: vloží se text toho e-mailu. */
export function AddFromMail() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    start(async () => {
      const result = await addFromMailAction(text).catch(() => ({ ok: false as const, error: FAILED }))
      if (!result.ok) {
        setError(result.error)
        return
      }
      setOpen(false)
      setText('')
      toast.success('Odběratel je v seznamu', { description: result.email })
      router.refresh()
    })
  }

  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        <MailPlus size={15} strokeWidth={1.5} aria-hidden="true" />
        Přidat z e-mailu
      </Button>
      <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base leading-tight">Přidat odběratele z e-mailu</DialogTitle>
            <DialogDescription>
              Když web odběratele nepředá sem, pošle ho na info@vizeon.cz. Zkopírujte celý ten e-mail a vložte ho.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="flex flex-col gap-3">
            <label htmlFor="newsletter-mail" className="text-sm font-medium text-ink">Text e-mailu</label>
            <textarea
              id="newsletter-mail"
              required
              rows={9}
              maxLength={20000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'newsletter-mail-error' : undefined}
              className="w-full rounded-chip border border-input bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {error && <p id="newsletter-mail-error" role="alert" className="text-sm text-danger">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>Zrušit</Button>
              <Button type="submit" disabled={pending || !text.trim()}>{pending ? 'Přidává se…' : 'Přidat'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
