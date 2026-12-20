import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ws/brand'
import { Card, CardHead } from '@/components/admin/card'
import { money } from '@/components/admin/ads/bits'
import { ChangeNotes, LearningActions, LearningDialog, ManualChangeDialog, OutcomeControls } from '@/components/admin/ads/journal-controls'
import { CHANGE_KIND_LABELS, describeChange } from '@/lib/admin/ads/journal'
import type { AdsJournalEntry } from '@/lib/admin/ads/journal-entry'
import type { AdsJournalScreen } from '@/lib/admin/ads/journal-load'
import { ADS_LEVEL_LABELS } from '@/lib/admin/ads/model'
import { describeReview, OUTCOME_LABELS, type ReviewState } from '@/lib/admin/ads/review'
import { formatDate } from '@/lib/utils'

/**
 * Deník a poznatky Reklam (R-205, plán 5.6 a 9). Změny ze synchronizace
 * i ruční, u každé Proč a Co čekám, po 7 dnech návrh výsledku z čísel
 * a potvrzení jedním klikem. Poznatky s důkazem a jistotou, archiv.
 */

type Entry = AdsJournalEntry & { review: ReviewState | null }
type Data = Extract<AdsJournalScreen, { available: true }>

const SOURCE_LABEL: Record<AdsJournalEntry['source'], string> = {
  sync: 'Ze synchronizace',
  manual: 'Zapsáno ručně',
  meta_activity: 'Z historie Mety',
}

const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Prague' })

function ReviewLine({ entry, accountId, currency }: { entry: Entry; accountId: string; currency: string }) {
  const fmt = (v: number) => money(v, currency)
  if (entry.outcome) {
    return (
      <div className="space-y-2 rounded-chip bg-navy-50 px-3 py-2">
        <p className="text-sm text-ink">
          <span className="font-medium">Výsledek: {OUTCOME_LABELS[entry.outcome]}</span>
          {entry.outcomeNote ? <span className="text-quiet"> · {entry.outcomeNote}</span> : null}
        </p>
        {!entry.learningId && (
          <LearningDialog accountId={accountId} changeId={entry.id} defaultEvidence={entry.outcomeNote ?? ''} trigger={{ label: 'Zapsat poznatek', variant: 'ghost' }} />
        )}
      </div>
    )
  }
  const r = entry.review
  if (!entry.reviewDue) return null
  if (!r || r.state === 'not_due') {
    return <p className="text-sm text-quiet">Jak změna dopadla, ukážu {formatDate(entry.reviewDue)}.</p>
  }
  if (r.state === 'waiting') {
    return <p className="text-sm text-quiet">Zatím je málo dat na závěr. Podívám se znovu {formatDate(r.next)}.</p>
  }
  const evidence = describeReview(r, fmt)
  return (
    <div className="space-y-2 rounded-chip border border-dashed border-signal-line bg-signal-bg px-3 py-3">
      <p className="text-sm text-signal-ink">
        <span className="font-medium">Návrh: {OUTCOME_LABELS[r.outcome]}.</span> {evidence}
      </p>
      <OutcomeControls id={entry.id} suggested={r.outcome} evidence={evidence} />
    </div>
  )
}

function EntryCard({ entry, accountId, currency, itemHref }: { entry: Entry; accountId: string; currency: string; itemHref: (e: Entry) => string | null }) {
  const href = itemHref(entry)
  const title = entry.level === 'account' ? 'Celý účet' : (entry.name ?? `${ADS_LEVEL_LABELS[entry.level]} (už není v účtu)`)
  const lines = describeChange(entry, (v) => money(v, currency))
  return (
    <li className="space-y-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {href ? (
            <Link href={href} scroll={false} className="inline-flex min-h-11 items-center font-semibold text-ink hover:underline">
              {title}
            </Link>
          ) : (
            <p className="flex min-h-11 items-center font-semibold text-ink">{title}</p>
          )}
          <p className="text-xs text-quiet">
            {entry.level === 'account' ? 'Účet' : ADS_LEVEL_LABELS[entry.level]} · {SOURCE_LABEL[entry.source]}
          </p>
        </div>
        <Badge variant={entry.kind === 'removed' ? 'outline' : 'neutral'}>{CHANGE_KIND_LABELS[entry.kind]}</Badge>
      </div>
      <ul className="space-y-0.5 text-sm text-ink">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {entry.recommendationTitle && <p className="text-sm text-quiet">Podle doporučení: {entry.recommendationTitle}</p>}
      <ChangeNotes id={entry.id} why={entry.why} expected={entry.expected} />
      <ReviewLine entry={entry} accountId={accountId} currency={currency} />
    </li>
  )
}

export function AdsJournal({ data, itemHref }: { data: Data; itemHref: (e: Entry) => string | null }) {
  const account = data.account
  if (!account) return null
  const ready = data.entries.filter((e) => e.review?.state === 'ready')
  const rest = data.entries.filter((e) => e.review?.state !== 'ready')
  const days = new Map<string, Entry[]>()
  for (const e of rest) days.set(e.detectedDay, [...(days.get(e.detectedDay) ?? []), e])
  const active = data.learnings.filter((l) => l.active)
  const archived = data.learnings.filter((l) => !l.active)

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="min-w-0 space-y-6">
        {ready.length > 0 && (
          <Card>
            <CardHead title={`Ke kontrole · ${ready.length}`} hint="Týden po změně: porovnání čísel před a po. Potvrďte návrh, nebo vyberte jiný výsledek." />
            <ul className="-my-4 divide-y divide-navy-100">
              {ready.map((e) => (
                <EntryCard key={e.id} entry={e} accountId={account.id} currency={account.currency} itemHref={itemHref} />
              ))}
            </ul>
          </Card>
        )}

        <Card>
          <CardHead
            title="Deník změn"
            hint="Změny v kampaních se zapisují samy při synchronizaci. Doplňte k nim, proč a co čekáte."
            action={<ManualChangeDialog accountId={account.id} items={data.items} />}
          />
          {days.size === 0 ? (
            <EmptyState
              title={ready.length > 0 ? 'Jiné změny zatím nejsou' : 'Deník je zatím prázdný'}
              description="Jakmile v Ads Manageru změníte rozpočet, publikum nebo reklamu, objeví se to tu po další synchronizaci."
            />
          ) : (
            <div className="space-y-6">
              {[...days.entries()].map(([day, entries]) => (
                <section key={day} aria-label={dayLabel(day)}>
                  <h3 className="font-num text-xs font-medium uppercase tracking-[0.12em] text-quiet first-letter:uppercase">{dayLabel(day)}</h3>
                  <ul className="divide-y divide-navy-100">
                    {entries.map((e) => (
                      <EntryCard key={e.id} entry={e} accountId={account.id} currency={account.currency} itemHref={itemHref} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="h-fit min-w-0">
        <CardHead
          title="Poznatky"
          hint="Co se o reklamách ví. Rozbory z nich vycházejí."
          action={<LearningDialog accountId={account.id} trigger={{ label: 'Přidat', variant: 'outline' }} />}
        />
        {active.length === 0 ? (
          <p className="text-sm text-quiet">Zatím žádný. Poznatek přidáte i k výsledku změny v deníku.</p>
        ) : (
          <ul className="-my-3 divide-y divide-navy-100">
            {active.map((l) => (
              <li key={l.id} className="space-y-1 py-3">
                <p className="text-sm font-medium text-ink">{l.text}</p>
                {l.evidence && <p className="text-sm text-quiet">{l.evidence}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant={l.confidence === 'repeated' ? 'confirmed' : 'outline'}>{l.confidence === 'repeated' ? 'Ověřeno opakovaně' : 'Jeden pokus'}</Badge>
                  <LearningActions id={l.id} confidence={l.confidence} active label={l.text} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {archived.length > 0 && (
          <details className="mt-4 border-t border-navy-100 pt-3">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-navy-700">Archiv · {archived.length}</summary>
            <ul className="divide-y divide-navy-100">
              {archived.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <p className="min-w-0 text-sm text-quiet">{l.text}</p>
                  <LearningActions id={l.id} confidence={l.confidence} active={false} label={l.text} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>
    </div>
  )
}
