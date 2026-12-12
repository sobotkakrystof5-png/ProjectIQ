'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronDown, Mail, Phone, PhoneForwarded, Trash2 } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { SECTION_LABEL } from '@/components/admin/card'
import { CallHistory } from '@/components/admin/cold/call-history'
import { ColdLeadFields, toColdForm, type ColdLeadForm } from '@/components/admin/cold/lead-fields'
import { ColdStatusSetter } from '@/components/admin/cold/status-setter'
import { ColdCallResult } from '@/components/admin/cold/call-result'
import { ColdPortfolioDialog } from '@/components/admin/cold/portfolio-dialog'
import { deleteColdLeadAction, saveColdLeadAction } from '@/app/cold-calling-actions'
import { canSetColdStatus, COLD_STATUS_LABELS, formatColdWhen } from '@/lib/admin/cold/model'
import type { ColdCallRow, ColdLeadCore } from '@/lib/admin/cold/queue'
import { formatPhone } from '@/lib/contacts/href'

export { FIELD_CLASS } from '@/components/admin/cold/lead-fields'

/**
 * Detail firmy v pravém panelu (R-179, CC02): doplnění údajů s ARES podle IČO,
 * ruční stav se Zpět, historie hovorů a smazání firmy natrvalo (R-186). Stejný panel otevírají Firmy (z adresy)
 * i volací režim (bez opuštění režimu). Ve Firmách a v Historii má navíc výsledek
 * hovoru (R-192): hovor odsud nebo z mobilu se počítá do čísel jako ve volacím režimu.
 */

export function ColdLeadPanel({
  lead,
  calls,
  nowIso,
  open,
  onClose,
  onGaveUp,
  onRestored,
  onDeleted,
  highlightCallId,
  callAgainHref,
  withCallResult = false,
}: {
  lead: ColdLeadCore
  calls: ColdCallRow[]
  nowIso: string
  open: boolean
  onClose: () => void
  /** Historie: hovor, na který se kliklo (zvýrazněný v seznamu hovorů). */
  highlightCallId?: string | null
  /** Firmy a Historie: odkaz do volacího režimu s touhle firmou na řadě. */
  callAgainHref?: string
  /** Firmy a Historie: výsledek hovoru, který se počítá do čísel. Volací režim má výsledky na hlavní obrazovce. */
  withCallResult?: boolean
  /** Volací režim firmu po ruční změně stavu schová z fronty. */
  onGaveUp?: (leadId: string) => void
  /** …a po Zpět ji zase ukáže. */
  onRestored?: (leadId: string) => void
  /** Volací režim smazanou firmu vyřadí z fronty. */
  onDeleted?: (leadId: string) => void
}) {
  const router = useRouter()
  const now = new Date(nowIso)
  const [form, setForm] = useState<ColdLeadForm>(() => toColdForm(lead))
  const [saving, setSaving] = useState(false)
  const [portfolio, setPortfolio] = useState(false)
  const [noCall, setNoCall] = useState(false)
  const callable = withCallResult && canSetColdStatus(lead.status) && lead.status !== 'do_not_call'

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const res = await saveColdLeadAction({ id: lead.id, ...form })
    setSaving(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    toast.success('Uloženo')
    router.refresh()
  }

  const statusLine = [
    COLD_STATUS_LABELS[lead.status],
    lead.attempts > 0 ? `${lead.attempts}× voláno` : 'ještě nevoláno',
    lead.nextCallAt && (lead.status === 'callback' || lead.status === 'no_answer') ? `další hovor ${formatColdWhen(lead.nextCallAt, now)}` : null,
    lead.portfolioSentAt ? `portfolio odešlo ${formatColdWhen(lead.portfolioSentAt, now)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="right" className="overflow-y-auto sm:max-w-[480px]">
        <SheetHeader>
          <SheetTitle>{lead.company}</SheetTitle>
          <SheetDescription>{statusLine}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 flex flex-wrap gap-2">
          {callAgainHref && lead.status !== 'do_not_call' && (
            <Button asChild>
              <Link href={callAgainHref}>
                <PhoneForwarded size={16} strokeWidth={1.5} aria-hidden />
                Zavolat znovu
              </Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <a href={`tel:${lead.phone}`}>
              <Phone size={16} strokeWidth={1.5} aria-hidden />
              <span className="font-num">{formatPhone(lead.phone) ?? lead.phone}</span>
            </a>
          </Button>
          {lead.website && (
            <Button asChild variant="ghost">
              <a href={lead.website} target="_blank" rel="noopener noreferrer">
                Otevřít web
              </a>
            </Button>
          )}
          {lead.status !== 'do_not_call' && (
            <Button type="button" variant="ghost" onClick={() => setPortfolio(true)}>
              <Mail size={16} strokeWidth={1.5} aria-hidden />
              Poslat portfolio
            </Button>
          )}
        </div>
        <ColdPortfolioDialog
          open={portfolio}
          onOpenChange={setPortfolio}
          lead={{ id: lead.id, company: lead.company, email: lead.email }}
          onSent={() => router.refresh()}
        />

        {callable && <ColdCallResult key={`${lead.id}-${lead.status}`} lead={lead} nowIso={nowIso} onRecorded={onClose} />}

        {callable ? (
          <div className="mt-6">
            <Button type="button" variant="ghost" aria-expanded={noCall} onClick={() => setNoCall((v) => !v)}>
              <ChevronDown size={16} strokeWidth={1.5} aria-hidden className={noCall ? 'rotate-180' : undefined} />
              Změnit stav bez hovoru
            </Button>
            {noCall && <ColdStatusSetter key={`${lead.status}-${lead.nextCallAt ?? ''}`} lead={lead} nowIso={nowIso} title={null} onRestored={onRestored} />}
          </div>
        ) : (
          <ColdStatusSetter
            key={`${lead.status}-${lead.nextCallAt ?? ''}`}
            lead={lead}
            nowIso={nowIso}
            onLeftQueue={
              onGaveUp
                ? (id) => {
                    onGaveUp(id)
                    onClose()
                  }
                : undefined
            }
            onRestored={onRestored}
          />
        )}

        <form onSubmit={save} className="mt-8 flex flex-col gap-4">
          <p className={SECTION_LABEL}>Údaje</p>
          <ColdLeadFields idPrefix="cold" form={form} setForm={setForm} />
          <div>
            <Button type="submit" disabled={saving}>
              {saving ? 'Ukládám…' : 'Uložit'}
            </Button>
          </div>
        </form>

        <div className="mt-8">
          <p className={SECTION_LABEL}>Hovory</p>
          <CallHistory calls={calls} nowIso={nowIso} className="mt-3" highlightId={highlightCallId} editable />
        </div>

        <DeleteColdLead
          leadId={lead.id}
          company={lead.company}
          callCount={Math.max(calls.length, lead.attempts)}
          onDeleted={() => {
            onDeleted?.(lead.id)
            onClose()
            router.refresh()
          }}
        />
      </SheetContent>
    </Sheet>
  )
}

/**
 * Smazání firmy natrvalo. Vrátit nejde (kopie se nedrží), proto jako jediná akce
 * v panelu nejde hned, ale přes potvrzení. Čísla v Přehledu zůstanou.
 */
function DeleteColdLead({
  leadId,
  company,
  callCount,
  onDeleted,
}: {
  leadId: string
  company: string
  callCount: number
  onDeleted: () => void
}) {
  const [confirming, setConfirming] = useState(false)

  return (
    <div className="mt-10 border-t border-navy-100 pt-6">
      {!confirming ? (
        <Button type="button" variant="ghost" onClick={() => setConfirming(true)}>
          <Trash2 size={16} strokeWidth={1.5} aria-hidden />
          Smazat firmu
        </Button>
      ) : (
        <ColdDeleteConfirm
          leadId={leadId}
          company={company}
          callCount={callCount}
          onDeleted={onDeleted}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  )
}

/**
 * Potvrzení smazání firmy natrvalo (R-186): panel firmy i volací režim.
 * Escape a Nechat zavřou, „Smazat natrvalo" má focus (Enter potvrdí).
 */
export function ColdDeleteConfirm({
  leadId,
  company,
  callCount,
  onDeleted,
  onCancel,
}: {
  leadId: string
  company: string
  callCount: number
  onDeleted: () => void
  onCancel: () => void
}) {
  const [pending, setPending] = useState(false)

  async function remove() {
    setPending(true)
    const res = await deleteColdLeadAction(leadId)
    setPending(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    toast.success(`Firma ${res.company} je smazaná`, { description: 'Čísla v Přehledu zůstala.' })
    onDeleted()
  }

  const calls =
    callCount === 0 ? 'Firma ještě nemá žádný hovor.' : callCount === 1 ? 'Smaže se i 1 hovor s poznámkou.' : `Smaže se i ${callCount} hovorů s poznámkami.`

  return (
    <div
      role="group"
      aria-label={`Smazat ${company}`}
      className="flex flex-col gap-3 rounded-box border border-danger/40 p-4"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onCancel()
        }
      }}
    >
      <p className="text-sm font-semibold text-ink">Smazat {company} z cold callingu natrvalo?</p>
      <p className="text-sm text-quiet">
        {calls} Vrátit to nepůjde. Počty hovorů a schůzek v Přehledu zůstanou. Kontakt, řádek v Hovorech nebo
        schůzka, které z firmy vznikly, zůstanou taky.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="danger" disabled={pending} onClick={remove} autoFocus>
          {pending ? 'Mažu…' : 'Smazat natrvalo'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Nechat
        </Button>
      </div>
    </div>
  )
}
