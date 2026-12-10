'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { resendOutreachDemoAction } from '@/app/outreach-demo-actions'
import { buildProposalMail } from '@/lib/admin/lead-mail-templates'
import { cn } from '@/lib/utils'

/**
 * „Poslat ukázku znovu" v kartě Ukázka u firmy od AI asistenta (migrace 178).
 * Okno má předvyplněnou adresu z kontaktu (opravuje se v Kontaktech, R-141)
 * a stejný text, jaký k ukázce píše navrhovač nabídek. Odejde z krystof@vizeon.cz.
 */

const fieldClass =
  'w-full rounded-box border border-input bg-surface px-3.5 py-2.5 text-[15px] text-ink placeholder:text-quiet focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'

export function DemoResendButton({
  outreachId,
  company,
  email,
  demoUrl,
  sentBefore,
  contactId,
}: {
  outreachId: string
  company: string
  email: string | null
  demoUrl: string
  /** Ukázka už jednou odešla (od Growth OS nebo odsud). */
  sentBefore: boolean
  contactId: string | null
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')

  // Každé otevření = čerstvý text ze šablony.
  useEffect(() => {
    if (!open) return
    const mail = buildProposalMail({ company, demoUrl, offerUrl: null, price: null })
    setSubject(mail.subject)
    setBody(mail.body)
  }, [open, company, demoUrl])

  const label = sentBefore ? 'Poslat ukázku znovu' : 'Poslat ukázku'
  const to = email?.trim() || null

  if (!to) {
    return (
      <p className="text-xs text-quiet">
        Ukázku nejde poslat, firma nemá e-mail.{' '}
        {contactId && (
          <Link href={`/dashboard/kontakty/${contactId}`} className="font-medium text-navy-700 underline-offset-4 hover:underline">
            Doplnit e-mail
          </Link>
        )}
      </p>
    )
  }

  const canSend = subject.trim() !== '' && body.trim() !== ''

  function submit() {
    if (!canSend || pending) return
    startTransition(async () => {
      const res = await resendOutreachDemoAction({ outreachId, subject, body })
      if (!res.ok) {
        toast.error('Ukázka neodešla', { description: res.error })
        return
      }
      toast.success('Ukázka odešla', { description: `Na ${res.to}` })
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <Send size={15} strokeWidth={1.5} aria-hidden="true" />
        {label}
      </Button>

      <Dialog open={open} onOpenChange={(next) => { if (!pending) setOpen(next) }}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{label}: {company}</DialogTitle>
            <DialogDescription>Odejde z krystof@vizeon.cz. Doručení uvidíte v kartě Ukázka.</DialogDescription>
          </DialogHeader>

          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">Komu</span>
              <p className="rounded-box border border-navy-100 bg-navy-50 px-3.5 py-2.5 text-[15px] break-all text-ink">{to}</p>
              {contactId && (
                <Link
                  href={`/dashboard/kontakty/${contactId}`}
                  className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-navy-700 underline-offset-4 hover:underline"
                >
                  Je e-mail špatně? Opravit v Kontaktech
                </Link>
              )}
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">Předmět</span>
              <Input value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">Text e-mailu</span>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={10}
                maxLength={4000}
                className={cn(fieldClass, 'resize-y leading-relaxed')}
              />
              <span className="text-xs text-quiet">Odkaz na ukázku v textu nechte, bez něj e-mail neodejde.</span>
            </label>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
                Zrušit
              </Button>
              <Button type="submit" disabled={pending || !canSend}>
                {pending ? (
                  <>
                    <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
                    Odesílám…
                  </>
                ) : (
                  <>
                    <Send size={14} strokeWidth={1.5} aria-hidden="true" />
                    Odeslat ukázku
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
