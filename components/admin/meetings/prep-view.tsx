import Link from 'next/link'
import { SECTION_LABEL } from '@/components/admin/card'
import { Badge } from '@/components/ui/badge'
import { formatMoney } from '@/lib/money-currency'
import { formatClock, pragueParts } from '@/lib/ws/time'
import {
  dayMonth,
  invoiceState,
  moneyTotals,
  OFFER_STATUS_LABELS,
  prepToday,
  QUESTION_SOURCE_LABELS,
  VARIANT_LABELS,
  type MeetingPrep,
  type PrepQuestion,
} from '@/lib/admin/meetings/prep-model'
import { cn } from '@/lib/utils'

/**
 * Podklady ke schůzce (R-191, RP02): stejné zobrazení v panelu schůzky
 * (`compact`: otázky, peníze, nabídky a minulá schůzka) i na stránce
 * podkladů (všechno). Bez háčků, takže jde do serverové stránky i do panelu.
 */

const day = (isoInstant: string) => dayMonth(pragueParts(isoInstant).date)
const when = (isoInstant: string) => `${day(isoInstant)} ${formatClock(isoInstant)}`

const linkCls = 'font-medium text-navy-700 underline-offset-4 hover:underline'
/** Odkaz na samostatném řádku: plocha 44 px. */
const rowLinkCls = `${linkCls} inline-flex min-h-11 items-center`

const WEB_STATE: Record<string, string> = {
  none: 'Web nemá',
  outdated: 'Web je zastaralý',
  ok: 'Web je v pořádku',
  good: 'Web je dobrý',
}

const INVOICE_STATE = {
  paid: { label: 'Zaplaceno', variant: 'neutral' },
  cancelled: { label: 'Zrušená', variant: 'outline' },
  overdue: { label: 'Po splatnosti', variant: 'danger' },
  open: { label: 'Čeká na platbu', variant: 'confirmed' },
} as const

const DELIVERY: Record<string, string> = {
  delivered: 'doručeno',
  delayed: 'doručení se zdržuje',
  bounced: 'nedorazila',
  failed: 'nedorazila',
  complained: 've spamu',
  suppressed: 'nedorazila',
}

function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn('break-inside-avoid', className)}>
      <h2 className={SECTION_LABEL}>{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  )
}

export function PrepView({
  prep,
  questions,
  nowIso,
  compact = false,
}: {
  prep: MeetingPrep
  questions: PrepQuestion[]
  nowIso: string
  compact?: boolean
}) {
  const now = new Date(nowIso)
  const today = prepToday(now)
  const { contact } = prep

  if (!contact) {
    return <p className="text-quiet">Schůzka nemá kontakt, a tak k ní podklady nejsou. Přidejte hosta z Kontaktů.</p>
  }

  const totals = moneyTotals(prep.invoices, today)
  const hasMoney = prep.projects.length > 0 || prep.invoices.length > 0
  const lastMeeting = prep.pastMeetings[0]

  return (
    <div className="flex flex-col gap-5 text-sm">
      {!compact && (
        <Section title="Kdo">
          <p className="font-medium text-ink">
            <Link href={`/dashboard/kontakty/${contact.id}`} className={rowLinkCls}>
              {contact.name}
            </Link>
            {contact.company && contact.company !== contact.name ? ` · ${contact.company}` : ''}
          </p>
          <p className="mt-0.5 text-quiet">
            {[contact.ico ? `IČO ${contact.ico}` : null, prep.website]
              .filter(Boolean)
              .join(' · ') || 'Žádné další údaje.'}
          </p>
        </Section>
      )}

      <Section title="Na co se zeptat">
        {questions.length === 0 ? (
          <p className="text-quiet">Nic nevisí. Všechno podstatné o klientovi už víte.</p>
        ) : (
          <ol className="flex list-decimal flex-col gap-1.5 pl-5 marker:text-quiet">
            {questions.map((q, i) => (
              <li key={i} className="leading-relaxed text-ink">
                {q.text}
                {QUESTION_SOURCE_LABELS[q.source] && (
                  <span className="ml-2 whitespace-nowrap text-xs text-quiet">{QUESTION_SOURCE_LABELS[q.source]}</span>
                )}
              </li>
            ))}
          </ol>
        )}
      </Section>

      {hasMoney && (
        <Section title="Zakázky a peníze">
          {prep.projects.length > 0 && (
            <ul className="flex flex-col">
              {prep.projects.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3">
                  <Link href={`/dashboard/${p.id}`} className={rowLinkCls}>
                    {p.name}
                  </Link>
                  <span className="tabular-nums text-quiet">{p.price !== null ? formatMoney(p.price) : 'bez ceny'}</span>
                </li>
              ))}
            </ul>
          )}
          {(totals.paid.length > 0 || totals.unpaid.length > 0) && (
            <p className="mt-2 text-quiet">
              {totals.paid.length > 0 && <>Zaplaceno <span className="tabular-nums text-ink">{totals.paid.join(' + ')}</span></>}
              {totals.paid.length > 0 && totals.unpaid.length > 0 && ' · '}
              {totals.unpaid.length > 0 && <>Nezaplaceno <span className="tabular-nums text-ink">{totals.unpaid.join(' + ')}</span></>}
            </p>
          )}
          {!compact && prep.invoices.length > 0 && (
            <ul className="mt-1 flex flex-col">
              {prep.invoices.map((inv) => {
                const state = INVOICE_STATE[invoiceState(inv, today)]
                return (
                  <li key={inv.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <Link href={`/dashboard/faktury/${inv.id}`} className={rowLinkCls}>
                      Faktura {inv.number}
                    </Link>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums text-quiet">{formatMoney(inv.amount, inv.currency)}</span>
                      <Badge variant={state.variant}>{state.label}</Badge>
                    </span>
                    {inv.sentAt && (
                      <span className="-mt-2 w-full pb-1 text-xs text-quiet">
                        E-mail odešel {when(inv.sentAt)}
                        {inv.delivery && DELIVERY[inv.delivery] ? `, ${DELIVERY[inv.delivery]}` : ''}
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </Section>
      )}

      {prep.offers.length > 0 && (
        <Section title="Nabídky">
          <ul className="flex flex-col gap-2">
            {(compact ? prep.offers.slice(0, 2) : prep.offers).map((o) => (
              <li key={o.id}>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink">{o.company}</span>
                  <Badge variant={o.status === 'accepted' ? 'confirmed' : 'neutral'}>{OFFER_STATUS_LABELS[o.status] ?? o.status}</Badge>
                </span>
                <span className="block text-quiet">
                  {o.sentAt ? `Odeslaná ${day(o.sentAt)}` : 'Neodeslaná'}
                  {o.sentAt && (o.openCount > 0 ? ` · otevřená ${o.openCount}×${o.lastOpenedAt ? `, naposledy ${when(o.lastOpenedAt)}` : ''}` : ' · zatím neotevřená')}
                  {o.chosenVariant ? ` · vybral ${VARIANT_LABELS[o.chosenVariant] ?? o.chosenVariant}` : ''}
                </span>
                {!compact && o.variants.length > 0 && (
                  <span className="block text-xs tabular-nums text-quiet">
                    {o.variants.map((v) => `${v.name} ${formatMoney(v.price)}`).join(' · ')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {compact && lastMeeting && (
        <Section title="Minulá schůzka">
          <p className="text-ink">
            {lastMeeting.title} <span className="text-quiet">· {day(lastMeeting.at)}</span>
          </p>
          {lastMeeting.summary && <p className="mt-1 line-clamp-3 leading-relaxed text-quiet">{lastMeeting.summary}</p>}
        </Section>
      )}

      {!compact && (
        <>
          <Section title="Rozbor firmy">
            {!prep.research ? (
              <p className="text-quiet">Rozbor firmy zatím nikdo nespustil. Spustíte ho na kartě kontaktu.</p>
            ) : prep.research.status !== 'done' ? (
              <p className="text-quiet">Rozbor z {day(prep.research.createdAt)} ještě není hotový.</p>
            ) : (
              <>
                {prep.research.summary && <p className="leading-relaxed text-ink">{prep.research.summary}</p>}
                <p className="mt-1 text-quiet">
                  {[
                    prep.research.webState ? WEB_STATE[prep.research.webState] : null,
                    prep.research.typicalJob?.min && prep.research.typicalJob.max
                      ? `Typická zakázka ${formatMoney(prep.research.typicalJob.min)} až ${formatMoney(prep.research.typicalJob.max)}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </>
            )}
          </Section>

          {prep.pastMeetings.length > 0 && (
            <Section title="Minulé schůzky">
              <ul className="flex flex-col gap-3">
                {prep.pastMeetings.map((m) => (
                  <li key={m.id}>
                    <p className="text-ink">
                      {m.title} <span className="text-quiet">· {day(m.at)}</span>
                    </p>
                    {m.summary ? (
                      <p className="mt-0.5 leading-relaxed text-quiet">{m.summary}</p>
                    ) : (
                      <p className="mt-0.5 text-quiet">Bez shrnutí.</p>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {prep.requests.length > 0 && (
            <Section title="Požadavky klienta">
              <ul className="flex flex-col gap-1">
                {prep.requests.map((r) => (
                  <li key={r.id} className="text-ink">
                    {r.summary} <span className="text-quiet">· {day(r.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Historie">
            {prep.history.length === 0 ? (
              <p className="text-quiet">Zatím žádné hovory ani poznámky.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {prep.history.map((h, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="w-14 shrink-0 text-xs leading-5 tabular-nums text-quiet">{day(h.at)}</span>
                    <span className="min-w-0 whitespace-pre-wrap leading-5 text-ink">{h.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
    </div>
  )
}
