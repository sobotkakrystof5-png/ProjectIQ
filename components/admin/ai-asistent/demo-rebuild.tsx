'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ExternalLink, Loader2, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { rebuildOutreachDemoAction } from '@/app/outreach-demo-rebuild-actions'
import type { DemoRebuildNeed } from '@/lib/admin/outreach-demo-rebuild-model'

/**
 * „Postavit a poslat znovu" v kartě Ukázka (D-167 v Growth OS). Ukáže se, když
 * klient s ukázkou souhlasil, ale nevznikla: chybí e-mail, nebo stavba spadla.
 * Po kliknutí Growth OS projde celý postup znovu (web, e-mail klientovi, zápis).
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function DemoRebuildButton({
  outreachId,
  company,
  email,
  website,
  need,
}: {
  outreachId: string
  company: string
  email: string | null
  website: string | null
  need: Exclude<DemoRebuildNeed, null>
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  const [value, setValue] = useState(email ?? '')
  const [error, setError] = useState<string | null>(null)

  function submit() {
    if (pending) return
    const to = value.trim()
    if (!EMAIL_RE.test(to)) {
      setError('Zkontrolujte e-mail, takhle nevypadá správně.')
      return
    }
    setError(null)
    startTransition(async () => {
      const res = await rebuildOutreachDemoAction({ outreachId, email: to })
      if (!res.ok) {
        toast.error('Stavba se nespustila', { description: res.error })
        return
      }
      toast.success('Ukázka se staví', { description: `Do 10 minut odejde na ${res.to}.` })
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink">
        {need === 'no_email'
          ? 'Klient s ukázkou souhlasil, ale nedal e-mail, takže se nepostavila.'
          : 'Klient s ukázkou souhlasil, ale ukázka nevznikla. Stavba se nejspíš nepovedla.'}
      </p>
      <Button
        type="button"
        onClick={() => {
          setValue(email ?? '')
          setError(null)
          setOpen(true)
        }}
        className="w-fit"
      >
        <RotateCw size={15} strokeWidth={1.5} aria-hidden="true" />
        Postavit a poslat znovu
      </Button>

      <Dialog open={open} onOpenChange={(next) => { if (!pending) setOpen(next) }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Postavit a poslat znovu: {company}</DialogTitle>
            <DialogDescription>
              Growth OS postaví ukázku znovu a pošle ji klientovi e-mailem. Trvá to asi 10 minut.
            </DialogDescription>
          </DialogHeader>

          <form
            className="flex flex-col gap-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">E-mail klienta</span>
              <Input
                type="email"
                inputMode="email"
                autoComplete="off"
                value={value}
                maxLength={254}
                placeholder="info@firma.cz"
                aria-invalid={error !== null}
                aria-describedby="demo-rebuild-hint"
                onChange={(e) => setValue(e.target.value)}
                autoFocus
              />
              <span id="demo-rebuild-hint" className={error ? 'text-sm text-danger' : 'text-xs text-quiet'}>
                {error ?? 'Uloží se i ke kontaktu, pokud ho tam ještě nemá.'}
              </span>
            </label>
            {website && (
              <a
                href={website}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium text-navy-700 underline-offset-4 hover:underline"
              >
                Najít e-mail na jeho webu
                <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
              </a>
            )}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
                Zrušit
              </Button>
              <Button type="submit" disabled={pending || value.trim() === ''}>
                {pending ? (
                  <>
                    <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
                    Spouštím…
                  </>
                ) : (
                  <>
                    <RotateCw size={14} strokeWidth={1.5} aria-hidden="true" />
                    Postavit a poslat
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
