'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, Mail, MailX, MoreHorizontal, Trash2, UserRound } from 'lucide-react'
import { callDoneAction, deleteSubscriberAction, unsubscribeAction } from '@/app/newsletter-actions'
import { MeetingButton } from '@/components/admin/meetings/meeting-button'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { toast } from '@/components/ui/toast'
import { mailtoHref } from '@/lib/contacts/href'
import { CALL_MINUTES, callIntro, type CallState } from '@/lib/admin/newsletter/model'

const FAILED = { ok: false as const, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
const ICON = { size: 16, strokeWidth: 1.5, 'aria-hidden': true } as const

export type ActionSubscriber = {
  id: string
  email: string
  website: string | null
  contactId: string | null
  call: CallState
  subscribed: boolean
}

/** Akce u odběratele (R-215): slíbený hovor jedním tlačítkem, zbytek v nabídce. */
export function SubscriberActions({ subscriber: s, promised = true }: { subscriber: ActionSubscriber; /** `false` = hovor jsme neslíbili, jen ho nabízíme. */ promised?: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [erasing, setErasing] = useState(false)
  const mail = mailtoHref(s.email)

  /** Změna hned, v oznámení je Zpět. */
  const change = (run: (id: string, on: boolean) => Promise<{ ok: true } | { ok: false; error: string }>, on: boolean, done: string) =>
    start(async () => {
      const result = await run(s.id, on).catch(() => FAILED)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      router.refresh()
      toast.success(done, {
        description: s.email,
        undo: () =>
          start(async () => {
            const back = await run(s.id, !on).catch(() => FAILED)
            if (!back.ok) toast.error(back.error)
            router.refresh()
          }),
      })
    })

  const erase = () =>
    start(async () => {
      const result = await deleteSubscriberAction(s.id).catch(() => FAILED)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setErasing(false)
      toast.success('Údaje jsou smazané')
      router.refresh()
    })

  return (
    <div className="flex items-center justify-end gap-1 max-sm:justify-start">
      {s.call === 'waiting' && (
        <MeetingButton
          context={{ kind: 'schuzky' }}
          label="Domluvit hovor"
          initial={{
            title: `Hovor o webu: ${s.website ?? s.email}`,
            minutes: CALL_MINUTES,
            guests: [{ contactId: s.contactId, name: s.website ?? s.email, email: s.email, phone: '' }],
            intro: callIntro(s.website, promised),
            hint: `${promised ? `Slíbili jsme ${CALL_MINUTES} minut zdarma nad jeho webem.` : 'Hovor zatím nabídnutý nemá, napište si ho podle sebe.'} Pozvánka s odkazem na Google Meet odejde na ${s.email}.`,
          }}
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" disabled={pending} aria-label={`Další akce: ${s.email}`}>
            <MoreHorizontal size={18} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {mail && (
            <DropdownMenuItem asChild>
              <a href={mail}><Mail {...ICON} />Napsat e-mail</a>
            </DropdownMenuItem>
          )}
          {s.contactId && (
            <DropdownMenuItem asChild>
              <Link href={`/dashboard/kontakty/${s.contactId}`}><UserRound {...ICON} />Otevřít kontakt</Link>
            </DropdownMenuItem>
          )}
          {promised && s.call === 'waiting' && (
            <DropdownMenuItem onSelect={() => change(callDoneAction, true, 'Hovor je označený jako proběhlý')}>
              <Check {...ICON} />Hovor už proběhl
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          {/* Zpátky vrací jen „Zpět" v oznámení. Kdo se odhlásil, musí se přihlásit sám na webu (nový souhlas). */}
          {s.subscribed && (
            <DropdownMenuItem onSelect={() => change(unsubscribeAction, true, 'Odběratel je odhlášený')}>
              <MailX {...ICON} />Odhlásit z newsletteru
            </DropdownMenuItem>
          )}
          <DropdownMenuItem tone="danger" onSelect={() => setErasing(true)}>
            <Trash2 {...ICON} />Smazat údaje
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={erasing} onOpenChange={(next) => !pending && setErasing(next)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base leading-tight">Smazat údaje odběratele?</DialogTitle>
            <DialogDescription>
              {s.email} zmizí i s dokladem o souhlasu a nejde to vrátit. Použijte to, když o výmaz požádá. Když jen nechce dostávat e-maily, stačí ho odhlásit.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setErasing(false)} disabled={pending}>Zrušit</Button>
            <Button variant="danger" onClick={erase} disabled={pending}>{pending ? 'Maže se…' : 'Smazat údaje'}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
