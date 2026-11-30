'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Download, Trash2 } from 'lucide-react'
import { eraseContactOnRequest } from '@/app/contacts-actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'

/**
 * Žádost o údaje nebo o výmaz (GDPR, plán Z3, R-172 D-Z4).
 * Stažení je obyčejný odkaz na JSON. Výmaz je nevratný, a proto jediné místo
 * v adminu bez „Zpět“: kopie se nedrží. Potvrzuje se napsaným jménem.
 */
export function GdprCard({ contactId, name }: { contactId: string; name: string }) {
  const router = useRouter()
  const inputId = useId()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [pending, start] = useTransition()
  const matches = typed.trim().toLocaleLowerCase('cs') === name.trim().toLocaleLowerCase('cs')

  const erase = () =>
    start(async () => {
      const result = await eraseContactOnRequest(contactId, typed)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success('Údaje kontaktu jsou smazané.', {
        description:
          result.googleFailed > 0
            ? `${result.googleFailed} schůzek se nepovedlo smazat v Google Kalendáři. Smažte je tam ručně.`
            : 'Zakázky zůstaly bez jména a kontaktů, faktury beze změny.',
      })
      router.push('/dashboard/kontakty')
    })

  return (
    <section className="flex flex-col gap-3 rounded-box border border-navy-100 bg-surface p-5">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base font-semibold text-ink">Žádost o údaje nebo výmaz</h2>
        <p className="text-sm text-quiet">Když vás klient požádá, co o něm vedete, nebo ať jeho údaje smažete.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a
          href={`/api/kontakty/${contactId}/export`}
          className="inline-flex min-h-11 items-center gap-2 rounded-chip border border-navy-200 px-4 text-sm font-semibold text-ink hover:bg-navy-50"
        >
          <Download className="size-4" aria-hidden />
          Stáhnout údaje
        </a>
        {!open && (
          <Button type="button" variant="ghost" className="min-h-11" onClick={() => setOpen(true)}>
            <Trash2 className="size-4" aria-hidden />
            Smazat na žádost
          </Button>
        )}
      </div>
      {open && (
        <div
          className="flex flex-col gap-3 rounded-box border border-danger/40 p-4"
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false)
          }}
        >
          <p className="text-sm text-ink">
            Smaže se kontakt i se sloučenými, jeho hovory a poznámky, schůzky ve Voice, rozbory a nabídky, firma od AI
            asistenta s přepisy hovorů a přístup do klientského prostoru. Zakázky a schůzky zůstanou bez jména a
            kontaktů, aby seděly příjmy a daně. Vystavené faktury se nemění, zákon je chce 10 let.
          </p>
          <p className="text-sm font-semibold text-ink">Vrátit to nepůjde. Stáhněte si údaje předem, pokud o ně klient žádá.</p>
          <label htmlFor={inputId} className="flex flex-col gap-1.5 text-sm text-quiet">
            Pro potvrzení napište jméno: {name}
            <Input id={inputId} value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="danger" className="min-h-11" disabled={!matches || pending} onClick={erase}>
              {pending ? 'Mažu…' : 'Smazat natrvalo'}
            </Button>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setOpen(false)}>
              Nechat
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
