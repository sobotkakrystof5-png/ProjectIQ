'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { FilePlus2 } from 'lucide-react'
import { createContractAction } from '@/app/contract-actions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ContactPicker } from '@/components/admin/contact-picker'
import { toast } from '@/components/ui/toast'
import { cn } from '@/lib/ws/utils'
import { KIND_LABELS, type TemplateKind } from '@/lib/admin/contracts/model'
import type { ContactSuggestion } from '@/lib/admin/contacts'

/**
 * Nová smlouva (R-205, D-SM2): druh a klient. Odkud se vychází (nabídka,
 * zakázka, kontakt), přichází z tlačítka „Připravit smlouvu“ jako `source`;
 * předvyplnění dělá server z dat, AI až v editoru.
 */

const KINDS: { kind: TemplateKind; hint: string }[] = [
  { kind: 'dilo', hint: 'Web nebo jiná zakázka s cenou a termínem.' },
  { kind: 'sprava', hint: 'Měsíční správa webu.' },
  { kind: 'nda', hint: 'Mlčenlivost před spoluprací.' },
  { kind: 'vlastni', hint: 'Prázdná smlouva, články napíšete sami.' },
]

export type NewContractSource = { contactId?: string | null; projectId?: string | null; offerId?: string | null; label?: string | null }

export function NewContractButton({
  source,
  defaultKind = 'dilo',
  label = 'Nová smlouva',
  variant = 'primary',
  defaultOpen = false,
}: {
  source?: NewContractSource
  defaultKind?: TemplateKind
  label?: string
  variant?: 'primary' | 'outline'
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <FilePlus2 size={18} strokeWidth={1.5} aria-hidden />
        {label}
      </Button>
      {open && <NewContractDialog open={open} onOpenChange={setOpen} source={source} defaultKind={defaultKind} />}
    </>
  )
}

function NewContractDialog({
  open,
  onOpenChange,
  source,
  defaultKind,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  source?: NewContractSource
  defaultKind: TemplateKind
}) {
  const router = useRouter()
  const [kind, setKind] = useState<TemplateKind>(defaultKind)
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<ContactSuggestion | null>(null)
  const [pending, start] = useTransition()
  const fixedSource = Boolean(source?.contactId || source?.projectId || source?.offerId)

  const submit = () =>
    start(async () => {
      const res = await createContractAction({
        kind,
        contactId: source?.contactId ?? picked?.id ?? null,
        projectId: source?.projectId ?? null,
        offerId: source?.offerId ?? null,
        counterparty:
          !fixedSource && picked && !picked.id
            ? { name: picked.company || picked.name, email: picked.email ?? '', ico: picked.ico ?? '', dic: picked.dic ?? '', address: picked.address ?? '' }
            : !fixedSource && !picked && name.trim()
              ? { name: name.trim() }
              : null,
      })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      onOpenChange(false)
      router.push(`/dashboard/smlouvy/${res.id}`)
    })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Nová smlouva</DialogTitle>
          <DialogDescription>
            {fixedSource && source?.label
              ? `Předvyplním ji z: ${source.label}. Kolonky pak zkontrolujete a doplníte v editoru.`
              : 'Vyberte druh a klienta. Údaje z kontaktu, zakázky a nabídky předvyplním, zbytek doplníte v editoru.'}
          </DialogDescription>
        </DialogHeader>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-ink">Druh smlouvy</legend>
          {KINDS.map((k) => (
            <label
              key={k.kind}
              className={cn(
                'flex min-h-11 cursor-pointer items-start gap-3 rounded-chip border px-3.5 py-2.5 transition-colors',
                kind === k.kind ? 'border-navy-700 bg-navy-50' : 'border-navy-100 hover:bg-navy-50',
              )}
            >
              <input type="radio" name="kind" value={k.kind} checked={kind === k.kind} onChange={() => setKind(k.kind)} className="mt-1 accent-navy-700" />
              <span className="min-w-0">
                <span className="block text-[15px] font-medium text-ink">{KIND_LABELS[k.kind]}</span>
                <span className="block text-sm text-quiet">{k.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {!fixedSource && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="contract-client" className="text-sm font-medium text-ink">
              Klient
            </label>
            <ContactPicker
              id="contract-client"
              value={name}
              onChange={(v) => {
                setName(v)
                if (picked && v !== (picked.company || picked.name)) setPicked(null)
              }}
              onPick={(c) => {
                setPicked(c)
                setName(c.company || c.name)
              }}
              placeholder="Jméno, firma, e-mail nebo telefon"
            />
            <p className="text-xs text-quiet">Nepovinné. Klienta jde doplnit i v editoru.</p>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Zrušit
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? 'Připravuji…' : 'Připravit smlouvu'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
