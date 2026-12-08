'use client'

import { useEffect, useState, useTransition } from 'react'
import { Loader2, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { sendColdPortfolioAction } from '@/app/cold-calling-actions'
import { COLD_PORTFOLIO_SUBJECT, coldPortfolioBody } from '@/lib/admin/cold/portfolio-mail'
import { cn } from '@/lib/utils'

/**
 * Poslat portfolio z cold callingu (R-187). Nepovinná možnost vedle schůzky:
 * text ze šablony („děkuji za náš dnešní odpolední hovor kolem 14:30…"),
 * věta o domluvě z jednoho pole, odkazy na ukázky práce. Co je v okně, to odejde.
 * E-mail napsaný tady se uloží k firmě.
 */

const fieldClass =
  'w-full rounded-box border border-input bg-surface px-3.5 py-2.5 text-[15px] text-ink placeholder:text-quiet focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'

export function ColdPortfolioDialog({
  open,
  onOpenChange,
  lead,
  onSent,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  lead: { id: string; company: string; email: string | null }
  onSent?: (sentAt: string) => void
}) {
  const [pending, startTransition] = useTransition()
  const [email, setEmail] = useState(lead.email ?? '')
  const [agreed, setAgreed] = useState('')
  const [subject, setSubject] = useState(COLD_PORTFOLIO_SUBJECT)
  const [body, setBody] = useState('')
  // Text se skládá ze šablony, dokud ho nikdo nepřepíše ručně.
  const [bodyEdited, setBodyEdited] = useState(false)

  // Otevření = čerstvý čas hovoru a prázdná domluva.
  useEffect(() => {
    if (!open) return
    setEmail(lead.email ?? '')
    setAgreed('')
    setSubject(COLD_PORTFOLIO_SUBJECT)
    setBody(coldPortfolioBody({ now: new Date(), agreed: '' }))
    setBodyEdited(false)
  }, [open, lead.id, lead.email])

  function changeAgreed(value: string) {
    setAgreed(value)
    if (!bodyEdited) setBody(coldPortfolioBody({ now: new Date(), agreed: value }))
  }

  const canSend = email.trim() !== '' && subject.trim() !== '' && body.trim() !== ''

  function submit() {
    if (!canSend || pending) return
    startTransition(async () => {
      const res = await sendColdPortfolioAction({ leadId: lead.id, email, subject, body })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(`Portfolio odešlo na ${res.to}`)
      onSent?.(res.sentAt)
      onOpenChange(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!pending) onOpenChange(next) }}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Poslat portfolio: {lead.company}</DialogTitle>
          <DialogDescription>Nepovinné. Pro ty, kdo chtějí před schůzkou vidět vaši práci.</DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Komu</span>
            <Input
              type="email"
              autoComplete="off"
              value={email}
              maxLength={254}
              placeholder="jmeno@firma.cz"
              onChange={(e) => setEmail(e.target.value)}
              autoFocus={!lead.email}
            />
            {!lead.email && <span className="text-xs text-quiet">E-mail se uloží k firmě.</span>}
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Na čem jste se domluvili</span>
            <Input
              value={agreed}
              maxLength={300}
              placeholder="Třeba: že se ozvete po prohlédnutí ukázek"
              onChange={(e) => changeAgreed(e.target.value)}
              autoFocus={Boolean(lead.email)}
            />
            <span className="text-xs text-quiet">
              {bodyEdited ? 'Text jste upravili ručně, domluvu dopište přímo do něj.' : 'Doplní se do textu. Prázdné pole větu vynechá.'}
            </span>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Předmět</span>
            <Input value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Text e-mailu</span>
            <textarea
              value={body}
              onChange={(e) => {
                setBody(e.target.value)
                setBodyEdited(true)
              }}
              rows={12}
              maxLength={4000}
              className={cn(fieldClass, 'resize-y leading-relaxed')}
            />
          </label>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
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
                  Poslat portfolio
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
