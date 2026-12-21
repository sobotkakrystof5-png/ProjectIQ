import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ws/brand'
import { Card, CardHead, SECTION_LABEL } from '@/components/admin/card'
import { AiContextForm, CopyAdsContext, DeleteReviewButton, PasteReviewForm, RecommendationActions } from '@/components/admin/ads/analyses-controls'
import { REC_PRIORITY_LABELS, REC_STATUS_LABELS } from '@/lib/admin/ads/analysis-format'
import type { AdsRecommendationView, AdsReviewView } from '@/lib/admin/ads/analyses'
import { ADS_LEVEL_LABELS, type AdsLevel } from '@/lib/admin/ads/model'
import { formatDate, formatDateTime } from '@/lib/utils'

/**
 * Pohled Rozbory (R-206, RK04, plán 5.5). Podklady pro Claude a vložení
 * rozboru nahoře, pod tím rozbory od nejnovějšího a jejich doporučení jako
 * úkoly. Text od AI se vykresluje jen jako text (žádné HTML, plán oddíl 10).
 */

const SOURCE_LABELS: Record<AdsReviewView['source'], string> = { cloud: 'Týdenní rozbor', pasted: 'Vloženo z Claude', manual: 'Ručně' }

const STATUS_BADGE: Record<AdsRecommendationView['status'], 'signal' | 'confirmed' | 'neutral' | 'outline'> = {
  open: 'signal',
  accepted: 'confirmed',
  done: 'neutral',
  later: 'outline',
  rejected: 'outline',
}

function Recommendation({ rec, targetHref }: { rec: AdsRecommendationView; targetHref: string | null }) {
  const closed = rec.status === 'done' || rec.status === 'rejected'
  return (
    <li className="space-y-3 border-t border-navy-100 py-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h3 className={closed ? 'text-base font-medium text-quiet' : 'text-base font-medium text-ink'}>{rec.title}</h3>
        <div className="flex flex-wrap gap-2">
          {!closed && <Badge variant="outline">{REC_PRIORITY_LABELS[rec.priority]}</Badge>}
          <Badge variant={STATUS_BADGE[rec.status]}>{REC_STATUS_LABELS[rec.status]}</Badge>
        </div>
      </div>
      {!closed && (rec.reason || rec.expectedEffect) && (
        <dl className="grid gap-2 text-sm sm:grid-cols-[8rem_1fr]">
          {rec.reason && (
            <>
              <dt className="text-quiet">Proč</dt>
              <dd className="whitespace-pre-wrap text-ink">{rec.reason}</dd>
            </>
          )}
          {rec.expectedEffect && (
            <>
              <dt className="text-quiet">Co se má zlepšit</dt>
              <dd className="whitespace-pre-wrap text-ink">{rec.expectedEffect}</dd>
            </>
          )}
        </dl>
      )}
      {rec.targetLevel && rec.targetLevel !== 'account' && (
        <p className="text-sm text-quiet">
          {ADS_LEVEL_LABELS[rec.targetLevel as AdsLevel]}:{' '}
          {targetHref ? (
            <Link href={targetHref} className="inline-flex min-h-11 items-center text-ink underline underline-offset-4 hover:text-navy-700">
              {rec.targetName ?? rec.targetExt}
            </Link>
          ) : (
            <span className="text-ink">{rec.targetName ?? rec.targetExt}</span>
          )}
        </p>
      )}
      {rec.status === 'accepted' && (
        <p className="text-sm text-quiet">
          Až to v Ads Manageru změníte, po další synchronizaci se to tu označí jako provedené. Nebo klikněte na Hotovo.
        </p>
      )}
      {rec.status === 'rejected' && rec.rejectReason && <p className="text-sm text-quiet">Důvod: {rec.rejectReason}</p>}
      <RecommendationActions id={rec.id} title={rec.title} status={rec.status} />
    </li>
  )
}

function Review({ review, targetHref }: { review: AdsReviewView; targetHref: (level: string, ext: string) => string | null }) {
  const open = review.recommendations.filter((r) => r.status === 'open').length
  return (
    <Card>
      <CardHead
        title={`Rozbor ${formatDate(review.createdAt)}`}
        hint={`${SOURCE_LABELS[review.source]} · období ${formatDate(review.from)} až ${formatDate(review.to)}${open > 0 ? ` · čeká na rozhodnutí: ${open}` : ''}`}
        action={<DeleteReviewButton id={review.id} />}
      />
      {review.recommendations.length > 0 ? (
        <ul>
          {review.recommendations.map((rec) => (
            <Recommendation key={rec.id} rec={rec} targetHref={rec.targetLevel && rec.targetExt ? targetHref(rec.targetLevel, rec.targetExt) : null} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-quiet">Rozbor nemá doporučení v rozpoznatelném tvaru. Text je celý níž.</p>
      )}
      <details className="group mt-4 border-t border-navy-100 pt-4" open={review.recommendations.length === 0}>
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-ink">
          Celý rozbor
        </summary>
        <div className="mt-2 max-w-prose whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">{review.summary}</div>
        <p className="mt-3 font-num text-xs text-quiet">Uloženo {formatDateTime(review.createdAt)}</p>
      </details>
    </Card>
  )
}

export function AdsAnalyses({
  accountId,
  reviews,
  context,
  targetHref,
}: {
  accountId: string
  reviews: AdsReviewView[]
  context: { text: string; hash: string; from: string; to: string; aiContext: string } | null
  targetHref: (level: string, ext: string) => string | null
}) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHead
          title="Nový rozbor"
          hint={
            context
              ? `Podklady obsahují čísla za ${formatDate(context.from)} až ${formatDate(context.to)}, výsledky z CRM bez jmen, deník, poznatky a dřívější doporučení. Vložte je do Claude Code a hotový rozbor vložte zpátky.`
              : 'Podklady pro Claude se teď nepodařilo připravit. Obnovte stránku.'
          }
        />
        <div className="flex flex-wrap items-start gap-2">
          {context && <CopyAdsContext text={context.text} />}
          {context && <PasteReviewForm accountId={accountId} from={context.from} to={context.to} contextHash={context.hash} />}
        </div>
        <details className="mt-5 border-t border-navy-100 pt-4">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-ink">
            {context?.aiContext.trim() ? 'Co o vás AI ví' : 'Napište, co má AI vědět o vašem podnikání'}
          </summary>
          <p className="mb-3 mt-1 text-sm text-quiet">
            Bez toho radí obecně. Stačí pár vět: co prodáváte, komu, za kolik a co v reklamách nechcete.
          </p>
          <AiContextForm initial={context?.aiContext ?? ''} />
        </details>
      </Card>

      {reviews.length === 0 ? (
        <EmptyState
          title="Zatím tu žádný rozbor není"
          description="Zkopírujte podklady a nechte Claude reklamy rozebrat. Doporučení se tu pak ukážou jako úkoly, které schválíte nebo zamítnete."
        />
      ) : (
        <section className="space-y-4" aria-label="Rozbory">
          <h2 className={SECTION_LABEL}>Rozbory</h2>
          {reviews.map((r) => (
            <Review key={r.id} review={r} targetHref={targetHref} />
          ))}
        </section>
      )}
    </div>
  )
}
