import Link from 'next/link'
import { GalleryHorizontal, ImageIcon, Video } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { AdsStatusBadge, money } from '@/components/admin/ads/bits'
import { cn } from '@/lib/utils'
import { adsCtaLabel, adsPreviewSrc, adsResultLabel, safeHttpsUrl } from '@/lib/admin/ads/model'
import { formatCount, formatPct } from '@/lib/admin/ads/metrics'
import { BADGE_LABELS, type AdsCreativeBadge, type AdsCreativeCard } from '@/lib/admin/ads/creatives'

/**
 * Galerie reklam (R-206, plán 5.3). Karta = náhled, text, výzva, čísla
 * z Mety a z CRM a značky. Klik na název otevře panel reklamy.
 */

const BADGE_VARIANT: Record<AdsCreativeBadge, 'strong' | 'signal' | 'outline'> = {
  best: 'strong',
  // Unavená je k řešení, proto tón naléhavosti (R-091).
  tired: 'signal',
  little_data: 'outline',
}

const FORMAT_ICON = { image: ImageIcon, video: Video, carousel: GalleryHorizontal } as const
const FORMAT_LABEL = { image: 'Obrázek', video: 'Video', carousel: 'Karusel' } as const

function hostOf(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

function Preview({ card }: { card: AdsCreativeCard }) {
  const image = adsPreviewSrc(card.id, card.creative)
  const format = card.creative.format ?? 'image'
  const Icon = FORMAT_ICON[format]
  if (image) {
    return (
      // Náhled z Mety přes náš server (CSP pouští obrázky jen z vlastní domény, RK05).
      // eslint-disable-next-line @next/next/no-img-element
      <img src={image} alt="" loading="lazy" className="aspect-video w-full rounded-chip border border-navy-100 object-cover" />
    )
  }
  return (
    <div className="flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-chip bg-navy-50 text-quiet">
      <Icon size={28} strokeWidth={1.5} aria-hidden="true" />
      <span className="text-xs">{FORMAT_LABEL[format]}</span>
    </div>
  )
}

function Num({ label, value, muted = false }: { label: string; value: string; muted?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-quiet">{label}</dt>
      <dd className={cn('font-num text-sm font-semibold', muted ? 'text-quiet' : 'text-ink')}>{value}</dd>
    </div>
  )
}

export function AdsCreativeGrid({
  cards,
  currency,
  hrefs,
  selected,
}: {
  cards: AdsCreativeCard[]
  currency: string
  hrefs: Record<string, string>
  selected: string | null
}) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {cards.map((card) => {
        const key = `ad:${card.externalId}`
        const littleData = card.badges.includes('little_data')
        const cta = adsCtaLabel(card.creative.callToAction)
        const host = hostOf(safeHttpsUrl(card.creative.linkUrl))
        const title = card.creative.title || card.name
        return (
          <li
            key={card.externalId}
            className={cn('flex flex-col gap-3 rounded-box border bg-surface p-4', selected === key ? 'border-navy-700' : 'border-navy-100')}
          >
            <Preview card={card} />
            <div className="flex flex-wrap items-center gap-1.5">
              <AdsStatusBadge status={card.effectiveStatus} />
              {card.badges.map((b) => (
                <Badge key={b} variant={BADGE_VARIANT[b]}>
                  {BADGE_LABELS[b]}
                </Badge>
              ))}
            </div>
            <div>
              <Link
                href={hrefs[key] ?? '#'}
                scroll={false}
                className="inline-flex min-h-11 items-center text-base font-semibold text-ink underline-offset-2 hover:underline"
              >
                <span className="line-clamp-2">{title}</span>
              </Link>
              <p className="line-clamp-1 text-xs text-quiet">
                {card.campaign.name} › {card.adset.name}
              </p>
            </div>
            {card.creative.body && <p className="line-clamp-3 text-sm text-ink">{card.creative.body}</p>}
            {(cta || host) && (
              <p className="text-xs text-quiet">
                {cta && <span className="font-medium text-ink">{cta}</span>}
                {cta && host && ' · '}
                {host}
              </p>
            )}
            <dl className="mt-auto grid grid-cols-2 gap-x-4 gap-y-2 border-t border-navy-100 pt-3">
              <Num label="Útrata" value={money(Math.round(card.totals.spend), currency)} />
              <Num
                label={card.totals.resultType === 'lead' || card.totals.resultType === 'link_click' ? `Cena za ${adsResultLabel(card.totals.resultType, false)}` : 'Cena za výsledek'}
                value={money(card.derived.costPerResult, currency)}
                muted={littleData}
              />
              <Num label="Míra prokliku (CTR)" value={formatPct(card.derived.ctr)} />
              {card.crm.leads > 0 ? (
                <Num label="Leady → klienti" value={`${formatCount(card.crm.leads)} → ${formatCount(card.crm.clients)}`} />
              ) : (
                <Num label="Leady z Mety" value={formatCount(card.totals.leads)} />
              )}
            </dl>
            {card.badges.includes('tired') && card.ctrDrop !== null && (
              <p className="text-xs text-ink">
                Míra prokliku za posledních 7 dní klesla o {Math.round(card.ctrDrop * 100)} %. Lidé reklamu nejspíš už znají, zkuste novou kreativu.
              </p>
            )}
            {littleData && <p className="text-xs text-quiet">Málo dat na závěr. Počkejte na víc výsledků.</p>}
          </li>
        )
      })}
    </ul>
  )
}
