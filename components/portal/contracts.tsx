import { CalendarClock, FileDown, FileSignature } from 'lucide-react'
import { KIND_LABELS, type ContractStatus } from '@/lib/admin/contracts/model'
import { dueText } from '@/lib/admin/contracts/obligations-model'
import type { PortalContract, PortalObligation } from '@/lib/portal/contracts'
import { cn, formatDate } from '@/lib/utils'

// Smlouvy zakázky v klientském prostoru (SM07, D-SM13). Klient tu smlouvu
// nepodepisuje (D-SM7), jen si ji stáhne a vidí, co má ze smlouvy na starosti.

const STATUS_TEXT: Record<Exclude<ContractStatus, 'draft'>, string> = {
  signed: 'Podepsaná',
  active: 'Platná',
  ended: 'Skončila',
  terminated: 'Vypovězená',
  replaced: 'Nahrazená dodatkem',
}

const LIVE = new Set<ContractStatus>(['signed', 'active'])

function validityText(c: PortalContract): string {
  if (c.validTo) {
    const until = `Platí do ${formatDate(c.validTo)}`
    return c.autoRenew ? `${until}, pak se sama prodlužuje` : until
  }
  return c.validFrom ? `Platí od ${formatDate(c.validFrom)} na dobu neurčitou` : 'Na dobu neurčitou'
}

function obligationWhen(o: PortalObligation, today: string): string | null {
  if (o.recurrence === 'monthly' && o.recurrenceDay) {
    const next = o.dueOn ? ` · příště ${formatDate(o.dueOn)}` : ''
    return `Každý měsíc do ${o.recurrenceDay}. dne${next}`
  }
  if (!o.dueOn) return null
  return `Do ${formatDate(o.dueOn)} · ${dueText(o.dueOn, today)}`
}

export function ProjectContracts({
  contracts,
  obligations,
  today,
}: {
  contracts: PortalContract[]
  obligations: PortalObligation[]
  today: string
}) {
  if (contracts.length === 0) return null
  const titleOf = new Map(contracts.map((c) => [c.id, c.number ?? KIND_LABELS[c.kind]]))

  return (
    <section className="mt-5 rounded-box border border-navy-100 bg-surface p-5" aria-labelledby="smlouvy">
      <h2 id="smlouvy" className="mb-3 text-base font-semibold text-ink">Smlouvy</h2>
      <ul className="space-y-3">
        {contracts.map((c) => (
          <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 rounded-chip border border-navy-100 p-4">
            <div className="flex min-w-0 items-start gap-3">
              <FileSignature size={20} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-navy-700" />
              <div className="min-w-0">
                <p className="font-medium text-ink">{c.title}</p>
                <p className="mt-0.5 text-xs text-quiet">
                  {KIND_LABELS[c.kind]}
                  {c.number && <> · <span className="font-num">{c.number}</span></>}
                  {' · '}podepsaná {formatDate(c.signedAt)}
                </p>
                {LIVE.has(c.status) && (
                  <p className="mt-0.5 text-xs text-quiet">
                    {validityText(c)}
                    {c.noticeDays ? ` · výpovědní lhůta ${c.noticeDays} dní` : ''}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                  LIVE.has(c.status) ? 'bg-navy-50 text-navy-700' : 'border border-navy-100 bg-ground text-quiet',
                )}
              >
                {STATUS_TEXT[c.status as Exclude<ContractStatus, 'draft'>]}
              </span>
              {c.hasPdf && (
                <a
                  href={`/api/klient/smlouvy/${c.id}`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-chip border border-navy-100 px-4 text-sm font-medium text-ink hover:border-navy-300"
                >
                  <FileDown size={16} strokeWidth={1.5} aria-hidden="true" />
                  Stáhnout PDF
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>

      {obligations.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold text-ink">Co máte ze smlouvy na starosti</h3>
          <ul className="space-y-2">
            {obligations.map((o) => {
              const when = obligationWhen(o, today)
              const late = !o.recurrence && o.dueOn !== null && o.dueOn < today
              return (
                <li key={o.id} className="flex items-start gap-3 rounded-chip bg-navy-50 p-3">
                  <CalendarClock size={18} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-navy-700" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">{o.title}</p>
                    {o.detail && <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{o.detail}</p>}
                    <p className={cn('mt-0.5 text-xs', late ? 'font-semibold text-navy-900' : 'text-quiet')}>
                      {when ? `${when} · ` : ''}podle smlouvy {titleOf.get(o.contractId)}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
